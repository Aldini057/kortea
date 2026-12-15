import type { Hono } from 'hono';
import { nowIso, query, type Env } from '../db.js';
import { requireClientAuth } from '../auth.js';
import { notifyShopNewAppointmentTelegram } from '../telegram.js';
import { ZMG_ZONES } from '../../shared/zmgZones.js';
import {
  calculateAvailableSlots,
  getDayOfWeekFromDateStr,
  getGdlNow,
  type BusyApptRow,
  type ScheduleRow
} from '../slots.js';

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

export function registerPublicRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get('/api/public/zones', (c) => {
    return c.json({ zones: ZMG_ZONES, todayGdl: getGdlNow().date });
  });

  app.get('/api/public/shops', async (c) => {
    const qParams = c.req.query();

    const conditions: string[] = ['s.is_published = 1'];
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

    const sql = `
      SELECT
        s.id, s.slug, s.name, s.category, s.plan_tier, s.is_verified,
        s.municipality, s.neighborhood, s.address_line, s.slot_interval_min,
        s.closed_today_override,
        (SELECT MIN(price_mxn) FROM services sv WHERE sv.shop_id = s.id AND sv.is_active = 1) AS min_price_mxn,
        (SELECT MIN(duration_min) FROM services sv WHERE sv.shop_id = s.id AND sv.is_active = 1) AS min_duration_min
      FROM shops s
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE s.plan_tier WHEN 'PRO' THEN 1 WHEN 'BASIC' THEN 2 ELSE 3 END ASC,
        s.is_verified DESC,
        s.created_at ASC
      LIMIT 40
    `;

    const shopsRes = await query<{
      id: string;
      slug: string;
      name: string;
      category: string;
      plan_tier: string;
      is_verified: number;
      municipality: string;
      neighborhood: string;
      address_line: string;
      slot_interval_min: number;
      closed_today_override: string | null;
      min_price_mxn: number | null;
      min_duration_min: number | null;
    }>(c.env.DB, sql, values);

    const nowGdl = getGdlNow();
    const shopIds = shopsRes.rows.map((s) => s.id);

    const schedulesByShop = new Map<string, ScheduleRow>();
    const apptsByShop = new Map<string, BusyApptRow[]>();

    if (shopIds.length > 0) {
      const [schedRes, apptRes] = await Promise.all([
        query<RawScheduleRow & { shop_id: string }>(
          c.env.DB,
          `SELECT shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed
           FROM shop_schedules
           WHERE day_of_week = ?`,
          [nowGdl.dayOfWeek]
        ),
        query<BusyApptRow & { shop_id: string }>(
          c.env.DB,
          `SELECT shop_id, appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
           FROM appointments
           WHERE (appointment_date = ? OR proposed_date = ?)
             AND status IN ('PENDING', 'CONFIRMED', 'COUNTER_PROPOSED')`,
          [nowGdl.date, nowGdl.date]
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
    }

    const enriched = shopsRes.rows
      .map((s) => {
        const sched = schedulesByShop.get(s.id);
        const calc = calculateAvailableSlots({
          targetDate: nowGdl.date,
          durationMin: s.min_duration_min || 30,
          intervalMin: s.slot_interval_min,
          closedTodayOverride: s.closed_today_override,
          schedule: sched,
          appointments: apptsByShop.get(s.id) || [],
          nowGdl
        });

        return {
          id: s.id,
          slug: s.slug,
          name: s.name,
          category: s.category,
          planTier: s.plan_tier,
          isVerified: Boolean(s.is_verified),
          municipality: s.municipality,
          neighborhood: s.neighborhood,
          addressLine: s.address_line,
          minPriceMxn: s.min_price_mxn !== null && s.min_price_mxn !== undefined ? Number(s.min_price_mxn) : 150,
          slotsToday: calc.slots.length,
          closedReason: calc.closedReason,
          todayHours:
            sched && !sched.is_closed ? `${sched.open_time} - ${sched.close_time}` : null
        };
      })
      .filter((item) => (qParams.openToday === 'true' ? item.slotsToday > 0 : true));

    return c.json({ shops: enriched, todayGdl: nowGdl.date });
  });

  app.get('/api/public/shops/:slug', async (c) => {
    const slug = c.req.param('slug');
    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      category: string;
      plan_tier: string;
      is_verified: number;
      municipality: string;
      neighborhood: string;
      address_line: string;
      maps_url: string | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, phone_whatsapp, description, slot_interval_min, closed_today_override
       FROM shops
       WHERE slug = ? AND is_published = 1
       LIMIT 1`,
      [slug]
    );

    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado en Kortea.' }, 404);
    }

    const [servicesRes, staffRes, schedulesRes] = await Promise.all([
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
         ORDER BY sort_order ASC, price_mxn ASC`,
        [shop.id]
      ),
      query<{ id: string; display_name: string }>(
        c.env.DB,
        `SELECT id, display_name FROM shop_staff WHERE shop_id = ? AND is_active = 1 ORDER BY is_owner_chair DESC, created_at ASC`,
        [shop.id]
      ),
      query<RawScheduleRow>(
        c.env.DB,
        `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
         FROM shop_schedules
         WHERE shop_id = ?
         ORDER BY day_of_week ASC`,
        [shop.id]
      )
    ]);

    const nowGdl = getGdlNow();
    return c.json({
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        category: shop.category,
        planTier: shop.plan_tier,
        isVerified: Boolean(shop.is_verified),
        municipality: shop.municipality,
        neighborhood: shop.neighborhood,
        addressLine: shop.address_line,
        mapsUrl: shop.maps_url,
        phoneWhatsapp: shop.phone_whatsapp,
        description: shop.description,
        isClosedRestOfToday: shop.closed_today_override === nowGdl.date
      },
      services: servicesRes.rows.map((sv) => ({
        id: sv.id,
        name: sv.name,
        description: sv.description,
        durationMin: sv.duration_min,
        priceMxn: Number(sv.price_mxn)
      })),
      staff: staffRes.rows.map((st) => ({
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
      slot_interval_min: number;
      closed_today_override: string | null;
    }>(
      c.env.DB,
      `SELECT id, slot_interval_min, closed_today_override FROM shops WHERE slug = ?`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    let durationMin = 30;
    if (q.serviceId) {
      const svcRes = await query<{ duration_min: number }>(
        c.env.DB,
        `SELECT duration_min FROM services WHERE id = ? AND shop_id = ?`,
        [q.serviceId, shop.id]
      );
      if (svcRes.rows[0]) durationMin = svcRes.rows[0].duration_min;
    }

    let staffId = q.staffId;
    if (!staffId) {
      const stRes = await query<{ id: string }>(
        c.env.DB,
        `SELECT id FROM shop_staff WHERE shop_id = ? AND is_active = 1 ORDER BY is_owner_chair DESC LIMIT 1`,
        [shop.id]
      );
      staffId = stRes.rows[0]?.id;
    }

    const dow = getDayOfWeekFromDateStr(targetDate);
    const schedRes = await query<RawScheduleRow>(
      c.env.DB,
      `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
       FROM shop_schedules WHERE shop_id = ? AND day_of_week = ? LIMIT 1`,
      [shop.id, dow]
    );

    const apptsRes = staffId
      ? await query<BusyApptRow>(
          c.env.DB,
          `SELECT appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
           FROM appointments
           WHERE shop_id = ? AND staff_id = ?
             AND (appointment_date = ? OR proposed_date = ?)
             AND status IN ('PENDING', 'CONFIRMED', 'COUNTER_PROPOSED')`,
          [shop.id, staffId, targetDate, targetDate]
        )
      : { rows: [] };

    const result = calculateAvailableSlots({
      targetDate,
      durationMin,
      intervalMin: shop.slot_interval_min,
      closedTodayOverride: shop.closed_today_override,
      schedule: normalizeScheduleRow(schedRes.rows[0]),
      appointments: apptsRes.rows,
      nowGdl
    });

    return c.json({
      date: targetDate,
      staffId,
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
      slot_interval_min: number;
      closed_today_override: string | null;
      telegram_chat_id: string | null;
    }>(
      c.env.DB,
      `SELECT id, name, slot_interval_min, closed_today_override, telegram_chat_id FROM shops WHERE slug = ?`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) return c.json({ error: 'Negocio no encontrado.' }, 404);

    const svcRes = await query<{ id: string; name: string; duration_min: number; price_mxn: number }>(
      c.env.DB,
      `SELECT id, name, duration_min, price_mxn FROM services WHERE id = ? AND shop_id = ? AND is_active = 1`,
      [serviceId, shop.id]
    );
    const service = svcRes.rows[0];
    if (!service) return c.json({ error: 'Servicio no disponible.' }, 404);

    let staffId = body.staffId?.trim();
    if (!staffId) {
      const stRes = await query<{ id: string }>(
        c.env.DB,
        `SELECT id FROM shop_staff WHERE shop_id = ? AND is_active = 1 ORDER BY is_owner_chair DESC LIMIT 1`,
        [shop.id]
      );
      staffId = stRes.rows[0]?.id;
    }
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

    // Re-verify slot availability to prevent double-booking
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
        `SELECT appointment_date, start_time, end_time, status, proposed_date, proposed_start_time, proposed_end_time, created_at
         FROM appointments
         WHERE shop_id = ? AND staff_id = ?
           AND (appointment_date = ? OR proposed_date = ?)
           AND status IN ('PENDING', 'CONFIRMED', 'COUNTER_PROPOSED')`,
        [shop.id, staffId, date, date]
      )
    ]);

    const check = calculateAvailableSlots({
      targetDate: date,
      durationMin: service.duration_min,
      intervalMin: shop.slot_interval_min,
      closedTodayOverride: shop.closed_today_override,
      schedule: normalizeScheduleRow(schedRes.rows[0]),
      appointments: apptsRes.rows
    });

    const chosenSlot = check.slots.find((s) => s.startTime === startTime);
    if (!chosenSlot) {
      return c.json(
        {
          error: 'Ese horario acaba de ocuparse o el local cerró hoy. Elige otro bloque disponible.'
        },
        409
      );
    }

    const apptId = crypto.randomUUID();
    await query(
      c.env.DB,
      `INSERT INTO appointments (id, shop_id, staff_id, service_id, client_user_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, client_ack_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING')`,
      [
        apptId,
        shop.id,
        staffId,
        service.id,
        clientUser.id,
        clientName,
        clientPhone,
        clientNotes,
        date,
        chosenSlot.startTime,
        chosenSlot.endTime,
        Number(service.price_mxn)
      ]
    );

    if (shop.telegram_chat_id && c.env.TELEGRAM_BOT_TOKEN?.trim()) {
      const tgPromise = notifyShopNewAppointmentTelegram(c.env, {
        chatId: shop.telegram_chat_id,
        shopName: shop.name,
        appointmentId: apptId,
        clientName,
        clientPhone,
        clientNotes,
        serviceName: service.name,
        quotedTotalMxn: Number(service.price_mxn),
        date,
        startTime: chosenSlot.startTime,
        endTime: chosenSlot.endTime
      });
      try {
        c.executionCtx.waitUntil(tgPromise);
      } catch {
        void tgPromise;
      }
    }

    return c.json(
      {
        id: apptId,
        status: 'PENDING',
        date,
        startTime: chosenSlot.startTime,
        endTime: chosenSlot.endTime
      },
      201
    );
  });

  app.get('/api/public/appointments/:id', async (c) => {
    const id = c.req.param('id');
    const res = await query<{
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
         s.name AS shop_name, s.slug AS shop_slug, s.address_line AS shop_address,
         s.maps_url AS shop_maps_url, s.phone_whatsapp AS shop_phone,
         sv.name AS service_name, sv.duration_min AS service_duration,
         st.display_name AS staff_name
       FROM appointments a
       JOIN shops s ON s.id = a.shop_id
       JOIN services sv ON sv.id = a.service_id
       JOIN shop_staff st ON st.id = a.staff_id
       WHERE a.id = ?
       LIMIT 1`,
      [id]
    );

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
