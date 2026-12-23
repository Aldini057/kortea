import type { Hono } from 'hono';
import { batch, nowIso, query, type Env } from '../db.js';
import { getJwtSecret, requireAdminAuth, signToken, timingSafeEqualStrings } from '../auth.js';
import { GRACE_DAYS, normalizePlanTier, resolveEffectivePlan } from '../plans.js';
import { addDaysToDateStr, getGdlNow } from '../slots.js';
import { normalizeSocialUrl } from '../lib/social.js';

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

    const configuredAdminPassword = c.env.ADMIN_PASSWORD;
    if (!configuredAdminPassword) {
      return c.json(
        { error: 'Acceso de Super Admin no configurado en el servidor.' },
        503
      );
    }

    const res = await query<{
      id: string;
      role: string;
      full_name: string;
      email: string | null;
    }>(
      c.env.DB,
      `SELECT id, role, full_name, email
       FROM users
       WHERE role = 'SUPER_ADMIN' AND (LOWER(email) = ? OR phone = ?)
       LIMIT 1`,
      [identifier, identifier]
    );

    const admin = res.rows[0];
    const passwordMatches = await timingSafeEqualStrings(password, configuredAdminPassword);
    if (!admin || !passwordMatches) {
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
        is_claimed: number;
        claim_code: string | null;
        onboarding_completed: number;
        municipality: string;
        neighborhood: string;
        phone_whatsapp: string;
        created_at: string;
        owner_name: string;
        owner_email: string | null;
      }>(
        c.env.DB,
        `SELECT s.id, s.slug, s.name, s.category, s.plan_tier, s.plan_expires_at,
                s.is_verified, s.is_published, s.is_claimed, s.claim_code, s.onboarding_completed,
                s.municipality, s.neighborhood,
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
        isClaimed: Number(s.is_claimed ?? 1) !== 0,
        claimCode: s.claim_code || null,
        onboardingCompleted: Number(s.onboarding_completed ?? 1) !== 0,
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
    const paidConversionPct =
      totalShops === 0 ? 0 : Number(((paidShops / totalShops) * 100).toFixed(1));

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

  const RESERVED_SLUGS = new Set([
    'admin',
    'panel',
    'registro',
    'acceso',
    'cliente',
    'mis-citas',
    'silla',
    'terminos',
    'privacidad',
    'api',
    'c'
  ]);

  function slugifyInvite(text: string): string {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
  }

  function normalizeInvitePhone(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
    if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
    return digits.slice(-10);
  }

  function randomClaimCode(alphanumeric = false): string {
    const buf = new Uint32Array(3);
    crypto.getRandomValues(buf);
    if (!alphanumeric) {
      const digits = String(buf[0] % 1000).padStart(3, '0');
      return `KRT${digits}`;
    }
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      suffix += chars[buf[i] % chars.length];
    }
    return `KRT${suffix}`;
  }

  const BULK_SAMPLE_SERVICES_BY_CATEGORY: Record<
    string,
    Array<{ name: string; durationMin: number; priceMxn: number; description?: string }>
  > = {
    BARBERSHOP: [
      { name: 'Corte Clásico / Fade', durationMin: 30, priceMxn: 150 },
      { name: 'Corte + Barba', durationMin: 45, priceMxn: 220 },
      { name: 'Delineado de Barba', durationMin: 20, priceMxn: 100 }
    ],
    SALON: [
      { name: 'Corte y Estilizado', durationMin: 45, priceMxn: 250 },
      { name: 'Peinado y Secado', durationMin: 40, priceMxn: 280 },
      { name: 'Retoque de Color', durationMin: 60, priceMxn: 450 }
    ],
    UNISEX: [
      { name: 'Corte Clásico / Fade', durationMin: 30, priceMxn: 150 },
      { name: 'Corte y Estilizado', durationMin: 45, priceMxn: 250 },
      { name: 'Peinado y Secado', durationMin: 40, priceMxn: 280 }
    ]
  };

  interface ClaimInvitePayload {
    name?: string;
    category?: string;
    slug?: string;
    phoneWhatsapp?: string;
    phone?: string;
    addressLine?: string;
    address?: string;
    neighborhood?: string;
    municipality?: string;
    description?: string;
    instagramUrl?: string | null;
    instagram?: string | null;
    tiktokUrl?: string | null;
    tiktok?: string | null;
    openTime?: string;
    closeTime?: string;
    openDays?: number[];
    schedules?: Array<{
      dayOfWeek?: number;
      day?: number;
      openTime?: string;
      closeTime?: string;
      open?: string;
      close?: string;
      isClosed?: boolean;
      closed?: boolean;
      isOpen?: boolean;
      is_open?: boolean | number;
      is_closed?: boolean | number;
    }>;
    services?: Array<{
      name?: string;
      durationMin?: number | string;
      duration?: number | string;
      priceMxn?: number | string;
      price?: number | string;
      description?: string;
    }>;
    sampleServices?:
      | boolean
      | Array<{
          name?: string;
          durationMin?: number | string;
          duration?: number | string;
          priceMxn?: number | string;
          price?: number | string;
          description?: string;
        }>;
  }

  type CreateClaimInviteResult =
    | {
        ok: true;
        shop: {
          id: string;
          slug: string;
          name: string;
          category: string;
          municipality: string;
          neighborhood: string;
          addressLine: string;
          phoneWhatsapp: string;
          description: string | null;
          instagramUrl: string | null;
          tiktokUrl: string | null;
          claimCode: string;
          isClaimed: false;
          permanentUrl: string;
        };
      }
    | {
        ok: false;
        status: 400 | 409 | 500;
        error: string;
        slug: string;
      };

  async function createClaimInviteRecord(
    db: Env['DB'],
    ownerId: string,
    body: ClaimInvitePayload
  ): Promise<CreateClaimInviteResult> {
    const name = body.name?.trim() || '';
    const category = ['BARBERSHOP', 'SALON', 'UNISEX'].includes(body.category || '')
      ? body.category!
      : 'BARBERSHOP';
    const rawSlug = body.slug?.trim() ? slugifyInvite(body.slug) : slugifyInvite(name);
    const phone = normalizeInvitePhone(body.phoneWhatsapp ?? body.phone ?? '');
    const municipality = body.municipality?.trim() || 'Guadalajara';
    const neighborhood = body.neighborhood?.trim() || 'Centro Histórico';
    const addressLine =
      (body.addressLine ?? body.address ?? '').trim() || `${neighborhood}, ${municipality}, Jal.`;
    const description = body.description?.trim().slice(0, 400) || null;

    const igNormalized = normalizeSocialUrl(
      body.instagramUrl !== undefined ? body.instagramUrl : body.instagram,
      'instagram'
    );
    if (!igNormalized.ok) {
      return { ok: false, status: 400, error: igNormalized.error, slug: rawSlug };
    }
    const ttNormalized = normalizeSocialUrl(
      body.tiktokUrl !== undefined ? body.tiktokUrl : body.tiktok,
      'tiktok'
    );
    if (!ttNormalized.ok) {
      return { ok: false, status: 400, error: ttNormalized.error, slug: rawSlug };
    }
    const instagramUrl = igNormalized.value;
    const tiktokUrl = ttNormalized.value;

    if (!name) {
      return { ok: false, status: 400, error: 'Ingresa el nombre del negocio.', slug: rawSlug };
    }
    if (!rawSlug || rawSlug.length < 3 || RESERVED_SLUGS.has(rawSlug)) {
      return {
        ok: false,
        status: 400,
        error: 'Ingresa un slug válido de al menos 3 caracteres (sin usar rutas reservadas).',
        slug: rawSlug
      };
    }
    if (phone.length !== 10) {
      return {
        ok: false,
        status: 400,
        error: 'Ingresa un teléfono / WhatsApp válido a 10 dígitos.',
        slug: rawSlug
      };
    }

    const existingSlug = await query<{ id: string }>(
      db,
      `SELECT id FROM shops WHERE slug = ? LIMIT 1`,
      [rawSlug]
    );
    if (existingSlug.rows.length > 0) {
      return {
        ok: false,
        status: 409,
        error: `El slug "/${rawSlug}" ya está en uso. Elige otro slug único.`,
        slug: rawSlug
      };
    }

    let claimCode = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = randomClaimCode(attempt >= 12);
      const exists = await query<{ id: string }>(
        db,
        `SELECT id FROM shops WHERE UPPER(claim_code) = ? LIMIT 1`,
        [candidate]
      );
      if (exists.rows.length === 0) {
        claimCode = candidate;
        break;
      }
    }
    if (!claimCode) {
      return {
        ok: false,
        status: 500,
        error: 'No se pudo generar un código de invitación único. Reintenta.',
        slug: rawSlug
      };
    }

    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    const baseOpen = timeRe.test(body.openTime || '') ? body.openTime! : '10:00';
    const baseClose = timeRe.test(body.closeTime || '') ? body.closeTime! : '20:00';
    const parsedOpenDays = Array.isArray(body.openDays)
      ? body.openDays
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [];
    const openDaysSet = new Set(parsedOpenDays.length > 0 ? parsedOpenDays : [1, 2, 3, 4, 5, 6]);

    const scheduleMap = new Map<number, { openTime: string; closeTime: string; isClosed: boolean }>();
    for (let d = 0; d <= 6; d++) {
      const closedByDefault = !openDaysSet.has(d);
      scheduleMap.set(d, {
        openTime: closedByDefault ? '00:00' : baseOpen,
        closeTime: closedByDefault ? '00:00' : baseClose,
        isClosed: closedByDefault
      });
    }
    if (Array.isArray(body.schedules)) {
      for (const sc of body.schedules) {
        const rawDay = sc.dayOfWeek ?? sc.day;
        const day =
          rawDay === undefined || rawDay === null || String(rawDay).trim() === ''
            ? NaN
            : Number(rawDay);
        if (Number.isInteger(day) && day >= 0 && day <= 6) {
          const openCandidate = sc.openTime ?? sc.open ?? '';
          const closeCandidate = sc.closeTime ?? sc.close ?? '';
          const isClosed =
            sc.isClosed !== undefined
              ? Boolean(sc.isClosed)
              : sc.closed !== undefined
                ? Boolean(sc.closed)
                : sc.is_closed !== undefined
                  ? Boolean(Number(sc.is_closed))
                  : sc.isOpen !== undefined
                    ? !Boolean(sc.isOpen)
                    : sc.is_open !== undefined
                      ? !Boolean(Number(sc.is_open))
                      : false;
          scheduleMap.set(day, {
            openTime: isClosed
              ? timeRe.test(openCandidate)
                ? openCandidate
                : '00:00'
              : timeRe.test(openCandidate)
                ? openCandidate
                : baseOpen,
            closeTime: isClosed
              ? timeRe.test(closeCandidate)
                ? closeCandidate
                : '00:00'
              : timeRe.test(closeCandidate)
                ? closeCandidate
                : baseClose,
            isClosed
          });
        }
      }
    }

    const fallbackSamples =
      BULK_SAMPLE_SERVICES_BY_CATEGORY[category] || BULK_SAMPLE_SERVICES_BY_CATEGORY.BARBERSHOP;

    const providedServices: Array<{
      name?: string;
      durationMin?: number | string;
      duration?: number | string;
      priceMxn?: number | string;
      price?: number | string;
      description?: string;
    }> =
      Array.isArray(body.services) && body.services.length > 0
        ? body.services
        : Array.isArray(body.sampleServices) && body.sampleServices.length > 0
          ? body.sampleServices
          : [];

    const mapServiceList = (
      list: Array<{
        name?: string;
        durationMin?: number | string;
        duration?: number | string;
        priceMxn?: number | string;
        price?: number | string;
        description?: string;
      }>
    ) =>
      list
        .map((sv) => {
          const rawDuration = Number(sv.durationMin ?? sv.duration);
          const rawPrice = Number(sv.priceMxn ?? sv.price);
          return {
            name: String(sv.name || '').trim().slice(0, 80),
            description: String(sv.description || '').trim().slice(0, 200) || null,
            durationMin: Math.min(
              240,
              Math.max(
                10,
                Math.round(Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 30)
              )
            ),
            priceMxn: Math.max(0, Math.round(Number.isFinite(rawPrice) ? rawPrice : 0))
          };
        })
        .filter((sv) => sv.name.length > 0)
        .slice(0, 6);

    let cleanServices = mapServiceList(providedServices);
    if (cleanServices.length === 0 && body.sampleServices !== false) {
      cleanServices = mapServiceList(fallbackSamples);
    }

    const shopId = crypto.randomUUID();
    const staffId = crypto.randomUUID();
    const defaultChairName =
      category === 'SALON' ? 'Estilista principal' : 'Barbero principal';

    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO shops (
                id, owner_id, slug, name, category, plan_tier, municipality, neighborhood,
                address_line, phone_whatsapp, description, instagram_url, tiktok_url,
                is_published, onboarding_completed, is_claimed, claim_code
              )
              VALUES (?, ?, ?, ?, ?, 'FREE', ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)`,
        params: [
          shopId,
          ownerId,
          rawSlug,
          name,
          category,
          municipality,
          neighborhood,
          addressLine,
          phone,
          description,
          instagramUrl,
          tiktokUrl,
          claimCode
        ]
      },
      {
        sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair, is_active)
              VALUES (?, ?, ?, 1, 1)`,
        params: [staffId, shopId, defaultChairName]
      }
    ];

    for (let day = 0; day <= 6; day++) {
      const sc = scheduleMap.get(day)!;
      statements.push({
        sql: `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, is_closed)
              VALUES (?, ?, ?, ?, ?)`,
        params: [shopId, Number(day), sc.openTime, sc.closeTime, sc.isClosed ? 1 : 0]
      });
    }

    cleanServices.forEach((sv, idx) => {
      statements.push({
        sql: `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order, is_active)
              VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        params: [
          crypto.randomUUID(),
          shopId,
          sv.name,
          sv.description,
          Number(sv.durationMin),
          Number(sv.priceMxn),
          Number(idx)
        ]
      });
    });

    await batch(db, statements);

    return {
      ok: true,
      shop: {
        id: shopId,
        slug: rawSlug,
        name,
        category,
        municipality,
        neighborhood,
        addressLine,
        phoneWhatsapp: phone,
        description,
        instagramUrl,
        tiktokUrl,
        claimCode,
        isClaimed: false,
        permanentUrl: `https://kortea.adgg.uk/${rawSlug}`
      }
    };
  }

  app.post('/api/admin/claim-invites', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const body = (await c.req.json().catch(() => ({}))) as ClaimInvitePayload;
    const result = await createClaimInviteRecord(c.env.DB, authRes.auth.userId, body);
    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    return c.json(
      {
        ok: true,
        shop: result.shop
      },
      201
    );
  });

  app.post('/api/admin/claim-invites/bulk', async (c) => {
    const authRes = await requireAdminAuth(c);
    if (!authRes.ok) return authRes.res;

    const rawBody = (await c.req.json().catch(() => null)) as
      | { items?: ClaimInvitePayload[] }
      | ClaimInvitePayload[]
      | null;
    const items = Array.isArray(rawBody)
      ? rawBody
      : rawBody && Array.isArray(rawBody.items)
        ? rawBody.items
        : null;

    if (!items || items.length === 0) {
      return c.json(
        { error: 'Envía un arreglo válido en "items" con al menos un negocio.' },
        400
      );
    }
    if (items.length > 100) {
      return c.json(
        { error: 'Máximo 100 negocios por lote. Divide el archivo en lotes más pequeños.' },
        400
      );
    }

    const created: Array<{
      id: string;
      name: string;
      slug: string;
      url: string;
      claimCode: string;
    }> = [];
    const skipped: Array<{
      slug: string;
      name: string;
      reason: string;
    }> = [];

    for (const item of items) {
      const payload = item && typeof item === 'object' ? item : {};
      try {
        const result = await createClaimInviteRecord(c.env.DB, authRes.auth.userId, payload);
        if (result.ok) {
          created.push({
            id: result.shop.id,
            name: result.shop.name,
            slug: result.shop.slug,
            url: result.shop.permanentUrl,
            claimCode: result.shop.claimCode
          });
        } else {
          skipped.push({
            slug: result.slug || (typeof payload.slug === 'string' ? payload.slug : ''),
            name: typeof payload.name === 'string' ? payload.name.trim() : '',
            reason: result.error
          });
        }
      } catch (err) {
        skipped.push({
          slug: typeof payload.slug === 'string' ? payload.slug : '',
          name: typeof payload.name === 'string' ? payload.name.trim() : '',
          reason: err instanceof Error ? err.message : 'Error inesperado al crear invitación.'
        });
      }
    }

    return c.json({ ok: true, created, skipped });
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
