import type { Hono } from 'hono';
import { batch, nowIso, query, type Env } from '../db.js';
import {
  getJwtSecret,
  hashPassword,
  requireOwnerAuth,
  signToken,
  verifyPassword
} from '../auth.js';

function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'barberia'
  );
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

export function registerAuthRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/auth/register', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      fullName?: string;
      shopName?: string;
      category?: string;
      phone?: string;
      email?: string;
      password?: string;
      municipality?: string;
      neighborhood?: string;
      addressLine?: string;
      qrCode?: string;
    };

    const fullName = body.fullName?.trim();
    const shopName = body.shopName?.trim();
    const phone = normalizePhone(body.phone || '');
    const email = body.email?.trim().toLowerCase();
    const password = body.password || '';
    const municipality = body.municipality?.trim() || 'Guadalajara';
    const neighborhood = body.neighborhood?.trim() || 'Centro Histórico';
    const addressLine = body.addressLine?.trim() || `${neighborhood}, ${municipality}, Jal.`;
    const category = ['BARBERSHOP', 'SALON', 'UNISEX'].includes(body.category || '')
      ? body.category!
      : 'BARBERSHOP';

    if (!fullName || !shopName || phone.length !== 10 || !email || password.length < 8) {
      return c.json(
        {
          error:
            'Completa nombre del dueño, nombre del negocio, celular a 10 dígitos, correo y contraseña (mín. 8 caracteres).'
        },
        400
      );
    }

    const existingUser = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM users WHERE LOWER(email) = ? OR phone = ? LIMIT 1`,
      [email, phone]
    );
    if (existingUser.rows.length > 0) {
      return c.json(
        { error: 'Ya existe una cuenta registrada con ese correo o número de celular.' },
        409
      );
    }

    const baseSlug = slugify(shopName);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const check = await query<{ id: string }>(c.env.DB, `SELECT id FROM shops WHERE slug = ?`, [
        slug
      ]);
      if (check.rows.length === 0) break;
      slug = `${baseSlug}-${suffix++}`;
    }

    const userId = crypto.randomUUID();
    const shopId = crypto.randomUUID();
    const staffId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);

    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
              VALUES (?, 'OWNER', ?, ?, ?, ?)`,
        params: [userId, fullName, phone, email, passwordHash]
      },
      {
        sql: `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, municipality, neighborhood, address_line, phone_whatsapp, description)
              VALUES (?, ?, ?, ?, ?, 'FREE', ?, ?, ?, ?, ?)`,
        params: [
          shopId,
          userId,
          slug,
          shopName,
          category,
          municipality,
          neighborhood,
          addressLine,
          phone,
          'Atención con cita previa bajo confirmación del barbero.'
        ]
      },
      {
        sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES (?, ?, ?, 1)`,
        params: [staffId, shopId, `${fullName.split(' ')[0]} (Dueño)`]
      }
    ];

    for (let dow = 0; dow <= 6; dow++) {
      statements.push({
        sql: `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, is_closed)
              VALUES (?, ?, '10:00', '20:00', ?)`,
        params: [shopId, dow, dow === 0 ? 1 : 0]
      });
    }

    statements.push({
      sql: `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
            (?, ?, 'Corte de Cabello', 'Corte clásico o moderno con máquina y tijera.', 30, 150, 1),
            (?, ?, 'Corte + Barba', 'Servicio completo de cabello y arreglo de barba.', 45, 220, 2)`,
      params: [crypto.randomUUID(), shopId, crypto.randomUUID(), shopId]
    });

    await batch(c.env.DB, statements);

    let assignedQr: string | null = null;
    const assignedAt = nowIso();
    if (body.qrCode?.trim()) {
      const qrRes = await query<{ code: string; shop_id: string | null }>(
        c.env.DB,
        `SELECT code, shop_id FROM qr_codes WHERE code = ?`,
        [body.qrCode.trim()]
      );
      if (qrRes.rows[0] && !qrRes.rows[0].shop_id) {
        await query(c.env.DB, `UPDATE qr_codes SET shop_id = ?, assigned_at = ? WHERE code = ?`, [
          shopId,
          assignedAt,
          qrRes.rows[0].code
        ]);
        assignedQr = qrRes.rows[0].code;
      }
    }
    if (!assignedQr) {
      const freeQr = await query<{ code: string }>(
        c.env.DB,
        `SELECT code FROM qr_codes WHERE shop_id IS NULL ORDER BY code ASC LIMIT 1`
      );
      if (freeQr.rows[0]) {
        await query(c.env.DB, `UPDATE qr_codes SET shop_id = ?, assigned_at = ? WHERE code = ?`, [
          shopId,
          assignedAt,
          freeQr.rows[0].code
        ]);
        assignedQr = freeQr.rows[0].code;
      }
    }

    const token = await signToken({ userId, role: 'OWNER', shopId }, getJwtSecret(c.env));
    return c.json(
      {
        token,
        user: { id: userId, fullName, email, phone, role: 'OWNER' },
        shop: { id: shopId, slug, name: shopName, planTier: 'FREE' },
        qrCode: assignedQr
      },
      201
    );
  });

  app.post('/api/auth/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      identifier?: string;
      password?: string;
    };
    const identifier = body.identifier?.trim().toLowerCase() || '';
    const password = body.password || '';

    if (!identifier || !password) {
      return c.json({ error: 'Ingresa tu correo/celular y contraseña.' }, 400);
    }

    const phoneCandidate = normalizePhone(identifier);
    const userRes = await query<{
      id: string;
      role: string;
      full_name: string;
      phone: string | null;
      email: string | null;
      password_hash: string;
    }>(
      c.env.DB,
      `SELECT id, role, full_name, phone, email, password_hash
       FROM users
       WHERE LOWER(email) = ? OR phone = ?
       LIMIT 1`,
      [identifier, phoneCandidate.length === 10 ? phoneCandidate : '__no_phone_match__']
    );

    const user = userRes.rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'Correo/celular o contraseña incorrectos.' }, 401);
    }

    const shopRes = await query<{ id: string; slug: string; name: string; plan_tier: string }>(
      c.env.DB,
      `SELECT id, slug, name, plan_tier FROM shops WHERE owner_id = ? LIMIT 1`,
      [user.id]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'No se encontró una barbería asociada a esta cuenta.' }, 404);
    }

    const token = await signToken(
      { userId: user.id, role: user.role, shopId: shop.id },
      getJwtSecret(c.env)
    );
    return c.json({
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role
      },
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        planTier: shop.plan_tier
      }
    });
  });

  app.get('/api/auth/me', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const [userRes, shopRes, qrRes] = await Promise.all([
      query<{ id: string; full_name: string; email: string; phone: string; role: string }>(
        c.env.DB,
        `SELECT id, full_name, email, phone, role FROM users WHERE id = ?`,
        [auth.userId]
      ),
      query<{ id: string; slug: string; name: string; plan_tier: string }>(
        c.env.DB,
        `SELECT id, slug, name, plan_tier FROM shops WHERE id = ?`,
        [auth.shopId]
      ),
      query<{ code: string; scans_count: number }>(
        c.env.DB,
        `SELECT code, scans_count FROM qr_codes WHERE shop_id = ? LIMIT 1`,
        [auth.shopId]
      )
    ]);

    return c.json({
      user: userRes.rows[0],
      shop: shopRes.rows[0],
      qr: qrRes.rows[0] || null
    });
  });
}
