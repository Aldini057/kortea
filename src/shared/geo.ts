export interface GeoCoords {
  lat: number;
  lng: number;
}

function normalizeCoords(latRaw: string, lngRaw: string): GeoCoords | null {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6))
  };
}

const ALWAYS_ALLOWED_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'maps.google.com',
  'maps.google.com.mx'
]);

const MAPS_PATH_REQUIRED_HOSTS = new Set([
  'goo.gl',
  'google.com',
  'www.google.com',
  'm.google.com',
  'google.com.mx',
  'www.google.com.mx',
  'm.google.com.mx'
]);

export function extractFirstUrl(raw?: string | null): string | null {
  const input = (raw || '').trim();
  if (!input) return null;
  const match = input.match(/https?:\/\/\S+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[),.;"'<>]+$/g, '');
  return cleaned || null;
}

export function isAllowedGoogleMapsUrl(raw?: string | null): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password || parsed.port) return false;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (ALWAYS_ALLOWED_MAPS_HOSTS.has(host)) return true;
  if (MAPS_PATH_REQUIRED_HOSTS.has(host) && parsed.pathname.startsWith('/maps')) return true;
  return false;
}

function extractPinCoordsFromString(input: string): GeoCoords | null {
  // Exact Google Maps place pin (!3dLAT!4dLNG)
  const pinMatch = input.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (pinMatch) {
    return normalizeCoords(pinMatch[1], pinMatch[2]);
  }
  return null;
}

function extractCoordsFromString(input: string): GeoCoords | null {
  // 1. Exact Google Maps place pin (!3dLAT!4dLNG)
  const pinCoords = extractPinCoordsFromString(input);
  if (pinCoords) return pinCoords;

  // 2. Google Maps viewport coordinates (/@LAT,LNG)
  const atMatch = input.match(/@(-?\d{1,2}\.\d+),(?:\s|\+)*(-?\d{1,3}\.\d+)/);
  if (atMatch) {
    const coords = normalizeCoords(atMatch[1], atMatch[2]);
    if (coords) return coords;
  }

  // 3. Query string coords (?q=LAT,LNG, ?query=LAT%2CLNG, ?ll=LAT,LNG, ?center=..., ?destination=...)
  const qMatch = input.match(
    /[?&](?:q|query|ll|center|destination|sll)=(-?\d{1,2}\.\d+)(?:,|%2C)(?:\s|\+)*(-?\d{1,3}\.\d+)/i
  );
  if (qMatch) {
    const coords = normalizeCoords(qMatch[1], qMatch[2]);
    if (coords) return coords;
  }

  // 4. Raw "LAT, LNG" or /place/LAT,LNG path segment
  const rawMatch = input.match(/(?:^|\/|\s)(-?\d{1,2}\.\d{3,}),(?:\s|\+)*(-?\d{1,3}\.\d{3,})(?:$|\/|\?|\s)/);
  if (rawMatch) {
    const coords = normalizeCoords(rawMatch[1], rawMatch[2]);
    if (coords) return coords;
  }

  return null;
}

export function extractPinCoordsFromMapsUrl(raw?: string | null): GeoCoords | null {
  const input = (raw || '').trim();
  if (!input) return null;

  const direct = extractPinCoordsFromString(input);
  if (direct) return direct;

  try {
    const decoded = decodeURIComponent(input);
    if (decoded !== input) {
      return extractPinCoordsFromString(decoded);
    }
  } catch {
    const normalized = input.replace(/%21/gi, '!');
    if (normalized !== input) {
      return extractPinCoordsFromString(normalized);
    }
  }

  return null;
}

export function extractCoordsFromMapsUrl(raw?: string | null): GeoCoords | null {
  const input = (raw || '').trim();
  if (!input) return null;

  const direct = extractCoordsFromString(input);
  if (direct) return direct;

  try {
    const decoded = decodeURIComponent(input);
    if (decoded !== input) {
      return extractCoordsFromString(decoded);
    }
  } catch {
    // Fallback for malformed percent sequences
    const normalized = input
      .replace(/%21/gi, '!')
      .replace(/%40/gi, '@')
      .replace(/%2C/gi, ',');
    if (normalized !== input) {
      return extractCoordsFromString(normalized);
    }
  }

  return null;
}

export function extractPlaceQueryFromMapsUrl(raw?: string | null): string | null {
  const input = (raw || '').trim();
  if (!input) return null;

  const placeMatch = input.match(/\/place\/([^/?#]+)/i);
  const queryMatch = input.match(/[?&](?:q|query)=([^&#]+)/i);
  const rawSegment = placeMatch ? placeMatch[1] : queryMatch ? queryMatch[1] : null;
  if (!rawSegment) return null;

  let text = rawSegment.replace(/\+/g, ' ');
  try {
    text = decodeURIComponent(text);
  } catch {
    // keep raw with + replaced
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(text)) return null;
  if (/^-?\d+(?:\.\d+)?°/.test(text)) return null;
  if (/^(?:place_id|cid|ftid):/i.test(text)) return null;
  return text.slice(0, 200);
}

export function extractPlaceNameFromMapsUrl(raw?: string | null): string | null {
  const input = (raw || '').trim();
  if (!input) return null;
  const match = input.match(/\/place\/([^/?#]+)/i);
  if (!match) return null;
  let name = match[1].replace(/\+/g, ' ');
  try {
    name = decodeURIComponent(name);
  } catch {
    // keep raw with + replaced
  }
  name = name.trim();
  if (!name) return null;
  if (/^-?\d+(?:\.\d+)?[°,\s]/.test(name)) return null;
  if (/\b\d{5}\b/.test(name)) return null;
  return name.slice(0, 100);
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1)} km`;
}
