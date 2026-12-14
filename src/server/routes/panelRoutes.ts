import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { query, withTransaction } from '../db.js';
import { requireOwnerAuth } from '../auth.js';
import { addDaysToDateStr, getGdlNow, minutesToTime, parseTimeToMinutes } from '../slots.js';

class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

function formatTimestampTimeGdl(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${hour}:${map.minute}`;
}

async function completeAppointmentTx(params: {
  shopId: string;
  appointmentId: string;
  finalAmountMxn?: number;
  paymentMethod?: string;
  extraNote?: string;
}): Promise<{ status: 'COMPLETED'; amountMxn: number; paymentMethod: string }> {
  const apptRes = await query<{
    id: string;
    status: string;
    quoted_total_mxn: string;
    client_name: string;
    staff_id: string;
    service_name: string;
  }>(
    `SELECT a.id, a.status, a.quoted_total_mxn, a.client_name, a.staff_id,
            sv.name AS service_name
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     WHERE a.id = $1 AND a.shop_id = $2
     LIMIT 1`,
    [params.appointmentId, params.shopId]
  );

  const appt = apptRes.rows[0];
  if (!appt) {
    throw new HttpError(404, 'Cita no encontrada en tu negocio.');
  }
  if (['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(appt.status)) {
    throw new HttpError(400, 'No se puede cobrar una cita cancelada o rechazada.');
  }

  const rawFinal = params.finalAmountMxn;
  const parsedAmount =
    rawFinal !== undefined && Number.isFinite(Number(rawFinal)) && Number(rawFinal) > 0
      ? Number(Number(rawFinal).toFixed(2))
      : Number(appt.quoted_total_mxn);

  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';
  const extraNote = params.extraNote?.trim();
  const concept =
    `Cita: ${appt.client_name} (${appt.service_name})${extraNote ? ` + ${extraNote}` : ''}`.slice(
      0,
      140
    );
  const todayGdl = getGdlNow().date;

  await withTransaction(async (txQuery) => {
    await txQuery(
      `UPDATE appointments
       SET status = 'COMPLETED', quoted_total_mxn = $1, responded_at = NOW()
       WHERE id = $2 AND shop_id = $3`,
      [parsedAmount, params.appointmentId, params.shopId]
    );

    if (parsedAmount > 0) {
      await txQuery(
        `INSERT INTO cash_movements (id, shop_id, staff_id, appointment_id, movement_type, source_category, concept, amount_mxn, payment_method, local_date)
         VALUES ($1, $2, $3, $4, 'IN', 'APPOINTMENT', $5, $6, $7, $8)
         ON CONFLICT (appointment_id) DO UPDATE
           SET amount_mxn = EXCLUDED.amount_mxn,
               payment_method = EXCLUDED.payment_method,
               concept = EXCLUDED.concept,
               local_date = EXCLUDED.local_date`,
        [
          crypto.randomUUID(),
          params.shopId,
          appt.staff_id,
          appt.id,
          concept,
          parsedAmount,
          method,
          todayGdl
        ]
      );
    }
  });

  return { status: 'COMPLETED', amountMxn: parsedAmount, paymentMethod: method };
}

export async function registerPanelRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/panel/overview', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const q = request.query as { date?: string };
    const nowGdl = getGdlNow();
    const targetDate = q.date?.trim() || nowGdl.date;

    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      category: string;
      plan_tier: string;
      is_verified: boolean;
      municipality: string;
      neighborhood: string;
      address_line: string;
      maps_url: string | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      closed_today_override: string | null;
      loyalty_target_visits: number;
      loyalty_enabled: boolean;
      loyalty_reward_text: string | null;
    }>(`SELECT * FROM shops WHERE id = $1 LIMIT 1`, [auth.shopId]);

    const shop = shopRes.rows[0];
    if (!shop) return reply.code(404).send({ error: 'Negocio no encontrado.' });

    const qrRes = await query<{ code: string; scans_count: number }>(
      `SELECT code, scans_count FROM qr_codes WHERE shop_id = $1 LIMIT 1`,
      [shop.id]
    );
    const qrRow = qrRes.rows[0] || null;

    const protocol = (request.headers['x-forwarded-proto'] as string) || request.protocol || 'https';
    const host = request.headers.host || 'localhost:3000';
    const baseUrl = `${protocol}://${host}`;
    const publicUrl = `${baseUrl}/${shop.slug}`;
    const qrTargetUrl = qrRow ? `${baseUrl}/q/${qrRow.code}` : publicUrl;
    const qrDataUrl = await QRCode.toDataURL(qrTargetUrl, {
      width: 420,
      margin: 2,
      color: { dark: '#1c1917', light: '#ffffff' }
    });

    const pendingRes = await query<{
      id: string;
      client_name: string;
      client_phone: string;
      client_notes: string | null;
      appointment_date: string;
      start_time: string;
      end_time: string;
      quoted_total_mxn: string;
      status: string;
      proposed_date: string | null;
      proposed_start_time: string | null;
      service_name: string;
      service_duration: number;
      staff_name: string;
      created_at: string;
      is_registered_client: boolean;
      completed_visits_count: number;
    }>(
      `SELECT
         a.id, a.client_name, a.client_phone, a.client_notes,
         a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
         a.status, a.proposed_date, a.proposed_start_time, a.created_at,
         sv.name AS service_name, sv.duration_min AS service_duration,
         st.display_name AS staff_name,
         (a.client_user_id IS NOT NULL) AS is_registered_client,
         (SELECT COUNT(*)::int FROM appointments prev
          WHERE prev.shop_id = a.shop_id AND prev.status = 'COMPLETED'
            AND ((a.client_user_id IS NOT NULL AND prev.client_user_id = a.client_user_id)
                 OR prev.client_phone = a.client_phone)) AS completed_visits_count
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       JOIN shop_staff st ON st.id = a.staff_id
       WHERE a.shop_id = $1 AND a.status IN ('PENDING', 'COUNTER_PROPOSED')
         AND a.appointment_date >= $2
       ORDER BY a.appointment_date ASC, a.start_time ASC`,
      [shop.id, nowGdl.date]
    );

    const dayRes = await query<{
      id: string;
      client_name: string;
      client_phone: string;
      client_notes: string | null;
      appointment_date: string;
      start_time: string;
      end_time: string;
      quoted_total_mxn: string;
      status: string;
      rejection_reason: string | null;
      service_name: string;
      service_duration: number;
      staff_name: string;
      is_registered_client: boolean;
      completed_visits_count: number;
    }>(
      `SELECT
         a.id, a.client_name, a.client_phone, a.client_notes,
         a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
         a.status, a.rejection_reason,
         sv.name AS service_name, sv.duration_min AS service_duration,
         st.display_name AS staff_name,
         (a.client_user_id IS NOT NULL) AS is_registered_client,
         (SELECT COUNT(*)::int FROM appointments prev
          WHERE prev.shop_id = a.shop_id AND prev.status = 'COMPLETED'
            AND ((a.client_user_id IS NOT NULL AND prev.client_user_id = a.client_user_id)
                 OR prev.client_phone = a.client_phone)) AS completed_visits_count
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       JOIN shop_staff st ON st.id = a.staff_id
       WHERE a.shop_id = $1 AND a.appointment_date = $2
       ORDER BY a.start_time ASC`,
      [shop.id, targetDate]
    );

    return {
      todayGdl: nowGdl.date,
      selectedDate: targetDate,
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        category: shop.category,
        planTier: shop.plan_tier,
        isVerified: shop.is_verified,
        municipality: shop.municipality,
        neighborhood: shop.neighborhood,
        addressLine: shop.address_line,
        mapsUrl: shop.maps_url,
        phoneWhatsapp: shop.phone_whatsapp,
        description: shop.description,
        slotIntervalMin: shop.slot_interval_min,
        isClosedRestOfToday: shop.closed_today_override === nowGdl.date,
        loyaltyTargetVisits: shop.loyalty_target_visits || 9,
        loyaltyEnabled: Boolean(shop.loyalty_enabled),
        loyaltyRewardText: shop.loyalty_reward_text || '10° corte gratis'
      },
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
        createdAt: r.created_at,
        isRegisteredClient: Boolean(r.is_registered_client),
        completedVisitsCount: Number(r.completed_visits_count) || 0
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
        isRegisteredClient: Boolean(r.is_registered_client),
        completedVisitsCount: Number(r.completed_visits_count) || 0
      }))
    };
  });

  app.patch('/api/panel/appointments/:id/decision', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const { id } = request.params as { id: string };
    const body = request.body as {
      action?: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'CANCEL' | 'NO_SHOW' | 'COMPLETE';
      reason?: string;
      closeRestOfToday?: boolean;
      proposedDate?: string;
      proposedStartTime?: string;
      finalAmountMxn?: number;
      paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
      extraNote?: string;
    };

    if (body.action === 'COMPLETE') {
      try {
        return await completeAppointmentTx({
          shopId: auth.shopId!,
          appointmentId: id,
          finalAmountMxn: body.finalAmountMxn,
          paymentMethod: body.paymentMethod,
          extraNote: body.extraNote
        });
      } catch (err) {
        if (err instanceof HttpError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    }

    const apptRes = await query<{
      id: string;
      appointment_date: string;
      duration_min: number;
    }>(
      `SELECT a.id, a.appointment_date, sv.duration_min
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       WHERE a.id = $1 AND a.shop_id = $2
       LIMIT 1`,
      [id, auth.shopId]
    );
    const appt = apptRes.rows[0];
    if (!appt) return reply.code(404).send({ error: 'Cita no encontrada en tu negocio.' });

    const nowGdl = getGdlNow();

    if (body.action === 'ACCEPT') {
      await query(
        `UPDATE appointments SET status = 'CONFIRMED', responded_at = NOW() WHERE id = $1`,
        [id]
      );
      return { status: 'CONFIRMED' };
    }

    if (body.action === 'REJECT') {
      const reason = body.reason?.trim() || 'Horario no disponible por el momento.';
      await query(
        `UPDATE appointments SET status = 'REJECTED', rejection_reason = $1, responded_at = NOW() WHERE id = $2`,
        [reason, id]
      );
      if (body.closeRestOfToday) {
        await query(`UPDATE shops SET closed_today_override = $1 WHERE id = $2`, [
          nowGdl.date,
          auth.shopId
        ]);
      }
      return { status: 'REJECTED', closedRestOfToday: Boolean(body.closeRestOfToday) };
    }

    if (body.action === 'COUNTER') {
      const proposedDate = body.proposedDate?.trim() || appt.appointment_date;
      const proposedStart = body.proposedStartTime?.trim();
      if (!proposedStart) {
        return reply.code(400).send({ error: 'Indica la nueva hora sugerida (HH:MM).' });
      }
      const proposedEnd = minutesToTime(parseTimeToMinutes(proposedStart) + appt.duration_min);
      await query(
        `UPDATE appointments
         SET status = 'COUNTER_PROPOSED', proposed_date = $1, proposed_start_time = $2, proposed_end_time = $3, responded_at = NOW()
         WHERE id = $4`,
        [proposedDate, proposedStart, proposedEnd, id]
      );
      return { status: 'COUNTER_PROPOSED', proposedDate, proposedStartTime: proposedStart };
    }

    if (body.action === 'CANCEL' || body.action === 'NO_SHOW') {
      await query(`UPDATE appointments SET status = $1, responded_at = NOW() WHERE id = $2`, [
        body.action,
        id
      ]);
      return { status: body.action };
    }

    return reply.code(400).send({ error: 'Acción no válida.' });
  });

  app.post('/api/panel/appointments/:id/complete', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const { id } = request.params as { id: string };
    const body = (request.body || {}) as {
      finalAmountMxn?: number;
      paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
      extraNote?: string;
    };

    try {
      return await completeAppointmentTx({
        shopId: auth.shopId!,
        appointmentId: id,
        finalAmountMxn: body.finalAmountMxn,
        paymentMethod: body.paymentMethod,
        extraNote: body.extraNote
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/api/panel/toggle-close-today', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const nowGdl = getGdlNow();
    const shopRes = await query<{ closed_today_override: string | null }>(
      `SELECT closed_today_override FROM shops WHERE id = $1`,
      [auth.shopId]
    );
    const currentlyClosed = shopRes.rows[0]?.closed_today_override === nowGdl.date;
    const nextValue = currentlyClosed ? null : nowGdl.date;

    await query(`UPDATE shops SET closed_today_override = $1 WHERE id = $2`, [nextValue, auth.shopId]);
    return { isClosedRestOfToday: !currentlyClosed };
  });

  app.put('/api/panel/profile', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const currentRes = await query<{
      id: string;
      name: string;
      category: string;
      municipality: string;
      neighborhood: string;
      address_line: string;
      maps_url: string | null;
      phone_whatsapp: string;
      description: string | null;
      slot_interval_min: number;
      loyalty_enabled: boolean;
      loyalty_target_visits: number;
      loyalty_reward_text: string | null;
    }>(`SELECT * FROM shops WHERE id = $1 LIMIT 1`, [auth.shopId]);

    const current = currentRes.rows[0];
    if (!current) {
      return reply.code(404).send({ error: 'Negocio no encontrado.' });
    }

    const body = (request.body || {}) as {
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
    };

    const name = body.name !== undefined ? body.name.trim() : current.name;
    if (!name) return reply.code(400).send({ error: 'El nombre del negocio es obligatorio.' });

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

    await query(
      `UPDATE shops
       SET name = $1, category = $2, municipality = $3, neighborhood = $4,
           address_line = $5, maps_url = $6, phone_whatsapp = $7, description = $8,
           slot_interval_min = $9, loyalty_enabled = $10,
           loyalty_target_visits = $11, loyalty_reward_text = $12
       WHERE id = $13`,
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
        loyaltyEnabled,
        loyaltyTarget,
        loyaltyRewardText,
        auth.shopId
      ]
    );

    return { ok: true };
  });

  app.get('/api/panel/services', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const res = await query<{
      id: string;
      name: string;
      description: string | null;
      duration_min: number;
      price_mxn: string;
      is_active: boolean;
    }>(
      `SELECT id, name, description, duration_min, price_mxn, is_active
       FROM services WHERE shop_id = $1 ORDER BY sort_order ASC, price_mxn ASC`,
      [auth.shopId]
    );

    return {
      services: res.rows.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMin: s.duration_min,
        priceMxn: Number(s.price_mxn),
        isActive: s.is_active
      }))
    };
  });

  app.post('/api/panel/services', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
      name?: string;
      description?: string;
      durationMin?: number;
      priceMxn?: number;
    };

    const name = body.name?.trim();
    const durationMin = Math.max(15, Math.min(180, Number(body.durationMin) || 30));
    const priceMxn = Math.max(0, Number(body.priceMxn) || 0);
    if (!name) return reply.code(400).send({ error: 'Escribe el nombre del servicio.' });

    const id = crypto.randomUUID();
    await query(
      `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, 10)`,
      [id, auth.shopId, name, body.description?.trim() || null, durationMin, priceMxn]
    );
    return reply.code(201).send({ id });
  });

  app.put('/api/panel/services/:id', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const { id } = request.params as { id: string };
    const body = request.body as {
      name?: string;
      description?: string;
      durationMin?: number;
      priceMxn?: number;
      isActive?: boolean;
    };

    await query(
      `UPDATE services
       SET name = COALESCE($1, name),
           description = $2,
           duration_min = COALESCE($3, duration_min),
           price_mxn = COALESCE($4, price_mxn),
           is_active = COALESCE($5, is_active)
       WHERE id = $6 AND shop_id = $7`,
      [
        body.name?.trim() || null,
        body.description?.trim() || null,
        body.durationMin ? Number(body.durationMin) : null,
        body.priceMxn !== undefined ? Number(body.priceMxn) : null,
        body.isActive !== undefined ? Boolean(body.isActive) : null,
        id,
        auth.shopId
      ]
    );
    return { ok: true };
  });

  app.delete('/api/panel/services/:id', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const { id } = request.params as { id: string };
    const usedRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM appointments WHERE service_id = $1`,
      [id]
    );
    if (Number(usedRes.rows[0]?.count || '0') > 0) {
      await query(`UPDATE services SET is_active = FALSE WHERE id = $1 AND shop_id = $2`, [
        id,
        auth.shopId
      ]);
      return { ok: true, archived: true };
    }

    await query(`DELETE FROM services WHERE id = $1 AND shop_id = $2`, [id, auth.shopId]);
    return { ok: true, archived: false };
  });

  app.get('/api/panel/schedules', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const res = await query(
      `SELECT day_of_week, open_time, close_time, break_start, break_end, is_closed
       FROM shop_schedules WHERE shop_id = $1 ORDER BY day_of_week ASC`,
      [auth.shopId]
    );
    return { schedules: res.rows };
  });

  app.put('/api/panel/schedules', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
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
      return reply.code(400).send({ error: 'Formato de horarios inválido.' });
    }

    for (const s of body.schedules) {
      if (s.day_of_week < 0 || s.day_of_week > 6) continue;
      await query(
        `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (shop_id, day_of_week)
         DO UPDATE SET open_time = EXCLUDED.open_time,
                       close_time = EXCLUDED.close_time,
                       break_start = EXCLUDED.break_start,
                       break_end = EXCLUDED.break_end,
                       is_closed = EXCLUDED.is_closed`,
        [
          auth.shopId,
          s.day_of_week,
          s.open_time || '10:00',
          s.close_time || '20:00',
          s.break_start || null,
          s.break_end || null,
          Boolean(s.is_closed)
        ]
      );
    }

    return { ok: true };
  });

  // --- CAJA REGISTRADORA DIARIA (Disponible desde Plan Gratis) ---
  app.get('/api/panel/cash/summary', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const q = request.query as { period?: string };
    const period = (q.period || 'today').toLowerCase();
    if (period !== 'today') {
      const shopTierRes = await query<{ plan_tier: string }>(
        `SELECT plan_tier FROM shops WHERE id = $1 LIMIT 1`,
        [auth.shopId]
      );
      const planTier = shopTierRes.rows[0]?.plan_tier || 'FREE';
      if (planTier === 'FREE') {
        return reply.code(403).send({
          error:
            'El resumen semanal y mensual está disponible en Plan Básico ($50/mes) y Plan Pro ($150/mes).'
        });
      }
    }

    const todayGdl = getGdlNow().date;
    const weekStartGdl = addDaysToDateStr(todayGdl, -6);

    const [rowsRes, weekRes] = await Promise.all([
      query<{
        id: string;
        appointment_id: string | null;
        movement_type: 'IN' | 'OUT';
        source_category: string;
        concept: string;
        amount_mxn: string;
        payment_method: string;
        occurred_at: string;
        local_date: string;
      }>(
        `SELECT id, appointment_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date
         FROM cash_movements
         WHERE shop_id = $1 AND local_date = $2
         ORDER BY occurred_at DESC`,
        [auth.shopId, todayGdl]
      ),
      query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM cash_movements
         WHERE shop_id = $1 AND local_date >= $2 AND local_date <= $3`,
        [auth.shopId, weekStartGdl, todayGdl]
      )
    ]);

    let totalIn = 0;
    let totalOut = 0;
    let clientsCount = 0;
    const byMethod: Record<'CASH' | 'TRANSFER' | 'CARD', number> = {
      CASH: 0,
      TRANSFER: 0,
      CARD: 0
    };
    const outByMethod: Record<'CASH' | 'TRANSFER' | 'CARD', number> = {
      CASH: 0,
      TRANSFER: 0,
      CARD: 0
    };

    const movements = rowsRes.rows.map((r) => {
      const amount = Number(r.amount_mxn);
      if (r.movement_type === 'IN') {
        totalIn += amount;
        if (r.source_category === 'APPOINTMENT' || r.source_category === 'WALK_IN_SERVICE') {
          clientsCount += 1;
        }
        if (r.payment_method === 'TRANSFER') byMethod.TRANSFER += amount;
        else if (r.payment_method === 'CARD') byMethod.CARD += amount;
        else byMethod.CASH += amount;
      } else {
        totalOut += amount;
        if (r.payment_method === 'TRANSFER') outByMethod.TRANSFER += amount;
        else if (r.payment_method === 'CARD') outByMethod.CARD += amount;
        else outByMethod.CASH += amount;
      }

      return {
        id: r.id,
        appointmentId: r.appointment_id,
        type: r.movement_type,
        category: r.source_category,
        concept: r.concept,
        amountMxn: amount,
        paymentMethod: r.payment_method,
        occurredAt: r.occurred_at,
        occurredTimeGdl: formatTimestampTimeGdl(r.occurred_at),
        localDate: r.local_date
      };
    });

    totalIn = Number(totalIn.toFixed(2));
    totalOut = Number(totalOut.toFixed(2));
    byMethod.CASH = Number(byMethod.CASH.toFixed(2));
    byMethod.TRANSFER = Number(byMethod.TRANSFER.toFixed(2));
    byMethod.CARD = Number(byMethod.CARD.toFixed(2));
    outByMethod.CASH = Number(outByMethod.CASH.toFixed(2));
    outByMethod.TRANSFER = Number(outByMethod.TRANSFER.toFixed(2));
    outByMethod.CARD = Number(outByMethod.CARD.toFixed(2));

    const netCash = Number((totalIn - totalOut).toFixed(2));
    const cashInDrawer = Number((byMethod.CASH - outByMethod.CASH).toFixed(2));
    const weekMovementsCount = Number(weekRes.rows[0]?.count || 0);

    return {
      date: todayGdl,
      totalIn,
      totalOut,
      netCash,
      cashInDrawer,
      clientsCount,
      byMethod,
      outByMethod,
      weekMovementsCount,
      movements
    };
  });

  app.post('/api/panel/cash/walk-in', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
      concept?: string;
      amountMxn?: number;
      paymentMethod?: string;
      category?: string;
    };

    const concept = body.concept?.trim();
    const amountMxn = Number(Number(body.amountMxn).toFixed(2));
    if (!concept || !Number.isFinite(amountMxn) || amountMxn <= 0) {
      return reply.code(400).send({ error: 'Indica el servicio o producto y un monto mayor a 0.' });
    }

    const method = ['CASH', 'TRANSFER', 'CARD'].includes(body.paymentMethod || '')
      ? body.paymentMethod!
      : 'CASH';
    const category = body.category === 'PRODUCT_SALE' ? 'PRODUCT_SALE' : 'WALK_IN_SERVICE';
    const todayGdl = getGdlNow().date;
    const id = crypto.randomUUID();

    await query(
      `INSERT INTO cash_movements (id, shop_id, movement_type, source_category, concept, amount_mxn, payment_method, local_date)
       VALUES ($1, $2, 'IN', $3, $4, $5, $6, $7)`,
      [id, auth.shopId, category, concept.slice(0, 140), amountMxn, method, todayGdl]
    );

    return reply.code(201).send({ id, localDate: todayGdl });
  });

  app.post('/api/panel/cash/expense', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
      concept?: string;
      amountMxn?: number;
      category?: string;
      paymentMethod?: string;
    };

    const concept = body.concept?.trim();
    const amountMxn = Number(Number(body.amountMxn).toFixed(2));
    if (!concept || !Number.isFinite(amountMxn) || amountMxn <= 0) {
      return reply.code(400).send({ error: 'Indica en qué fue el gasto y un monto mayor a 0.' });
    }

    const allowedCats = ['SUPPLIES', 'RENT_UTILITIES', 'STAFF_PAY', 'OTHER_EXPENSE'];
    const category = allowedCats.includes(body.category || '') ? body.category! : 'SUPPLIES';
    const method = ['CASH', 'TRANSFER', 'CARD'].includes(body.paymentMethod || '')
      ? body.paymentMethod!
      : 'CASH';
    const todayGdl = getGdlNow().date;
    const id = crypto.randomUUID();

    await query(
      `INSERT INTO cash_movements (id, shop_id, movement_type, source_category, concept, amount_mxn, payment_method, local_date)
       VALUES ($1, $2, 'OUT', $3, $4, $5, $6, $7)`,
      [id, auth.shopId, category, concept.slice(0, 140), amountMxn, method, todayGdl]
    );

    return reply.code(201).send({ id, localDate: todayGdl });
  });

  app.delete('/api/panel/cash/:id', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const { id } = request.params as { id: string };
    const todayGdl = getGdlNow().date;

    const res = await query<{ id: string }>(
      `DELETE FROM cash_movements WHERE id = $1 AND shop_id = $2 AND local_date = $3 RETURNING id`,
      [id, auth.shopId, todayGdl]
    );
    if (res.rows.length === 0) {
      return reply.code(404).send({
        error: 'Movimiento no encontrado o no pertenece al día de hoy.'
      });
    }

    return { ok: true };
  });
}
