import { batch, nowIso, query } from '../db.js';
import { addDaysToDateStr, getGdlNow, minutesToTime, parseTimeToMinutes } from '../slots.js';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export function formatTimestampTimeGdl(isoOrDate: string | Date): string {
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

export async function completeAppointmentOp(params: {
  db: D1Database;
  shopId: string;
  appointmentId: string;
  finalAmountMxn?: number;
  paymentMethod?: string;
  extraNote?: string;
}): Promise<{ status: 'COMPLETED'; amountMxn: number; paymentMethod: string }> {
  const apptRes = await query<{
    id: string;
    status: string;
    quoted_total_mxn: number;
    client_name: string;
    staff_id: string;
    service_name: string;
  }>(
    params.db,
    `SELECT a.id, a.status, a.quoted_total_mxn, a.client_name, a.staff_id,
            sv.name AS service_name
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     WHERE a.id = ? AND a.shop_id = ?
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
  const now = nowIso();
  const todayGdl = getGdlNow().date;

  const statements: Array<{ sql: string; params: unknown[] }> = [
    {
      sql: `UPDATE appointments
            SET status = 'COMPLETED', quoted_total_mxn = ?, responded_at = ?
            WHERE id = ? AND shop_id = ?`,
      params: [parsedAmount, now, params.appointmentId, params.shopId]
    }
  ];

  if (parsedAmount > 0) {
    statements.push({
      sql: `INSERT INTO cash_movements (id, shop_id, staff_id, appointment_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
            VALUES (?, ?, ?, ?, 'IN', 'APPOINTMENT', ?, ?, ?, ?, ?)
            ON CONFLICT (appointment_id) DO UPDATE
              SET amount_mxn = excluded.amount_mxn,
                  payment_method = excluded.payment_method,
                  concept = excluded.concept,
                  occurred_at = excluded.occurred_at,
                  local_date = excluded.local_date`,
      params: [
        crypto.randomUUID(),
        params.shopId,
        appt.staff_id,
        appt.id,
        concept,
        parsedAmount,
        method,
        now,
        todayGdl
      ]
    });
  }

  await batch(params.db, statements);
  return { status: 'COMPLETED', amountMxn: parsedAmount, paymentMethod: method };
}

export interface DecisionAppointmentSummary {
  id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  client_name: string;
  client_phone: string;
  quoted_total_mxn: number;
  status: string;
  service_name: string;
  duration_min: number;
}

export async function applyAppointmentDecisionOp(params: {
  db: D1Database;
  shopId: string;
  appointmentId: string;
  action?: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'CANCEL' | 'NO_SHOW' | 'COMPLETE';
  reason?: string;
  closeRestOfToday?: boolean;
  proposedDate?: string;
  proposedStartTime?: string;
  offsetMinutes?: number;
  finalAmountMxn?: number;
  paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
  extraNote?: string;
}): Promise<
  | { status: 'COMPLETED'; amountMxn: number; paymentMethod: string }
  | { status: 'CONFIRMED'; appointment: DecisionAppointmentSummary }
  | {
      status: 'REJECTED';
      closedRestOfToday: boolean;
      reason: string;
      appointment: DecisionAppointmentSummary;
    }
  | {
      status: 'COUNTER_PROPOSED';
      proposedDate: string;
      proposedStartTime: string;
      proposedEndTime: string;
      appointment: DecisionAppointmentSummary;
    }
  | { status: 'CANCEL' | 'NO_SHOW'; appointment: DecisionAppointmentSummary }
> {
  if (params.action === 'COMPLETE') {
    return completeAppointmentOp({
      db: params.db,
      shopId: params.shopId,
      appointmentId: params.appointmentId,
      finalAmountMxn: params.finalAmountMxn,
      paymentMethod: params.paymentMethod,
      extraNote: params.extraNote
    });
  }

  const apptRes = await query<DecisionAppointmentSummary>(
    params.db,
    `SELECT a.id, a.appointment_date, a.start_time, a.end_time,
            a.client_name, a.client_phone, a.quoted_total_mxn, a.status,
            sv.name AS service_name, sv.duration_min
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     WHERE a.id = ? AND a.shop_id = ?
     LIMIT 1`,
    [params.appointmentId, params.shopId]
  );
  const appt = apptRes.rows[0];
  if (!appt) {
    throw new HttpError(404, 'Cita no encontrada en tu negocio.');
  }

  if (
    ['ACCEPT', 'COUNTER', 'REJECT'].includes(params.action || '') &&
    ['CANCELLED', 'REJECTED', 'COMPLETED', 'NO_SHOW'].includes(appt.status)
  ) {
    throw new HttpError(400, 'Esta cita ya fue cerrada o procesada anteriormente.');
  }

  const nowGdl = getGdlNow();
  const respondedAt = nowIso();

  if (params.action === 'ACCEPT') {
    await query(
      params.db,
      `UPDATE appointments SET status = 'CONFIRMED', responded_at = ? WHERE id = ?`,
      [respondedAt, params.appointmentId]
    );
    return { status: 'CONFIRMED', appointment: appt };
  }

  if (params.action === 'REJECT') {
    const reason = params.reason?.trim() || 'Horario no disponible por el momento.';
    await query(
      params.db,
      `UPDATE appointments SET status = 'REJECTED', rejection_reason = ?, responded_at = ? WHERE id = ?`,
      [reason, respondedAt, params.appointmentId]
    );
    if (params.closeRestOfToday) {
      await query(params.db, `UPDATE shops SET closed_today_override = ? WHERE id = ?`, [
        nowGdl.date,
        params.shopId
      ]);
    }
    return {
      status: 'REJECTED',
      closedRestOfToday: Boolean(params.closeRestOfToday),
      reason,
      appointment: appt
    };
  }

  if (params.action === 'COUNTER') {
    const proposedDate = params.proposedDate?.trim() || appt.appointment_date;
    let proposedStart = params.proposedStartTime?.trim();
    if (!proposedStart && typeof params.offsetMinutes === 'number') {
      const shiftedMin = parseTimeToMinutes(appt.start_time) + params.offsetMinutes;
      if (shiftedMin < 0 || shiftedMin + appt.duration_min > 24 * 60) {
        throw new HttpError(400, 'No se puede recorrer el horario fuera del día.');
      }
      proposedStart = minutesToTime(shiftedMin);
    }
    if (!proposedStart) {
      throw new HttpError(400, 'Indica la nueva hora sugerida (HH:MM).');
    }
    const proposedEnd = minutesToTime(parseTimeToMinutes(proposedStart) + appt.duration_min);
    await query(
      params.db,
      `UPDATE appointments
       SET status = 'COUNTER_PROPOSED', proposed_date = ?, proposed_start_time = ?, proposed_end_time = ?, responded_at = ?
       WHERE id = ?`,
      [proposedDate, proposedStart, proposedEnd, respondedAt, params.appointmentId]
    );
    return {
      status: 'COUNTER_PROPOSED',
      proposedDate,
      proposedStartTime: proposedStart,
      proposedEndTime: proposedEnd,
      appointment: appt
    };
  }

  if (params.action === 'CANCEL' || params.action === 'NO_SHOW') {
    await query(params.db, `UPDATE appointments SET status = ?, responded_at = ? WHERE id = ?`, [
      params.action,
      respondedAt,
      params.appointmentId
    ]);
    return { status: params.action, appointment: appt };
  }

  throw new HttpError(400, 'Acción no válida.');
}

export async function setShopClosedTodayOp(
  db: D1Database,
  shopId: string,
  mode: 'TOGGLE' | 'CLOSE' | 'OPEN'
): Promise<{ isClosedRestOfToday: boolean; todayGdl: string }> {
  const nowGdl = getGdlNow();
  const shopRes = await query<{ closed_today_override: string | null }>(
    db,
    `SELECT closed_today_override FROM shops WHERE id = ? LIMIT 1`,
    [shopId]
  );
  const currentlyClosed = shopRes.rows[0]?.closed_today_override === nowGdl.date;
  const nextClosed =
    mode === 'CLOSE' ? true : mode === 'OPEN' ? false : !currentlyClosed;
  const nextValue = nextClosed ? nowGdl.date : null;

  await query(db, `UPDATE shops SET closed_today_override = ? WHERE id = ?`, [nextValue, shopId]);
  return { isClosedRestOfToday: nextClosed, todayGdl: nowGdl.date };
}

export async function getTodayCashSummaryOp(db: D1Database, shopId: string) {
  const todayGdl = getGdlNow().date;
  const weekStartGdl = addDaysToDateStr(todayGdl, -6);

  const [rowsRes, weekRes] = await Promise.all([
    query<{
      id: string;
      appointment_id: string | null;
      movement_type: 'IN' | 'OUT';
      source_category: string;
      concept: string;
      amount_mxn: number;
      payment_method: string;
      occurred_at: string;
      local_date: string;
    }>(
      db,
      `SELECT id, appointment_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date
       FROM cash_movements
       WHERE shop_id = ? AND local_date = ?
       ORDER BY occurred_at DESC`,
      [shopId, todayGdl]
    ),
    query<{ count: number }>(
      db,
      `SELECT COUNT(*) AS count
       FROM cash_movements
       WHERE shop_id = ? AND local_date >= ? AND local_date <= ?`,
      [shopId, weekStartGdl, todayGdl]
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
}

export async function recordWalkInOp(
  db: D1Database,
  params: {
    shopId: string;
    concept?: string;
    amountMxn?: number;
    paymentMethod?: string;
    category?: string;
  }
) {
  const concept = params.concept?.trim();
  const amountMxn = Number(Number(params.amountMxn).toFixed(2));
  if (!concept || !Number.isFinite(amountMxn) || amountMxn <= 0) {
    throw new HttpError(400, 'Indica el servicio o producto y un monto mayor a 0.');
  }

  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';
  const category = params.category === 'PRODUCT_SALE' ? 'PRODUCT_SALE' : 'WALK_IN_SERVICE';
  const todayGdl = getGdlNow().date;
  const id = crypto.randomUUID();
  const cleanConcept = concept.slice(0, 140);

  await query(
    db,
    `INSERT INTO cash_movements (id, shop_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
     VALUES (?, ?, 'IN', ?, ?, ?, ?, ?, ?)`,
    [id, params.shopId, category, cleanConcept, amountMxn, method, nowIso(), todayGdl]
  );

  return { id, localDate: todayGdl, amountMxn, concept: cleanConcept, paymentMethod: method, category };
}

export async function recordExpenseOp(
  db: D1Database,
  params: {
    shopId: string;
    concept?: string;
    amountMxn?: number;
    category?: string;
    paymentMethod?: string;
  }
) {
  const concept = params.concept?.trim();
  const amountMxn = Number(Number(params.amountMxn).toFixed(2));
  if (!concept || !Number.isFinite(amountMxn) || amountMxn <= 0) {
    throw new HttpError(400, 'Indica en qué fue el gasto y un monto mayor a 0.');
  }

  const allowedCats = ['SUPPLIES', 'RENT_UTILITIES', 'STAFF_PAY', 'OTHER_EXPENSE'];
  const category = allowedCats.includes(params.category || '') ? params.category! : 'SUPPLIES';
  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';
  const todayGdl = getGdlNow().date;
  const id = crypto.randomUUID();
  const cleanConcept = concept.slice(0, 140);

  await query(
    db,
    `INSERT INTO cash_movements (id, shop_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
     VALUES (?, ?, 'OUT', ?, ?, ?, ?, ?, ?)`,
    [id, params.shopId, category, cleanConcept, amountMxn, method, nowIso(), todayGdl]
  );

  return { id, localDate: todayGdl, amountMxn, concept: cleanConcept, paymentMethod: method, category };
}

export async function getTodayAgendaOp(db: D1Database, shopId: string) {
  const nowGdl = getGdlNow();
  const [shopRes, todayApptsRes, futurePendingRes] = await Promise.all([
    query<{ name: string; closed_today_override: string | null }>(
      db,
      `SELECT name, closed_today_override FROM shops WHERE id = ? LIMIT 1`,
      [shopId]
    ),
    query<{
      id: string;
      status: string;
      start_time: string;
      end_time: string;
      client_name: string;
      client_phone: string;
      quoted_total_mxn: number;
      service_name: string;
      proposed_start_time: string | null;
    }>(
      db,
      `SELECT a.id, a.status, a.start_time, a.end_time, a.client_name, a.client_phone,
              a.quoted_total_mxn, a.proposed_start_time, sv.name AS service_name
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       WHERE a.shop_id = ? AND a.appointment_date = ?
       ORDER BY a.start_time ASC`,
      [shopId, nowGdl.date]
    ),
    query<{ count: number }>(
      db,
      `SELECT COUNT(*) AS count
       FROM appointments
       WHERE shop_id = ? AND appointment_date > ?
         AND status IN ('PENDING', 'COUNTER_PROPOSED')`,
      [shopId, nowGdl.date]
    )
  ]);

  const shop = shopRes.rows[0];
  return {
    todayGdl: nowGdl.date,
    shopName: shop?.name || 'Tu negocio',
    isClosedRestOfToday: shop?.closed_today_override === nowGdl.date,
    appointments: todayApptsRes.rows.map((r) => ({
      id: r.id,
      status: r.status,
      startTime: r.start_time,
      endTime: r.end_time,
      proposedStartTime: r.proposed_start_time,
      clientName: r.client_name,
      clientPhone: r.client_phone,
      quotedTotalMxn: Number(r.quoted_total_mxn),
      serviceName: r.service_name
    })),
    futurePendingCount: Number(futurePendingRes.rows[0]?.count || 0)
  };
}
