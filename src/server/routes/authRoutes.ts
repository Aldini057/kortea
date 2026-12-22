import type { Hono } from 'hono';
import { batch, nowIso, query, type Env } from '../db.js';
import {
  getJwtSecret,
  hashPassword,
  requireOwnerAuth,
  signToken,
  timingSafeEqualStrings,
  verifyPassword
} from '../auth.js';
import { sendOwnerOtpEmail, type OwnerOtpPurpose } from '../lib/email.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SIX_DIGIT_REGEX = /^\d{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_GENERIC_MESSAGE =
  'Si el correo está registrado como cuenta de negocio, recibirás un código de 6 dígitos en unos momentos.';
const encoder = new TextEncoder();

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

function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < 4_000_000_000) {
      return String(buf[0] % 1_000_000).padStart(6, '0');
    }
  }
}

async function hashOtpCode(
  email: string,
  purpose: OwnerOtpPurpose,
  code: string
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${email}:${purpose}:${code}`)
  );
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function verifyOwnerOtp(
  db: D1Database,
  params: { email: string; purpose: OwnerOtpPurpose; code: string }
): Promise<{ ok: true } | { ok: false; status: 400 | 429; error: string }> {
  if (!SIX_DIGIT_REGEX.test(params.code)) {
    return {
      ok: false,
      status: 400,
      error: 'Ingresa un código numérico válido de 6 dígitos.'
    };
  }

  const latestRes = await query<{
    id: string;
    code_hash: string;
    expires_at: string;
    attempts: number;
    used_at: string | null;
  }>(
    db,
    `SELECT id, code_hash, expires_at, attempts, used_at
     FROM owner_verification_codes
     WHERE email = ? AND purpose = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [params.email, params.purpose]
  );

  const row = latestRes.rows[0];
  if (!row) {
    return {
      ok: false,
      status: 400,
      error: 'Código inválido o expirado. Solicita un nuevo código.'
    };
  }

  if (row.used_at !== null) {
    return {
      ok: false,
      status: 400,
      error: 'Este código ya fue utilizado. Solicita uno nuevo.'
    };
  }

  const expiresMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
    return {
      ok: false,
      status: 400,
      error: 'El código expiró (10 minutos). Solicita uno nuevo.'
    };
  }

  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      error: 'Superaste el máximo de 5 intentos fallidos. Solicita un nuevo código.'
    };
  }

  const candidateHash = await hashOtpCode(params.email, params.purpose, params.code);
  const matches = await timingSafeEqualStrings(candidateHash, row.code_hash);
  if (!matches) {
    await query(
      db,
      `UPDATE owner_verification_codes
       SET attempts = attempts + 1
       WHERE id = ? AND used_at IS NULL`,
      [row.id]
    );
    const remaining = OTP_MAX_ATTEMPTS - (row.attempts + 1);
    if (remaining <= 0) {
      return {
        ok: false,
        status: 429,
        error: 'Superaste el máximo de 5 intentos fallidos. Solicita un nuevo código.'
      };
    }
    return {
      ok: false,
      status: 400,
      error: `Código incorrecto. Te ${remaining === 1 ? 'queda 1 intento' : `quedan ${remaining} intentos`}.`
    };
  }

  const consumed = await query(
    db,
    `UPDATE owner_verification_codes
     SET used_at = ?
     WHERE id = ? AND used_at IS NULL AND attempts < ?`,
    [nowIso(), row.id, OTP_MAX_ATTEMPTS]
  );

  if (consumed.rowCount !== 1) {
    return {
      ok: false,
      status: 400,
      error: 'Este código ya fue utilizado o expiró. Solicita uno nuevo.'
    };
  }

  return { ok: true };
}

export function registerAuthRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/auth/owner/send-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      purpose?: string;
      phone?: string;
    };

    const email = (body.email || '').trim().toLowerCase();
    const purposeRaw = (body.purpose || '').trim();

    if (!isValidEmail(email)) {
      return c.json({ error: 'Ingresa un correo electrónico válido.' }, 400);
    }

    if (purposeRaw !== 'register' && purposeRaw !== 'reset_password') {
      return c.json({ error: 'Propósito de verificación inválido.' }, 400);
    }

    const purpose: OwnerOtpPurpose = purposeRaw;

    if (purpose === 'register') {
      const existingEmail = await query<{ id: string }>(
        c.env.DB,
        `SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`,
        [email]
      );
      if (existingEmail.rows.length > 0) {
        return c.json({ error: 'Ya existe una cuenta registrada con ese correo.' }, 409);
      }

      if (body.phone?.trim()) {
        const phone = normalizePhone(body.phone);
        if (phone.length === 10) {
          const existingPhone = await query<{ id: string }>(
            c.env.DB,
            `SELECT id FROM users WHERE phone = ? LIMIT 1`,
            [phone]
          );
          if (existingPhone.rows.length > 0) {
            return c.json(
              { error: 'Ya existe una cuenta registrada con ese número de celular.' },
              409
            );
          }
        }
      }
    } else {
      const ownerRes = await query<{ id: string }>(
        c.env.DB,
        `SELECT u.id
         FROM users u
         INNER JOIN shops s ON s.owner_id = u.id
         WHERE LOWER(u.email) = ? AND u.role = 'OWNER'
         LIMIT 1`,
        [email]
      );
      if (ownerRes.rows.length === 0) {
        return c.json({
          ok: true,
          message: RESET_GENERIC_MESSAGE,
          cooldownSeconds: 60
        });
      }
    }

    const recentRes = await query<{ created_at: string }>(
      c.env.DB,
      `SELECT created_at
       FROM owner_verification_codes
       WHERE email = ? AND purpose = ?
       ORDER BY created_at DESC
       LIMIT 1`,
      [email, purpose]
    );
    const lastCreatedAt = recentRes.rows[0]?.created_at;
    if (lastCreatedAt) {
      const elapsedMs = Date.now() - Date.parse(lastCreatedAt);
      if (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < OTP_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(1, Math.ceil((OTP_COOLDOWN_MS - elapsedMs) / 1000));
        c.header('Retry-After', String(retryAfterSeconds));
        return c.json(
          {
            error: `Espera ${retryAfterSeconds} segundos antes de solicitar un nuevo código.`,
            retryAfterSeconds
          },
          429
        );
      }
    }

    if (!c.env.RESEND_API_KEY?.trim()) {
      return c.json(
        { error: 'El servicio de correo aún no está configurado en el servidor.' },
        503
      );
    }

    const code = generateSixDigitOtp();
    const codeHash = await hashOtpCode(email, purpose, code);
    const codeId = crypto.randomUUID();
    const createdAt = nowIso();
    const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

    await query(
      c.env.DB,
      `INSERT INTO owner_verification_codes (id, email, code_hash, purpose, expires_at, attempts, used_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?)`,
      [codeId, email, codeHash, purpose, expiresAt, createdAt]
    );

    const sendRes = await sendOwnerOtpEmail(c.env, {
      to: email,
      code,
      purpose,
      idempotencyKey: `otp-${purpose}-${codeId}`
    });

    if (!sendRes.ok) {
      await query(c.env.DB, `DELETE FROM owner_verification_codes WHERE id = ?`, [codeId]);
      return c.json(
        { error: 'No pudimos enviar el código de verificación. Intenta de nuevo en unos momentos.' },
        sendRes.status === 503 ? 503 : 502
      );
    }

    await query(
      c.env.DB,
      `UPDATE owner_verification_codes
       SET used_at = ?
       WHERE email = ? AND purpose = ? AND used_at IS NULL AND id != ?`,
      [createdAt, email, purpose, codeId]
    );

    return c.json({
      ok: true,
      message:
        purpose === 'register'
          ? 'Enviamos un código de 6 dígitos a tu correo.'
          : RESET_GENERIC_MESSAGE,
      cooldownSeconds: 60
    });
  });

  app.post('/api/auth/owner/reset-password', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      code?: string;
      newPassword?: string;
    };

    const email = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim();
    const newPassword = body.newPassword || '';

    if (!isValidEmail(email)) {
      return c.json({ error: 'Ingresa un correo electrónico válido.' }, 400);
    }
    if (!SIX_DIGIT_REGEX.test(code)) {
      return c.json({ error: 'Ingresa el código numérico de 6 dígitos.' }, 400);
    }
    if (newPassword.length < 8) {
      return c.json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' }, 400);
    }

    const ownerRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT u.id
       FROM users u
       INNER JOIN shops s ON s.owner_id = u.id
       WHERE LOWER(u.email) = ? AND u.role = 'OWNER'
       LIMIT 1`,
      [email]
    );
    const owner = ownerRes.rows[0];
    if (!owner) {
      return c.json({ error: 'Código inválido o expirado. Solicita un nuevo código.' }, 400);
    }

    const verification = await verifyOwnerOtp(c.env.DB, {
      email,
      purpose: 'reset_password',
      code
    });
    if (!verification.ok) {
      return c.json({ error: verification.error }, verification.status);
    }

    const passwordHash = await hashPassword(newPassword);
    await query(
      c.env.DB,
      `UPDATE users SET password_hash = ? WHERE id = ? AND role = 'OWNER'`,
      [passwordHash, owner.id]
    );

    return c.json({
      ok: true,
      message: 'Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.'
    });
  });

  app.post('/api/auth/register', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      fullName?: string;
      shopName?: string;
      category?: string;
      phone?: string;
      email?: string;
      password?: string;
      verificationCode?: string;
      municipality?: string;
      neighborhood?: string;
      addressLine?: string;
      qrCode?: string;
    };

    const fullName = body.fullName?.trim();
    const shopName = body.shopName?.trim();
    const phone = normalizePhone(body.phone || '');
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const verificationCode = (body.verificationCode || '').trim();
    const municipality = body.municipality?.trim() || 'Guadalajara';
    const neighborhood = body.neighborhood?.trim() || 'Centro Histórico';
    const addressLine = body.addressLine?.trim() || `${neighborhood}, ${municipality}, Jal.`;
    const category = ['BARBERSHOP', 'SALON', 'UNISEX'].includes(body.category || '')
      ? body.category!
      : 'BARBERSHOP';

    if (
      !fullName ||
      !shopName ||
      phone.length !== 10 ||
      !isValidEmail(email) ||
      password.length < 8
    ) {
      return c.json(
        {
          error:
            'Completa nombre del dueño, nombre del negocio, celular a 10 dígitos, correo y contraseña (mín. 8 caracteres).'
        },
        400
      );
    }

    if (!SIX_DIGIT_REGEX.test(verificationCode)) {
      return c.json(
        { error: 'Ingresa el código de verificación de 6 dígitos enviado a tu correo.' },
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

    const verification = await verifyOwnerOtp(c.env.DB, {
      email,
      purpose: 'register',
      code: verificationCode
    });
    if (!verification.ok) {
      return c.json({ error: verification.error }, verification.status);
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
