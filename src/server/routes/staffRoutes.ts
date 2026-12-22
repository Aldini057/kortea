import type { Hono } from 'hono';
import { query, type Env } from '../db.js';
import { getJwtSecret, requireStaffAuth, signToken } from '../auth.js';
import { resolveEffectivePlan } from '../plans.js';
import { getGdlNow } from '../slots.js';
import { notifyClientAppointmentDecisionPush } from '../webpush.js';
import {
  applyAppointmentDecisionOp,
  completeAppointmentOp,
  getStaffCashSummaryOp,
  HttpError,
  recordCartSaleOp,
  recordWalkInOp,
  type CartSaleItemInput,
  type ExtraProductSaleInput
} from '../services/shopOps.js';

async function requirePartnerStaff(
  db: D1Database,
  shopId: string,
  staffId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await query<{ id: string; is_active: number; can_collect: number }>(
    db,
    `SELECT id, is_active, COALESCE(can_collect, 0) AS can_collect
     FROM shop_staff
     WHERE id = ? AND shop_id = ?
     LIMIT 1`,
    [staffId, shopId]
  );
  const row = res.rows[0];
  if (!row || !row.is_active) {
    return { ok: false, error: 'Tu silla ya no se encuentra activa en el negocio.' };
  }
  if (!row.can_collect) {
    return {
      ok: false,
      error: 'Tu silla no tiene permiso de cobro independiente. Cobra en Caja principal.'
    };
  }
  return { ok: true };
}

export function registerStaffRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get('/api/staff/shop-chairs', async (c) => {
    const slug = c.req.query('slug')?.trim();
    if (!slug) {
      return c.json({ error: 'Indica el slug del negocio (ej. barberia-imperial).' }, 400);
    }

    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      plan_tier: string;
      plan_expires_at: string | null;
    }>(
      c.env.DB,
      `SELECT id, slug, name, plan_tier, plan_expires_at FROM shops WHERE slug = ? LIMIT 1`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado en Kortea.' }, 404);
    }

    const plan = resolveEffectivePlan(shop, getGdlNow().date);
    if (plan.effectiveTier === 'FREE') {
      return c.json({
        shop: { id: shop.id, slug: shop.slug, name: shop.name, effectivePlanTier: 'FREE' },
        chairs: []
      });
    }

    const chairsRes = await query<{
      id: string;
      display_name: string;
      is_owner_chair: number;
    }>(
      c.env.DB,
      `SELECT id, display_name, is_owner_chair
       FROM shop_staff
       WHERE shop_id = ? AND is_active = 1 AND COALESCE(TRIM(pin_code), '') <> ''
       ORDER BY is_owner_chair ASC, created_at ASC`,
      [shop.id]
    );

    return c.json({
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        effectivePlanTier: plan.effectiveTier
      },
      chairs: chairsRes.rows
        .slice(0, plan.capabilities.maxStaff)
        .map((ch) => ({
          id: ch.id,
          displayName: ch.display_name,
          isOwnerChair: Boolean(ch.is_owner_chair)
        }))
    });
  });

  app.post('/api/staff/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      slug?: string;
      staffId?: string;
      pin?: string;
    };

    const slug = body.slug?.trim();
    const pin = body.pin?.trim();
    if (!slug || !pin) {
      return c.json({ error: 'Ingresa el código/slug de tu barbería y tu PIN de silla.' }, 400);
    }

    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      plan_tier: string;
      plan_expires_at: string | null;
    }>(
      c.env.DB,
      `SELECT id, slug, name, plan_tier, plan_expires_at FROM shops WHERE slug = ? LIMIT 1`,
      [slug]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'Negocio no encontrado.' }, 404);
    }

    const plan = resolveEffectivePlan(shop, getGdlNow().date);
    if (plan.effectiveTier === 'FREE') {
      return c.json(
        {
          error:
            'El acceso de barberos secundarios (/silla) está disponible en Plan Básico ($50/mes) y Plan Pro ($150/mes).'
        },
        403
      );
    }

    const activeStaffRes = await query<{
      id: string;
      display_name: string;
      is_owner_chair: number;
      pin_code: string | null;
      commission_pct: number;
      can_collect: number;
    }>(
      c.env.DB,
      `SELECT id, display_name, is_owner_chair, pin_code, commission_pct,
              COALESCE(can_collect, 0) AS can_collect
       FROM shop_staff
       WHERE shop_id = ? AND is_active = 1
       ORDER BY is_owner_chair DESC, created_at ASC`,
      [shop.id]
    );

    const allowedChairs = activeStaffRes.rows.slice(0, plan.capabilities.maxStaff);
    const matched = allowedChairs.find((st) => {
      if (!st.pin_code || st.pin_code.trim() !== pin) return false;
      if (body.staffId?.trim()) return st.id === body.staffId.trim();
      return true;
    });

    if (!matched) {
      return c.json({ error: 'PIN incorrecto o silla inactiva en este plan.' }, 401);
    }

    const canCollect = Boolean(matched.can_collect);
    const token = await signToken(
      {
        userId: matched.id,
        role: 'STAFF',
        shopId: shop.id,
        staffId: matched.id
      },
      getJwtSecret(c.env)
    );

    return c.json({
      token,
      staff: {
        id: matched.id,
        displayName: matched.display_name,
        commissionPct: Number(matched.commission_pct ?? 50),
        isOwnerChair: Boolean(matched.is_owner_chair),
        can_collect: canCollect ? 1 : 0,
        canCollect
      },
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        planTier: plan.effectiveTier
      }
    });
  });

  app.get('/api/staff/overview', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const nowGdl = getGdlNow();
    const targetDate = c.req.query('date')?.trim() || nowGdl.date;

    const [shopRes, staffRes] = await Promise.all([
      query<{
        id: string;
        slug: string;
        name: string;
        plan_tier: string;
        plan_expires_at: string | null;
      }>(
        c.env.DB,
        `SELECT id, slug, name, plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
        [auth.shopId]
      ),
      query<{
        id: string;
        display_name: string;
        is_owner_chair: number;
        is_active: number;
        commission_pct: number;
        can_collect: number;
      }>(
        c.env.DB,
        `SELECT id, display_name, is_owner_chair, is_active, commission_pct,
                COALESCE(can_collect, 0) AS can_collect
         FROM shop_staff WHERE id = ? AND shop_id = ? LIMIT 1`,
        [auth.staffId, auth.shopId]
      )
    ]);

    const shop = shopRes.rows[0];
    const staff = staffRes.rows[0];
    if (!shop || !staff || !staff.is_active) {
      return c.json({ error: 'Tu silla ya no se encuentra activa en el negocio.' }, 403);
    }

    const plan = resolveEffectivePlan(shop, nowGdl.date);
    if (plan.effectiveTier === 'FREE') {
      return c.json(
        { error: 'La cuenta regresó a Plan Gratis; las sillas secundarias están pausadas.' },
        403
      );
    }

    const canCollect = Boolean(staff.can_collect);

    const [pendingRes, dayRes, cashRes, productsRes, servicesRes, promotionsRes] = await Promise.all([
      query<{
        id: string;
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
        promo_title: string | null;
      }>(
        c.env.DB,
        `SELECT a.id, a.client_name, a.client_phone, a.client_notes,
                a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
                a.status, a.proposed_date, a.proposed_start_time,
                sv.name AS service_name, sv.duration_min AS service_duration,
                pr.title AS promo_title
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN promotions pr ON pr.id = a.promotion_id
         WHERE a.shop_id = ? AND a.staff_id = ?
           AND a.status IN ('PENDING', 'COUNTER_PROPOSED')
           AND a.appointment_date >= ?
         ORDER BY a.appointment_date ASC, a.start_time ASC`,
        [shop.id, staff.id, nowGdl.date]
      ),
      query<{
        id: string;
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
        promo_title: string | null;
      }>(
        c.env.DB,
        `SELECT a.id, a.client_name, a.client_phone, a.client_notes,
                a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
                a.status, a.rejection_reason,
                sv.name AS service_name, sv.duration_min AS service_duration,
                pr.title AS promo_title
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN promotions pr ON pr.id = a.promotion_id
         WHERE a.shop_id = ? AND a.staff_id = ? AND a.appointment_date = ?
         ORDER BY a.start_time ASC`,
        [shop.id, staff.id, targetDate]
      ),
      query<{ total_in: number; cnt: number }>(
        c.env.DB,
        `SELECT COALESCE(SUM(amount_mxn), 0) AS total_in, COUNT(*) AS cnt
         FROM cash_movements
         WHERE shop_id = ? AND staff_id = ? AND movement_type = 'IN' AND local_date = ?`,
        [shop.id, staff.id, nowGdl.date]
      ),
      query<{
        id: string;
        name: string;
        price_mxn: number;
        track_inventory: number;
        stock_qty: number;
      }>(
        c.env.DB,
        `SELECT id, name, price_mxn, track_inventory, stock_qty
         FROM products WHERE shop_id = ? AND is_active = 1
         ORDER BY name ASC`,
        [shop.id]
      ),
      canCollect
        ? query<{
            id: string;
            name: string;
            duration_min: number;
            price_mxn: number;
          }>(
            c.env.DB,
            `SELECT id, name, duration_min, price_mxn
             FROM services WHERE shop_id = ? AND is_active = 1
             ORDER BY sort_order ASC, name ASC`,
            [shop.id]
          )
        : Promise.resolve({ rows: [] as Array<{ id: string; name: string; duration_min: number; price_mxn: number }>, rowCount: 0 }),
      canCollect && plan.capabilities.allowPromotions
        ? query<{
            id: string;
            title: string;
            regular_price_mxn: number;
            promo_price_mxn: number;
            service_name: string;
            included_product_name: string | null;
          }>(
            c.env.DB,
            `SELECT pr.id, pr.title, pr.regular_price_mxn, pr.promo_price_mxn,
                    sv.name AS service_name,
                    p.name AS included_product_name
             FROM promotions pr
             JOIN services sv ON sv.id = pr.service_id
             LEFT JOIN products p ON p.id = pr.included_product_id
             WHERE pr.shop_id = ? AND pr.is_active = 1
               AND (pr.valid_until IS NULL OR pr.valid_until >= ?)
             ORDER BY pr.created_at DESC`,
            [shop.id, nowGdl.date]
          )
        : Promise.resolve({
            rows: [] as Array<{
              id: string;
              title: string;
              regular_price_mxn: number;
              promo_price_mxn: number;
              service_name: string;
              included_product_name: string | null;
            }>,
            rowCount: 0
          })
    ]);

    const apptIds = Array.from(
      new Set([...pendingRes.rows.map((r) => r.id), ...dayRes.rows.map((r) => r.id)])
    );
    const productsByAppt = new Map<
      string,
      Array<{ productId: string; productName: string; qty: number; unitPriceMxn: number }>
    >();
    if (apptIds.length > 0) {
      const placeholders = apptIds.map(() => '?').join(',');
      const apRes = await query<{
        appointment_id: string;
        product_id: string;
        product_name: string;
        qty: number;
        unit_price_mxn: number;
      }>(
        c.env.DB,
        `SELECT appointment_id, product_id, product_name, qty, unit_price_mxn
         FROM appointment_products WHERE appointment_id IN (${placeholders})`,
        apptIds
      );
      for (const row of apRes.rows) {
        const list = productsByAppt.get(row.appointment_id) || [];
        list.push({
          productId: row.product_id,
          productName: row.product_name,
          qty: Number(row.qty),
          unitPriceMxn: Number(row.unit_price_mxn)
        });
        productsByAppt.set(row.appointment_id, list);
      }
    }

    const grossTodayMxn = Number((Number(cashRes.rows[0]?.total_in || 0)).toFixed(2));
    const commissionPct = Number(staff.commission_pct ?? 50);
    const estimatedCommissionMxn =
      staff.is_owner_chair || canCollect
        ? grossTodayMxn
        : Number(((grossTodayMxn * commissionPct) / 100).toFixed(2));

    return c.json({
      todayGdl: nowGdl.date,
      selectedDate: targetDate,
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        planTier: plan.effectiveTier
      },
      staff: {
        id: staff.id,
        displayName: staff.display_name,
        commissionPct,
        isOwnerChair: Boolean(staff.is_owner_chair),
        can_collect: canCollect ? 1 : 0,
        canCollect
      },
      stats: {
        completedToday: Number(cashRes.rows[0]?.cnt || 0),
        grossTodayMxn,
        estimatedCommissionMxn
      },
      products: productsRes.rows
        .slice(0, plan.capabilities.maxProducts)
        .map((p) => ({
          id: p.id,
          name: p.name,
          priceMxn: Number(p.price_mxn),
          trackInventory: plan.effectiveTier === 'PRO' && Boolean(p.track_inventory),
          stockQty: Number(p.stock_qty || 0),
          outOfStock:
            plan.effectiveTier === 'PRO' && Boolean(p.track_inventory) && Number(p.stock_qty) <= 0
        })),
      services: servicesRes.rows.map((sv) => ({
        id: sv.id,
        name: sv.name,
        durationMin: Number(sv.duration_min),
        priceMxn: Number(sv.price_mxn)
      })),
      promotions: promotionsRes.rows.map((pr) => ({
        id: pr.id,
        title: pr.title,
        serviceName: pr.service_name,
        includedProductName: pr.included_product_name,
        regularPriceMxn: Number(pr.regular_price_mxn),
        promoPriceMxn: Number(pr.promo_price_mxn)
      })),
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
        promoTitle: r.promo_title,
        reservedProducts: productsByAppt.get(r.id) || []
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
        promoTitle: r.promo_title,
        reservedProducts: productsByAppt.get(r.id) || []
      }))
    });
  });

  app.patch('/api/staff/appointments/:id/decision', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const id = c.req.param('id');
    const check = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM appointments WHERE id = ? AND shop_id = ? AND staff_id = ? LIMIT 1`,
      [id, auth.shopId, auth.staffId]
    );
    if (!check.rows[0]) {
      return c.json({ error: 'Esa cita no está asignada a tu silla.' }, 404);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      action?: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'CANCEL' | 'NO_SHOW' | 'COMPLETE';
      reason?: string;
      proposedDate?: string;
      proposedStartTime?: string;
      finalAmountMxn?: number;
      paymentMethod?: 'CASH' | 'TRANSFER' | 'CARD';
      extraNote?: string;
      extraProducts?: ExtraProductSaleInput[];
    };

    if (body.action === 'COMPLETE') {
      const partnerCheck = await requirePartnerStaff(c.env.DB, auth.shopId!, auth.staffId!);
      if (!partnerCheck.ok) {
        return c.json({ error: partnerCheck.error }, 403);
      }
    }

    try {
      const result = await applyAppointmentDecisionOp({
        db: c.env.DB,
        shopId: auth.shopId!,
        appointmentId: id,
        action: body.action,
        reason: body.reason,
        closeRestOfToday: false,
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
      return c.json(result);
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400 | 404);
      }
      throw err;
    }
  });

  app.post('/api/staff/appointments/:id/complete', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const partnerCheck = await requirePartnerStaff(c.env.DB, auth.shopId!, auth.staffId!);
    if (!partnerCheck.ok) {
      return c.json({ error: partnerCheck.error }, 403);
    }

    const id = c.req.param('id');
    const check = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM appointments WHERE id = ? AND shop_id = ? AND staff_id = ? LIMIT 1`,
      [id, auth.shopId, auth.staffId]
    );
    if (!check.rows[0]) {
      return c.json({ error: 'Esa cita no está asignada a tu silla.' }, 404);
    }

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

  app.get('/api/staff/cash/summary', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const partnerCheck = await requirePartnerStaff(c.env.DB, auth.shopId!, auth.staffId!);
    if (!partnerCheck.ok) {
      return c.json({ error: partnerCheck.error }, 403);
    }

    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const plan = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (plan.effectiveTier === 'FREE') {
      return c.json(
        { error: 'La cuenta regresó a Plan Gratis; las sillas secundarias están pausadas.' },
        403
      );
    }

    const period = c.req.query('period') === 'week' ? 'week' : 'today';
    const summary = await getStaffCashSummaryOp(c.env.DB, auth.shopId!, auth.staffId!, period);
    return c.json(summary);
  });

  app.post('/api/staff/cash/walk-in', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const partnerCheck = await requirePartnerStaff(c.env.DB, auth.shopId!, auth.staffId!);
    if (!partnerCheck.ok) {
      return c.json({ error: partnerCheck.error }, 403);
    }

    const shopRes = await query<{ plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [auth.shopId]
    );
    const plan = resolveEffectivePlan(shopRes.rows[0] || {}, getGdlNow().date);
    if (plan.effectiveTier === 'FREE') {
      return c.json(
        { error: 'La cuenta regresó a Plan Gratis; las sillas secundarias están pausadas.' },
        403
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      items?: CartSaleItemInput[];
      concept?: string;
      amountMxn?: number;
      paymentMethod?: string;
      category?: string;
      productId?: string;
      qty?: number;
    };

    try {
      if (Array.isArray(body.items) && body.items.length > 0) {
        const saved = await recordCartSaleOp(c.env.DB, {
          shopId: auth.shopId!,
          staffId: auth.staffId!,
          items: body.items,
          paymentMethod: body.paymentMethod
        });
        return c.json(saved, 201);
      }

      const saved = await recordWalkInOp(c.env.DB, {
        shopId: auth.shopId!,
        staffId: auth.staffId!,
        concept: body.concept,
        amountMxn: body.amountMxn,
        paymentMethod: body.paymentMethod,
        category: body.category,
        productId: body.productId,
        qty: body.qty
      });
      return c.json(saved, 201);
    } catch (err) {
      if (err instanceof HttpError) {
        return c.json({ error: err.message }, err.statusCode as 400 | 404);
      }
      throw err;
    }
  });

  app.delete('/api/staff/cash/:id', async (c) => {
    const authRes = await requireStaffAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const partnerCheck = await requirePartnerStaff(c.env.DB, auth.shopId!, auth.staffId!);
    if (!partnerCheck.ok) {
      return c.json({ error: partnerCheck.error }, 403);
    }

    const id = c.req.param('id');
    const todayGdl = getGdlNow().date;

    const res = await query<{ id: string }>(
      c.env.DB,
      `DELETE FROM cash_movements
       WHERE id = ? AND shop_id = ? AND staff_id = ? AND local_date = ? AND appointment_id IS NULL
       RETURNING id`,
      [id, auth.shopId, auth.staffId, todayGdl]
    );
    if (res.rows.length === 0) {
      return c.json(
        { error: 'Movimiento no encontrado o no puedes eliminar este registro.' },
        404
      );
    }
    return c.json({ ok: true });
  });
}
