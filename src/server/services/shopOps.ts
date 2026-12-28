import { batch, nowIso, query } from '../db.js';
import { resolveEffectivePlan, type CashPeriod } from '../plans.js';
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

export interface ExtraProductSaleInput {
  productId: string;
  qty?: number;
}

export interface CartSaleItemInput {
  type: 'service' | 'product' | 'promo';
  id?: string;
  name: string;
  price: number;
  qty: number;
}

export async function expireStalePendingAppointments(
  db: D1Database,
  shopId?: string
): Promise<number> {
  const nowGdl = getGdlNow();
  const respondedAt = nowIso();
  const sameDayCutoff =
    nowGdl.minutesSinceMidnight + 60 >= 1440
      ? '23:59'
      : minutesToTime(nowGdl.minutesSinceMidnight + 60);
  const isBusinessWindow =
    nowGdl.minutesSinceMidnight >= 12 * 60 && nowGdl.minutesSinceMidnight <= 21 * 60;
  const createdCutoffIso = new Date(
    Date.now() - (isBusinessWindow ? 3 : 15) * 60 * 60 * 1000
  ).toISOString();

  const sql = `UPDATE appointments
    SET status = 'EXPIRED', responded_at = ?
    WHERE status = 'PENDING'
      AND (
        appointment_date < ?
        OR (appointment_date = ? AND start_time <= ?)
        OR REPLACE(created_at, ' ', 'T') <= ?
      )${shopId ? ' AND shop_id = ?' : ''}`;

  const params: unknown[] = [
    respondedAt,
    nowGdl.date,
    nowGdl.date,
    sameDayCutoff,
    createdCutoffIso
  ];
  if (shopId) params.push(shopId);

  const res = await query(db, sql, params);
  return res.rowCount;
}

export async function completeAppointmentOp(params: {
  db: D1Database;
  shopId: string;
  appointmentId: string;
  finalAmountMxn?: number;
  paymentMethod?: string;
  extraNote?: string;
  extraProducts?: ExtraProductSaleInput[];
}): Promise<{
  status: 'COMPLETED';
  amountMxn: number;
  paymentMethod: string;
  stockDeductedCount: number;
}> {
  const apptRes = await query<{
    id: string;
    status: string;
    quoted_total_mxn: number;
    client_name: string;
    staff_id: string;
    promotion_id: string | null;
    service_name: string;
    included_product_id: string | null;
    plan_tier: string;
    plan_expires_at: string | null;
  }>(
    params.db,
    `SELECT a.id, a.status, a.quoted_total_mxn, a.client_name, a.staff_id, a.promotion_id,
            sv.name AS service_name, pr.included_product_id,
            sh.plan_tier, sh.plan_expires_at
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     JOIN shops sh ON sh.id = a.shop_id
     LEFT JOIN promotions pr ON pr.id = a.promotion_id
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

  const todayGdl = getGdlNow().date;
  const planInfo = resolveEffectivePlan(
    { plan_tier: appt.plan_tier, plan_expires_at: appt.plan_expires_at },
    todayGdl
  );

  // Consolidate extra products sold at chair during checkout
  const extraQtyMap = new Map<string, number>();
  for (const item of params.extraProducts || []) {
    const pid = item.productId?.trim();
    if (!pid) continue;
    const qty = Math.max(1, Math.min(20, Math.round(Number(item.qty) || 1)));
    extraQtyMap.set(pid, (extraQtyMap.get(pid) || 0) + qty);
  }

  const extraProductRows: Array<{
    id: string;
    name: string;
    priceMxn: number;
    qty: number;
    trackInventory: boolean;
    stockQty: number;
  }> = [];

  if (extraQtyMap.size > 0) {
    for (const [productId, qty] of extraQtyMap.entries()) {
      const pRes = await query<{
        id: string;
        name: string;
        price_mxn: number;
        track_inventory: number;
        stock_qty: number;
      }>(
        params.db,
        `SELECT id, name, price_mxn, track_inventory, stock_qty
         FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
        [productId, params.shopId]
      );
      const prod = pRes.rows[0];
      if (!prod) {
        throw new HttpError(404, 'Uno de los productos extra no pertenece a tu negocio.');
      }
      if (
        appt.status !== 'COMPLETED' &&
        planInfo.effectiveTier === 'PRO' &&
        Boolean(prod.track_inventory) &&
        Number(prod.stock_qty) < qty
      ) {
        throw new HttpError(
          400,
          `Stock insuficiente para "${prod.name}" (quedan ${prod.stock_qty}).`
        );
      }
      extraProductRows.push({
        id: prod.id,
        name: prod.name,
        priceMxn: Number(prod.price_mxn),
        qty,
        trackInventory: Boolean(prod.track_inventory),
        stockQty: Number(prod.stock_qty)
      });
    }
  }

  const reservedRes = await query<{ product_id: string; product_name: string; qty: number }>(
    params.db,
    `SELECT product_id, product_name, qty FROM appointment_products WHERE appointment_id = ?`,
    [params.appointmentId]
  );

  const extraProductsTotal = extraProductRows.reduce((sum, p) => sum + p.priceMxn * p.qty, 0);
  const rawFinal = params.finalAmountMxn;
  const parsedAmount =
    rawFinal !== undefined && Number.isFinite(Number(rawFinal)) && Number(rawFinal) > 0
      ? Number(Number(rawFinal).toFixed(2))
      : Number((Number(appt.quoted_total_mxn) + extraProductsTotal).toFixed(2));

  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';

  const productTags: string[] = [];
  if (reservedRes.rows.length > 0) {
    productTags.push(
      ...reservedRes.rows.map((r) => (r.qty > 1 ? `${r.product_name} x${r.qty}` : r.product_name))
    );
  }
  if (extraProductRows.length > 0) {
    productTags.push(
      ...extraProductRows.map((p) => (p.qty > 1 ? `${p.name} x${p.qty}` : p.name))
    );
  }
  const extraNote = params.extraNote?.trim();
  const suffixParts: string[] = [];
  if (productTags.length > 0) suffixParts.push(productTags.join(', '));
  if (extraNote) suffixParts.push(extraNote);
  const concept =
    `Cita: ${appt.client_name} (${appt.service_name})${suffixParts.length ? ` + ${suffixParts.join(' • ')}` : ''}`.slice(
      0,
      150
    );

  const now = nowIso();
  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `UPDATE appointments
            SET status = 'COMPLETED', quoted_total_mxn = ?, responded_at = ?
            WHERE id = ? AND shop_id = ?`,
      params: [parsedAmount, now, params.appointmentId, params.shopId]
    }
  ];

  for (const ep of extraProductRows) {
    statements.push({
      sql: `INSERT INTO appointment_products (appointment_id, product_id, product_name, qty, unit_price_mxn)
            VALUES (?, ?, ?, ?, ?)`,
      params: [params.appointmentId, ep.id, ep.name, ep.qty, ep.priceMxn]
    });
  }

  let stockDeductedCount = 0;
  if (appt.status !== 'COMPLETED' && planInfo.effectiveTier === 'PRO') {
    const deductByProduct = new Map<string, number>();
    for (const rp of reservedRes.rows) {
      deductByProduct.set(rp.product_id, (deductByProduct.get(rp.product_id) || 0) + Number(rp.qty));
    }
    if (appt.included_product_id) {
      deductByProduct.set(
        appt.included_product_id,
        (deductByProduct.get(appt.included_product_id) || 0) + 1
      );
    }
    for (const ep of extraProductRows) {
      deductByProduct.set(ep.id, (deductByProduct.get(ep.id) || 0) + ep.qty);
    }

    for (const [productId, totalQty] of deductByProduct.entries()) {
      statements.push({
        sql: `UPDATE products
              SET stock_qty = MAX(0, stock_qty - ?)
              WHERE id = ? AND shop_id = ? AND track_inventory = 1`,
        params: [totalQty, productId, params.shopId]
      });
      stockDeductedCount += totalQty;
    }
  }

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
  return { status: 'COMPLETED', amountMxn: parsedAmount, paymentMethod: method, stockDeductedCount };
}

export interface DecisionAppointmentSummary {
  id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  client_user_id: string | null;
  client_name: string;
  client_phone: string;
  quoted_total_mxn: number;
  status: string;
  service_name: string;
  duration_min: number;
  shop_name: string;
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
  extraProducts?: ExtraProductSaleInput[];
}): Promise<
  | { status: 'COMPLETED'; amountMxn: number; paymentMethod: string; stockDeductedCount: number }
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
  | { status: 'CANCELLED' | 'NO_SHOW'; appointment: DecisionAppointmentSummary }
> {
  if (params.action === 'COMPLETE') {
    return completeAppointmentOp({
      db: params.db,
      shopId: params.shopId,
      appointmentId: params.appointmentId,
      finalAmountMxn: params.finalAmountMxn,
      paymentMethod: params.paymentMethod,
      extraNote: params.extraNote,
      extraProducts: params.extraProducts
    });
  }

  const apptRes = await query<DecisionAppointmentSummary>(
    params.db,
    `SELECT a.id, a.appointment_date, a.start_time, a.end_time,
            a.client_user_id, a.client_name, a.client_phone, a.quoted_total_mxn, a.status,
            sv.name AS service_name, sv.duration_min, s.name AS shop_name
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     JOIN shops s ON s.id = a.shop_id
     WHERE a.id = ? AND a.shop_id = ?
     LIMIT 1`,
    [params.appointmentId, params.shopId]
  );
  const appt = apptRes.rows[0];
  if (!appt) {
    throw new HttpError(404, 'Cita no encontrada en tu negocio.');
  }

  if (
    ['ACCEPT', 'COUNTER', 'REJECT', 'CANCEL', 'NO_SHOW'].includes(params.action || '') &&
    ['CANCELLED', 'REJECTED', 'COMPLETED', 'NO_SHOW', 'EXPIRED'].includes(appt.status)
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
    const nextStatus: 'CANCELLED' | 'NO_SHOW' =
      params.action === 'CANCEL' ? 'CANCELLED' : 'NO_SHOW';
    await query(
      params.db,
      `UPDATE appointments
       SET status = ?, client_ack_status = ?, responded_at = ?
       WHERE id = ?`,
      [nextStatus, nextStatus, respondedAt, params.appointmentId]
    );
    return { status: nextStatus, appointment: appt };
  }

  throw new HttpError(400, 'Acción no válida.');
}

export async function getTodayActiveAppointmentsSummaryOp(
  db: D1Database,
  shopId: string
): Promise<{
  todayGdl: string;
  isClosedRestOfToday: boolean;
  activeCount: number;
  confirmedCount: number;
  pendingCount: number;
}> {
  const nowGdl = getGdlNow();
  await expireStalePendingAppointments(db, shopId);

  const [shopRes, countsRes] = await Promise.all([
    query<{ closed_today_override: string | null }>(
      db,
      `SELECT closed_today_override FROM shops WHERE id = ? LIMIT 1`,
      [shopId]
    ),
    query<{
      active_count: number;
      confirmed_count: number | null;
      pending_count: number | null;
    }>(
      db,
      `SELECT
         COUNT(*) AS active_count,
         SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_count,
         SUM(CASE WHEN status IN ('PENDING', 'COUNTER_PROPOSED') THEN 1 ELSE 0 END) AS pending_count
       FROM appointments
       WHERE shop_id = ?
         AND appointment_date = ?
         AND status IN ('PENDING', 'CONFIRMED', 'COUNTER_PROPOSED')`,
      [shopId, nowGdl.date]
    )
  ]);

  const row = countsRes.rows[0];
  return {
    todayGdl: nowGdl.date,
    isClosedRestOfToday: shopRes.rows[0]?.closed_today_override === nowGdl.date,
    activeCount: Number(row?.active_count || 0),
    confirmedCount: Number(row?.confirmed_count || 0),
    pendingCount: Number(row?.pending_count || 0)
  };
}

export async function setShopClosedTodayOp(
  db: D1Database,
  shopId: string,
  mode: 'TOGGLE' | 'CLOSE' | 'OPEN',
  options?: { cancelTodayAppointments?: boolean }
): Promise<{
  isClosedRestOfToday: boolean;
  todayGdl: string;
  cancelledAppointmentsCount: number;
}> {
  const nowGdl = getGdlNow();
  const shopRes = await query<{ closed_today_override: string | null }>(
    db,
    `SELECT closed_today_override FROM shops WHERE id = ? LIMIT 1`,
    [shopId]
  );
  const currentlyClosed = shopRes.rows[0]?.closed_today_override === nowGdl.date;
  const nextClosed =
    mode === 'CLOSE' ? true : mode === 'OPEN' ? false : !currentlyClosed;

  if (nextClosed && options?.cancelTodayAppointments) {
    await expireStalePendingAppointments(db, shopId);
    const batchRes = await db.batch([
      db.prepare(`UPDATE shops SET closed_today_override = ? WHERE id = ?`).bind(
        nowGdl.date,
        shopId
      ),
      db
        .prepare(
          `UPDATE appointments
           SET status = 'CANCELLED',
               rejection_reason = COALESCE(NULLIF(rejection_reason, ''), ?),
               responded_at = ?
           WHERE shop_id = ?
             AND appointment_date = ?
             AND status IN ('PENDING', 'CONFIRMED', 'COUNTER_PROPOSED')`
        )
        .bind('Cierre de emergencia del negocio por hoy.', nowIso(), shopId, nowGdl.date)
    ]);
    const cancelledAppointmentsCount = Number(batchRes[1]?.meta?.changes ?? 0);
    return {
      isClosedRestOfToday: true,
      todayGdl: nowGdl.date,
      cancelledAppointmentsCount
    };
  }

  const nextValue = nextClosed ? nowGdl.date : null;

  await query(db, `UPDATE shops SET closed_today_override = ? WHERE id = ?`, [nextValue, shopId]);
  return {
    isClosedRestOfToday: nextClosed,
    todayGdl: nowGdl.date,
    cancelledAppointmentsCount: 0
  };
}

export async function getCashSummaryOp(
  db: D1Database,
  shopId: string,
  period: CashPeriod = 'today'
) {
  const todayGdl = getGdlNow().date;
  const weekStartGdl = addDaysToDateStr(todayGdl, -6);
  const startDate =
    period === 'today'
      ? todayGdl
      : period === 'week'
        ? weekStartGdl
        : period === 'month'
          ? addDaysToDateStr(todayGdl, -29)
          : addDaysToDateStr(todayGdl, -364);

  const [rowsRes, weekRes, staffRes, apptProdRes] = await Promise.all([
    query<{
      id: string;
      staff_id: string | null;
      staff_name: string | null;
      staff_can_collect: number;
      staff_is_owner_chair: number;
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
      `SELECT cm.id, cm.staff_id, st.display_name AS staff_name,
              COALESCE(st.can_collect, 0) AS staff_can_collect,
              COALESCE(st.is_owner_chair, 0) AS staff_is_owner_chair,
              cm.appointment_id,
              cm.movement_type, cm.source_category, cm.concept, cm.amount_mxn,
              cm.payment_method, cm.occurred_at, cm.local_date
       FROM cash_movements cm
       LEFT JOIN shop_staff st ON st.id = cm.staff_id
       WHERE cm.shop_id = ? AND cm.local_date >= ? AND cm.local_date <= ?
       ORDER BY cm.occurred_at DESC`,
      [shopId, startDate, todayGdl]
    ),
    query<{ count: number }>(
      db,
      `SELECT COUNT(*) AS count
       FROM cash_movements
       WHERE shop_id = ? AND local_date >= ? AND local_date <= ?`,
      [shopId, weekStartGdl, todayGdl]
    ),
    query<{
      id: string;
      display_name: string;
      is_owner_chair: number;
      commission_pct: number;
      is_active: number;
      can_collect: number;
    }>(
      db,
      `SELECT id, display_name, is_owner_chair, commission_pct, is_active,
              COALESCE(can_collect, 0) AS can_collect
       FROM shop_staff
       WHERE shop_id = ?
       ORDER BY is_owner_chair DESC, created_at ASC`,
      [shopId]
    ),
    query<{
      product_id: string;
      product_name: string;
      total_qty: number;
      total_mxn: number;
    }>(
      db,
      `SELECT ap.product_id, ap.product_name,
              SUM(ap.qty) AS total_qty,
              SUM(ap.qty * ap.unit_price_mxn) AS total_mxn
       FROM appointment_products ap
       JOIN appointments a ON a.id = ap.appointment_id
       JOIN shop_staff st ON st.id = a.staff_id
       WHERE a.shop_id = ? AND a.status = 'COMPLETED'
         AND COALESCE(st.can_collect, 0) = 0
         AND a.appointment_date >= ? AND a.appointment_date <= ?
       GROUP BY ap.product_id, ap.product_name`,
      [shopId, startDate, todayGdl]
    )
  ]);

  let totalIn = 0;
  let totalOut = 0;
  let clientsCount = 0;
  let partnerTotalIn = 0;
  let partnerClientsCount = 0;
  let partnerMovementsCount = 0;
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
  const partnerByMethod: Record<'CASH' | 'TRANSFER' | 'CARD', number> = {
    CASH: 0,
    TRANSFER: 0,
    CARD: 0
  };

  const dailyMap = new Map<
    string,
    { date: string; totalIn: number; totalOut: number; netCash: number; movementsCount: number }
  >();
  const expenseMap = new Map<string, number>();

  const staffTotalsMap = new Map<
    string,
    {
      staffId: string;
      displayName: string;
      isOwnerChair: boolean;
      canCollect: boolean;
      commissionPct: number;
      grossInMxn: number;
      servicesCount: number;
    }
  >();
  for (const st of staffRes.rows) {
    if (st.is_active) {
      staffTotalsMap.set(st.id, {
        staffId: st.id,
        displayName: st.display_name,
        isOwnerChair: Boolean(st.is_owner_chair),
        canCollect: Boolean(st.can_collect) && !Boolean(st.is_owner_chair),
        commissionPct: Number(st.commission_pct ?? 50),
        grossInMxn: 0,
        servicesCount: 0
      });
    }
  }
  const staffMetaById = new Map(staffRes.rows.map((s) => [s.id, s]));

  const topProductsMap = new Map<string, { name: string; qtySold: number; revenueMxn: number }>();
  for (const row of apptProdRes.rows) {
    topProductsMap.set(row.product_name, {
      name: row.product_name,
      qtySold: Number(row.total_qty || 0),
      revenueMxn: Number(row.total_mxn || 0)
    });
  }

  const movements = rowsRes.rows.map((r) => {
    const amount = Number(r.amount_mxn);
    const isPartnerMovement =
      r.movement_type === 'IN' &&
      Boolean(r.staff_can_collect) &&
      !Boolean(r.staff_is_owner_chair);

    if (r.movement_type === 'IN') {
      if (r.staff_id) {
        let sBucket = staffTotalsMap.get(r.staff_id);
        if (!sBucket) {
          const meta = staffMetaById.get(r.staff_id);
          sBucket = {
            staffId: r.staff_id,
            displayName: meta?.display_name || r.staff_name || 'Barbero',
            isOwnerChair: Boolean(meta?.is_owner_chair ?? r.staff_is_owner_chair),
            canCollect:
              Boolean(meta?.can_collect ?? r.staff_can_collect) &&
              !Boolean(meta?.is_owner_chair ?? r.staff_is_owner_chair),
            commissionPct: Number(meta?.commission_pct ?? 50),
            grossInMxn: 0,
            servicesCount: 0
          };
          staffTotalsMap.set(r.staff_id, sBucket);
        }
        sBucket.grossInMxn += amount;
        sBucket.servicesCount += 1;
      }

      if (isPartnerMovement) {
        partnerTotalIn += amount;
        partnerMovementsCount += 1;
        if (r.source_category === 'APPOINTMENT' || r.source_category === 'WALK_IN_SERVICE') {
          partnerClientsCount += 1;
        }
        if (r.payment_method === 'TRANSFER') partnerByMethod.TRANSFER += amount;
        else if (r.payment_method === 'CARD') partnerByMethod.CARD += amount;
        else partnerByMethod.CASH += amount;
      } else {
        const dayBucket = dailyMap.get(r.local_date) || {
          date: r.local_date,
          totalIn: 0,
          totalOut: 0,
          netCash: 0,
          movementsCount: 0
        };
        dayBucket.movementsCount += 1;
        totalIn += amount;
        dayBucket.totalIn += amount;
        if (r.source_category === 'APPOINTMENT' || r.source_category === 'WALK_IN_SERVICE') {
          clientsCount += 1;
        }
        if (r.payment_method === 'TRANSFER') byMethod.TRANSFER += amount;
        else if (r.payment_method === 'CARD') byMethod.CARD += amount;
        else byMethod.CASH += amount;

        if (r.source_category === 'PRODUCT_SALE') {
          const matchQty = r.concept.match(/^(.*?)\s+x(\d+)$/);
          const prodLabel = (matchQty ? matchQty[1] : r.concept).trim();
          const qty = matchQty ? Math.max(1, Number(matchQty[2])) : 1;
          const prev = topProductsMap.get(prodLabel) || {
            name: prodLabel,
            qtySold: 0,
            revenueMxn: 0
          };
          prev.qtySold += qty;
          prev.revenueMxn += amount;
          topProductsMap.set(prodLabel, prev);
        }
        dayBucket.netCash = Number((dayBucket.totalIn - dayBucket.totalOut).toFixed(2));
        dailyMap.set(r.local_date, dayBucket);
      }
    } else {
      const dayBucket = dailyMap.get(r.local_date) || {
        date: r.local_date,
        totalIn: 0,
        totalOut: 0,
        netCash: 0,
        movementsCount: 0
      };
      dayBucket.movementsCount += 1;
      totalOut += amount;
      dayBucket.totalOut += amount;
      if (r.payment_method === 'TRANSFER') outByMethod.TRANSFER += amount;
      else if (r.payment_method === 'CARD') outByMethod.CARD += amount;
      else outByMethod.CASH += amount;

      expenseMap.set(r.source_category, (expenseMap.get(r.source_category) || 0) + amount);
      dayBucket.netCash = Number((dayBucket.totalIn - dayBucket.totalOut).toFixed(2));
      dailyMap.set(r.local_date, dayBucket);
    }

    return {
      id: r.id,
      staffId: r.staff_id,
      staffName: r.staff_name,
      staffCanCollect: isPartnerMovement,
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

  const dailySeries = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      ...d,
      totalIn: Number(d.totalIn.toFixed(2)),
      totalOut: Number(d.totalOut.toFixed(2))
    }));

  const staffBreakdown = Array.from(staffTotalsMap.values()).map((s) => {
    const gross = Number(s.grossInMxn.toFixed(2));
    const commissionPayableMxn =
      s.isOwnerChair || s.canCollect
        ? gross
        : Number(((gross * s.commissionPct) / 100).toFixed(2));
    const shopRetainedMxn = s.canCollect ? 0 : Number((gross - commissionPayableMxn).toFixed(2));
    return {
      ...s,
      can_collect: s.canCollect ? 1 : 0,
      grossInMxn: gross,
      commissionPayableMxn,
      shopRetainedMxn
    };
  });

  const expenseByCategory = Array.from(expenseMap.entries())
    .map(([category, amountMxn]) => ({
      category,
      amountMxn: Number(amountMxn.toFixed(2))
    }))
    .sort((a, b) => b.amountMxn - a.amountMxn);

  const topProducts = Array.from(topProductsMap.values())
    .map((p) => ({ ...p, revenueMxn: Number(p.revenueMxn.toFixed(2)) }))
    .sort((a, b) => b.revenueMxn - a.revenueMxn || b.qtySold - a.qtySold)
    .slice(0, 10);

  return {
    date: todayGdl,
    period,
    startDate,
    endDate: todayGdl,
    totalIn,
    totalOut,
    netCash,
    cashInDrawer,
    clientsCount,
    byMethod,
    outByMethod,
    partnerSummary: {
      totalIn: Number(partnerTotalIn.toFixed(2)),
      clientsCount: partnerClientsCount,
      movementsCount: partnerMovementsCount,
      byMethod: {
        CASH: Number(partnerByMethod.CASH.toFixed(2)),
        TRANSFER: Number(partnerByMethod.TRANSFER.toFixed(2)),
        CARD: Number(partnerByMethod.CARD.toFixed(2))
      }
    },
    weekMovementsCount,
    movements,
    dailySeries,
    staffBreakdown,
    expenseByCategory,
    topProducts
  };
}

export async function getTodayCashSummaryOp(db: D1Database, shopId: string) {
  return getCashSummaryOp(db, shopId, 'today');
}

export async function recordWalkInOp(
  db: D1Database,
  params: {
    shopId: string;
    concept?: string;
    amountMxn?: number;
    paymentMethod?: string;
    category?: string;
    productId?: string;
    qty?: number;
    staffId?: string;
  }
) {
  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';
  const todayGdl = getGdlNow().date;
  const id = crypto.randomUUID();

  let cleanStaffId: string | null = null;
  if (params.staffId?.trim()) {
    const stRes = await query<{ id: string }>(
      db,
      `SELECT id FROM shop_staff WHERE id = ? AND shop_id = ? LIMIT 1`,
      [params.staffId.trim(), params.shopId]
    );
    cleanStaffId = stRes.rows[0]?.id || null;
  }

  const productId = params.productId?.trim();
  if (productId) {
    const [prodRes, shopRes] = await Promise.all([
      query<{
        id: string;
        name: string;
        price_mxn: number;
        track_inventory: number;
        stock_qty: number;
      }>(
        db,
        `SELECT id, name, price_mxn, track_inventory, stock_qty
         FROM products WHERE id = ? AND shop_id = ? LIMIT 1`,
        [productId, params.shopId]
      ),
      query<{ plan_tier: string; plan_expires_at: string | null }>(
        db,
        `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [params.shopId]
      )
    ]);

    const product = prodRes.rows[0];
    if (!product) {
      throw new HttpError(404, 'Producto no encontrado en tu tienda.');
    }

    const cleanQty = Math.max(1, Math.min(50, Math.round(Number(params.qty) || 1)));
    const shopRow = shopRes.rows[0];
    const planInfo = resolveEffectivePlan(shopRow || {}, todayGdl);
    const shouldDeductStock =
      planInfo.effectiveTier === 'PRO' && Boolean(product.track_inventory);

    if (shouldDeductStock && Number(product.stock_qty) < cleanQty) {
      throw new HttpError(
        400,
        `Stock insuficiente para "${product.name}" (quedan ${product.stock_qty} piezas).`
      );
    }

    const computedAmount = Number((Number(product.price_mxn) * cleanQty).toFixed(2));
    const amountMxn =
      params.amountMxn !== undefined &&
      Number.isFinite(Number(params.amountMxn)) &&
      Number(params.amountMxn) > 0
        ? Number(Number(params.amountMxn).toFixed(2))
        : computedAmount;
    const rawConcept =
      params.concept?.trim() || (cleanQty > 1 ? `${product.name} x${cleanQty}` : product.name);
    const cleanConcept = rawConcept.slice(0, 140);

    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO cash_movements (id, shop_id, staff_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
              VALUES (?, ?, ?, 'IN', 'PRODUCT_SALE', ?, ?, ?, ?, ?)`,
        params: [id, params.shopId, cleanStaffId, cleanConcept, amountMxn, method, nowIso(), todayGdl]
      }
    ];

    let stockRemaining: number | null = shouldDeductStock
      ? Math.max(0, Number(product.stock_qty) - cleanQty)
      : null;

    if (shouldDeductStock) {
      statements.push({
        sql: `UPDATE products
              SET stock_qty = MAX(0, stock_qty - ?)
              WHERE id = ? AND shop_id = ? AND track_inventory = 1`,
        params: [cleanQty, product.id, params.shopId]
      });
    }

    await batch(db, statements);
    return {
      id,
      localDate: todayGdl,
      amountMxn,
      concept: cleanConcept,
      paymentMethod: method,
      category: 'PRODUCT_SALE' as const,
      productId: product.id,
      qty: cleanQty,
      stockRemaining
    };
  }

  const concept = params.concept?.trim();
  const amountMxn = Number(Number(params.amountMxn).toFixed(2));
  if (!concept || !Number.isFinite(amountMxn) || amountMxn <= 0) {
    throw new HttpError(400, 'Indica el servicio o producto y un monto mayor a 0.');
  }

  const category = params.category === 'PRODUCT_SALE' ? 'PRODUCT_SALE' : 'WALK_IN_SERVICE';
  const cleanConcept = concept.slice(0, 140);

  await query(
    db,
    `INSERT INTO cash_movements (id, shop_id, staff_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
     VALUES (?, ?, ?, 'IN', ?, ?, ?, ?, ?, ?)`,
    [id, params.shopId, cleanStaffId, category, cleanConcept, amountMxn, method, nowIso(), todayGdl]
  );

  return {
    id,
    localDate: todayGdl,
    amountMxn,
    concept: cleanConcept,
    paymentMethod: method,
    category,
    productId: null,
    qty: 1,
    stockRemaining: null
  };
}

export async function recordCartSaleOp(
  db: D1Database,
  params: {
    shopId: string;
    items: CartSaleItemInput[];
    paymentMethod?: string;
    staffId?: string | null;
  }
) {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new HttpError(400, 'Agrega al menos un ítem al carrito antes de cobrar.');
  }
  if (params.items.length > 50) {
    throw new HttpError(400, 'El carrito admite máximo 50 ítems por cobro.');
  }

  const normalizedItems = params.items.map((raw) => {
    const type: 'service' | 'product' | 'promo' =
      raw.type === 'product' || raw.type === 'promo' ? raw.type : 'service';
    const name = String(raw.name || '').trim().slice(0, 80);
    const price = Number(Number(raw.price).toFixed(2));
    const qty = Math.max(1, Math.min(50, Math.round(Number(raw.qty) || 1)));
    if (!name || !Number.isFinite(price) || price <= 0) {
      throw new HttpError(400, 'Cada ítem del carrito debe tener nombre y precio mayor a $0.');
    }
    return {
      type,
      id: raw.id?.trim() || '',
      name,
      price,
      qty
    };
  });

  const method = ['CASH', 'TRANSFER', 'CARD'].includes(params.paymentMethod || '')
    ? params.paymentMethod!
    : 'CASH';
  const todayGdl = getGdlNow().date;
  const id = crypto.randomUUID();

  let cleanStaffId: string | null = null;
  if (params.staffId?.trim()) {
    const stRes = await query<{ id: string }>(
      db,
      `SELECT id FROM shop_staff WHERE id = ? AND shop_id = ? LIMIT 1`,
      [params.staffId.trim(), params.shopId]
    );
    cleanStaffId = stRes.rows[0]?.id || null;
  }

  const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
    db,
    `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
    [params.shopId]
  );
  const planInfo = resolveEffectivePlan(shopRes.rows[0] || {}, todayGdl);

  const deductByProduct = new Map<string, number>();
  const directProductIds = new Set<string>();
  const promoQtyById = new Map<string, number>();

  for (const it of normalizedItems) {
    if (
      it.type === 'product' &&
      it.id &&
      !it.id.startsWith('fallback-') &&
      !it.id.startsWith('custom-')
    ) {
      directProductIds.add(it.id);
      deductByProduct.set(it.id, (deductByProduct.get(it.id) || 0) + it.qty);
    } else if (it.type === 'promo' && it.id && !it.id.startsWith('custom-')) {
      promoQtyById.set(it.id, (promoQtyById.get(it.id) || 0) + it.qty);
    }
  }

  if (promoQtyById.size > 0) {
    const promoIds = Array.from(promoQtyById.keys());
    const ph = promoIds.map(() => '?').join(',');
    const promoRes = await query<{ id: string; included_product_id: string | null }>(
      db,
      `SELECT id, included_product_id FROM promotions WHERE shop_id = ? AND id IN (${ph})`,
      [params.shopId, ...promoIds]
    );
    for (const pr of promoRes.rows) {
      if (pr.included_product_id) {
        const qty = promoQtyById.get(pr.id) || 0;
        if (qty > 0) {
          deductByProduct.set(
            pr.included_product_id,
            (deductByProduct.get(pr.included_product_id) || 0) + qty
          );
        }
      }
    }
  }

  const stockStatements: Array<{ sql: string; params?: unknown[] }> = [];
  let stockDeductedCount = 0;

  if (deductByProduct.size > 0) {
    const prodIds = Array.from(deductByProduct.keys());
    const ph = prodIds.map(() => '?').join(',');
    const prodRes = await query<{
      id: string;
      name: string;
      track_inventory: number;
      stock_qty: number;
    }>(
      db,
      `SELECT id, name, track_inventory, stock_qty
       FROM products WHERE shop_id = ? AND id IN (${ph})`,
      [params.shopId, ...prodIds]
    );
    const prodMap = new Map(prodRes.rows.map((p) => [p.id, p]));

    for (const directId of directProductIds) {
      if (!prodMap.has(directId)) {
        throw new HttpError(404, 'Uno de los productos ya no existe en tu tienda.');
      }
    }

    for (const [productId, totalQty] of deductByProduct.entries()) {
      const prod = prodMap.get(productId);
      if (!prod) continue;
      const shouldDeduct = planInfo.effectiveTier === 'PRO' && Boolean(prod.track_inventory);
      if (shouldDeduct && Number(prod.stock_qty) < totalQty) {
        throw new HttpError(
          400,
          `Stock insuficiente para "${prod.name}" (quedan ${prod.stock_qty} piezas).`
        );
      }
      if (shouldDeduct) {
        stockStatements.push({
          sql: `UPDATE products
                SET stock_qty = MAX(0, stock_qty - ?)
                WHERE id = ? AND shop_id = ? AND track_inventory = 1`,
          params: [totalQty, prod.id, params.shopId]
        });
        stockDeductedCount += totalQty;
      }
    }
  }

  const totalAmount = Number(
    normalizedItems.reduce((sum, it) => sum + it.price * it.qty, 0).toFixed(2)
  );
  const category = normalizedItems.every((it) => it.type === 'product')
    ? ('PRODUCT_SALE' as const)
    : ('WALK_IN_SERVICE' as const);
  const concept = normalizedItems
    .map((it) => (it.qty > 1 ? `${it.name} x${it.qty}` : it.name))
    .join(' + ')
    .slice(0, 140);
  const itemsCount = normalizedItems.reduce((sum, it) => sum + it.qty, 0);

  const statements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `INSERT INTO cash_movements (id, shop_id, staff_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)
            VALUES (?, ?, ?, 'IN', ?, ?, ?, ?, ?, ?)`,
      params: [id, params.shopId, cleanStaffId, category, concept, totalAmount, method, nowIso(), todayGdl]
    },
    ...stockStatements
  ];

  await batch(db, statements);
  return {
    id,
    localDate: todayGdl,
    amountMxn: totalAmount,
    concept,
    paymentMethod: method,
    category,
    itemsCount,
    stockDeductedCount
  };
}

export async function getStaffCashSummaryOp(
  db: D1Database,
  shopId: string,
  staffId: string,
  period: 'today' | 'week' = 'today'
) {
  const todayGdl = getGdlNow().date;
  const startDate = period === 'week' ? addDaysToDateStr(todayGdl, -6) : todayGdl;

  const rowsRes = await query<{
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
    `SELECT id, appointment_id, movement_type, source_category, concept, amount_mxn,
            payment_method, occurred_at, local_date
     FROM cash_movements
     WHERE shop_id = ? AND staff_id = ? AND movement_type = 'IN'
       AND local_date >= ? AND local_date <= ?
     ORDER BY occurred_at DESC`,
    [shopId, staffId, startDate, todayGdl]
  );

  let totalIn = 0;
  let clientsCount = 0;
  const byMethod: Record<'CASH' | 'TRANSFER' | 'CARD', number> = {
    CASH: 0,
    TRANSFER: 0,
    CARD: 0
  };
  const dailyMap = new Map<string, { date: string; totalIn: number; movementsCount: number }>();

  const movements = rowsRes.rows.map((r) => {
    const amount = Number(r.amount_mxn);
    totalIn += amount;
    if (r.source_category === 'APPOINTMENT' || r.source_category === 'WALK_IN_SERVICE') {
      clientsCount += 1;
    }
    if (r.payment_method === 'TRANSFER') byMethod.TRANSFER += amount;
    else if (r.payment_method === 'CARD') byMethod.CARD += amount;
    else byMethod.CASH += amount;

    const bucket = dailyMap.get(r.local_date) || {
      date: r.local_date,
      totalIn: 0,
      movementsCount: 0
    };
    bucket.totalIn += amount;
    bucket.movementsCount += 1;
    dailyMap.set(r.local_date, bucket);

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

  const dailySeries = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ ...d, totalIn: Number(d.totalIn.toFixed(2)) }));

  return {
    date: todayGdl,
    period,
    startDate,
    endDate: todayGdl,
    totalIn: Number(totalIn.toFixed(2)),
    clientsCount,
    byMethod: {
      CASH: Number(byMethod.CASH.toFixed(2)),
      TRANSFER: Number(byMethod.TRANSFER.toFixed(2)),
      CARD: Number(byMethod.CARD.toFixed(2))
    },
    dailySeries,
    movements
  };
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
