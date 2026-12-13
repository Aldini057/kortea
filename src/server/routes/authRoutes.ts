import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { query } from '../db.js';
import { hashPassword, verifyPassword, signToken, requireOwnerAuth } from '../auth.js';

function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'barberia';
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/register', async (request, reply) => {
    const body = request.body as {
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

    if (!fullName || !shopName || phone.length !== 10 || !email || password.length < 6) {
      return reply.code(400).send({
        error:
          'Completa nombre del dueño, nombre del negocio, celular a 10 dígitos, correo y contraseña (mín. 6 caracteres).'
      });
    }

    const existingUser = await query<{ id: string }>(
      `SELECT id FROM users WHERE email = $1 OR phone = $2 LIMIT 1`,
      [email, phone]
    );
    if (existingUser.rows.length > 0) {
      return reply.code(409).send({
        error: 'Ya existe una cuenta registrada con ese correo o número de celular.'
      });
    }

    let baseSlug = slugify(shopName);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const check = await query<{ id: string }>(`SELECT id FROM shops WHERE slug = $1`, [slug]);
      if (check.rows.length === 0) break;
      slug = `${baseSlug}-${suffix++}`;
    }

    const userId = crypto.randomUUID();
    const shopId = crypto.randomUUID();
    const staffId = crypto.randomUUID();

    await query(
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES ($1, 'OWNER', $2, $3, $4, $5)`,
      [userId, fullName, phone, email, hashPassword(password)]
    );

    await query(
      `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, municipality, neighborhood, address_line, phone_whatsapp, description)
       VALUES ($1, $2, $3, $4, $5, 'FREE', $6, $7, $8, $9, $10)`,
      [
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
    );

    await query(
      `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES ($1, $2, $3, TRUE)`,
      [staffId, shopId, `${fullName.split(' ')[0]} (Dueño)`]
    );

    for (let dow = 0; dow <= 6; dow++) {
      await query(
        `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, is_closed)
         VALUES ($1, $2, '10:00', '20:00', $3)`,
        [shopId, dow, dow === 0]
      );
    }

    await query(
      `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
       ($1, $3, 'Corte de Cabello', 'Corte clásico o moderno con máquina y tijera.', 30, 150, 1),
       ($2, $3, 'Corte + Barba', 'Servicio completo de cabello y arreglo de barba.', 45, 220, 2)`,
      [crypto.randomUUID(), crypto.randomUUID(), shopId]
    );

    // Assign requested QR code if free, else assign first free QR code
    let assignedQr: string | null = null;
    if (body.qrCode?.trim()) {
      const qrRes = await query<{ code: string; shop_id: string | null }>(
        `SELECT code, shop_id FROM qr_codes WHERE code = $1`,
        [body.qrCode.trim()]
      );
      if (qrRes.rows[0] && !qrRes.rows[0].shop_id) {
        await query(`UPDATE qr_codes SET shop_id = $1, assigned_at = NOW() WHERE code = $2`, [
          shopId,
          qrRes.rows[0].code
        ]);
        assignedQr = qrRes.rows[0].code;
      }
    }
    if (!assignedQr) {
      const freeQr = await query<{ code: string }>(
        `SELECT code FROM qr_codes WHERE shop_id IS NULL ORDER BY code ASC LIMIT 1`
      );
      if (freeQr.rows[0]) {
        await query(`UPDATE qr_codes SET shop_id = $1, assigned_at = NOW() WHERE code = $2`, [
          shopId,
          freeQr.rows[0].code
        ]);
        assignedQr = freeQr.rows[0].code;
      }
    }

    const token = signToken({ userId, role: 'OWNER', shopId });
    return reply.code(201).send({
      token,
      user: { id: userId, fullName, email, phone, role: 'OWNER' },
      shop: { id: shopId, slug, name: shopName, planTier: 'FREE' },
      qrCode: assignedQr
    });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = request.body as { identifier?: string; password?: string };
    const identifier = body.identifier?.trim().toLowerCase() || '';
    const password = body.password || '';

    if (!identifier || !password) {
      return reply.code(400).send({ error: 'Ingresa tu correo/celular y contraseña.' });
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
      `SELECT id, role, full_name, phone, email, password_hash
       FROM users
       WHERE LOWER(email) = $1 OR phone = $2
       LIMIT 1`,
      [identifier, phoneCandidate]
    );

    const user = userRes.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ error: 'Correo/celular o contraseña incorrectos.' });
    }

    const shopRes = await query<{ id: string; slug: string; name: string; plan_tier: string }>(
      `SELECT id, slug, name, plan_tier FROM shops WHERE owner_id = $1 LIMIT 1`,
      [user.id]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return reply.code(404).send({ error: 'No se encontró una barbería asociada a esta cuenta.' });
    }

    const token = signToken({ userId: user.id, role: user.role, shopId: shop.id });
    return {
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
    };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const auth = await requireOwnerAuth(request, reply);
    if (!auth) return;

    const userRes = await query<{ id: string; full_name: string; email: string; phone: string; role: string }>(
      `SELECT id, full_name, email, phone, role FROM users WHERE id = $1`,
      [auth.userId]
    );
    const shopRes = await query<{ id: string; slug: string; name: string; plan_tier: string }>(
      `SELECT id, slug, name, plan_tier FROM shops WHERE id = $1`,
      [auth.shopId]
    );
    const qrRes = await query<{ code: string; scans_count: number }>(
      `SELECT code, scans_count FROM qr_codes WHERE shop_id = $1 LIMIT 1`,
      [auth.shopId]
    );

    return {
      user: userRes.rows[0],
      shop: shopRes.rows[0],
      qr: qrRes.rows[0] || null
    };
  });
}
