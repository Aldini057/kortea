import type { Hono } from 'hono';
import { notifyClientAppointmentDecisionPush } from '../webpush.js';
import QRCode from 'qrcode/lib/browser.js';
import { batch, nowIso, query, type Env } from '../db.js';
import { requireOwnerAuth } from '../auth.js';
import { resolveEffectivePlan, type CashPeriod } from '../plans.js';
import {
  calculateAvailableSlots,
  getDayOfWeekFromDateStr,
  getGdlNow,
  minutesToTime,
  normalizeScheduleRow,
  parseTimeToMinutes,
  type BusyApptRow,
  type RawScheduleRow
} from '../slots.js';
import { extractCoordsFromMapsUrl } from '../../shared/geo.js';
import {
  applyAppointmentDecisionOp,
  completeAppointmentOp,
  expireStalePendingAppointments,
  getCashSummaryOp,
  getTodayActiveAppointmentsSummaryOp,
  HttpError,
  recordCartSaleOp,
  recordExpenseOp,
  recordWalkInOp,
  setShopClosedTodayOp,
  type CartSaleItemInput,
  type ExtraProductSaleInput
} from '../services/shopOps.js';
import { normalizeSocialUrl, sanitizeSocialUrl } from '../lib/social.js';

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function normalizePhone10(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

const DATE_YYYY_MM_DD_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HH_MM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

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

export function registerPanelRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get('/api/panel/overview', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const targetDate = c.req.query('date')?.trim() || getGdlNow().date;
    const nowGdl = getGdlNow();
    await expireStalePendingAppointments(c.env.DB, auth.shopId ?? undefined);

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
      latitude: number | null;
      longitude: number | null;
      daily_goal_mxn: number | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
      telegram_chat_id: string | null;
      loyalty_target_visits: number;
      loyalty_enabled: number;
      loyalty_reward_text: string | null;
      gallery_urls: string | null;
      logo_url: string | null;
      instagram_url: string | null;
      tiktok_url: string | null;
      onboarding_completed: number;
    }>(c.env.DB, `SELECT * FROM shops WHERE id = ? LIMIT 1`, [auth.shopId]);

    const shop = shopRes.rows[0];
    if (!shop) return c.json({ error: 'Negocio no encontrado.' }, 404);

    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    const [qrRes, pendingRes, dayRes, blockedRes, prodRes] = await Promise.all([
      query<{ code: string; scans_count: number }>(
        c.env.DB,
        `SELECT code, scans_count FROM qr_codes WHERE shop_id = ? LIMIT 1`,
        [shop.id]
      ),
      query<{
        id: string;
        staff_id: string;
        service_id: string;
        client_name: string;
        client_phone: string;
        client_notes: string | null;
        appointment_date: string;
        start_time: string;
        end_time: string;
        quoted_total_mxn: number;
        status: string;
        proposed_date: string | null;
        proposed_start_time: string | null;
        service_name: string;
        service_duration: number;
        staff_name: string;
        promo_title: string | null;
        created_at: string;
        is_registered_client: number;
        completed_visits_count: number;
      }>(
        c.env.DB,
        `SELECT
           a.id, a.staff_id, a.service_id, a.client_name, a.client_phone, a.client_notes,
           a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
           a.status, a.proposed_date, a.proposed_start_time, a.created_at,
           sv.name AS service_name, sv.duration_min AS service_duration,
           st.display_name AS staff_name,
           pr.title AS promo_title,
           (a.client_user_id IS NOT NULL) AS is_registered_client,
           (SELECT COUNT(*) FROM appointments prev
            WHERE prev.shop_id = a.shop_id AND prev.status = 'COMPLETED'
              AND ((a.client_user_id IS NOT NULL AND prev.client_user_id = a.client_user_id)
                   OR (a.client_phone != '' AND prev.client_phone = a.client_phone))) AS completed_visits_count
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         JOIN shop_staff st ON st.id = a.staff_id
         LEFT JOIN promotions pr ON pr.id = a.promotion_id
         WHERE a.shop_id = ? AND a.status IN ('PENDING', 'COUNTER_PROPOSED')
           AND a.appointment_date >= ?
         ORDER BY a.appointment_date ASC, a.start_time ASC`,
        [shop.id, nowGdl.date]
      ),
      query<{
        id: string;
        staff_id: string;
        service_id: string;
        client_name: string;
        client_phone: string;
        client_notes: string | null;
        appointment_date: string;
        start_time: string;
        end_time: string;
        quoted_total_mxn: number;
        status: string;
        rejection_reason: string | null;
        service_name: string;
        service_duration: number;
        staff_name: string;
        promo_title: string | null;
        is_registered_client: number;
        completed_visits_count: number;
      }>(
        c.env.DB,
        `SELECT
           a.id, a.staff_id, a.service_id, a.client_name, a.client_phone, a.client_notes,
           a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
           a.status, a.rejection_reason,
           sv.name AS service_name, sv.duration_min AS service_duration,
           st.display_name AS staff_name,
           pr.title AS promo_title,
           (a.client_user_id IS NOT NULL) AS is_registered_client,
           (SELECT COUNT(*) FROM appointments prev
            WHERE prev.shop_id = a.shop_id AND prev.status = 'COMPLETED'
              AND ((a.client_user_id IS NOT NULL AND prev.client_user_id = a.client_user_id)
                   OR (a.client_phone != '' AND prev.client_phone = a.client_phone))) AS completed_visits_count
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         JOIN shop_staff st ON st.id = a.staff_id
         LEFT JOIN promotions pr ON pr.id = a.promotion_id
         WHERE a.shop_id = ? AND a.appointment_date = ?
         ORDER BY a.start_time ASC`,
        [shop.id, targetDate]
      ),
      query<{ phone: string }>(
        c.env.DB,
        `SELECT phone FROM blocked_phones WHERE shop_id = ?`,
        [shop.id]
      ),
      query<{
        id: string;
        name: string;
        category: string;
        description: string | null;
        image_url: string | null;
        price_mxn: number;
        cost_mxn: number | null;
        track_inventory: number;
        stock_qty: number;
        low_stock_alert: number;
        is_active: number;
      }>(
        c.env.DB,
        `SELECT id, name, category, description, image_url, price_mxn, cost_mxn,
                track_inventory, stock_qty, low_stock_alert, is_active
         FROM products
         WHERE shop_id = ?
         ORDER BY is_active DESC, created_at DESC`,
        [shop.id]
      )
    ]);

    const blockedSet = new Set(blockedRes.rows.map((r) => r.phone));
    const apptIds = Array.from(
      new Set([...pendingRes.rows.map((r) => r.id), ...dayRes.rows.map((r) => r.id)])
    );
    const phones = Array.from(
      new Set([
        ...pendingRes.rows.map((r) => r.client_phone),
        ...dayRes.rows.map((r) => r.client_phone)
      ])
    ).filter(Boolean);

    const reservedByAppt = new Map<
      string,
      Array<{ productId: string; productName: string; qty: number; unitPriceMxn: number }>
    >();
    if (apptIds.length > 0) {
      const ph = apptIds.map(() => '?').join(',');
      const apRes = await query<{
        appointment_id: string;
        product_id: string;
        product_name: string;
        qty: number;
        unit_price_mxn: number;
      }>(
        c.env.DB,
        `SELECT appointment_id, product_id, product_name, qty, unit_price_mxn
         FROM appointment_products WHERE appointment_id IN (${ph})`,
        apptIds
      );
      for (const r of apRes.rows) {
        const list = reservedByAppt.get(r.appointment_id) || [];
        list.push({
          productId: r.product_id,
          productName: r.product_name,
          qty: Number(r.qty),
          unitPriceMxn: Number(r.unit_price_mxn)
        });
        reservedByAppt.set(r.appointment_id, list);
      }
    }

    const noShowByPhone = new Map<string, number>();
    if (phones.length > 0) {
      const ph = phones.map(() => '?').join(',');
      const nsRes = await query<{ client_phone: string; cnt: number }>(
        c.env.DB,
        `SELECT client_phone, COUNT(*) AS cnt
         FROM appointments
         WHERE status = 'NO_SHOW' AND client_phone IN (${ph})
         GROUP BY client_phone`,
        phones
      );
      for (const r of nsRes.rows) {
        noShowByPhone.set(r.client_phone, Number(r.cnt || 0));
      }
    }

    const adBanner = null;

    const qrRow = qrRes.rows[0] || null;
    const reqUrl = new URL(c.req.url);
    const protocol = c.req.header('x-forwarded-proto') || reqUrl.protocol.replace(':', '');
    const host = c.req.header('x-forwarded-host') || c.req.header('host') || reqUrl.host;
    const baseUrl = `${protocol}://${host}`;
    const publicUrl = `${baseUrl}/${shop.slug}`;
    const qrTargetUrl = qrRow ? `${baseUrl}/q/${qrRow.code}` : publicUrl;

    const qrSvg = await QRCode.toString(qrTargetUrl, {
      type: 'svg',
      width: 420,
      margin: 2,
      color: { dark: '#1c1917', light: '#ffffff' }
    });
    const qrDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`;
    const telegramBotUsername =
      c.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || null;

    const mapApptExtras = (phone: string) => {
      const globalNoShows = noShowByPhone.get(phone) || 0;
      return {
        noShowCount: planInfo.capabilities.allowNoShowDetector ? globalNoShows : 0,
        noShowHint: globalNoShows > 0,
        isPhoneBlocked: blockedSet.has(phone)
      };
    };

    return c.json({
      todayGdl: nowGdl.date,
      selectedDate: targetDate,
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        category: shop.category,
        planTier: planInfo.effectiveTier,
        storedPlanTier: planInfo.storedTier,
        planExpiresAt: planInfo.planExpiresAt,
        graceEndsAt: planInfo.graceEndsAt,
        inGracePeriod: planInfo.inGracePeriod,
        isExpiredDowngrade: planInfo.isExpiredDowngrade,
        isLaunchPromo: planInfo.isLaunchPromo,
        capabilities: planInfo.capabilities,
        isVerified: planInfo.isExpiredDowngrade ? false : Boolean(shop.is_verified),
        municipality: shop.municipality,
        neighborhood: shop.neighborhood,
        addressLine: shop.address_line,
        mapsUrl: shop.maps_url,
        phoneWhatsapp: shop.phone_whatsapp,
        description: shop.description,
        slotIntervalMin: shop.slot_interval_min,
        isClosedRestOfToday: shop.closed_today_override === nowGdl.date,
        telegramConnected: Boolean(shop.telegram_chat_id),
        telegramBotUsername,
        loyaltyTargetVisits: shop.loyalty_target_visits || 9,
        loyaltyEnabled: Boolean(shop.loyalty_enabled),
        loyaltyRewardText: shop.loyalty_reward_text || '10° corte gratis',
        latitude:
          shop.latitude !== null && shop.latitude !== undefined ? Number(shop.latitude) : null,
        longitude:
          shop.longitude !== null && shop.longitude !== undefined ? Number(shop.longitude) : null,
        dailyGoalMxn: Number(shop.daily_goal_mxn || 1500),
        galleryUrls: parseGalleryUrls(shop.gallery_urls),
        logoUrl: sanitizeLogoUrl(shop.logo_url),
        instagramUrl: sanitizeSocialUrl(shop.instagram_url, 'instagram'),
        tiktokUrl: sanitizeSocialUrl(shop.tiktok_url, 'tiktok'),
        onboardingCompleted: Number(shop.onboarding_completed ?? 1) !== 0,
        onboarding_completed: Number(shop.onboarding_completed ?? 1) === 0 ? 0 : 1
      },
      adBanner,
      qr: {
        code: qrRow?.code || null,
        scansCount: qrRow?.scans_count || 0,
        publicUrl,
        qrTargetUrl,
        qrDataUrl
      },
      pendingAppointments: pendingRes.rows.map((r) => ({
        id: r.id,
        clientName: r.client_name,
        clientPhone: r.client_phone,
        clientNotes: r.client_notes,
        date: r.appointment_date,
        startTime: r.start_time,
        endTime: r.end_time,
        quotedTotalMxn: Number(r.quoted_total_mxn),
        status: r.status,
        proposedDate: r.proposed_date,
        proposedStartTime: r.proposed_start_time,
        serviceName: r.service_name,
        serviceDuration: r.service_duration,
        staffName: r.staff_name,
        staffId: r.staff_id,
        serviceId: r.service_id,
        durationMin: Math.max(15, parseTimeToMinutes(r.end_time) - parseTimeToMinutes(r.start_time)),
        promoTitle: r.promo_title,
        reservedProducts: reservedByAppt.get(r.id) || [],
        createdAt: r.created_at,
        isRegisteredClient: Boolean(r.is_registered_client),
        completedVisitsCount: Number(r.completed_visits_count) || 0,
        ...mapApptExtras(r.client_phone)
      })),
      dayAppointments: dayRes.rows.map((r) => ({
        id: r.id,
        clientName: r.client_name,
        clientPhone: r.client_phone,
        clientNotes: r.client_notes,
        date: r.appointment_date,
        startTime: r.start_time,
        endTime: r.end_time,
        quotedTotalMxn: Number(r.quoted_total_mxn),
        status: r.status,
        rejectionReason: r.rejection_reason,
        serviceName: r.service_name,
        serviceDuration: r.service_duration,
        staffName: r.staff_name,
        staffId: r.staff_id,
        serviceId: r.service_id,
        durationMin: Math.max(15, parseTimeToMinutes(r.end_time) - parseTimeToMinutes(r.start_time)),
        promoTitle: r.promo_title,
        reservedProducts: reservedByAppt.get(r.id) || [],
        isRegisteredClient: Boolean(r.is_registered_client),
        completedVisitsCount: Number(r.completed_visits_count) || 0,
        ...mapApptExtras(r.client_phone)
      })),
      products: prodRes.rows.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        description: p.description,
        imageUrl: p.image_url,
        priceMxn: Number(p.price_mxn),
        costMxn: p.cost_mxn !== null && p.cost_mxn !== undefined ? Number(p.cost_mxn) : null,
        trackInventory: Boolean(p.track_inventory),
        stockQty: Number(p.stock_qty || 0),
        lowStockAlert: Number(p.low_stock_alert ?? 2),
        isActive: Boolean(p.is_active),
        lowStock:
          planInfo.capabilities.allowInventory &&
          Boolean(p.track_inventory) &&
          Number(p.stock_qty || 0) <= Number(p.low_stock_alert ?? 2)
      }))
    });
  });

  app.post('/api/panel/telegram/link-token', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const raw = crypto.getRandomValues(new Uint8Array(16));
    let token = '';
    for (let i = 0; i < raw.length; i++) {
      token += raw[i].toString(16).padStart(2, '0');
    }

    await query(c.env.DB, `UPDATE shops SET telegram_link_token = ? WHERE id = ?`, [
      token,
      auth.shopId
    ]);

    const botUsername = c.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || null;
    return c.json({
      token,
      botUsername,
      deepLink: botUsername ? `https://t.me/${botUsername}?start=${token}` : null
    });
  });

  app.post('/api/panel/telegram/disconnect', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    await query(
      c.env.DB,
      `UPDATE shops SET telegram_chat_id = NULL, telegram_link_token = NULL WHERE id = ?`,
      [auth.shopId]
    );
    return c.json({ ok: true, telegramConnected: false });
  });

  app.patch('/api/panel/appointments/:id/decision', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      action?: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'CANCEL' | 'NO_SHOW' | 'COMPLETE';
      reason?: string;
      closeRestOfToday?: boolean;
      proposedDate?: string;
      proposedStartTime?: string;
      finalAmountMxn?: number;
      paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
      extraNote?: string;
      extraProducts?: ExtraProductSaleInput[];
    };

    try {
      const result = await applyAppointmentDecisionOp({
        db: c.env.DB,
        shopId: auth.shopId!,
        appointmentId: id,
        action: body.action,
        reason: body.reason,
        closeRestOfToday: body.closeRestOfToday,
        proposedDate: body.proposedDate,
        proposedStartTime: body.proposedStartTime,
        finalAmountMxn: body.finalAmountMxn,
        paymentMethod: body.paymentMethod,
        extraNote: body.extraNote,
        extraProducts: body.extraProducts
      });

      if (
        result.status === 'CONFIRMED' ||
        result.status === 'COUNTER_PROPOSED' ||
        result.status === 'REJECTED'
      ) {
        const pushPromise = notifyClientAppointmentDecisionPush(c.env, {
          clientUserId: result.appointment.client_user_id,
          shopName: result.appointment.shop_name,
          appointmentId: result.appointment.id,
          status: result.status,
          serviceName: result.appointment.service_name,
          date: result.appointment.appointment_date,
          startTime: result.appointment.start_time,
          proposedDate: result.status === 'COUNTER_PROPOSED' ? result.proposedDate : undefined,
          proposedStartTime:
            result.status === 'COUNTER_PROPOSED' ? result.proposedStartTime : undefined,
          reason: result.status === 'REJECTED' ? result.reason : undefined
        });
        try {
          c.executionCtx.waitUntil(pushPromise);
        } catch {
          void pushPromise;
        }
      }

      if (result.status === 'COMPLETED') {
        return c.json(result);
      }
      if (result.status === 'REJECTED') {
        return c.json({ status: 'REJECTED', closedRestOfToday: result.closedRestOfToday });
      }
      if (result.status === 'COUNTER_PROPOSED') {
        return c.json({
          status: 'COUNTER_PROPOSED',
          proposedDate: result.proposedDate,
          proposedStartTime: result.proposedStartTime
        });
      }
      return c.json({ status: result.status });
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400 | 404);
      }
      throw err;
    }
  });

  app.post('/api/panel/appointments/:id/complete', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      finalAmountMxn?: number;
      paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
      extraNote?: string;
      extraProducts?: ExtraProductSaleInput[];
    };

    try {
      const result = await completeAppointmentOp({
        db: c.env.DB,
        shopId: auth.shopId!,
        appointmentId: id,
        finalAmountMxn: body.finalAmountMxn,
        paymentMethod: body.paymentMethod,
        extraNote: body.extraNote,
        extraProducts: body.extraProducts
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400 | 404);
      }
      throw err;
    }
  });

  app.get('/api/panel/slots', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const q = c.req.query();
    const nowGdl = getGdlNow();
    const targetDate = q.date?.trim() || nowGdl.date;
    if (!DATE_YYYY_MM_DD_RE.test(targetDate)) {
      return c.json({ error: 'Fecha inválida (usa YYYY-MM-DD).' }, 400);
    }

    const shopRes = await query<{
      id: string;
      plan_tier: string;
      plan_expires_at: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, plan_tier, plan_expires_at, slot_interval_min, closed_today_override
       FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    await expireStalePendingAppointments(c.env.DB, shop.id);
    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    let durationMin = 30;
    const rawDuration = q.durationMin?.trim();
    if (rawDuration !== undefined && rawDuration !== '' && Number.isFinite(Number(rawDuration))) {
      durationMin = Math.max(15, Math.min(240, Math.round(Number(rawDuration))));
    } else if (q.serviceId?.trim()) {
      const svcRes = await query<{ duration_min: number }>(
        c.env.DB,
        `SELECT duration_min FROM services WHERE id = ? AND shop_id = ? LIMIT 1`,
        [q.serviceId.trim(), shop.id]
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

    if (allowedStaffIds.length === 0) {
      return c.json({
        date: targetDate,
        staffId: null,
        durationMin,
        slots: [],
        closedReason: 'NONE' as const
      });
    }

    const requestedStaffId = q.staffId?.trim();
    const explicitStaffId =
      requestedStaffId && allowedStaffIds.includes(requestedStaffId)
        ? requestedStaffId
        : undefined;
    const excludeAppointmentId = q.excludeAppointmentId?.trim() || '';

    const dow = getDayOfWeekFromDateStr(targetDate);
    const apptConditions = [
      'shop_id = ?',
      '(appointment_date = ? OR proposed_date = ?)',
      `status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')`
    ];
    const apptParams: unknown[] = [shop.id, targetDate, targetDate];
    if (explicitStaffId) {
      apptConditions.push('(staff_id = ? OR staff_id IS NULL)');
      apptParams.push(explicitStaffId);
    }
    if (excludeAppointmentId) {
      apptConditions.push('id != ?');
      apptParams.push(excludeAppointmentId);
    }

    const [schedRes, apptsRes] = await Promise.all([
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
        [shop.id, dow]
      ),
      query<BusyApptRow>(
        c.env.DB,
        `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
         FROM appointments
         WHERE ${apptConditions.join(' AND ')}`,
        apptParams
      )
    ]);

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
      staffId: explicitStaffId ?? null,
      durationMin,
      slots: result.slots,
      closedReason: result.closedReason
    });
  });

  app.post('/api/panel/appointments/manual', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      clientName?: string;
      date?: string;
      time?: string;
      staffId?: string;
      serviceId?: string;
      durationMin?: number;
      clientPhone?: string;
      note?: string;
    };

    const clientName = String(body.clientName || '').trim().slice(0, 80);
    const date = String(body.date || '').trim();
    const time = String(body.time || '').trim();
    const rawPhone = String(body.clientPhone || '').trim();
    const clientPhone = rawPhone
      ? normalizePhone10(rawPhone) || rawPhone.replace(/\D/g, '').slice(0, 15)
      : '';
    const note = String(body.note || '').trim().slice(0, 240) || null;

    if (!clientName) {
      return c.json({ error: 'Escribe el nombre de quien apartó o el motivo del bloqueo.' }, 400);
    }
    if (!DATE_YYYY_MM_DD_RE.test(date)) {
      return c.json({ error: 'Fecha inválida (usa YYYY-MM-DD).' }, 400);
    }
    if (!TIME_HH_MM_RE.test(time)) {
      return c.json({ error: 'Hora inválida (usa HH:MM).' }, 400);
    }

    const nowGdl = getGdlNow();
    const shopRes = await query<{
      id: string;
      plan_tier: string;
      plan_expires_at: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, plan_tier, plan_expires_at, slot_interval_min, closed_today_override
       FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    await expireStalePendingAppointments(c.env.DB, shop.id);
    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    const stRes = await query<{ id: string; display_name: string }>(
      c.env.DB,
      `SELECT id, display_name FROM shop_staff
       WHERE shop_id = ? AND is_active = 1
       ORDER BY is_owner_chair DESC, created_at ASC, id ASC`,
      [shop.id]
    );
    const allowedStaff = stRes.rows.slice(0, planInfo.capabilities.maxStaff);
    if (allowedStaff.length === 0) {
      return c.json({ error: 'No hay sillas activas en tu negocio.' }, 400);
    }

    const reqServiceId = String(body.serviceId || '').trim();
    const isBlockOnly = !reqServiceId || reqServiceId === '__BLOCK__';
    let service:
      | { id: string; name: string; duration_min: number; price_mxn: number }
      | undefined;
    let durationMin = 30;
    let quotedTotalMxn = 0;

    if (!isBlockOnly) {
      const svcRes = await query<{
        id: string;
        name: string;
        duration_min: number;
        price_mxn: number;
      }>(
        c.env.DB,
        `SELECT id, name, duration_min, price_mxn
         FROM services WHERE id = ? AND shop_id = ? LIMIT 1`,
        [reqServiceId, shop.id]
      );
      service = svcRes.rows[0];
      if (!service) {
        return c.json({ error: 'Servicio no encontrado en tu negocio.' }, 404);
      }
      durationMin =
        body.durationMin !== undefined && Number.isFinite(Number(body.durationMin))
          ? Math.max(15, Math.min(240, Math.round(Number(body.durationMin))))
          : service.duration_min;
      quotedTotalMxn = Number(service.price_mxn);
    } else {
      const fallbackSvcRes = await query<{
        id: string;
        name: string;
        duration_min: number;
        price_mxn: number;
      }>(
        c.env.DB,
        `SELECT id, name, duration_min, price_mxn
         FROM services WHERE shop_id = ?
         ORDER BY is_active DESC, sort_order ASC, price_mxn ASC, id ASC
         LIMIT 1`,
        [shop.id]
      );
      service = fallbackSvcRes.rows[0];
      if (!service) {
        return c.json({ error: 'Crea al menos un servicio antes de apartar horarios.' }, 400);
      }
      durationMin =
        body.durationMin !== undefined && Number.isFinite(Number(body.durationMin))
          ? Math.max(15, Math.min(240, Math.round(Number(body.durationMin))))
          : 30;
      quotedTotalMxn = 0;
    }

    const dow = getDayOfWeekFromDateStr(date);
    const [schedRes, apptsRes] = await Promise.all([
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
        [shop.id, dow]
      ),
      query<BusyApptRow>(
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
    const requestedStaffId = String(body.staffId || '').trim();
    let chosenStaff: { id: string; display_name: string } | undefined;
    let chosenSlot: { startTime: string; endTime: string; label: string } | undefined;
    let closedReason: 'NONE' | 'SCHEDULE_CLOSED' | 'CLOSED_TODAY_OVERRIDE' | 'PAST_DATE' = 'NONE';

    if (requestedStaffId) {
      chosenStaff = allowedStaff.find((s) => s.id === requestedStaffId);
      if (!chosenStaff) {
        return c.json({ error: 'Silla o barbero no válido o inactivo.' }, 400);
      }
      const check = calculateAvailableSlots({
        targetDate: date,
        durationMin,
        intervalMin: shop.slot_interval_min,
        closedTodayOverride: shop.closed_today_override,
        schedule,
        appointments: apptsRes.rows,
        staffId: chosenStaff.id,
        nowGdl
      });
      closedReason = check.closedReason;
      chosenSlot = check.slots.find((s) => s.startTime === time);
    } else {
      for (const cand of allowedStaff) {
        const check = calculateAvailableSlots({
          targetDate: date,
          durationMin,
          intervalMin: shop.slot_interval_min,
          closedTodayOverride: shop.closed_today_override,
          schedule,
          appointments: apptsRes.rows,
          staffId: cand.id,
          nowGdl
        });
        closedReason = check.closedReason;
        const match = check.slots.find((s) => s.startTime === time);
        if (match) {
          chosenStaff = cand;
          chosenSlot = match;
          break;
        }
      }
    }

    if (!chosenSlot || !chosenStaff) {
      const msg =
        closedReason === 'PAST_DATE'
          ? 'No puedes apartar un horario en una fecha pasada.'
          : closedReason === 'CLOSED_TODAY_OVERRIDE'
            ? 'Tu agenda está cerrada por el resto de hoy.'
            : closedReason === 'SCHEDULE_CLOSED'
              ? 'Tu negocio está cerrado ese día.'
              : 'Ese horario ya está ocupado o fuera de tu horario de atención. Elige otro disponible.';
      return c.json({ error: msg }, 409);
    }

    const apptId = crypto.randomUUID();
    const respondedAt = nowIso();
    await query(
      c.env.DB,
      `INSERT INTO appointments (
         id, shop_id, staff_id, service_id, promotion_id, client_user_id,
         client_name, client_phone, client_notes, appointment_date,
         start_time, end_time, quoted_total_mxn, status, client_ack_status, responded_at
       ) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 'CONFIRMED', ?)`,
      [
        apptId,
        shop.id,
        chosenStaff.id,
        service.id,
        clientName,
        clientPhone,
        note,
        date,
        chosenSlot.startTime,
        chosenSlot.endTime,
        quotedTotalMxn,
        respondedAt
      ]
    );

    return c.json(
      {
        appointment: {
          id: apptId,
          clientName,
          clientPhone,
          clientNotes: note,
          date,
          startTime: chosenSlot.startTime,
          endTime: chosenSlot.endTime,
          quotedTotalMxn,
          status: 'CONFIRMED',
          serviceId: service.id,
          serviceName: service.name,
          serviceDuration: service.duration_min,
          durationMin,
          staffId: chosenStaff.id,
          staffName: chosenStaff.display_name,
          isBlockOnly
        }
      },
      201
    );
  });

  app.patch('/api/panel/appointments/:id/reschedule', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      date?: string;
      time?: string;
      staffId?: string;
    };

    const date = String(body.date || '').trim();
    const time = String(body.time || '').trim();
    if (!DATE_YYYY_MM_DD_RE.test(date)) {
      return c.json({ error: 'Fecha inválida (usa YYYY-MM-DD).' }, 400);
    }
    if (!TIME_HH_MM_RE.test(time)) {
      return c.json({ error: 'Hora inválida (usa HH:MM).' }, 400);
    }

    const apptRes = await query<{
      id: string;
      shop_id: string;
      staff_id: string;
      service_id: string;
      client_name: string;
      client_phone: string;
      client_notes: string | null;
      appointment_date: string;
      start_time: string;
      end_time: string;
      quoted_total_mxn: number;
      status: string;
      service_name: string;
      service_duration: number;
    }>(
      c.env.DB,
      `SELECT a.id, a.shop_id, a.staff_id, a.service_id,
              a.client_name, a.client_phone, a.client_notes,
              a.appointment_date, a.start_time, a.end_time,
              a.quoted_total_mxn, a.status,
              sv.name AS service_name, sv.duration_min AS service_duration
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       WHERE a.id = ? AND a.shop_id = ?
       LIMIT 1`,
      [id, auth.shopId]
    );
    const appt = apptRes.rows[0];
    if (!appt) {
      return c.json({ error: 'Cita no encontrada en tu negocio.' }, 404);
    }
    if (!['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(appt.status)) {
      return c.json({ error: 'Solo puedes reagendar citas activas.' }, 400);
    }

    const rawDur = parseTimeToMinutes(appt.end_time) - parseTimeToMinutes(appt.start_time);
    const durationMin =
      rawDur >= 15 && rawDur <= 240 ? rawDur : Math.max(15, appt.service_duration || 30);

    const nowGdl = getGdlNow();
    const shopRes = await query<{
      id: string;
      plan_tier: string;
      plan_expires_at: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, plan_tier, plan_expires_at, slot_interval_min, closed_today_override
       FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    await expireStalePendingAppointments(c.env.DB, shop.id);
    const planInfo = resolveEffectivePlan(shop, nowGdl.date);

    const stRes = await query<{ id: string; display_name: string }>(
      c.env.DB,
      `SELECT id, display_name FROM shop_staff
       WHERE shop_id = ? AND is_active = 1
       ORDER BY is_owner_chair DESC, created_at ASC, id ASC`,
      [shop.id]
    );
    const allowedStaff = stRes.rows.slice(0, planInfo.capabilities.maxStaff);
    const requestedStaffId = String(body.staffId || '').trim();
    const targetStaff = requestedStaffId
      ? allowedStaff.find((s) => s.id === requestedStaffId)
      : allowedStaff.find((s) => s.id === appt.staff_id) || allowedStaff[0];

    if (!targetStaff) {
      return c.json({ error: 'Silla o barbero no válido o inactivo.' }, 400);
    }

    const dow = getDayOfWeekFromDateStr(date);
    const [schedRes, apptsRes] = await Promise.all([
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
        [shop.id, dow]
      ),
      query<BusyApptRow>(
        c.env.DB,
        `SELECT staff_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
         FROM appointments
         WHERE shop_id = ?
           AND (staff_id = ? OR staff_id IS NULL)
           AND (appointment_date = ? OR proposed_date = ?)
           AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'COUNTER_PROPOSED')
           AND id != ?`,
        [shop.id, targetStaff.id, date, date, appt.id]
      )
    ]);

    const schedule = normalizeScheduleRow(schedRes.rows[0]);
    const check = calculateAvailableSlots({
      targetDate: date,
      durationMin,
      intervalMin: shop.slot_interval_min,
      closedTodayOverride: shop.closed_today_override,
      schedule,
      appointments: apptsRes.rows,
      staffId: targetStaff.id,
      nowGdl
    });

    let chosenSlot = check.slots.find((s) => s.startTime === time);

    // Allow immediate same-time chair swap even within 15 min of start if the target chair is free
    if (
      !chosenSlot &&
      date === appt.appointment_date &&
      time === appt.start_time &&
      targetStaff.id !== appt.staff_id &&
      check.closedReason === 'NONE' &&
      schedule &&
      !schedule.is_closed
    ) {
      const startMin = parseTimeToMinutes(time);
      const endMin = startMin + durationMin;
      const openMin = parseTimeToMinutes(schedule.open_time);
      const closeMin = parseTimeToMinutes(schedule.close_time);
      const breakStartMin = schedule.break_start ? parseTimeToMinutes(schedule.break_start) : null;
      const breakEndMin = schedule.break_end ? parseTimeToMinutes(schedule.break_end) : null;
      const insideHours = startMin >= openMin && endMin <= closeMin;
      const hitsBreak =
        breakStartMin !== null &&
        breakEndMin !== null &&
        breakEndMin > breakStartMin &&
        startMin < breakEndMin &&
        endMin > breakStartMin;
      const threeHoursAgoMs = Date.now() - 3 * 60 * 60 * 1000;
      const collides = apptsRes.rows.some((other) => {
        if (other.status === 'CONFIRMED' || other.status === 'COMPLETED') {
          if (other.appointment_date !== date) return false;
          const os = parseTimeToMinutes(other.start_time);
          const oe = parseTimeToMinutes(other.end_time);
          return startMin < oe && endMin > os;
        }
        if (other.status === 'COUNTER_PROPOSED') {
          const effDate = other.proposed_date || other.appointment_date;
          if (effDate !== date) return false;
          const os = parseTimeToMinutes(other.proposed_start_time || other.start_time);
          const oe = parseTimeToMinutes(other.proposed_end_time || other.end_time);
          return startMin < oe && endMin > os;
        }
        if (other.status === 'PENDING') {
          const createdMs = new Date(other.created_at).getTime();
          if (other.appointment_date !== date || Number.isNaN(createdMs) || createdMs < threeHoursAgoMs) {
            return false;
          }
          const os = parseTimeToMinutes(other.start_time);
          const oe = parseTimeToMinutes(other.end_time);
          return startMin < oe && endMin > os;
        }
        return false;
      });
      if (insideHours && !hitsBreak && !collides) {
        chosenSlot = { startTime: time, endTime: minutesToTime(endMin), label: '' };
      }
    }

    if (!chosenSlot) {
      const msg =
        check.closedReason === 'PAST_DATE'
          ? 'No puedes reagendar a una fecha pasada.'
          : check.closedReason === 'CLOSED_TODAY_OVERRIDE'
            ? 'Tu agenda está cerrada por el resto de hoy.'
            : check.closedReason === 'SCHEDULE_CLOSED'
              ? 'Tu negocio está cerrado ese día.'
              : 'Ese horario o silla ya está ocupado. Elige otro horario libre.';
      return c.json({ error: msg }, 409);
    }

    const respondedAt = nowIso();
    await query(
      c.env.DB,
      `UPDATE appointments
       SET appointment_date = ?, start_time = ?, end_time = ?, staff_id = ?,
           status = 'CONFIRMED', client_ack_status = 'CONFIRMED',
           proposed_date = NULL, proposed_start_time = NULL, proposed_end_time = NULL,
           responded_at = ?
       WHERE id = ? AND shop_id = ?`,
      [date, chosenSlot.startTime, chosenSlot.endTime, targetStaff.id, respondedAt, appt.id, shop.id]
    );

    return c.json({
      appointment: {
        id: appt.id,
        clientName: appt.client_name,
        clientPhone: appt.client_phone,
        clientNotes: appt.client_notes,
        date,
        startTime: chosenSlot.startTime,
        endTime: chosenSlot.endTime,
        quotedTotalMxn: Number(appt.quoted_total_mxn),
        status: 'CONFIRMED',
        serviceId: appt.service_id,
        serviceName: appt.service_name,
        serviceDuration: appt.service_duration,
        durationMin,
        staffId: targetStaff.id,
        staffName: targetStaff.display_name
      }
    });
  });

  app.get('/api/panel/close-today-summary', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const summary = await getTodayActiveAppointmentsSummaryOp(c.env.DB, auth.shopId!);
    return c.json(summary);
  });

  app.post('/api/panel/toggle-close-today', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      cancelTodayAppointments?: boolean;
      mode?: 'TOGGLE' | 'CLOSE' | 'OPEN';
    };
    const cancelTodayAppointments = Boolean(body.cancelTodayAppointments);
    const mode: 'TOGGLE' | 'CLOSE' | 'OPEN' =
      body.mode === 'CLOSE' || body.mode === 'OPEN'
        ? body.mode
        : cancelTodayAppointments
          ? 'CLOSE'
          : 'TOGGLE';

    const result = await setShopClosedTodayOp(c.env.DB, auth.shopId!, mode, {
      cancelTodayAppointments
    });
    return c.json({
      isClosedRestOfToday: result.isClosedRestOfToday,
      cancelledAppointmentsCount: result.cancelledAppointmentsCount
    });
  });

  app.put('/api/panel/profile', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const currentRes = await query<{
      id: string;
      name: string;
      category: string;
      plan_tier: string;
      plan_expires_at: string | null;
      municipality: string;
      neighborhood: string;
      address_line: string;
      maps_url: string | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      loyalty_enabled: number;
      loyalty_target_visits: number;
      loyalty_reward_text: string | null;
      latitude: number | null;
      longitude: number | null;
      daily_goal_mxn: number | null;
      gallery_urls: string | null;
      logo_url: string | null;
      instagram_url: string | null;
      tiktok_url: string | null;
    }>(c.env.DB, `SELECT * FROM shops WHERE id = ? LIMIT 1`, [auth.shopId]);

    const current = currentRes.rows[0];
    if (!current) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    const planInfo = resolveEffectivePlan(current, getGdlNow().date);

    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      category?: string;
      municipality?: string;
      neighborhood?: string;
      addressLine?: string;
      mapsUrl?: string;
      phoneWhatsapp?: string;
      description?: string;
      slotIntervalMin?: number;
      loyaltyEnabled?: boolean;
      loyaltyTargetVisits?: number;
      loyaltyRewardText?: string;
      latitude?: number | null;
      longitude?: number | null;
      dailyGoalMxn?: number;
      galleryUrls?: unknown;
      logoUrl?: string | null;
      instagramUrl?: string | null;
      tiktokUrl?: string | null;
    };

    let nextInstagramUrl = sanitizeSocialUrl(current.instagram_url, 'instagram');
    if (body.instagramUrl !== undefined) {
      const igNorm = normalizeSocialUrl(body.instagramUrl, 'instagram');
      if (!igNorm.ok) {
        return c.json({ error: igNorm.error }, 400);
      }
      nextInstagramUrl = igNorm.value;
    }

    let nextTiktokUrl = sanitizeSocialUrl(current.tiktok_url, 'tiktok');
    if (body.tiktokUrl !== undefined) {
      const ttNorm = normalizeSocialUrl(body.tiktokUrl, 'tiktok');
      if (!ttNorm.ok) {
        return c.json({ error: ttNorm.error }, 400);
      }
      nextTiktokUrl = ttNorm.value;
    }

    let nextLogoUrl = sanitizeLogoUrl(current.logo_url);
    if (body.logoUrl !== undefined) {
      if (body.logoUrl === null || (typeof body.logoUrl === 'string' && body.logoUrl.trim() === '')) {
        nextLogoUrl = null;
      } else if (
        typeof body.logoUrl !== 'string' ||
        body.logoUrl.trim().includes('..') ||
        body.logoUrl.trim().length > 240 ||
        !VALID_GALLERY_URL_RE.test(body.logoUrl.trim())
      ) {
        return c.json(
          { error: 'La URL del logo no es válida (/api/media/...).' },
          400
        );
      } else {
        nextLogoUrl = body.logoUrl.trim();
      }
    }

    let nextGalleryUrls = parseGalleryUrls(current.gallery_urls);
    if (body.galleryUrls !== undefined) {
      if (!Array.isArray(body.galleryUrls)) {
        return c.json({ error: 'La galería debe ser una lista de URLs válidas.' }, 400);
      }
      if (planInfo.effectiveTier === 'FREE') {
        if (body.galleryUrls.length > 0) {
          return c.json(
            { error: 'La galería de trabajos está disponible a partir del Plan Básico ($50/mes).' },
            403
          );
        }
      } else {
        if (body.galleryUrls.length > 6) {
          return c.json({ error: 'Máximo 6 fotos permitidas en la galería de trabajos.' }, 400);
        }
        const cleaned: string[] = [];
        for (const item of body.galleryUrls) {
          if (
            typeof item !== 'string' ||
            item.includes('..') ||
            item.length > 240 ||
            !VALID_GALLERY_URL_RE.test(item)
          ) {
            return c.json({ error: 'Una de las URLs de galería no es válida (/api/media/...).' }, 400);
          }
          if (!cleaned.includes(item)) cleaned.push(item);
        }
        nextGalleryUrls = cleaned;
      }
    }

    const name = body.name !== undefined ? body.name.trim() : current.name;
    if (!name) return c.json({ error: 'El nombre del negocio es obligatorio.' }, 400);

    const category =
      body.category && ['BARBERSHOP', 'SALON', 'UNISEX'].includes(body.category)
        ? body.category
        : current.category;
    const municipality = body.municipality?.trim() || current.municipality;
    const neighborhood = body.neighborhood?.trim() || current.neighborhood;
    const addressLine =
      body.addressLine !== undefined ? body.addressLine.trim() : current.address_line;
    const mapsUrl = body.mapsUrl !== undefined ? body.mapsUrl.trim() || null : current.maps_url;
    const phoneWhatsapp =
      body.phoneWhatsapp !== undefined
        ? body.phoneWhatsapp.replace(/\D/g, '').slice(-10) || current.phone_whatsapp
        : current.phone_whatsapp;
    const description =
      body.description !== undefined ? body.description.trim() || null : current.description;
    const parsedInterval = Number(body.slotIntervalMin);
    const slotIntervalMin =
      body.slotIntervalMin !== undefined && [15, 30, 45, 60].includes(parsedInterval)
        ? parsedInterval
        : current.slot_interval_min;
    const loyaltyEnabled =
      body.loyaltyEnabled !== undefined
        ? Boolean(body.loyaltyEnabled)
        : Boolean(current.loyalty_enabled);
    const loyaltyTarget =
      body.loyaltyTargetVisits !== undefined
        ? Math.max(2, Math.min(30, Math.round(Number(body.loyaltyTargetVisits) || 9)))
        : current.loyalty_target_visits || 9;
    const loyaltyRewardText =
      body.loyaltyRewardText !== undefined
        ? body.loyaltyRewardText.trim().slice(0, 80) || '10° corte gratis'
        : current.loyalty_reward_text || '10° corte gratis';

    const extractedCoords = extractCoordsFromMapsUrl(mapsUrl);
    let nextLat: number | null =
      current.latitude !== null && current.latitude !== undefined ? Number(current.latitude) : null;
    let nextLng: number | null =
      current.longitude !== null && current.longitude !== undefined
        ? Number(current.longitude)
        : null;

    if (
      typeof body.latitude === 'number' &&
      typeof body.longitude === 'number' &&
      Number.isFinite(body.latitude) &&
      Number.isFinite(body.longitude) &&
      Math.abs(body.latitude) <= 90 &&
      Math.abs(body.longitude) <= 180
    ) {
      nextLat = Number(body.latitude.toFixed(6));
      nextLng = Number(body.longitude.toFixed(6));
    } else if (body.latitude === null || body.longitude === null) {
      if (extractedCoords && body.mapsUrl !== undefined && body.mapsUrl !== current.maps_url) {
        nextLat = extractedCoords.lat;
        nextLng = extractedCoords.lng;
      } else {
        nextLat = null;
        nextLng = null;
      }
    } else if (
      extractedCoords &&
      ((body.mapsUrl !== undefined && body.mapsUrl !== current.maps_url) ||
        nextLat === null ||
        nextLng === null)
    ) {
      nextLat = extractedCoords.lat;
      nextLng = extractedCoords.lng;
    }

    const parsedGoal = Number(body.dailyGoalMxn);
    const dailyGoalMxn =
      body.dailyGoalMxn !== undefined && Number.isFinite(parsedGoal)
        ? Math.max(100, Math.min(500000, Math.round(parsedGoal)))
        : Number(current.daily_goal_mxn || 1500);

    await query(
      c.env.DB,
      `UPDATE shops
       SET name = ?, category = ?, municipality = ?, neighborhood = ?,
           address_line = ?, maps_url = ?, phone_whatsapp = ?, description = ?,
           slot_interval_min = ?, loyalty_enabled = ?,
           loyalty_target_visits = ?, loyalty_reward_text = ?,
           latitude = ?, longitude = ?, daily_goal_mxn = ?, gallery_urls = ?, logo_url = ?,
           instagram_url = ?, tiktok_url = ?
       WHERE id = ?`,
      [
        name,
        category,
        municipality,
        neighborhood,
        addressLine,
        mapsUrl,
        phoneWhatsapp,
        description,
        slotIntervalMin,
        loyaltyEnabled ? 1 : 0,
        loyaltyTarget,
        loyaltyRewardText,
        nextLat,
        nextLng,
        dailyGoalMxn,
        JSON.stringify(nextGalleryUrls),
        nextLogoUrl,
        nextInstagramUrl,
        nextTiktokUrl,
        auth.shopId
      ]
    );

    return c.json({
      ok: true,
      latitude: nextLat,
      longitude: nextLng,
      dailyGoalMxn,
      galleryUrls: nextGalleryUrls,
      logoUrl: nextLogoUrl,
      instagramUrl: nextInstagramUrl,
      tiktokUrl: nextTiktokUrl
    });
  });

  app.post('/api/owner/complete-onboarding', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const [svcRes, schedRes] = await Promise.all([
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM services WHERE shop_id = ? AND is_active = 1 AND price_mxn > 0`,
        [auth.shopId]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM shop_schedules WHERE shop_id = ? AND is_closed = 0`,
        [auth.shopId]
      )
    ]);

    if (Number(svcRes.rows[0]?.count || 0) < 1) {
      return c.json(
        { error: 'Agrega al menos 1 servicio activo con precio mayor a $0 antes de publicar tu negocio.' },
        400
      );
    }
    if (Number(schedRes.rows[0]?.count || 0) < 1) {
      return c.json(
        { error: 'Activa al menos 1 día con horario abierto antes de publicar tu negocio.' },
        400
      );
    }

    await query(c.env.DB, `UPDATE shops SET onboarding_completed = 1 WHERE id = ?`, [
      auth.shopId
    ]);

    return c.json({ ok: true, onboarding_completed: 1, onboardingCompleted: true });
  });

  // --- SERVICES ---
  app.get('/api/panel/services', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const res = await query<{
      id: string;
      name: string;
      description: string | null;
      duration_min: number;
      price_mxn: number;
      is_active: number;
    }>(
      c.env.DB,
      `SELECT id, name, description, duration_min, price_mxn, is_active
       FROM services WHERE shop_id = ? ORDER BY sort_order ASC, price_mxn ASC`,
      [auth.shopId]
    );

    return c.json({
      services: res.rows.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMin: s.duration_min,
        priceMxn: Number(s.price_mxn),
        isActive: Boolean(s.is_active)
      }))
    });
  });

  app.post('/api/panel/services', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      description?: string;
      durationMin?: number;
      priceMxn?: number;
    };

    const name = body.name?.trim();
    const durationMin = Math.max(10, Math.min(240, Number(body.durationMin) || 30));
    const priceMxn = Math.max(0, Number(body.priceMxn) || 0);
    if (!name) return c.json({ error: 'Escribe el nombre del servicio.' }, 400);

    const id = crypto.randomUUID();
    await query(
      c.env.DB,
      `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 10)`,
      [id, auth.shopId, name, body.description?.trim() || null, durationMin, priceMxn]
    );
    return c.json({ id }, 201);
  });

  app.put('/api/panel/services/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      description?: string;
      durationMin?: number;
      priceMxn?: number;
      isActive?: boolean;
    };

    const existingRes = await query<{
      name: string;
      description: string | null;
      duration_min: number;
      price_mxn: number;
      is_active: number;
    }>(
      c.env.DB,
      `SELECT name, description, duration_min, price_mxn, is_active
       FROM services WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, auth.shopId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      return c.json({ error: 'Servicio no encontrado.' }, 404);
    }

    if (body.name !== undefined && !body.name.trim()) {
      return c.json({ error: 'Escribe el nombre del servicio.' }, 400);
    }
    let nextDuration = existing.duration_min;
    if (body.durationMin !== undefined) {
      const parsedDur = Number(body.durationMin);
      if (!Number.isFinite(parsedDur) || parsedDur < 10 || parsedDur > 240) {
        return c.json({ error: 'La duración debe estar entre 10 y 240 minutos.' }, 400);
      }
      nextDuration = Math.round(parsedDur);
    }
    let nextPrice = Number(existing.price_mxn);
    if (body.priceMxn !== undefined) {
      const parsedPrice = Number(body.priceMxn);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return c.json({ error: 'El precio debe ser mayor o igual a $0 MXN.' }, 400);
      }
      nextPrice = parsedPrice;
    }

    const nextName = body.name !== undefined ? body.name.trim() : existing.name;
    const nextDescription =
      body.description !== undefined ? body.description.trim() || null : existing.description;
    const nextIsActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;

    await query(
      c.env.DB,
      `UPDATE services
       SET name = ?,
           description = ?,
           duration_min = ?,
           price_mxn = ?,
           is_active = ?
       WHERE id = ? AND shop_id = ?`,
      [nextName, nextDescription, nextDuration, nextPrice, nextIsActive, id, auth.shopId]
    );
    return c.json({ ok: true });
  });

  app.delete('/api/panel/services/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const usedRes = await query<{ count: number }>(
      c.env.DB,
      `SELECT COUNT(*) AS count FROM appointments WHERE service_id = ?`,
      [id]
    );
    if (Number(usedRes.rows[0]?.count || 0) > 0) {
      await query(c.env.DB, `UPDATE services SET is_active = 0 WHERE id = ? AND shop_id = ?`, [
        id,
        auth.shopId
      ]);
      return c.json({ ok: true, archived: true });
    }

    await query(c.env.DB, `DELETE FROM services WHERE id = ? AND shop_id = ?`, [id, auth.shopId]);
    return c.json({ ok: true, archived: false });
  });

  // --- STAFF / CHAIRS (Plan gated: FREE=1, BASIC=2, PRO=unlimited) ---
  app.get('/api/panel/staff', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const res = await query<{
      id: string;
      display_name: string;
      is_owner_chair: number;
      is_active: number;
      pin_code: string | null;
      commission_pct: number;
      can_collect: number;
    }>(
      c.env.DB,
      `SELECT id, display_name, is_owner_chair, is_active, pin_code, commission_pct,
              COALESCE(can_collect, 0) AS can_collect
       FROM shop_staff
       WHERE shop_id = ?
       ORDER BY is_owner_chair DESC, created_at ASC`,
      [auth.shopId]
    );

    return c.json({
      staff: res.rows.map((s) => {
        const canCollect = Boolean(s.can_collect) && !Boolean(s.is_owner_chair);
        return {
          id: s.id,
          displayName: s.display_name,
          isOwnerChair: Boolean(s.is_owner_chair),
          isActive: Boolean(s.is_active),
          pinCode: s.pin_code || '',
          commissionPct: Number(s.commission_pct ?? 50),
          canCollect,
          can_collect: canCollect ? 1 : 0
        };
      })
    });
  });

  app.post('/api/panel/staff', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const [shopRes, activeStaffRes] = await Promise.all([
      query<{ plan_tier: string; plan_expires_at: string | null }>(
        c.env.DB,
        `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [auth.shopId]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM shop_staff WHERE shop_id = ? AND is_active = 1`,
        [auth.shopId]
      )
    ]);

    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    const activeCount = Number(activeStaffRes.rows[0]?.count || 0);
    if (activeCount >= planInfo.capabilities.maxStaff) {
      return c.json(
        {
          error:
            planInfo.effectiveTier === 'FREE'
              ? 'Tu Plan Gratis incluye 1 barbero. Sube a Plan Básico ($50/mes) para 2 sillas o Pro ($150/mes) para sillas ilimitadas.'
              : 'Tu Plan Básico permite máximo 2 barberos activos. Sube a Plan Pro ($150/mes) para agregar barberos ilimitados.'
        },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      displayName?: string;
      pinCode?: string;
      commissionPct?: number;
      canCollect?: boolean | number;
      can_collect?: boolean | number;
    };

    const displayName = body.displayName?.trim();
    if (!displayName) {
      return c.json({ error: 'Escribe el nombre del barbero o silla.' }, 400);
    }
    const pinCode = body.pinCode?.replace(/\D/g, '').slice(0, 6) || null;
    if (pinCode && pinCode.length < 4) {
      return c.json({ error: 'El PIN de acceso debe tener entre 4 y 6 dígitos.' }, 400);
    }
    const commissionPct =
      body.commissionPct !== undefined
        ? Math.max(0, Math.min(100, Number(body.commissionPct) || 0))
        : 50;
    const canCollect = body.canCollect || body.can_collect ? 1 : 0;

    const id = crypto.randomUUID();
    await query(
      c.env.DB,
      `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair, is_active, pin_code, commission_pct, can_collect)
       VALUES (?, ?, ?, 0, 1, ?, ?, ?)`,
      [id, auth.shopId, displayName, pinCode, commissionPct, canCollect]
    );
    return c.json({ id }, 201);
  });

  app.put('/api/panel/staff/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const existingRes = await query<{
      id: string;
      is_owner_chair: number;
      is_active: number;
      pin_code: string | null;
      commission_pct: number;
      can_collect: number;
    }>(
      c.env.DB,
      `SELECT id, is_owner_chair, is_active, pin_code, commission_pct,
              COALESCE(can_collect, 0) AS can_collect
       FROM shop_staff WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, auth.shopId]
    );
    const existing = existingRes.rows[0];
    if (!existing) return c.json({ error: 'Barbero/silla no encontrado.' }, 404);

    const body = (await c.req.json().catch(() => ({}))) as {
      displayName?: string;
      pinCode?: string | null;
      commissionPct?: number;
      isActive?: boolean;
      canCollect?: boolean | number;
      can_collect?: boolean | number;
    };

    if (existing.is_owner_chair && body.isActive === false) {
      return c.json({ error: 'No puedes desactivar la silla principal del dueño.' }, 400);
    }

    if (body.isActive === true && !existing.is_active) {
      const [shopRes, activeStaffRes] = await Promise.all([
        query<{ plan_tier: string; plan_expires_at: string | null }>(
          c.env.DB,
          `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
          [auth.shopId]
        ),
        query<{ count: number }>(
          c.env.DB,
          `SELECT COUNT(*) AS count FROM shop_staff WHERE shop_id = ? AND is_active = 1`,
          [auth.shopId]
        )
      ]);
      const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
      if (Number(activeStaffRes.rows[0]?.count || 0) >= planInfo.capabilities.maxStaff) {
        return c.json(
          { error: 'Ya alcanzaste el límite de barberos activos de tu plan actual.' },
          403
        );
      }
    }

    if (body.displayName !== undefined && !body.displayName.trim()) {
      return c.json({ error: 'Escribe el nombre del barbero o silla.' }, 400);
    }

    let nextPin = existing.pin_code;
    if (body.pinCode === null) {
      nextPin = null;
    } else if (body.pinCode !== undefined) {
      const rawPin = String(body.pinCode).trim();
      if (rawPin !== '' && !/^\d{4,6}$/.test(rawPin)) {
        return c.json({ error: 'El PIN debe tener entre 4 y 6 dígitos numéricos.' }, 400);
      }
      nextPin = rawPin === '' ? existing.pin_code : rawPin;
    }

    let nextComm = Number(existing.commission_pct ?? 50);
    if (body.commissionPct !== undefined) {
      const parsedComm = Number(body.commissionPct);
      if (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 100) {
        return c.json({ error: 'La comisión debe estar entre 0% y 100%.' }, 400);
      }
      nextComm = parsedComm;
    }

    const nextCanCollect = existing.is_owner_chair
      ? 0
      : body.canCollect !== undefined || body.can_collect !== undefined
        ? Number(Boolean(body.canCollect ?? body.can_collect))
        : existing.can_collect
          ? 1
          : 0;

    await query(
      c.env.DB,
      `UPDATE shop_staff
       SET display_name = COALESCE(?, display_name),
           pin_code = ?,
           commission_pct = ?,
           is_active = COALESCE(?, is_active),
           can_collect = ?
       WHERE id = ? AND shop_id = ?`,
      [
        body.displayName?.trim() || null,
        nextPin,
        nextComm,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        nextCanCollect,
        id,
        auth.shopId
      ]
    );
    return c.json({ ok: true });
  });

  app.delete('/api/panel/staff/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const stRes = await query<{ id: string; is_owner_chair: number }>(
      c.env.DB,
      `SELECT id, is_owner_chair FROM shop_staff WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, auth.shopId]
    );
    const st = stRes.rows[0];
    if (!st) return c.json({ error: 'Silla no encontrada.' }, 404);
    if (st.is_owner_chair) {
      return c.json({ error: 'No se puede eliminar la silla principal del dueño.' }, 400);
    }

    const usedRes = await query<{ count: number }>(
      c.env.DB,
      `SELECT COUNT(*) AS count FROM appointments WHERE staff_id = ?`,
      [id]
    );
    if (Number(usedRes.rows[0]?.count || 0) > 0) {
      await query(c.env.DB, `UPDATE shop_staff SET is_active = 0 WHERE id = ? AND shop_id = ?`, [
        id,
        auth.shopId
      ]);
      return c.json({ ok: true, archived: true });
    }

    await query(c.env.DB, `DELETE FROM shop_staff WHERE id = ? AND shop_id = ?`, [id, auth.shopId]);
    return c.json({ ok: true, archived: false });
  });

  // --- MI TIENDA: PRODUCTS (FREE=0, BASIC=5, PRO=unlimited + stock) ---
  app.get('/api/panel/products', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const [shopRes, prodRes] = await Promise.all([
      query<{ plan_tier: string; plan_expires_at: string | null }>(
        c.env.DB,
        `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [auth.shopId]
      ),
      query<{
        id: string;
        name: string;
        category: string;
        description: string | null;
        image_url: string | null;
        price_mxn: number;
        cost_mxn: number | null;
        track_inventory: number;
        stock_qty: number;
        low_stock_alert: number;
        is_active: number;
        created_at: string;
      }>(
        c.env.DB,
        `SELECT * FROM products WHERE shop_id = ? ORDER BY is_active DESC, created_at DESC`,
        [auth.shopId]
      )
    ]);

    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);

    return c.json({
      effectivePlanTier: planInfo.effectiveTier,
      maxProducts: planInfo.capabilities.maxProducts,
      allowInventory: planInfo.capabilities.allowInventory,
      products: prodRes.rows.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        description: p.description,
        imageUrl: p.image_url,
        priceMxn: Number(p.price_mxn),
        costMxn: p.cost_mxn !== null && p.cost_mxn !== undefined ? Number(p.cost_mxn) : null,
        trackInventory: Boolean(p.track_inventory),
        stockQty: Number(p.stock_qty || 0),
        lowStockAlert: Number(p.low_stock_alert ?? 2),
        isActive: Boolean(p.is_active),
        lowStock:
          planInfo.capabilities.allowInventory &&
          Boolean(p.track_inventory) &&
          Number(p.stock_qty || 0) <= Number(p.low_stock_alert ?? 2)
      }))
    });
  });

  app.post('/api/panel/products', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const [shopRes, countRes] = await Promise.all([
      query<{ plan_tier: string; plan_expires_at: string | null }>(
        c.env.DB,
        `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [auth.shopId]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM products WHERE shop_id = ? AND is_active = 1`,
        [auth.shopId]
      )
    ]);

    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    const activeCount = Number(countRes.rows[0]?.count || 0);
    if (planInfo.capabilities.maxProducts <= 0) {
      return c.json(
        {
          error:
            'Mi Tienda está disponible en Plan Básico ($50/mes, hasta 5 productos) y Plan Pro ($150/mes, ilimitados + inventario).'
        },
        403
      );
    }
    if (activeCount >= planInfo.capabilities.maxProducts) {
      return c.json(
        {
          error:
            'Tu Plan Básico permite máximo 5 productos activos. Sube a Plan Pro ($150/mes) para productos ilimitados e inventario automático.'
        },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      category?: string;
      description?: string;
      imageUrl?: string;
      priceMxn?: number;
      costMxn?: number;
      trackInventory?: boolean;
      stockQty?: number;
      lowStockAlert?: number;
    };

    const name = body.name?.trim();
    const priceMxn = Number(body.priceMxn);
    if (!name || !Number.isFinite(priceMxn) || priceMxn < 0) {
      return c.json({ error: 'Indica el nombre del producto y un precio válido.' }, 400);
    }

    const allowedCats = ['STYLING', 'BEARD', 'HAIR', 'SKINCARE', 'OTHER'];
    const category = allowedCats.includes(body.category || '') ? body.category! : 'STYLING';
    const trackInventory =
      planInfo.capabilities.allowInventory && Boolean(body.trackInventory);
    const stockQty = trackInventory ? Math.max(0, Math.round(Number(body.stockQty) || 0)) : 0;
    const lowStockAlert = Math.max(0, Math.round(Number(body.lowStockAlert) || 2));
    const costMxn =
      body.costMxn !== undefined && Number.isFinite(Number(body.costMxn))
        ? Math.max(0, Number(Number(body.costMxn).toFixed(2)))
        : null;

    const id = crypto.randomUUID();
    const description = body.description?.trim().slice(0, 280) || null;
    await query(
      c.env.DB,
      `INSERT INTO products (
         id, shop_id, name, category, description, image_url, price_mxn, cost_mxn,
         track_inventory, stock_qty, low_stock_alert, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        auth.shopId,
        name.slice(0, 120),
        category,
        description,
        body.imageUrl?.trim() || null,
        Number(priceMxn.toFixed(2)),
        costMxn,
        trackInventory ? 1 : 0,
        stockQty,
        lowStockAlert
      ]
    );
    return c.json({ id, description }, 201);
  });

  app.put('/api/panel/products/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const [shopRes, prodRes, countRes] = await Promise.all([
      query<{ plan_tier: string; plan_expires_at: string | null }>(
        c.env.DB,
        `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [auth.shopId]
      ),
      query<{
        id: string;
        description: string | null;
        image_url: string | null;
        cost_mxn: number | null;
        track_inventory: number;
        is_active: number;
      }>(
        c.env.DB,
        `SELECT id, description, image_url, cost_mxn, track_inventory, is_active
         FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
        [id, auth.shopId]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM products WHERE shop_id = ? AND is_active = 1`,
        [auth.shopId]
      )
    ]);

    const existing = prodRes.rows[0];
    if (!existing) return c.json({ error: 'Producto no encontrado.' }, 404);

    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      category?: string;
      description?: string | null;
      imageUrl?: string | null;
      priceMxn?: number;
      costMxn?: number | null;
      trackInventory?: boolean;
      stockQty?: number;
      lowStockAlert?: number;
      isActive?: boolean;
    };

    if (body.isActive === true && !existing.is_active) {
      const activeCount = Number(countRes.rows[0]?.count || 0);
      if (activeCount >= planInfo.capabilities.maxProducts) {
        return c.json(
          { error: 'Ya alcanzaste el límite de productos activos para tu plan actual.' },
          403
        );
      }
    }

    const allowedCats = ['STYLING', 'BEARD', 'HAIR', 'SKINCARE', 'OTHER'];
    const nextTrack =
      body.trackInventory !== undefined
        ? planInfo.capabilities.allowInventory && Boolean(body.trackInventory)
        : Boolean(existing.track_inventory);

    const nextDescription =
      body.description !== undefined
        ? body.description?.trim().slice(0, 280) || null
        : existing.description;

    await query(
      c.env.DB,
      `UPDATE products
       SET name = COALESCE(?, name),
           category = COALESCE(?, category),
           description = ?,
           image_url = ?,
           price_mxn = COALESCE(?, price_mxn),
           cost_mxn = ?,
           track_inventory = ?,
           stock_qty = COALESCE(?, stock_qty),
           low_stock_alert = COALESCE(?, low_stock_alert),
           is_active = COALESCE(?, is_active)
       WHERE id = ? AND shop_id = ?`,
      [
        body.name?.trim().slice(0, 120) || null,
        allowedCats.includes(body.category || '') ? body.category! : null,
        nextDescription,
        body.imageUrl !== undefined ? body.imageUrl?.trim() || null : existing.image_url,
        body.priceMxn !== undefined ? Math.max(0, Number(body.priceMxn)) : null,
        body.costMxn !== undefined
          ? body.costMxn === null
            ? null
            : Math.max(0, Number(body.costMxn))
          : existing.cost_mxn,
        nextTrack ? 1 : 0,
        body.stockQty !== undefined ? Math.max(0, Math.round(Number(body.stockQty))) : null,
        body.lowStockAlert !== undefined
          ? Math.max(0, Math.round(Number(body.lowStockAlert)))
          : null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        id,
        auth.shopId
      ]
    );
    return c.json({ ok: true, description: nextDescription });
  });

  app.patch('/api/panel/products/:id/stock', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (!planInfo.capabilities.allowInventory) {
      return c.json(
        { error: 'El control automático de inventario está disponible en Plan Pro ($150/mes).' },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as { delta?: number; stockQty?: number };
    const prodRes = await query<{ id: string; stock_qty: number }>(
      c.env.DB,
      `SELECT id, stock_qty FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, auth.shopId]
    );
    const prod = prodRes.rows[0];
    if (!prod) return c.json({ error: 'Producto no encontrado.' }, 404);

    const nextQty =
      body.stockQty !== undefined
        ? Math.max(0, Math.round(Number(body.stockQty) || 0))
        : Math.max(0, Number(prod.stock_qty || 0) + Math.round(Number(body.delta) || 0));

    await query(
      c.env.DB,
      `UPDATE products SET stock_qty = ?, track_inventory = 1 WHERE id = ? AND shop_id = ?`,
      [nextQty, id, auth.shopId]
    );
    return c.json({ ok: true, stockQty: nextQty });
  });

  app.delete('/api/panel/products/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const [usedAppt, usedPromo] = await Promise.all([
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM appointment_products WHERE product_id = ?`,
        [id]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count FROM promotions WHERE included_product_id = ?`,
        [id]
      )
    ]);

    if (Number(usedAppt.rows[0]?.count || 0) > 0 || Number(usedPromo.rows[0]?.count || 0) > 0) {
      await query(c.env.DB, `UPDATE products SET is_active = 0 WHERE id = ? AND shop_id = ?`, [
        id,
        auth.shopId
      ]);
      return c.json({ ok: true, archived: true });
    }

    await query(c.env.DB, `DELETE FROM products WHERE id = ? AND shop_id = ?`, [id, auth.shopId]);
    return c.json({ ok: true, archived: false });
  });

  // --- PROMOTIONS / COMBOS (Exclusive PRO) ---
  app.get('/api/panel/promotions', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const res = await query<{
      id: string;
      title: string;
      description: string | null;
      service_id: string;
      service_name: string;
      included_product_id: string | null;
      included_product_name: string | null;
      regular_price_mxn: number;
      promo_price_mxn: number;
      valid_days: string | null;
      valid_until: string | null;
      is_active: number;
    }>(
      c.env.DB,
      `SELECT pr.*, sv.name AS service_name, p.name AS included_product_name
       FROM promotions pr
       JOIN services sv ON sv.id = pr.service_id
       LEFT JOIN products p ON p.id = pr.included_product_id
       WHERE pr.shop_id = ?
       ORDER BY pr.is_active DESC, pr.created_at DESC`,
      [auth.shopId]
    );

    return c.json({
      promotions: res.rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        serviceId: r.service_id,
        serviceName: r.service_name,
        includedProductId: r.included_product_id,
        includedProductName: r.included_product_name,
        regularPriceMxn: Number(r.regular_price_mxn),
        promoPriceMxn: Number(r.promo_price_mxn),
        validDays: r.valid_days ? (JSON.parse(r.valid_days) as number[]) : null,
        validUntil: r.valid_until,
        isActive: Boolean(r.is_active)
      }))
    });
  });

  app.post('/api/panel/promotions', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (!planInfo.capabilities.allowPromotions) {
      return c.json(
        { error: 'Los combos y promociones están disponibles exclusivamente en Plan Pro ($150/mes).' },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      description?: string;
      serviceId?: string;
      includedProductId?: string | null;
      promoPriceMxn?: number;
      validDays?: number[] | null;
      validUntil?: string | null;
    };

    const title = body.title?.trim();
    const serviceId = body.serviceId?.trim();
    const promoPrice = Number(body.promoPriceMxn);
    if (!title || !serviceId || !Number.isFinite(promoPrice) || promoPrice <= 0) {
      return c.json({ error: 'Completa el título, servicio base y precio promo mayor a $0.' }, 400);
    }

    const svcRes = await query<{ price_mxn: number }>(
      c.env.DB,
      `SELECT price_mxn FROM services WHERE id = ? AND shop_id = ? LIMIT 1`,
      [serviceId, auth.shopId]
    );
    const svc = svcRes.rows[0];
    if (!svc) return c.json({ error: 'Servicio base no encontrado.' }, 404);

    let includedProductId: string | null = null;
    let prodPrice = 0;
    if (body.includedProductId?.trim()) {
      const pRes = await query<{ id: string; price_mxn: number }>(
        c.env.DB,
        `SELECT id, price_mxn FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
        [body.includedProductId.trim(), auth.shopId]
      );
      if (!pRes.rows[0]) return c.json({ error: 'Producto incluido no encontrado.' }, 404);
      includedProductId = pRes.rows[0].id;
      prodPrice = Number(pRes.rows[0].price_mxn);
    }

    const regularPrice = Number((Number(svc.price_mxn) + prodPrice).toFixed(2));
    if (promoPrice >= regularPrice) {
      return c.json(
        { error: `El precio del combo debe ser menor al precio regular ($${regularPrice} MXN).` },
        400
      );
    }
    const validDaysJson =
      Array.isArray(body.validDays) && body.validDays.length > 0
        ? JSON.stringify(body.validDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
        : null;

    const id = crypto.randomUUID();
    await query(
      c.env.DB,
      `INSERT INTO promotions (
         id, shop_id, title, description, service_id, included_product_id,
         regular_price_mxn, promo_price_mxn, valid_days, valid_until, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        auth.shopId,
        title.slice(0, 140),
        body.description?.trim().slice(0, 280) || null,
        serviceId,
        includedProductId,
        regularPrice,
        Number(promoPrice.toFixed(2)),
        validDaysJson,
        body.validUntil?.trim() || null
      ]
    );
    return c.json({ id }, 201);
  });

  app.on(['PUT', 'PATCH'], '/api/panel/promotions/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (!planInfo.capabilities.allowPromotions) {
      return c.json(
        { error: 'Los combos y promociones están disponibles exclusivamente en Plan Pro ($150/mes).' },
        403
      );
    }

    const id = c.req.param('id');
    const existingRes = await query<{
      id: string;
      description: string | null;
      valid_days: string | null;
      valid_until: string | null;
      is_active: number;
    }>(
      c.env.DB,
      `SELECT id, description, valid_days, valid_until, is_active
       FROM promotions WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, auth.shopId]
    );
    const existing = existingRes.rows[0];
    if (!existing) return c.json({ error: 'Promoción no encontrada.' }, 404);

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      description?: string | null;
      serviceId?: string;
      includedProductId?: string | null;
      promoPriceMxn?: number;
      validDays?: number[] | null;
      validUntil?: string | null;
      isActive?: boolean;
    };

    const title = body.title?.trim();
    const serviceId = body.serviceId?.trim();
    const promoPrice = Number(body.promoPriceMxn);
    if (!title || !serviceId || !Number.isFinite(promoPrice) || promoPrice <= 0) {
      return c.json({ error: 'Completa el título, servicio base y precio promo mayor a $0.' }, 400);
    }

    const svcRes = await query<{ price_mxn: number }>(
      c.env.DB,
      `SELECT price_mxn FROM services WHERE id = ? AND shop_id = ? LIMIT 1`,
      [serviceId, auth.shopId]
    );
    const svc = svcRes.rows[0];
    if (!svc) return c.json({ error: 'Servicio base no encontrado.' }, 404);

    let includedProductId: string | null = null;
    let prodPrice = 0;
    if (body.includedProductId?.trim()) {
      const pRes = await query<{ id: string; price_mxn: number }>(
        c.env.DB,
        `SELECT id, price_mxn FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
        [body.includedProductId.trim(), auth.shopId]
      );
      if (!pRes.rows[0]) return c.json({ error: 'Producto incluido no encontrado.' }, 404);
      includedProductId = pRes.rows[0].id;
      prodPrice = Number(pRes.rows[0].price_mxn);
    }

    const regularPrice = Number((Number(svc.price_mxn) + prodPrice).toFixed(2));
    if (promoPrice >= regularPrice) {
      return c.json(
        { error: `El precio del combo debe ser menor al precio regular ($${regularPrice} MXN).` },
        400
      );
    }

    const nextDescription =
      body.description !== undefined
        ? body.description?.trim().slice(0, 280) || null
        : existing.description;
    const nextValidDays =
      body.validDays !== undefined
        ? Array.isArray(body.validDays) && body.validDays.length > 0
          ? JSON.stringify(body.validDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
          : null
        : existing.valid_days;
    const nextValidUntil =
      body.validUntil !== undefined ? body.validUntil?.trim() || null : existing.valid_until;
    const nextIsActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;
    const normalizedPromoPrice = Number(promoPrice.toFixed(2));

    await query(
      c.env.DB,
      `UPDATE promotions
       SET title = ?, description = ?, service_id = ?, included_product_id = ?,
           regular_price_mxn = ?, promo_price_mxn = ?, valid_days = ?, valid_until = ?, is_active = ?
       WHERE id = ? AND shop_id = ?`,
      [
        title.slice(0, 140),
        nextDescription,
        serviceId,
        includedProductId,
        regularPrice,
        normalizedPromoPrice,
        nextValidDays,
        nextValidUntil,
        nextIsActive,
        id,
        auth.shopId
      ]
    );
    return c.json({ ok: true, id, regularPriceMxn: regularPrice, promoPriceMxn: normalizedPromoPrice });
  });

  app.delete('/api/panel/promotions/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    await query(c.env.DB, `DELETE FROM promotions WHERE id = ? AND shop_id = ?`, [
      id,
      auth.shopId
    ]);
    return c.json({ ok: true });
  });

  // --- BLOCKED PHONES (Anti-Spam PRO) ---
  app.get('/api/panel/blocked-phones', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const res = await query<{ phone: string; reason: string | null; created_at: string }>(
      c.env.DB,
      `SELECT phone, reason, created_at FROM blocked_phones WHERE shop_id = ? ORDER BY created_at DESC`,
      [auth.shopId]
    );
    return c.json({ blockedPhones: res.rows });
  });

  app.post('/api/panel/blocked-phones', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (!planInfo.capabilities.allowNoShowDetector) {
      return c.json(
        { error: 'El bloqueo de números y detector No-Show están disponibles en Plan Pro ($150/mes).' },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as { phone?: string; reason?: string };
    const phone = normalizePhone10(body.phone || '');
    if (phone.length !== 10) {
      return c.json({ error: 'Teléfono a 10 dígitos inválido.' }, 400);
    }

    await query(
      c.env.DB,
      `INSERT OR REPLACE INTO blocked_phones (shop_id, phone, reason) VALUES (?, ?, ?)`,
      [auth.shopId, phone, body.reason?.trim() || 'Bloqueado desde agenda']
    );
    return c.json({ ok: true, phone }, 201);
  });

  app.delete('/api/panel/blocked-phones/:phone', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const phone = normalizePhone10(c.req.param('phone') || '');
    await query(c.env.DB, `DELETE FROM blocked_phones WHERE shop_id = ? AND phone = ?`, [
      auth.shopId,
      phone
    ]);
    return c.json({ ok: true });
  });

  // --- SCHEDULES ---
  app.get('/api/panel/schedules', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const res = await query<{
      day_of_week: number;
      open_time: string;
      close_time: string;
      break_start: string | null;
      break_end: string | null;
      is_closed: number;
    }>(
      c.env.DB,
      `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
       FROM shop_schedules WHERE shop_id = ? ORDER BY day_of_week ASC`,
      [auth.shopId]
    );
    return c.json({
      schedules: res.rows.map((sc) => ({
        ...sc,
        is_closed: Boolean(sc.is_closed)
      }))
    });
  });

  app.put('/api/panel/schedules', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      schedules?: Array<{
        day_of_week: number;
        open_time: string;
        close_time: string;
        break_start?: string | null;
        break_end?: string | null;
        is_closed: boolean;
      }>;
    };

    if (!Array.isArray(body.schedules)) {
      return c.json({ error: 'Formato de horarios inválido.' }, 400);
    }

    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    for (const s of body.schedules) {
      if (s.day_of_week < 0 || s.day_of_week > 6) continue;
      const openTime = (s.open_time || '10:00').trim();
      const closeTime = (s.close_time || '20:00').trim();
      const isClosed = Boolean(s.is_closed);
      const breakStart = !isClosed && s.break_start?.trim() ? s.break_start.trim() : null;
      const breakEnd = !isClosed && s.break_end?.trim() ? s.break_end.trim() : null;

      if (!isClosed) {
        if (!timeRe.test(openTime) || !timeRe.test(closeTime)) {
          return c.json({ error: 'Formato de hora inválido (usa HH:MM).' }, 400);
        }
        const openMin = parseTimeToMinutes(openTime);
        const closeMin = parseTimeToMinutes(closeTime);
        if (openMin >= closeMin) {
          return c.json({ error: 'La hora de apertura debe ser menor a la hora de cierre.' }, 400);
        }
        if ((breakStart && !breakEnd) || (!breakStart && breakEnd)) {
          return c.json(
            { error: 'Indica tanto el inicio como el fin de la hora de comida.' },
            400
          );
        }
        if (breakStart && breakEnd) {
          if (!timeRe.test(breakStart) || !timeRe.test(breakEnd)) {
            return c.json({ error: 'Formato inválido para la hora de comida (usa HH:MM).' }, 400);
          }
          const breakStartMin = parseTimeToMinutes(breakStart);
          const breakEndMin = parseTimeToMinutes(breakEnd);
          if (!(openMin < breakStartMin && breakStartMin < breakEndMin && breakEndMin < closeMin)) {
            return c.json(
              {
                error:
                  'La hora de comida debe estar dentro del horario laboral y el inicio debe ser anterior al fin.'
              },
              400
            );
          }
        }
      }

      statements.push({
        sql: `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (shop_id, day_of_week)
              DO UPDATE SET open_time = excluded.open_time,
                            close_time = excluded.close_time,
                            break_start = excluded.break_start,
                            break_end = excluded.break_end,
                            is_closed = excluded.is_closed`,
        params: [auth.shopId, s.day_of_week, openTime, closeTime, breakStart, breakEnd, isClosed ? 1 : 0]
      });
    }
    await batch(c.env.DB, statements);

    return c.json({ ok: true });
  });

  // --- CAJA REGISTRADORA (Diario en FREE, Semanal en BASIC, Mensual/Anual/Comisiones/CSV en PRO) ---
  app.get('/api/panel/cash/summary', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const rawPeriod = (c.req.query('period') || 'today').toLowerCase();
    const period: CashPeriod = ['today', 'week', 'month', 'year'].includes(rawPeriod)
      ? (rawPeriod as CashPeriod)
      : 'today';

    const shopTierRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopTierRes.rows[0] || {}, getGdlNow().date);

    if (!planInfo.capabilities.cashPeriods.includes(period)) {
      const msg =
        period === 'week'
          ? 'El resumen semanal está disponible en Plan Básico ($50/mes) y Plan Pro ($150/mes).'
          : 'El historial mensual, anual y comisiones por barbero están disponibles en Plan Pro ($150/mes).';
      return c.json({ error: msg }, 403);
    }

    const summary = await getCashSummaryOp(c.env.DB, auth.shopId!, period);
    return c.json({
      ...summary,
      effectivePlanTier: planInfo.effectiveTier,
      staffBreakdown: planInfo.capabilities.allowStaffCommissions
        ? summary.staffBreakdown
        : summary.staffBreakdown.filter((s) => s.canCollect),
      expenseByCategory: planInfo.effectiveTier === 'PRO' ? summary.expenseByCategory : [],
      topProducts: planInfo.effectiveTier === 'PRO' ? summary.topProducts : []
    });
  });

  app.get('/api/panel/cash/export.csv', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const rawPeriod = (c.req.query('period') || 'month').toLowerCase();
    const period: CashPeriod = ['today', 'week', 'month', 'year'].includes(rawPeriod)
      ? (rawPeriod as CashPeriod)
      : 'month';

    const shopTierRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const planInfo = resolveEffectivePlan(shopTierRes.rows[0] || {}, getGdlNow().date);
    if (!planInfo.capabilities.allowCsvExport) {
      return c.json(
        { error: 'La exportación a Excel/CSV es exclusiva del Plan Pro ($150/mes).' },
        403
      );
    }

    const summary = await getCashSummaryOp(c.env.DB, auth.shopId!, period);
    const lines = [
      ['Fecha', 'Hora', 'Tipo', 'Caja', 'Categoria', 'Concepto', 'Barbero', 'Metodo', 'Monto_MXN'].join(
        ','
      )
    ];
    for (const m of summary.movements) {
      lines.push(
        [
          csvEscape(m.localDate),
          csvEscape(m.occurredTimeGdl || ''),
          csvEscape(m.type === 'IN' ? 'Entrada' : 'Salida'),
          csvEscape(m.staffCanCollect ? 'Socio aparte' : 'Principal'),
          csvEscape(m.category),
          csvEscape(m.concept),
          csvEscape(m.staffName || ''),
          csvEscape(m.paymentMethod),
          csvEscape(m.amountMxn)
        ].join(',')
      );
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    return new Response(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="kortea-caja-${period}-${summary.date}.csv"`
      }
    });
  });

  app.post('/api/panel/cash/walk-in', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      items?: CartSaleItemInput[];
      concept?: string;
      amountMxn?: number;
      paymentMethod?: string;
      category?: string;
      productId?: string;
      qty?: number;
      staffId?: string;
    };

    try {
      if (Array.isArray(body.items) && body.items.length > 0) {
        const saved = await recordCartSaleOp(c.env.DB, {
          shopId: auth.shopId!,
          items: body.items,
          paymentMethod: body.paymentMethod,
          staffId: body.staffId
        });
        return c.json(saved, 201);
      }

      const saved = await recordWalkInOp(c.env.DB, {
        shopId: auth.shopId!,
        concept: body.concept,
        amountMxn: body.amountMxn,
        paymentMethod: body.paymentMethod,
        category: body.category,
        productId: body.productId,
        qty: body.qty,
        staffId: body.staffId
      });
      return c.json(saved, 201);
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400 | 404);
      }
      throw err;
    }
  });

  app.post('/api/panel/cash/expense', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as {
      concept?: string;
      amountMxn?: number;
      category?: string;
      paymentMethod?: string;
    };

    try {
      const saved = await recordExpenseOp(c.env.DB, {
        shopId: auth.shopId!,
        concept: body.concept,
        amountMxn: body.amountMxn,
        category: body.category,
        paymentMethod: body.paymentMethod
      });
      return c.json({ id: saved.id, localDate: saved.localDate }, 201);
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400);
      }
      throw err;
    }
  });

  app.delete('/api/panel/cash/:id', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const todayGdl = getGdlNow().date;

    const res = await query<{ id: string }>(
      c.env.DB,
      `DELETE FROM cash_movements WHERE id = ? AND shop_id = ? AND local_date = ? RETURNING id`,
      [id, auth.shopId, todayGdl]
    );
    if (res.rows.length === 0) {
      return c.json({ error: 'Movimiento no encontrado o no pertenece al día de hoy.' }, 404);
    }

    return c.json({ ok: true });
  });
}
