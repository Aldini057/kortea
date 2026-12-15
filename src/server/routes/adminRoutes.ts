import type { Hono } from 'hono';
import { batch, nowIso, query, type Env } from '../db.js';
import { getJwtSecret, requireAdminAuth, signToken, verifyPassword } from '../auth.js';
import { GRACE_DAYS, normalizePlanTier, resolveEffectivePlan } from '../plans.js';
import { addDaysToDateStr, getGdlNow } from '../slots.js';

export function registerAdminRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/admin/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      identifier?: string;
      password?: string;
    };
    const identifier = body.identifier?.trim().toLowerCase() || '';
    const password = body.password || '';
    if (!identifier || !password) {
      return c.json({ error: 'Ingresa tu correo y contraseña de Super Admin.' }, 400);
    }

    const res = await query<{
      id: string;
      role: string;
      full_name: string;
      email: string | null;
      password_hash: string;
    }>(
      c.env.DB,
      `SELECT id, role, full_name, email, password_hash
       FROM users
       WHERE role = 'SUPER_ADMIN' AND (LOWER(email) = ? OR phone = ?)
       LIMIT 1`,
      [identifier, identifier]
    );

    const admin = res.rows[0];
    if (!admin || !(await verifyPassword(password, admin.password_hash))) {
      return c.json({ error: 'Credenciales de Super Admin inválidas.' }, 401);
    }

    const token = await signToken(
      { userId: admin.id, role: 'SUPER_ADMIN', shopId: null },
      getJwtSecret(c.env)
    );

    return c.json({
      token,
      admin: {
        id: admin.id,
        fullName: admin.full_name,
        email: admin.email,
        role: admin.role
      }
    });
  });

  app.get('/api/admin/overview', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const nowGdl = getGdlNow();
    const todayGdl = nowGdl.date;
    const weekStartGdl = addDaysToDateStr(todayGdl, -6);
    const active21DaysAgo = addDaysToDateStr(todayGdl, -21);

    const [
      shopsRes,
      wauRes,
      respTimesRes,
      weekCashRes,
      weekCompletedRes,
      paidLogsShopsRes,
      logsRes,
      bannersRes,
      countsRes
    ] = await Promise.all([
      query<{
        id: string;
        slug: string;
        name: string;
        category: string;
        plan_tier: string;
        plan_expires_at: string | null;
        is_verified: number;
        is_published: number;
        municipality: string;
        neighborhood: string;
        phone_whatsapp: string;
        created_at: string;
        owner_name: string;
        owner_email: string | null;
      }>(
        c.env.DB,
        `SELECT s.id, s.slug, s.name, s.category, s.plan_tier, s.plan_expires_at,
                s.is_verified, s.is_published, s.municipality, s.neighborhood,
                s.phone_whatsapp, s.created_at,
                u.full_name AS owner_name, u.email AS owner_email
         FROM shops s
         JOIN users u ON u.id = s.owner_id
         ORDER BY s.created_at ASC`
      ),
      query<{ shop_id: string }>(
        c.env.DB,
        `SELECT DISTINCT shop_id FROM (
           SELECT shop_id FROM appointments
           WHERE appointment_date >= ? AND status IN ('CONFIRMED', 'COMPLETED')
           UNION
           SELECT shop_id FROM cash_movements
           WHERE local_date >= ?
         )`,
        [weekStartGdl, weekStartGdl]
      ),
      query<{ created_at: string; responded_at: string }>(
        c.env.DB,
        `SELECT created_at, responded_at
         FROM appointments
         WHERE responded_at IS NOT NULL AND created_at IS NOT NULL
         ORDER BY responded_at DESC
         LIMIT 200`
      ),
      query<{ cnt: number; vol: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_mxn), 0) AS vol
         FROM cash_movements
         WHERE movement_type = 'IN' AND local_date >= ? AND local_date <= ?`,
        [weekStartGdl, todayGdl]
      ),
      query<{ cnt: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS cnt
         FROM appointments
         WHERE status = 'COMPLETED' AND appointment_date >= ? AND appointment_date <= ?`,
        [weekStartGdl, todayGdl]
      ),
      query<{ shop_id: string }>(
        c.env.DB,
        `SELECT DISTINCT shop_id FROM subscriptions_log WHERE plan_tier IN ('BASIC', 'PRO')`
      ),
      query<{
        id: string;
        shop_id: string;
        shop_name: string;
        plan_tier: string;
        months_paid: number;
        amount_mxn: number;
        payment_channel: string;
        external_ref: string | null;
        approved_at: string | null;
        expires_at: string | null;
        created_at: string;
      }>(
        c.env.DB,
        `SELECT sl.*, s.name AS shop_name
         FROM subscriptions_log sl
         JOIN shops s ON s.id = sl.shop_id
         ORDER BY sl.created_at DESC
         LIMIT 40`
      ),
      query<{
        id: string;
        placement: string;
        sponsor_name: string;
        headline: string;
        subtext: string | null;
        cta_label: string;
        image_url: string | null;
        target_url: string;
        municipality_filter: string | null;
        impressions_count: number;
        clicks_count: number;
        active_until: string | null;
        is_active: number;
        created_at: string;
      }>(c.env.DB, `SELECT * FROM ad_banners ORDER BY created_at DESC`),
      query<{
        shop_id: string;
        staff_count: number;
        products_count: number;
        appts_count: number;
      }>(
        c.env.DB,
        `SELECT s.id AS shop_id,
                (SELECT COUNT(*) FROM shop_staff st WHERE st.shop_id = s.id AND st.is_active = 1) AS staff_count,
                (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id AND p.is_active = 1) AS products_count,
                (SELECT COUNT(*) FROM appointments a WHERE a.shop_id = s.id) AS appts_count
         FROM shops s`
      )
    ]);

    const countsMap = new Map(countsRes.rows.map((r) => [r.shop_id, r]));

    // Median response time in minutes
    const deltasMin: number[] = [];
    for (const r of respTimesRes.rows) {
      const cMs = Date.parse(r.created_at);
      const rMs = Date.parse(r.responded_at);
      if (!Number.isNaN(cMs) && !Number.isNaN(rMs) && rMs >= cMs) {
        const mins = (rMs - cMs) / 60_000;
        if (mins <= 2880) deltasMin.push(mins);
      }
    }
    deltasMin.sort((a, b) => a - b);
    const medianResponseMinutes =
      deltasMin.length === 0
        ? 0
        : Number(deltasMin[Math.floor(deltasMin.length / 2)].toFixed(1));

    let freeCount = 0;
    let basicCount = 0;
    let proCount = 0;
    let expiringSoonCount = 0;
    let expiredGraceCount = 0;
    const sevenDaysLater = addDaysToDateStr(todayGdl, 7);

    const shops = shopsRes.rows.map((s) => {
      const plan = resolveEffectivePlan(s, todayGdl);
      if (plan.effectiveTier === 'PRO') proCount += 1;
      else if (plan.effectiveTier === 'BASIC') basicCount += 1;
      else freeCount += 1;

      if (plan.isExpiredDowngrade) expiredGraceCount += 1;
      else if (plan.planExpiresAt && plan.planExpiresAt <= sevenDaysLater) expiringSoonCount += 1;

      const meta = countsMap.get(s.id);
      return {
        id: s.id,
        slug: s.slug,
        name: s.name,
        category: s.category,
        storedPlanTier: plan.storedTier,
        effectivePlanTier: plan.effectiveTier,
        planExpiresAt: plan.planExpiresAt,
        inGracePeriod: plan.inGracePeriod,
        isExpiredDowngrade: plan.isExpiredDowngrade,
        isVerified: Boolean(s.is_verified),
        isPublished: Boolean(s.is_published),
        municipality: s.municipality,
        neighborhood: s.neighborhood,
        phoneWhatsapp: s.phone_whatsapp,
        ownerName: s.owner_name,
        ownerEmail: s.owner_email,
        staffCount: Number(meta?.staff_count || 0),
        productsCount: Number(meta?.products_count || 0),
        appointmentsCount: Number(meta?.appts_count || 0),
        createdAt: s.created_at
      };
    });

    const totalShops = shops.length;
    const paidShops = basicCount + proCount;
    const eligibleConversionShops = shops.filter(
      (s) => s.createdAt.slice(0, 10) <= active21DaysAgo || s.effectivePlanTier !== 'FREE'
    ).length;
    const paidConversionPct = Number(
      ((paidShops / Math.max(1, eligibleConversionShops || totalShops)) * 100).toFixed(1)
    );

    const everPaidCount = paidLogsShopsRes.rows.length;
    const retentionPct =
      everPaidCount === 0
        ? 100
        : Number((Math.min(1, paidShops / everPaidCount) * 100).toFixed(1));

    const mrrMxn = basicCount * 50 + proCount * 150;
    const cloudCostMxn = 0;

    return c.json({
      todayGdl,
      weekStartGdl,
      kpis: {
        wauShops: wauRes.rows.length,
        totalShops,
        medianResponseMinutes,
        weeklyTransactionsCount: Number(weekCashRes.rows[0]?.cnt || 0),
        weeklyCompletedApptsCount: Number(weekCompletedRes.rows[0]?.cnt || 0),
        weeklyVolumeMxn: Number((Number(weekCashRes.rows[0]?.vol || 0)).toFixed(2)),
        paidConversionPct,
        freeCount,
        basicCount,
        proCount,
        retentionPct,
        expiringSoonCount,
        expiredGraceCount,
        mrrMxn,
        cloudCostMxn
      },
      shops,
      subscriptionsLog: logsRes.rows.map((l) => ({
        id: l.id,
        shopId: l.shop_id,
        shopName: l.shop_name,
        planTier: l.plan_tier,
        monthsPaid: Number(l.months_paid),
        amountMxn: Number(l.amount_mxn),
        paymentChannel: l.payment_channel,
        externalRef: l.external_ref,
        approvedAt: l.approved_at,
        expiresAt: l.expires_at,
        createdAt: l.created_at
      })),
      banners: bannersRes.rows.map((b) => {
        const impressionsCount = Number(b.impressions_count || 0);
        const clicksCount = Number(b.clicks_count || 0);
        return {
          id: b.id,
          placement: b.placement,
          sponsorName: b.sponsor_name,
          headline: b.headline,
          subtext: b.subtext,
          ctaLabel: b.cta_label,
          imageUrl: b.image_url,
          targetUrl: b.target_url,
          municipalityFilter: b.municipality_filter,
          impressionsCount,
          clicksCount,
          ctrPct:
            impressionsCount > 0 ? Number(((clicksCount / impressionsCount) * 100).toFixed(2)) : 0,
          activeUntil: b.active_until,
          isActive: Boolean(b.is_active)
        };
      })
    });
  });

  app.post('/api/admin/subscriptions/activate', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const body = (await c.req.json().catch(() => ({}))) as {
      shopId?: string;
      planTier?: string;
      monthsPaid?: number;
      amountMxn?: number;
      paymentChannel?: string;
      externalRef?: string;
      expiresAt?: string;
    };

    const shopId = body.shopId?.trim();
    if (!shopId) return c.json({ error: 'Selecciona el negocio.' }, 400);

    const shopRes = await query<{ id: string; plan_tier: string; plan_expires_at: string | null }>(
      c.env.DB,
      `SELECT id, plan_tier, plan_expires_at FROM shops WHERE id = ? LIMIT 1`,
      [shopId]
    );
    const shop = shopRes.rows[0];
    if (!shop) return c.json({ error: 'Negocio no encontrado.' }, 404);

    const planTier = normalizePlanTier(body.planTier);
    const monthsPaid = Math.max(1, Math.min(36, Math.round(Number(body.monthsPaid) || 1)));
    const defaultPrice = planTier === 'PRO' ? 150 : planTier === 'BASIC' ? 50 : 0;
    const amountMxn =
      body.amountMxn !== undefined && Number.isFinite(Number(body.amountMxn))
        ? Math.max(0, Number(Number(body.amountMxn).toFixed(2)))
        : defaultPrice * monthsPaid;
    const channel = ['SPEI_MANUAL', 'STRIPE', 'MERCADOPAGO', 'PROMO'].includes(
      body.paymentChannel || ''
    )
      ? body.paymentChannel!
      : 'SPEI_MANUAL';
    const todayGdl = getGdlNow().date;

    let nextExpiresAt: string | null = null;
    if (planTier !== 'FREE') {
      if (body.expiresAt?.trim()) {
        nextExpiresAt = body.expiresAt.trim().slice(0, 10);
      } else {
        const currentExp = shop.plan_expires_at?.slice(0, 10);
        const baseDate = currentExp && currentExp > todayGdl ? currentExp : todayGdl;
        nextExpiresAt = addDaysToDateStr(baseDate, monthsPaid * 30);
      }
    }

    const logId = crypto.randomUUID();
    const now = nowIso();
    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `UPDATE shops
              SET plan_tier = ?,
                  plan_expires_at = ?,
                  is_verified = CASE WHEN ? = 'PRO' THEN 1 ELSE is_verified END
              WHERE id = ?`,
        params: [planTier, nextExpiresAt, planTier, shopId]
      },
      {
        sql: `INSERT INTO subscriptions_log (id, shop_id, plan_tier, months_paid, amount_mxn, payment_channel, external_ref, approved_at, expires_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          logId,
          shopId,
          planTier,
          monthsPaid,
          amountMxn,
          channel,
          body.externalRef?.trim() || null,
          now,
          nextExpiresAt
        ]
      }
    ];

    await batch(c.env.DB, statements);
    return c.json({ ok: true, shopId, planTier, expiresAt: nextExpiresAt, logId });
  });

  app.post('/api/admin/subscriptions/enforce-downgrades', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const todayGdl = getGdlNow().date;
    const cutoffDate = addDaysToDateStr(todayGdl, -GRACE_DAYS);
    const res = await query<{ id: string }>(
      c.env.DB,
      `UPDATE shops
       SET plan_tier = 'FREE'
       WHERE plan_tier IN ('BASIC', 'PRO')
         AND plan_expires_at IS NOT NULL
         AND TRIM(plan_expires_at) <> ''
         AND SUBSTR(plan_expires_at, 1, 10) < ?
       RETURNING id`,
      [cutoffDate]
    );
    return c.json({ ok: true, downgradedCount: res.rows.length, cutoffDate });
  });

  app.patch('/api/admin/shops/:id', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      isVerified?: boolean;
      isPublished?: boolean;
    };

    const res = await query<{ id: string }>(
      c.env.DB,
      `UPDATE shops
       SET is_verified = COALESCE(?, is_verified),
           is_published = COALESCE(?, is_published)
       WHERE id = ?
       RETURNING id`,
      [
        body.isVerified !== undefined ? (body.isVerified ? 1 : 0) : null,
        body.isPublished !== undefined ? (body.isPublished ? 1 : 0) : null,
        id
      ]
    );
    if (!res.rows[0]) return c.json({ error: 'Negocio no encontrado.' }, 404);
    return c.json({ ok: true });
  });

  app.post('/api/admin/banners', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const body = (await c.req.json().catch(() => ({}))) as {
      placement?: string;
      sponsorName?: string;
      headline?: string;
      subtext?: string;
      ctaLabel?: string;
      imageUrl?: string;
      targetUrl?: string;
      municipalityFilter?: string;
      activeUntil?: string;
      isActive?: boolean;
    };

    const placement =
      body.placement === 'OWNER_FREE_DASHBOARD' ? 'OWNER_FREE_DASHBOARD' : 'PUBLIC_FREE_SHOP';
    const sponsorName = body.sponsorName?.trim();
    const headline = body.headline?.trim();
    const targetUrl = body.targetUrl?.trim();
    if (!sponsorName || !headline || !targetUrl) {
      return c.json({ error: 'Indica patrocinador, título y URL de destino.' }, 400);
    }

    const id = crypto.randomUUID();
    await query(
      c.env.DB,
      `INSERT INTO ad_banners (
         id, placement, sponsor_name, headline, subtext, cta_label, image_url, target_url, municipality_filter, active_until, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        placement,
        sponsorName,
        headline,
        body.subtext?.trim() || null,
        body.ctaLabel?.trim() || 'Ver oferta',
        body.imageUrl?.trim() || null,
        targetUrl,
        body.municipalityFilter?.trim() || null,
        body.activeUntil?.trim() || null,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : 1
      ]
    );
    return c.json({ id }, 201);
  });

  app.put('/api/admin/banners/:id', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      placement?: string;
      sponsorName?: string;
      headline?: string;
      subtext?: string;
      ctaLabel?: string;
      imageUrl?: string | null;
      targetUrl?: string;
      municipalityFilter?: string | null;
      activeUntil?: string | null;
      isActive?: boolean;
    };

    const existingRes = await query<{
      subtext: string | null;
      image_url: string | null;
      municipality_filter: string | null;
      active_until: string | null;
    }>(
      c.env.DB,
      `SELECT subtext, image_url, municipality_filter, active_until FROM ad_banners WHERE id = ? LIMIT 1`,
      [id]
    );
    const ex = existingRes.rows[0];
    if (!ex) return c.json({ error: 'Banner no encontrado.' }, 404);

    await query(
      c.env.DB,
      `UPDATE ad_banners
       SET placement = COALESCE(?, placement),
           sponsor_name = COALESCE(?, sponsor_name),
           headline = COALESCE(?, headline),
           subtext = ?,
           cta_label = COALESCE(?, cta_label),
           image_url = ?,
           target_url = COALESCE(?, target_url),
           municipality_filter = ?,
           active_until = ?,
           is_active = COALESCE(?, is_active)
       WHERE id = ?`,
      [
        body.placement && ['PUBLIC_FREE_SHOP', 'OWNER_FREE_DASHBOARD'].includes(body.placement)
          ? body.placement
          : null,
        body.sponsorName?.trim() || null,
        body.headline?.trim() || null,
        body.subtext !== undefined ? body.subtext.trim() || null : ex.subtext,
        body.ctaLabel?.trim() || null,
        body.imageUrl !== undefined ? body.imageUrl?.trim() || null : ex.image_url,
        body.targetUrl?.trim() || null,
        body.municipalityFilter !== undefined
          ? body.municipalityFilter?.trim() || null
          : ex.municipality_filter,
        body.activeUntil !== undefined ? body.activeUntil?.trim() || null : ex.active_until,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : null,
        id
      ]
    );

    return c.json({ ok: true });
  });

  app.delete('/api/admin/banners/:id', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;
    const id = c.req.param('id');
    await query(c.env.DB, `DELETE FROM ad_banners WHERE id = ?`, [id]);
    return c.json({ ok: true });
  });
}
