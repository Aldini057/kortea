import type { Hono } from 'hono';
import { batch, nowIso, query, type Env } from '../db.js';
import { requireClientAuth } from '../auth.js';
import { resolveEffectivePlan } from '../plans.js';
import { notifyShopNewAppointmentTelegram } from '../telegram.js';
import { notifyShopPush } from '../webpush.js';
import {
  extractCoordsFromMapsUrl,
  extractFirstUrl,
  extractPinCoordsFromMapsUrl,
  extractPlaceNameFromMapsUrl,
  extractPlaceQueryFromMapsUrl,
  haversineDistanceKm,
  isAllowedGoogleMapsUrl
} from '../../shared/geo.js';
import { mapToZmgMunicipality, ZMG_ZONES } from '../../shared/zmgZones.js';
import { expireStalePendingAppointments } from '../services/shopOps.js';
import {
  calculateAvailableSlots,
  getDayOfWeekFromDateStr,
  getGdlNow,
  type BusyApptRow,
  type ScheduleRow
} from '../slots.js';
import { sanitizeSocialUrl } from '../lib/social.js';

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

interface RawScheduleRow extends Omit<ScheduleRow, 'is_closed'> {
  is_closed: number | boolean;
}

function normalizeScheduleRow(row: RawScheduleRow | undefined): ScheduleRow | undefined {
  if (!row) return undefined;
  return {
    ...row,
    is_closed: Boolean(row.is_closed)
  };
}

const VALID_GALLERY_URL_RE = /^\/api\/media\/[a-zA-Z0-9_./-]+$/;

function sanitizeLogoUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.length > 240 || !VALID_GALLERY_URL_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function parseGalleryUrls(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (u): u is string =>
          typeof u === 'string' &&
          !u.includes('..') &&
          u.length <= 240 &&
          VALID_GALLERY_URL_RE.test(u)
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function registerPublicRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get('/api/public/zones', (c) => {
    return c.json({ zones: ZMG_ZONES, todayGdl: getGdlNow().date });
  });

  app.post('/api/public/resolve-maps-link', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { url?: string };
    const cleanedUrl = extractFirstUrl(body.url);

    if (!cleanedUrl || !isAllowedGoogleMapsUrl(cleanedUrl)) {
      return c.json(
        {
          ok: false,
          error:
            'Pega un enlace válido de Google Maps (maps.app.goo.gl, goo.gl/maps o google.com/maps).'
        },
        400
      );
    }

    type Coords = { lat: number; lng: number };
    type NominatimResponse = {
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
      address?: {
        road?: string;
        pedestrian?: string;
        footway?: string;
        path?: string;
        house_number?: string;
        neighbourhood?: string;
        suburb?: string;
        quarter?: string;
        residential?: string;
        hamlet?: string;
        municipality?: string;
        city?: string;
        town?: string;
        county?: string;
        city_district?: string;
        village?: string;
      };
    };

    let coords: Coords | null = null;
    let hasExactPinCoords = false;
    let placeQuery: string | null = null;
    let placeName: string | null = null;
    let ogAddressText: string | null = null;
    let ogDescriptionText: string | null = null;
    let lastMapsUrl = cleanedUrl;
    let hitConsent = false;
    let fetchedHtml = false;

    const decodeHtmlEntities = (raw: string): string =>
      raw
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;|&#x27;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&middot;|&#183;/gi, '·')
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
          const code = Number.parseInt(hex, 16);
          return Number.isFinite(code) && code > 0 && code < 0x110000
            ? String.fromCodePoint(code)
            : '';
        })
        .replace(/&#(\d+);/g, (_, dec) => {
          const code = Number.parseInt(dec, 10);
          return Number.isFinite(code) && code > 0 && code < 0x110000
            ? String.fromCodePoint(code)
            : '';
        });

    const isGenericMapsText = (text: string): boolean => {
      const t = text.trim();
      if (!t) return true;
      if (/^google maps$/i.test(t)) return true;
      if (/^(?:find local businesses|busca negocios locales|encuentra negocios locales)/i.test(t)) {
        return true;
      }
      if (/^[★☆⭐\s·\d.,]+(?:\s*·\s*[^,]+)?$/.test(t)) return true;
      return false;
    };

    const cleanBusinessName = (rawTitle: string): string | null => {
      const base = decodeHtmlEntities(rawTitle)
        .replace(/\s*[-–|·]\s*Google Maps.*$/i, '')
        .split('·')[0]
        .replace(/\s+/g, ' ')
        .trim();
      if (!base || isGenericMapsText(base)) return null;

      let candidate = base;
      if (candidate.includes(',')) {
        const firstSeg = candidate.split(',')[0]?.trim() || '';
        const looksLikeStreet =
          /^(?:av\.?|avenida|calle|c\.|blvd\.?|boulevard|calz\.?|calzada|prol\.?|perif[eé]rico|priv\.?)\b/i.test(
            firstSeg
          );
        if (firstSeg && !looksLikeStreet) {
          candidate = firstSeg;
        }
      }

      if (!candidate || isGenericMapsText(candidate)) return null;
      if (/^-?\d+(?:\.\d+)?[°,\s]/.test(candidate)) return null;
      if (/\b\d{5}\b/.test(candidate)) return null;
      return candidate.slice(0, 100);
    };

    const isConsentHost = (urlStr: string): boolean => {
      try {
        const host = new URL(urlStr).hostname.toLowerCase().replace(/\.$/, '');
        return host === 'consent.google.com' || host.endsWith('.consent.google.com');
      } catch {
        return false;
      }
    };

    const inspectUrl = (candidate: string): void => {
      if (!candidate) return;
      const pinCoords = extractPinCoordsFromMapsUrl(candidate);
      if (pinCoords) {
        coords = pinCoords;
        hasExactPinCoords = true;
      } else if (!coords) {
        const parsed = extractCoordsFromMapsUrl(candidate);
        if (parsed) coords = parsed;
      }

      const q = extractPlaceQueryFromMapsUrl(candidate);
      if (q && (!placeQuery || q.length > placeQuery.length)) {
        placeQuery = q;
      }

      if (!placeName) {
        const nameFromPath = extractPlaceNameFromMapsUrl(candidate);
        const nameFromQuery = q ? cleanBusinessName(q) : null;
        if (nameFromPath) placeName = nameFromPath;
        else if (nameFromQuery) placeName = nameFromQuery;
      }
    };

    const extractMetaContent = (html: string, key: string): string | null => {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const reA = new RegExp(
        `<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
        'i'
      );
      const reB = new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${escaped}["']`,
        'i'
      );
      const match = html.match(reA) || html.match(reB);
      return match ? decodeHtmlEntities(match[1]).trim() : null;
    };

    const extractFromMapsHtml = (html: string): void => {
      const ogImage = extractMetaContent(html, 'og:image') || extractMetaContent(html, 'image');
      const ogTitle = extractMetaContent(html, 'og:title') || extractMetaContent(html, 'name');
      const ogDesc =
        extractMetaContent(html, 'og:description') || extractMetaContent(html, 'description');

      if (!coords || !hasExactPinCoords) {
        if (ogImage && !coords) {
          const imgCenter = ogImage.match(
            /center=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i
          );
          if (imgCenter) {
            coords = extractCoordsFromMapsUrl(`${imgCenter[1]},${imgCenter[2]}`);
          } else {
            coords = extractCoordsFromMapsUrl(ogImage);
          }
        }

        const pinHtml = html.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
        if (pinHtml) {
          const parsedPin = extractCoordsFromMapsUrl(`${pinHtml[1]},${pinHtml[2]}`);
          if (parsedPin) {
            coords = parsedPin;
            hasExactPinCoords = true;
          }
        } else if (!coords) {
          const centerHtml = html.match(
            /[?&]center=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i
          );
          const atHtml = html.match(/\/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
          const found = centerHtml || atHtml;
          if (found) {
            coords = extractCoordsFromMapsUrl(`${found[1]},${found[2]}`);
          }
        }
      }

      if (ogTitle) {
        const cleanedTitle = ogTitle.replace(/\s*[-–|·]\s*Google Maps.*$/i, '').trim();
        if (cleanedTitle && !isGenericMapsText(cleanedTitle)) {
          if (cleanedTitle.includes('·')) {
            const parts = cleanedTitle
              .split('·')
              .map((p) => p.trim())
              .filter(Boolean);
            const left = parts[0] || '';
            const right = parts.slice(1).join(', ').trim();
            if (!placeName && left) {
              placeName = cleanBusinessName(left);
            }
            if (right && !isGenericMapsText(right) && !ogAddressText) {
              ogAddressText = right.slice(0, 200);
            }
          } else {
            if (!placeName) {
              placeName = cleanBusinessName(cleanedTitle);
            }
            if (!placeQuery) {
              placeQuery = cleanedTitle.slice(0, 200);
            }
          }
        }
      }

      if (ogDesc && !isGenericMapsText(ogDesc)) {
        const stripped = ogDesc.replace(/^[★☆⭐\s\d.,]+·\s*/, '').trim();
        if (
          stripped &&
          !isGenericMapsText(stripped) &&
          (stripped.includes(',') || /\d/.test(stripped) || stripped.length > 5) &&
          !/^(?:barber[ií]a|est[eé]tica|peluquer[ií]a|sal[oó]n|spa|negocio)$/i.test(stripped)
        ) {
          ogDescriptionText = stripped.slice(0, 240);
          if (stripped.includes('·')) {
            const dParts = stripped
              .split('·')
              .map((p) => p.trim())
              .filter(Boolean);
            const dLeft = dParts[0] || '';
            const dRight = dParts.slice(1).join(', ').trim();
            if (!placeName && dLeft && !isGenericMapsText(dLeft)) {
              placeName = cleanBusinessName(dLeft);
            }
            if (!ogAddressText && dRight && !isGenericMapsText(dRight)) {
              ogAddressText = dRight.slice(0, 200);
            }
          }
        }
      }
    };

    const readHtmlSnippet = async (res: Response): Promise<string> => {
      if (!res.body) return '';
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let html = '';
      let bytesRead = 0;
      const maxBytes = 256 * 1024;
      while (bytesRead < maxBytes) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytesRead += chunk.value.byteLength;
        html += decoder.decode(chunk.value, { stream: true });
      }
      await reader.cancel().catch(() => {});
      return html;
    };

    inspectUrl(cleanedUrl);

    let isShortLink = false;
    try {
      const host = new URL(cleanedUrl).hostname.toLowerCase().replace(/\.$/, '');
      isShortLink = host === 'maps.app.goo.gl' || host === 'goo.gl';
    } catch {
      isShortLink = false;
    }

    const browserHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'es-MX,es;q=0.9',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    };

    if (isShortLink || !coords) {
      let currentUrl = cleanedUrl;
      try {
        for (let hop = 0; hop < 5; hop++) {
          if (!isAllowedGoogleMapsUrl(currentUrl) || isConsentHost(currentUrl)) break;

          const res = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: browserHeaders,
            signal: AbortSignal.timeout(7000)
          });

          if (res.url) {
            inspectUrl(res.url);
          }

          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            await res.body?.cancel().catch(() => {});
            if (!loc) break;

            inspectUrl(loc);
            let nextUrl: string;
            try {
              nextUrl = new URL(loc, currentUrl).toString();
            } catch {
              break;
            }
            inspectUrl(nextUrl);

            if (isConsentHost(nextUrl)) {
              try {
                const cont = new URL(nextUrl).searchParams.get('continue');
                if (cont) {
                  inspectUrl(cont);
                  if (isAllowedGoogleMapsUrl(cont)) {
                    lastMapsUrl = cont;
                  }
                }
              } catch {
                // ignore malformed consent URL
              }
              hitConsent = true;
              break;
            }

            if (!isAllowedGoogleMapsUrl(nextUrl)) {
              if (hop === 0 && !coords && !placeQuery) {
                return c.json(
                  { ok: false, error: 'El enlace redirigió fuera de Google Maps. Verifica el link.' },
                  400
                );
              }
              break;
            }

            currentUrl = nextUrl;
            lastMapsUrl = nextUrl;
            continue;
          }

          fetchedHtml = true;
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (
            (!coords || (!placeName && !placeQuery)) &&
            !isConsentHost(currentUrl) &&
            (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) &&
            res.body
          ) {
            const html = await readHtmlSnippet(res);
            extractFromMapsHtml(html);
          } else {
            await res.body?.cancel().catch(() => {});
          }
          break;
        }

        if (
          !fetchedHtml &&
          !hitConsent &&
          !coords &&
          isAllowedGoogleMapsUrl(currentUrl) &&
          !isConsentHost(currentUrl)
        ) {
          const finalRes = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: browserHeaders,
            signal: AbortSignal.timeout(7000)
          });
          const contentType = (finalRes.headers.get('content-type') || '').toLowerCase();
          if (
            finalRes.status >= 200 &&
            finalRes.status < 300 &&
            (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) &&
            finalRes.body
          ) {
            const html = await readHtmlSnippet(finalRes);
            extractFromMapsHtml(html);
          } else {
            await finalRes.body?.cancel().catch(() => {});
          }
        }
      } catch {
        // Fall through to geocoding / error handling
      }
    }

    const finalCoords = coords as Coords | null;
    const mapsUrl =
      cleanedUrl.length <= 500
        ? cleanedUrl
        : lastMapsUrl.length <= 500
          ? lastMapsUrl
          : finalCoords
            ? `https://www.google.com/maps?q=${finalCoords.lat},${finalCoords.lng}`
            : cleanedUrl.slice(0, 500);

    const nominatimHeaders = {
      'User-Agent': 'Kortea-GDL/1.0 (https://kortea.adgg.uk)',
      Accept: 'application/json'
    };

    const buildLocationFromNominatim = (
      data: NominatimResponse,
      fallbackName: string | null,
      fallbackContext: Array<string | null | undefined>
    ) => {
      const addr = data.address || {};
      const streetPart = [
        addr.road || addr.pedestrian || addr.footway || addr.path,
        addr.house_number
      ]
        .filter(Boolean)
        .join(' ')
        .trim();

      const fallbackDisplayFirst = (data.display_name || '').split(',')[0]?.trim() || '';
      const isOnlyGeo =
        /^(guadalajara|zapopan|tlaquepaque|tonal[aá]|tlajomulco|el salto|jalisco|m[eé]xico)$/i.test(
          fallbackDisplayFirst
        );
      const address = streetPart || (!isOnlyGeo ? fallbackDisplayFirst : '');

      const neighborhood = (
        addr.neighbourhood ||
        addr.suburb ||
        addr.quarter ||
        addr.residential ||
        addr.hamlet ||
        ''
      ).trim();

      const municipality = mapToZmgMunicipality([
        addr.municipality,
        addr.city,
        addr.town,
        addr.county,
        addr.city_district,
        addr.village,
        data.display_name,
        ...fallbackContext
      ]);

      const name =
        fallbackName ||
        (data.name && data.name !== addr.road && !/^\d+$/.test(data.name.trim())
          ? data.name.trim().slice(0, 100)
          : '');

      return { name, address, neighborhood, municipality };
    };

    if (finalCoords) {
      try {
        const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${finalCoords.lat}&lon=${finalCoords.lng}&accept-language=es&addressdetails=1`;
        const nomRes = await fetch(nomUrl, {
          headers: nominatimHeaders,
          signal: AbortSignal.timeout(8000)
        });

        if (!nomRes.ok) {
          return c.json({
            ok: true,
            name: placeName || '',
            address: '',
            neighborhood: '',
            municipality: mapToZmgMunicipality([ogAddressText, ogDescriptionText, placeQuery]),
            lat: finalCoords.lat,
            lng: finalCoords.lng,
            mapsUrl,
            warning:
              'Detectamos las coordenadas del mapa, pero no pudimos autocompletar la calle. Llénala manualmente.'
          });
        }

        const data = (await nomRes.json()) as NominatimResponse;
        const { name, address, neighborhood, municipality } = buildLocationFromNominatim(
          data,
          placeName,
          [ogAddressText, ogDescriptionText, placeQuery]
        );

        const warning = !municipality
          ? 'Ubicación detectada fuera de la ZMG. Verifica el municipio y la colonia manualmente.'
          : undefined;

        return c.json({
          ok: true,
          name,
          address,
          neighborhood,
          municipality,
          lat: finalCoords.lat,
          lng: finalCoords.lng,
          mapsUrl,
          ...(warning ? { warning } : {})
        });
      } catch {
        return c.json({
          ok: true,
          name: placeName || '',
          address: '',
          neighborhood: '',
          municipality: mapToZmgMunicipality([ogAddressText, ogDescriptionText, placeQuery]),
          lat: finalCoords.lat,
          lng: finalCoords.lng,
          mapsUrl,
          warning:
            'Detectamos las coordenadas del mapa, pero no pudimos autocompletar la calle. Llénala manualmente.'
        });
      }
    }

    // Forward-geocoding fallback when no lat/lng could be extracted from redirects/HTML
    const rawCandidates = [ogAddressText, placeQuery, ogDescriptionText, placeName]
      .map((s) => (s || '').replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 3 && !isGenericMapsText(s));

    const searchQueries: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (q: string) => {
      const norm = q.toLowerCase();
      if (!q || seen.has(norm) || searchQueries.length >= 2) return;
      seen.add(norm);
      searchQueries.push(q);
    };

    if (rawCandidates.length > 0) {
      const first = rawCandidates[0];
      addCandidate(first);
      if (first.includes(',')) {
        const stripped = first.split(',').slice(1).join(', ').trim();
        if (stripped.length >= 5) {
          addCandidate(stripped);
        }
      }
      for (const next of rawCandidates.slice(1)) {
        addCandidate(next);
      }
    }

    for (const q of searchQueries) {
      try {
        const searchUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&countrycodes=mx&limit=1&addressdetails=1&accept-language=es`;
        const searchRes = await fetch(searchUrl, {
          headers: nominatimHeaders,
          signal: AbortSignal.timeout(8000)
        });
        if (!searchRes.ok) continue;

        const results = (await searchRes.json()) as NominatimResponse[];
        const hit = Array.isArray(results) ? results[0] : undefined;
        if (!hit || !hit.lat || !hit.lon) continue;

        const lat = Number(Number(hit.lat).toFixed(6));
        const lng = Number(Number(hit.lon).toFixed(6));
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;

        const { name, address, neighborhood, municipality } = buildLocationFromNominatim(
          hit,
          placeName,
          [ogAddressText, ogDescriptionText, placeQuery, q]
        );
        const warning = !municipality
          ? 'Ubicación detectada fuera de la ZMG. Verifica el municipio y la colonia manualmente.'
          : undefined;

        return c.json({
          ok: true,
          name,
          address,
          neighborhood,
          municipality,
          lat,
          lng,
          mapsUrl,
          ...(warning ? { warning } : {})
        });
      } catch {
        // try next fallback query
      }
    }

    return c.json(
      {
        ok: false,
        error:
          'No pudimos obtener la ubicación desde ese enlace de Google Maps. Intenta copiar el link directamente o llena tu dirección manualmente.'
      },
      422
    );
  });

  app.get('/api/public/banners/:id/click', async (c) => {
    const id = c.req.param('id').trim();
    const res = await query<{ target_url: string }>(
      c.env.DB,
      `SELECT target_url FROM ad_banners WHERE id = ? LIMIT 1`,
      [id]
    );
    const banner = res.rows[0];
    if (!banner) {
      return c.redirect('/', 302);
    }

    await query(c.env.DB, `UPDATE ad_banners SET clicks_count = clicks_count + 1 WHERE id = ?`, [
      id
    ]);

    const target = /^https?:\/\//i.test(banner.target_url) ? banner.target_url : '/';
    return c.redirect(target, 302);
  });

  app.get('/api/public/shops', async (c) => {
    await expireStalePendingAppointments(c.env.DB);
    const qParams = c.req.query();
    const nowGdl = getGdlNow();
    const rawLat = qParams.lat !== undefined ? Number(qParams.lat) : Number.NaN;
    const rawLng = qParams.lng !== undefined ? Number(qParams.lng) : Number.NaN;
    const hasUserCoords =
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLng) &&
      Math.abs(rawLat) <= 90 &&
      Math.abs(rawLng) <= 180 &&
      !(rawLat === 0 && rawLng === 0);

    const conditions: string[] = [
      's.is_published = 1',
      's.is_claimed = 1',
      's.onboarding_completed = 1'
    ];
    const values: unknown[] = [];

    if (qParams.municipality?.trim()) {
      values.push(qParams.municipality.trim());
      conditions.push(`s.municipality = ?`);
    }
    if (qParams.neighborhood?.trim()) {
      values.push(qParams.neighborhood.trim());
      conditions.push(`s.neighborhood = ?`);
    }
    if (qParams.category?.trim() && qParams.category !== 'ALL') {
      values.push(qParams.category.trim());
      conditions.push(`s.category = ?`);
    }
    if (qParams.q?.trim()) {
      const pattern = `%${qParams.q.trim().toLowerCase()}%`;
      values.push(pattern, pattern, pattern);
      conditions.push(
        `(LOWER(s.name) LIKE ? OR LOWER(s.neighborhood) LIKE ? OR LOWER(s.address_line) LIKE ?)`
      );
    }
    if (qParams.openSunday === '1' || qParams.openSunday === 'true') {
      conditions.push(
        `EXISTS (SELECT 1 FROM shop_schedules sc WHERE sc.shop_id = s.id AND sc.day_of_week = 0 AND sc.is_closed = 0)`
      );
    }
    if (qParams.hasStore === '1' || qParams.hasStore === 'true') {
      conditions.push(
        `EXISTS (SELECT 1 FROM products p WHERE p.shop_id = s.id AND p.is_active = 1)`
      );
    }
    if (qParams.hasPromos === '1' || qParams.hasPromos === 'true') {
      values.push(nowGdl.date);
      conditions.push(
        `EXISTS (SELECT 1 FROM promotions pr WHERE pr.shop_id = s.id AND pr.is_active = 1 AND (pr.valid_until IS NULL OR pr.valid_until >= ?))`
      );
    }

    const sql = `
      SELECT
        s.id, s.slug, s.name, s.category, s.plan_tier, s.plan_expires_at, s.is_verified,
        s.municipality, s.neighborhood, s.address_line, s.latitude, s.longitude, s.slot_interval_min,
        s.closed_today_override, s.logo_url, s.gallery_urls, s.created_at,
        (SELECT MIN(price_mxn) FROM services sv WHERE sv.shop_id = s.id AND sv.is_active = 1) AS min_price_mxn,
        (SELECT duration_min FROM services sv
         WHERE sv.shop_id = s.id AND sv.is_active = 1
         ORDER BY sv.sort_order ASC, sv.price_mxn ASC, sv.id ASC
         LIMIT 1) AS first_service_duration_min,
        (SELECT id FROM shop_staff st
         WHERE st.shop_id = s.id AND st.is_active = 1
         ORDER BY st.is_owner_chair DESC, st.created_at ASC, st.id ASC
         LIMIT 1) AS first_staff_id
      FROM shops s
      WHERE ${conditions.join(' AND ')}
      ORDER BY s.created_at ASC
      LIMIT 60
    `;

    const shopsRes = await query<{
      id: string;
      slug: string;
      name: string;
      category: string;
      plan_tier: string;
      plan_expires_at: string | null;
      is_verified: number;
      municipality: string;
      neighborhood: string;
      address_line: string;
      latitude: number | null;
      longitude: number | null;
      slot_interval_min: number;
      closed_today_override: string | null;
      logo_url: string | null;
      gallery_urls: string | null;
      created_at: string;
      min_price_mxn: number | null;
      first_service_duration_min: number | null;
      first_staff_id: string | null;
    }>(c.env.DB, sql, values);

    const shopIds = shopsRes.rows.map((s) => s.id);

    const schedulesByShop = new Map<string, ScheduleRow>();
    const apptsByShop = new Map<string, Array<BusyApptRow & { staff_id: string }>>();
    const staffIdsByShop = new Map<string, string[]>();

    if (shopIds.length > 0) {
      const [schedRes, apptRes, staffRes] = await Promise.all([
        query<RawScheduleRow & { shop_id: string }>(
          c.env.DB,
          `SELECT shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed
           FROM shop_schedules
           WHERE day_of_week = ?`,
          [nowGdl.dayOfWeek]
        ),
        query<BusyApptRow & { shop_id: string; staff_id: string }>(
          c.env.DB,
          `SELECT shop_id, staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
           FROM appointments
           WHERE (appointment_date = ? OR proposed_date = ?)
             AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`,
          [nowGdl.date, nowGdl.date]
        ),
        query<{ shop_id: string; id: string }>(
          c.env.DB,
          `SELECT shop_id, id
           FROM shop_staff
           WHERE is_active = 1
           ORDER BY is_owner_chair DESC, created_at ASC, id ASC`
        )
      ]);

      for (const row of schedRes.rows) {
        const normalized = normalizeScheduleRow(row);
        if (normalized) schedulesByShop.set(row.shop_id, normalized);
      }

      for (const row of apptRes.rows) {
        const list = apptsByShop.get(row.shop_id) || [];
        list.push(row);
        apptsByShop.set(row.shop_id, list);
      }

      for (const row of staffRes.rows) {
        const list = staffIdsByShop.get(row.shop_id) || [];
        list.push(row.id);
        staffIdsByShop.set(row.shop_id, list);
      }
    }

    const tierRank: Record<string, number> = { PRO: 1, BASIC: 2, FREE: 3 };
    const enriched = shopsRes.rows
      .map((s) => {
        const planInfo = resolveEffectivePlan(s, nowGdl.date);
        const effectiveVerified = planInfo.isExpiredDowngrade ? false : Boolean(s.is_verified);
        const galleryUrls =
          planInfo.effectiveTier === 'FREE' ? [] : parseGalleryUrls(s.gallery_urls);
        const sched = schedulesByShop.get(s.id);
        const cappedStaffIds = (staffIdsByShop.get(s.id) || []).slice(
          0,
          planInfo.capabilities.maxStaff
        );
        const shopAppts = apptsByShop.get(s.id) || [];
        const calc = calculateAvailableSlots({
          targetDate: nowGdl.date,
          durationMin: s.first_service_duration_min || 30,
          intervalMin: s.slot_interval_min,
          closedTodayOverride: s.closed_today_override,
          schedule: sched,
          appointments: shopAppts,
          staffIds: cappedStaffIds.length > 0 ? cappedStaffIds : s.first_staff_id ? [s.first_staff_id] : undefined,
          nowGdl
        });

        const lat = s.latitude !== null && s.latitude !== undefined ? Number(s.latitude) : null;
        const lng = s.longitude !== null && s.longitude !== undefined ? Number(s.longitude) : null;
        const distanceKm =
          hasUserCoords && lat !== null && lng !== null
            ? haversineDistanceKm(rawLat, rawLng, lat, lng)
            : null;

        return {
          id: s.id,
          slug: s.slug,
          name: s.name,
          category: s.category,
          planTier: planInfo.effectiveTier,
          isVerified: effectiveVerified,
          municipality: s.municipality,
          neighborhood: s.neighborhood,
          addressLine: s.address_line,
          latitude: lat,
          longitude: lng,
          distanceKm,
          logoUrl: sanitizeLogoUrl(s.logo_url),
          galleryUrls,
          minPriceMxn:
            s.min_price_mxn !== null && s.min_price_mxn !== undefined ? Number(s.min_price_mxn) : 150,
          slotsToday: calc.slots.length,
          closedReason: calc.closedReason,
          todayHours:
            sched && !sched.is_closed ? `${sched.open_time} - ${sched.close_time}` : null,
          _createdAt: s.created_at
        };
      })
      .filter((item) => (qParams.openToday === 'true' ? item.slotsToday > 0 : true))
      .sort((a, b) => {
        if (hasUserCoords) {
          if (a.distanceKm !== null && b.distanceKm !== null) {
            const dDiff = a.distanceKm - b.distanceKm;
            if (Math.abs(dDiff) > 0.001) return dDiff;
          } else if (a.distanceKm !== null) {
            return -1;
          } else if (b.distanceKm !== null) {
            return 1;
          }
        }
        const rDiff = (tierRank[a.planTier] || 3) - (tierRank[b.planTier] || 3);
        if (rDiff !== 0) return rDiff;
        if (a.isVerified !== b.isVerified) return a.isVerified ? -1 : 1;
        return a._createdAt.localeCompare(b._createdAt);
      })
      .slice(0, 40)
      .map(({ _createdAt, ...rest }) => rest);

    return c.json({ shops: enriched, todayGdl: nowGdl.date, sortedByDistance: hasUserCoords });
  });

  app.get('/api/public/shops/:slug', async (c) => {
    const slug = c.req.param('slug');
    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      category: string;
      plan_tier: string;
      plan_expires_at: string | null;
      is_verified: number;
      municipality: string;
      neighborhood: string;
      address_line: string;
      maps_url: string | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
      latitude: number | null;
      longitude: number | null;
      gallery_urls: string | null;
      logo_url: string | null;
      is_claimed: number;
      instagram_url: string | null;
      tiktok_url: string | null;
    }>(
      c.env.DB,
      `SELECT id, slug, name, category, plan_tier, plan_expires_at, is_verified, municipality,
              neighborhood, address_line, maps_url, phone_whatsapp, description,
              slot_interval_min, closed_today_override, latitude, longitude, gallery_urls, logo_url,
              is_claimed, instagram_url, tiktok_url
       FROM shops
       WHERE slug = ? AND is_published = 1
       LIMIT 1`,
      [slug]
    );

    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado en Kortea.' }, 404);
    }

    const nowGdl = getGdlNow();
    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    const [servicesRes, staffRes, schedulesRes, productsRes, promotionsRes] = await Promise.all([
      query<{
        id: string;
        name: string;
        description: string | null;
        duration_min: number;
        price_mxn: number;
      }>(
        c.env.DB,
        `SELECT id, name, description, duration_min, price_mxn
         FROM services
         WHERE shop_id = ? AND is_active = 1
         ORDER BY sort_order ASC, price_mxn ASC, id ASC`,
        [shop.id]
      ),
      query<{ id: string; display_name: string }>(
        c.env.DB,
        `SELECT id, display_name FROM shop_staff
         WHERE shop_id = ? AND is_active = 1
         ORDER BY is_owner_chair DESC, created_at ASC, id ASC`,
        [shop.id]
      ),
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules
         WHERE shop_id = ?
         ORDER BY day_of_week ASC`,
        [shop.id]
      ),
      planInfo.capabilities.maxProducts > 0
        ? query<{
            id: string;
            name: string;
            category: string;
            description: string | null;
            image_url: string | null;
            price_mxn: number;
            track_inventory: number;
            stock_qty: number;
          }>(
            c.env.DB,
            `SELECT id, name, category, description, image_url, price_mxn, track_inventory, stock_qty
             FROM products
             WHERE shop_id = ? AND is_active = 1
             ORDER BY created_at DESC
             LIMIT ?`,
            [shop.id, planInfo.capabilities.maxProducts]
          )
        : Promise.resolve({ rows: [] }),
      planInfo.capabilities.allowPromotions
        ? query<{
            id: string;
            title: string;
            description: string | null;
            service_id: string;
            service_name: string;
            service_duration: number;
            included_product_id: string | null;
            included_product_name: string | null;
            included_product_track: number | null;
            included_product_stock: number | null;
            regular_price_mxn: number;
            promo_price_mxn: number;
            valid_days: string | null;
            valid_until: string | null;
          }>(
            c.env.DB,
            `SELECT pr.*, sv.name AS service_name, sv.duration_min AS service_duration,
                    p.name AS included_product_name, p.track_inventory AS included_product_track,
                    p.stock_qty AS included_product_stock
             FROM promotions pr
             JOIN services sv ON sv.id = pr.service_id AND sv.is_active = 1
             LEFT JOIN products p ON p.id = pr.included_product_id
             WHERE pr.shop_id = ? AND pr.is_active = 1
               AND (pr.valid_until IS NULL OR pr.valid_until >= ?)
             ORDER BY pr.created_at DESC`,
            [shop.id, nowGdl.date]
          )
        : Promise.resolve({ rows: [] })
    ]);

    const adBanner: {
      id: string;
      sponsorName: string;
      headline: string;
      subtext: string | null;
      ctaLabel: string;
      imageUrl: string | null;
      clickUrl: string;
    } | null = null;

    const cappedStaff = staffRes.rows.slice(0, planInfo.capabilities.maxStaff);
    const galleryUrls =
      planInfo.effectiveTier === 'FREE' ? [] : parseGalleryUrls(shop.gallery_urls);

    return c.json({
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        category: shop.category,
        planTier: planInfo.effectiveTier,
        isVerified: planInfo.isExpiredDowngrade ? false : Boolean(shop.is_verified),
        isClaimed: Number(shop.is_claimed ?? 1) !== 0,
        municipality: shop.municipality,
        neighborhood: shop.neighborhood,
        addressLine: shop.address_line,
        mapsUrl: shop.maps_url,
        phoneWhatsapp: shop.phone_whatsapp,
        description: shop.description,
        isClosedRestOfToday: shop.closed_today_override === nowGdl.date,
        closedTodayOverride: shop.closed_today_override,
        galleryUrls,
        logoUrl: sanitizeLogoUrl(shop.logo_url),
        instagramUrl: sanitizeSocialUrl(shop.instagram_url, 'instagram'),
        tiktokUrl: sanitizeSocialUrl(shop.tiktok_url, 'tiktok'),
        latitude:
          shop.latitude !== null && shop.latitude !== undefined ? Number(shop.latitude) : null,
        longitude:
          shop.longitude !== null && shop.longitude !== undefined ? Number(shop.longitude) : null
      },
      services: servicesRes.rows.map((sv) => ({
        id: sv.id,
        name: sv.name,
        description: sv.description,
        durationMin: sv.duration_min,
        priceMxn: Number(sv.price_mxn)
      })),
      products: productsRes.rows.map((p) => {
        const tracks = planInfo.effectiveTier === 'PRO' && Boolean(p.track_inventory);
        const stockQty = Number(p.stock_qty || 0);
        return {
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
          imageUrl: p.image_url,
          priceMxn: Number(p.price_mxn),
          trackInventory: tracks,
          stockQty: tracks ? stockQty : null,
          outOfStock: tracks && stockQty <= 0
        };
      }),
      promotions: promotionsRes.rows.map((pr) => ({
        id: pr.id,
        title: pr.title,
        description: pr.description,
        serviceId: pr.service_id,
        serviceName: pr.service_name,
        serviceDuration: pr.service_duration,
        includedProductId: pr.included_product_id,
        includedProductName: pr.included_product_name,
        includedProductOutOfStock:
          Boolean(pr.included_product_track) && Number(pr.included_product_stock || 0) <= 0,
        regularPriceMxn: Number(pr.regular_price_mxn),
        promoPriceMxn: Number(pr.promo_price_mxn),
        validDays: pr.valid_days ? (JSON.parse(pr.valid_days) as number[]) : null,
        validUntil: pr.valid_until
      })),
      adBanner,
      staff: cappedStaff.map((st) => ({
        id: st.id,
        displayName: st.display_name
      })),
      schedules: schedulesRes.rows.map((sc) => ({
        ...sc,
        is_closed: Boolean(sc.is_closed)
      })),
      todayGdl: nowGdl.date
    });
  });

  app.get('/api/public/shops/:slug/slots', async (c) => {
    const slug = c.req.param('slug');
    const q = c.req.query();
    const nowGdl = getGdlNow();
    const targetDate = q.date?.trim() || nowGdl.date;

    const shopRes = await query<{
      id: string;
      plan_tier: string;
      plan_expires_at: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, plan_tier, plan_expires_at, slot_interval_min, closed_today_override FROM shops WHERE slug = ?`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    await expireStalePendingAppointments(c.env.DB, shop.id);

    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    let durationMin = 30;
    if (q.serviceId) {
      const svcRes = await query<{ duration_min: number }>(
        c.env.DB,
        `SELECT duration_min FROM services WHERE id = ? AND shop_id = ?`,
        [q.serviceId, shop.id]
      );
      if (svcRes.rows[0]) durationMin = svcRes.rows[0].duration_min;
    } else {
      const firstSvcRes = await query<{ duration_min: number }>(
        c.env.DB,
        `SELECT duration_min FROM services
         WHERE shop_id = ? AND is_active = 1
         ORDER BY sort_order ASC, price_mxn ASC, id ASC
         LIMIT 1`,
        [shop.id]
      );
      if (firstSvcRes.rows[0]) durationMin = firstSvcRes.rows[0].duration_min;
    }

    const stRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM shop_staff
       WHERE shop_id = ? AND is_active = 1
       ORDER BY is_owner_chair DESC, created_at ASC, id ASC`,
      [shop.id]
    );
    const allowedStaffIds = stRes.rows
      .slice(0, planInfo.capabilities.maxStaff)
      .map((r) => r.id);
    const requestedStaffId = q.staffId?.trim();
    const explicitStaffId =
      requestedStaffId && allowedStaffIds.includes(requestedStaffId)
        ? requestedStaffId
        : undefined;

    const dow = getDayOfWeekFromDateStr(targetDate);
    const schedRes = await query<RawScheduleRow>(
      c.env.DB,
      `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
       FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
      [shop.id, dow]
    );

    const apptsRes = explicitStaffId
      ? await query<BusyApptRow>(
          c.env.DB,
          `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
           FROM appointments
           WHERE shop_id = ? AND staff_id = ?
             AND (appointment_date = ? OR proposed_date = ?)
             AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`,
          [shop.id, explicitStaffId, targetDate, targetDate]
        )
      : await query<BusyApptRow>(
          c.env.DB,
          `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
           FROM appointments
           WHERE shop_id = ?
             AND (appointment_date = ? OR proposed_date = ?)
             AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`,
          [shop.id, targetDate, targetDate]
        );

    const result = calculateAvailableSlots({
      targetDate,
      durationMin,
      intervalMin: shop.slot_interval_min,
      closedTodayOverride: shop.closed_today_override,
      schedule: normalizeScheduleRow(schedRes.rows[0]),
      appointments: apptsRes.rows,
      staffId: explicitStaffId,
      staffIds: explicitStaffId ? undefined : allowedStaffIds,
      nowGdl
    });

    return c.json({
      date: targetDate,
      staffId: explicitStaffId ?? allowedStaffIds[0],
      durationMin,
      slots: result.slots,
      closedReason: result.closedReason
    });
  });

  app.post('/api/public/appointments', async (c) => {
    const authRes = await requireClientAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const userRes = await query<{ id: string; full_name: string; phone: string | null }>(
      c.env.DB,
      `SELECT id, full_name, phone FROM users WHERE id = ? LIMIT 1`,
      [auth.userId]
    );
    const clientUser = userRes.rows[0];
    if (!clientUser) {
      return c.json({ error: 'Tu sesión de cliente no es válida.' }, 401);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      slug?: string;
      serviceId?: string;
      staffId?: string;
      promotionId?: string;
      products?: Array<{ productId: string; qty?: number }>;
      date?: string;
      startTime?: string;
      clientName?: string;
      clientPhone?: string;
      clientNotes?: string;
    };

    const slug = body.slug?.trim();
    const serviceId = body.serviceId?.trim();
    const date = body.date?.trim();
    const startTime = body.startTime?.trim();
    const clientName = clientUser.full_name || body.clientName?.trim() || 'Cliente';
    const clientPhone = normalizePhone(clientUser.phone || body.clientPhone || '');
    const clientNotes = body.clientNotes?.trim().slice(0, 240) || null;

    if (!slug || !serviceId || !date || !startTime || !clientName || clientPhone.length !== 10) {
      return c.json(
        {
          error:
            'Completa servicio, fecha, horario y verifica que tu cuenta tenga celular de 10 dígitos.'
        },
        400
      );
    }

    const shopRes = await query<{
      id: string;
      name: string;
      plan_tier: string;
      plan_expires_at: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
      telegram_chat_id: string | null;
      is_claimed: number;
    }>(
      c.env.DB,
      `SELECT id, name, plan_tier, plan_expires_at, slot_interval_min, closed_today_override, telegram_chat_id, is_claimed
       FROM shops WHERE slug = ?`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) return c.json({ error: 'Negocio no encontrado.' }, 404);
    if (Number(shop.is_claimed ?? 1) === 0) {
      return c.json(
        { error: 'Este negocio aún está en proceso de activación en Kortea' },
        403
      );
    }

    // Check blocked_phones anti-spam list
    const blockedRes = await query<{ phone: string }>(
      c.env.DB,
      `SELECT phone FROM blocked_phones WHERE shop_id = ? AND phone = ? LIMIT 1`,
      [shop.id, clientPhone]
    );
    if (blockedRes.rows[0]) {
      return c.json(
        { error: 'Por el momento este negocio no acepta solicitudes desde tu número.' },
        403
      );
    }

    const planInfo = resolveEffectivePlan(shop, getGdlNow().date);

    const svcRes = await query<{ id: string; name: string; duration_min: number; price_mxn: number }>(
      c.env.DB,
      `SELECT id, name, duration_min, price_mxn FROM services WHERE id = ? AND shop_id = ? AND is_active = 1`,
      [serviceId, shop.id]
    );
    const service = svcRes.rows[0];
    if (!service) return c.json({ error: 'Servicio no disponible.' }, 404);

    const requestedStaffId = body.staffId?.trim();
    const staffListRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM shop_staff WHERE shop_id = ? AND is_active = 1 ORDER BY is_owner_chair DESC, created_at ASC`,
      [shop.id]
    );
    const allowedStaffIds = staffListRes.rows
      .slice(0, planInfo.capabilities.maxStaff)
      .map((s) => s.id);
    const hasExplicitStaff = Boolean(requestedStaffId && allowedStaffIds.includes(requestedStaffId));
    let staffId = hasExplicitStaff ? requestedStaffId! : allowedStaffIds[0];
    if (!staffId) return c.json({ error: 'Sin personal disponible.' }, 400);

    // Anti-spam: max 3 active PENDING appointments per phone
    const pendingRes = await query<{ count: number }>(
      c.env.DB,
      `SELECT COUNT(*) AS count FROM appointments WHERE client_phone = ? AND status = 'PENDING'`,
      [clientPhone]
    );
    if (Number(pendingRes.rows[0]?.count || 0) >= 3) {
      return c.json(
        {
          error:
            'Ya tienes 3 solicitudes pendientes por confirmar. Espera respuesta antes de enviar otra.'
        },
        429
      );
    }

    // Build optional reserved products map before evaluating promotions (BASIC / PRO)
    const productQtyMap = new Map<string, number>();
    for (const item of body.products || []) {
      const pid = item.productId?.trim();
      if (!pid) continue;
      const qty = Math.max(1, Math.min(10, Math.round(Number(item.qty) || 1)));
      productQtyMap.set(pid, (productQtyMap.get(pid) || 0) + qty);
    }

    // Validate optional promotion or auto-match eligible combo (PRO only)
    let promotionId: string | null = null;
    let promotionTitle: string | null = null;
    let promoIncludedProductId: string | null = null;
    let basePriceMxn = Number(service.price_mxn);
    const dow = getDayOfWeekFromDateStr(date);

    if (body.promotionId?.trim()) {
      if (!planInfo.capabilities.allowPromotions) {
        return c.json({ error: 'Las promociones combo están disponibles en Plan Pro.' }, 403);
      }
      const promoRes = await query<{
        id: string;
        title: string;
        service_id: string;
        included_product_id: string | null;
        promo_price_mxn: number;
        valid_days: string | null;
        valid_until: string | null;
      }>(
        c.env.DB,
        `SELECT id, title, service_id, included_product_id, promo_price_mxn, valid_days, valid_until
         FROM promotions WHERE id = ? AND shop_id = ? AND is_active = 1 LIMIT 1`,
        [body.promotionId.trim(), shop.id]
      );
      const promo = promoRes.rows[0];
      if (!promo || promo.service_id !== service.id) {
        return c.json({ error: 'Promoción no válida o no corresponde a este servicio.' }, 400);
      }
      if (promo.valid_until && date > promo.valid_until) {
        return c.json({ error: 'La vigencia de esa promoción ya venció para esa fecha.' }, 400);
      }
      if (promo.valid_days) {
        const allowedDays = JSON.parse(promo.valid_days) as number[];
        if (Array.isArray(allowedDays) && allowedDays.length > 0 && !allowedDays.includes(dow)) {
          return c.json({ error: 'Esta promoción no aplica en el día seleccionado.' }, 400);
        }
      }
      if (promo.included_product_id) {
        const incProdRes = await query<{ name: string; track_inventory: number; stock_qty: number }>(
          c.env.DB,
          `SELECT name, track_inventory, stock_qty FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
          [promo.included_product_id, shop.id]
        );
        const inc = incProdRes.rows[0];
        if (inc && Boolean(inc.track_inventory) && Number(inc.stock_qty) < 1) {
          return c.json(
            { error: `El producto del combo (${inc.name}) se encuentra agotado.` },
            409
          );
        }
      }
      promotionId = promo.id;
      promotionTitle = promo.title;
      promoIncludedProductId = promo.included_product_id || null;
      basePriceMxn = Number(promo.promo_price_mxn);
    } else if (planInfo.capabilities.allowPromotions && productQtyMap.size > 0) {
      const autoPromoRes = await query<{
        id: string;
        title: string;
        included_product_id: string;
        promo_price_mxn: number;
        valid_days: string | null;
        included_product_price: number;
        included_product_track: number;
        included_product_stock: number;
      }>(
        c.env.DB,
        `SELECT pr.id, pr.title, pr.included_product_id, pr.promo_price_mxn, pr.valid_days,
                p.price_mxn AS included_product_price, p.track_inventory AS included_product_track,
                p.stock_qty AS included_product_stock
         FROM promotions pr
         JOIN products p ON p.id = pr.included_product_id AND p.shop_id = pr.shop_id AND p.is_active = 1
         WHERE pr.shop_id = ? AND pr.service_id = ? AND pr.is_active = 1
           AND pr.included_product_id IS NOT NULL
           AND (pr.valid_until IS NULL OR pr.valid_until >= ?)`,
        [shop.id, service.id, date]
      );

      let bestPromo: (typeof autoPromoRes.rows)[number] | null = null;
      let bestSavings = 0;
      for (const pr of autoPromoRes.rows) {
        if (!productQtyMap.has(pr.included_product_id)) continue;
        if (pr.valid_days) {
          const allowedDays = JSON.parse(pr.valid_days) as number[];
          if (Array.isArray(allowedDays) && allowedDays.length > 0 && !allowedDays.includes(dow)) {
            continue;
          }
        }
        const neededQty = productQtyMap.get(pr.included_product_id) || 0;
        if (
          Boolean(pr.included_product_track) &&
          Number(pr.included_product_stock) < neededQty
        ) {
          continue;
        }
        const regularCombined = Number(service.price_mxn) + Number(pr.included_product_price);
        const savings = regularCombined - Number(pr.promo_price_mxn);
        if (savings > bestSavings) {
          bestSavings = savings;
          bestPromo = pr;
        }
      }

      if (bestPromo) {
        promotionId = bestPromo.id;
        promotionTitle = bestPromo.title;
        promoIncludedProductId = bestPromo.included_product_id;
        basePriceMxn = Number(bestPromo.promo_price_mxn);
        const remainingQty = (productQtyMap.get(bestPromo.included_product_id) || 1) - 1;
        if (remainingQty <= 0) productQtyMap.delete(bestPromo.included_product_id);
        else productQtyMap.set(bestPromo.included_product_id, remainingQty);
      }
    }

    const reservedProducts: Array<{ id: string; name: string; qty: number; priceMxn: number }> = [];
    if (productQtyMap.size > 0) {
      if (planInfo.capabilities.maxProducts <= 0) {
        return c.json({ error: 'Este negocio no tiene tienda de productos activa.' }, 403);
      }
      for (const [productId, qty] of productQtyMap.entries()) {
        const prodRes = await query<{
          id: string;
          name: string;
          price_mxn: number;
          track_inventory: number;
          stock_qty: number;
        }>(
          c.env.DB,
          `SELECT id, name, price_mxn, track_inventory, stock_qty
           FROM products WHERE id = ? AND shop_id = ? AND is_active = 1 LIMIT 1`,
          [productId, shop.id]
        );
        const prod = prodRes.rows[0];
        if (!prod) {
          return c.json({ error: 'Uno de los productos elegidos ya no está disponible.' }, 404);
        }
        const requiredStock = qty + (productId === promoIncludedProductId ? 1 : 0);
        if (
          planInfo.effectiveTier === 'PRO' &&
          Boolean(prod.track_inventory) &&
          Number(prod.stock_qty) < requiredStock
        ) {
          return c.json(
            {
              error: `Solo quedan ${prod.stock_qty} piezas disponibles de "${prod.name}".`
            },
            409
          );
        }
        reservedProducts.push({
          id: prod.id,
          name: prod.name,
          qty,
          priceMxn: Number(prod.price_mxn)
        });
      }
    }

    const productsTotal = reservedProducts.reduce((sum, p) => sum + p.priceMxn * p.qty, 0);
    const quotedTotalMxn = Number((basePriceMxn + productsTotal).toFixed(2));

    // Re-verify slot availability to prevent double-booking
    const [schedRes, apptsRes] = await Promise.all([
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
        [shop.id, dow]
      ),
      hasExplicitStaff
        ? query<BusyApptRow>(
            c.env.DB,
            `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
             FROM appointments
             WHERE shop_id = ? AND staff_id = ?
               AND (appointment_date = ? OR proposed_date = ?)
               AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`,
            [shop.id, staffId, date, date]
          )
        : query<BusyApptRow>(
            c.env.DB,
            `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
             FROM appointments
             WHERE shop_id = ?
               AND (appointment_date = ? OR proposed_date = ?)
               AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`,
            [shop.id, date, date]
          )
    ]);

    const schedule = normalizeScheduleRow(schedRes.rows[0]);
    let chosenSlot: { startTime: string; endTime: string; label: string } | undefined;

    if (hasExplicitStaff) {
      const check = calculateAvailableSlots({
        targetDate: date,
        durationMin: service.duration_min,
        intervalMin: shop.slot_interval_min,
        closedTodayOverride: shop.closed_today_override,
        schedule,
        appointments: apptsRes.rows,
        staffId
      });
      chosenSlot = check.slots.find((s) => s.startTime === startTime);
    } else {
      for (const candId of allowedStaffIds) {
        const check = calculateAvailableSlots({
          targetDate: date,
          durationMin: service.duration_min,
          intervalMin: shop.slot_interval_min,
          closedTodayOverride: shop.closed_today_override,
          schedule,
          appointments: apptsRes.rows,
          staffId: candId
        });
        const match = check.slots.find((s) => s.startTime === startTime);
        if (match) {
          staffId = candId;
          chosenSlot = match;
          break;
        }
      }
    }

    if (!chosenSlot) {
      return c.json(
        {
          error: 'Ese horario acaba de ocuparse o el local cerró hoy. Elige otro bloque disponible.'
        },
        409
      );
    }

    const apptId = crypto.randomUUID();
    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO appointments (
                id, shop_id, staff_id, service_id, promotion_id, client_user_id,
                client_name, client_phone, client_notes, appointment_date,
                start_time, end_time, quoted_total_mxn, status, client_ack_status
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING')`,
        params: [
          apptId,
          shop.id,
          staffId,
          service.id,
          promotionId,
          clientUser.id,
          clientName,
          clientPhone,
          clientNotes,
          date,
          chosenSlot.startTime,
          chosenSlot.endTime,
          quotedTotalMxn
        ]
      }
    ];

    for (const rp of reservedProducts) {
      statements.push({
        sql: `INSERT INTO appointment_products (appointment_id, product_id, product_name, qty, unit_price_mxn)
              VALUES (?, ?, ?, ?, ?)`,
        params: [apptId, rp.id, rp.name, rp.qty, rp.priceMxn]
      });
    }

    await batch(c.env.DB, statements);

    if (shop.telegram_chat_id && c.env.TELEGRAM_BOT_TOKEN?.trim()) {
      const extraParts: string[] = [];
      if (promotionTitle) extraParts.push(promotionTitle);
      if (reservedProducts.length > 0) {
        extraParts.push(
          reservedProducts.map((p) => (p.qty > 1 ? `${p.name} x${p.qty}` : p.name)).join(', ')
        );
      }

      const tgPromise = notifyShopNewAppointmentTelegram(c.env, {
        chatId: shop.telegram_chat_id,
        shopName: shop.name,
        appointmentId: apptId,
        clientName,
        clientPhone,
        clientNotes,
        serviceName: service.name,
        quotedTotalMxn,
        date,
        startTime: chosenSlot.startTime,
        endTime: chosenSlot.endTime,
        extrasText: extraParts.length > 0 ? extraParts.join(' • ') : null
      });
      try {
        c.executionCtx.waitUntil(tgPromise);
      } catch {
        void tgPromise;
      }
    }

    const shopPushPromise = notifyShopPush(c.env, shop.id, {
      title: `📅 Nueva cita en ${shop.name}`,
      body: `${clientName} • ${service.name} • ${date} ${chosenSlot.startTime} (\$${quotedTotalMxn} MXN)`,
      url: '/panel',
      tag: `new-appt-${apptId}`
    });
    try {
      c.executionCtx.waitUntil(shopPushPromise);
    } catch {
      void shopPushPromise;
    }

    return c.json(
      {
        id: apptId,
        status: 'PENDING',
        date,
        startTime: chosenSlot.startTime,
        endTime: chosenSlot.endTime,
        quotedTotalMxn
      },
      201
    );
  });

  app.get('/api/public/appointments/:id', async (c) => {
    const id = c.req.param('id');
    await expireStalePendingAppointments(c.env.DB);
    const [res, prodRes] = await Promise.all([
      query<{
        id: string;
        status: string;
        client_name: string;
        client_phone: string;
        client_notes: string | null;
        appointment_date: string;
        start_time: string;
        end_time: string;
        quoted_total_mxn: number;
        rejection_reason: string | null;
        proposed_date: string | null;
        proposed_start_time: string | null;
        proposed_end_time: string | null;
        created_at: string;
        responded_at: string | null;
        promo_title: string | null;
        shop_name: string;
        shop_slug: string;
        shop_address: string;
        shop_maps_url: string | null;
        shop_phone: string;
        service_name: string;
        service_duration: number;
        staff_name: string;
      }>(
        c.env.DB,
        `SELECT
           a.id, a.status, a.client_name, a.client_phone, a.client_notes,
           a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
           a.rejection_reason, a.proposed_date, a.proposed_start_time, a.proposed_end_time,
           a.created_at, a.responded_at,
           pr.title AS promo_title,
           s.name AS shop_name, s.slug AS shop_slug, s.address_line AS shop_address,
           s.maps_url AS shop_maps_url, s.phone_whatsapp AS shop_phone,
           sv.name AS service_name, sv.duration_min AS service_duration,
           st.display_name AS staff_name
         FROM appointments a
         JOIN shops s ON s.id = a.shop_id
         JOIN services sv ON sv.id = a.service_id
         JOIN shop_staff st ON st.id = a.staff_id
         LEFT JOIN promotions pr ON pr.id = a.promotion_id
         WHERE a.id = ?
         LIMIT 1`,
        [id]
      ),
      query<{
        product_id: string;
        product_name: string;
        qty: number;
        unit_price_mxn: number;
      }>(
        c.env.DB,
        `SELECT product_id, product_name, qty, unit_price_mxn
         FROM appointment_products WHERE appointment_id = ?`,
        [id]
      )
    ]);

    const row = res.rows[0];
    if (!row) {
      return c.json({ error: 'Cita no encontrada.' }, 404);
    }

    return c.json({
      appointment: {
        id: row.id,
        status: row.status,
        clientName: row.client_name,
        clientPhone: row.client_phone,
        clientNotes: row.client_notes,
        date: row.appointment_date,
        startTime: row.start_time,
        endTime: row.end_time,
        quotedTotalMxn: Number(row.quoted_total_mxn),
        rejectionReason: row.rejection_reason,
        proposedDate: row.proposed_date,
        proposedStartTime: row.proposed_start_time,
        proposedEndTime: row.proposed_end_time,
        createdAt: row.created_at,
        respondedAt: row.responded_at,
        promotionTitle: row.promo_title,
        reservedProducts: prodRes.rows.map((p) => ({
          productId: p.product_id,
          productName: p.product_name,
          qty: Number(p.qty),
          unitPriceMxn: Number(p.unit_price_mxn)
        })),
        shop: {
          name: row.shop_name,
          slug: row.shop_slug,
          addressLine: row.shop_address,
          mapsUrl: row.shop_maps_url,
          phoneWhatsapp: row.shop_phone
        },
        service: {
          name: row.service_name,
          durationMin: row.service_duration
        },
        staffName: row.staff_name
      }
    });
  });

  app.post('/api/public/appointments/:id/respond-counter', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { accept?: boolean };

    const res = await query<{
      id: string;
      status: string;
      proposed_date: string | null;
      proposed_start_time: string | null;
      proposed_end_time: string | null;
    }>(
      c.env.DB,
      `SELECT id, status, proposed_date, proposed_start_time, proposed_end_time FROM appointments WHERE id = ?`,
      [id]
    );

    const appt = res.rows[0];
    if (!appt) return c.json({ error: 'Cita no encontrada.' }, 404);
    if (appt.status !== 'COUNTER_PROPOSED') {
      return c.json({ error: 'Esta cita no tiene un cambio de horario pendiente.' }, 400);
    }

    const respondedAt = nowIso();
    if (body.accept) {
      await query(
        c.env.DB,
        `UPDATE appointments
         SET appointment_date = ?, start_time = ?, end_time = ?,
             status = 'CONFIRMED', client_ack_status = 'CONFIRMED',
             proposed_date = NULL, proposed_start_time = NULL, proposed_end_time = NULL,
             responded_at = ?
         WHERE id = ?`,
        [
          appt.proposed_date,
          appt.proposed_start_time,
          appt.proposed_end_time,
          respondedAt,
          id
        ]
      );
      return c.json({ status: 'CONFIRMED' });
    }

    await query(
      c.env.DB,
      `UPDATE appointments SET status = 'CANCELLED', client_ack_status = 'CANCELLED', responded_at = ? WHERE id = ?`,
      [respondedAt, id]
    );
    return c.json({ status: 'CANCELLED' });
  });

  app.post('/api/public/appointments/:id/cancel', async (c) => {
    const id = c.req.param('id');
    const res = await query<{ status: string }>(
      c.env.DB,
      `SELECT status FROM appointments WHERE id = ?`,
      [id]
    );
    const appt = res.rows[0];
    if (!appt) return c.json({ error: 'Cita no encontrada.' }, 404);
    if (!['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(appt.status)) {
      return c.json({ error: 'Esta cita ya fue cerrada anteriormente.' }, 400);
    }

    await query(
      c.env.DB,
      `UPDATE appointments SET status = 'CANCELLED', client_ack_status = 'CANCELLED', responded_at = ? WHERE id = ?`,
      [nowIso(), id]
    );
    return c.json({ status: 'CANCELLED' });
  });
}
