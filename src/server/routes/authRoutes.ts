import type { Context, Hono } from 'hono';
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
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';
import { extractCoordsFromMapsUrl } from '../../shared/geo.js';
import {
  LAUNCH_PRO_PROMO_END,
  LAUNCH_PRO_PROMO_END_DATE,
  isLaunchProPromoActive,
  normalizePlanTier,
  resolveEffectivePlan,
  type PlanTier
} from '../plans.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SIX_DIGIT_REGEX = /^\d{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPER_ADMIN_ID = '11111111-1111-4111-8111-111111111199';
const VALID_MEDIA_URL_RE = /^\/api\/media\/([a-zA-Z0-9_./-]+)$/;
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

async function issueOwnerOtpCode(
  c: Context<{ Bindings: Env }>,
  email: string,
  purpose: OwnerOtpPurpose
): Promise<{ ok: true; cooldownSeconds: number } | { ok: false; res: Response }> {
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
      return {
        ok: false,
        res: c.json(
          {
            error: `Espera ${retryAfterSeconds} segundos antes de solicitar un nuevo código.`,
            retryAfterSeconds
          },
          429
        )
      };
    }
  }

  if (!c.env.RESEND_API_KEY?.trim()) {
    return {
      ok: false,
      res: c.json(
        { error: 'El servicio de correo aún no está configurado en el servidor.' },
        503
      )
    };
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
    return {
      ok: false,
      res: c.json(
        { error: 'No pudimos enviar el código de verificación. Intenta de nuevo en unos momentos.' },
        sendRes.status === 503 ? 503 : 502
      )
    };
  }

  await query(
    c.env.DB,
    `UPDATE owner_verification_codes
     SET used_at = ?
     WHERE email = ? AND purpose = ? AND used_at IS NULL AND id != ?`,
    [createdAt, email, purpose, codeId]
  );

  return { ok: true, cooldownSeconds: 60 };
}

async function resolveAuthenticatedOwnerForDelete(c: Context<{ Bindings: Env }>): Promise<
  | {
      ok: true;
      owner: { id: string; email: string };
      shop: {
        id: string;
        owner_id: string;
        name: string;
        logo_url: string | null;
        gallery_urls: string | null;
      };
    }
  | { ok: false; res: Response }
> {
  const authRes = await requireOwnerAuth(c);
  if (!authRes.ok) return authRes;
  const auth = authRes.auth;

  if (
    auth.role === 'SUPER_ADMIN' ||
    auth.role !== 'OWNER' ||
    auth.userId === SUPER_ADMIN_ID
  ) {
    return {
      ok: false,
      res: c.json({ error: 'La cuenta de Super Admin no puede eliminarse.' }, 403)
    };
  }

  const userRes = await query<{ id: string; role: string; email: string | null }>(
    c.env.DB,
    `SELECT id, role, email FROM users WHERE id = ? LIMIT 1`,
    [auth.userId]
  );
  const user = userRes.rows[0];
  if (!user) {
    return { ok: false, res: c.json({ error: 'Cuenta de dueño no encontrada.' }, 404) };
  }

  const ownerEmail = (user.email || '').trim().toLowerCase();
  if (
    user.role !== 'OWNER' ||
    user.id === SUPER_ADMIN_ID ||
    ownerEmail === 'admin@kortea.mx'
  ) {
    return {
      ok: false,
      res: c.json({ error: 'La cuenta de Super Admin no puede eliminarse.' }, 403)
    };
  }

  if (!isValidEmail(ownerEmail)) {
    return {
      ok: false,
      res: c.json(
        { error: 'Tu cuenta no tiene un correo electrónico válido registrado.' },
        400
      )
    };
  }

  const shopRes = await query<{
    id: string;
    owner_id: string;
    name: string;
    logo_url: string | null;
    gallery_urls: string | null;
  }>(
    c.env.DB,
    `SELECT id, owner_id, name, logo_url, gallery_urls
     FROM shops
     WHERE id = ? AND owner_id = ?
     LIMIT 1`,
    [auth.shopId, user.id]
  );
  const shop = shopRes.rows[0];
  if (!shop) {
    return {
      ok: false,
      res: c.json({ error: 'No se encontró la barbería asociada a tu cuenta.' }, 404)
    };
  }

  return {
    ok: true,
    owner: { id: user.id, email: ownerEmail },
    shop
  };
}

export function registerAuthRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/auth/owner/send-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      purpose?: string;
      phone?: string;
      claimSlug?: string;
      claimCode?: string;
    };

    const purposeRaw = (body.purpose || '').trim();

    if (
      purposeRaw !== 'register' &&
      purposeRaw !== 'reset_password' &&
      purposeRaw !== 'delete_shop'
    ) {
      return c.json({ error: 'Propósito de verificación inválido.' }, 400);
    }

    if (purposeRaw === 'delete_shop') {
      const resolved = await resolveAuthenticatedOwnerForDelete(c);
      if (!resolved.ok) return resolved.res;

      const issued = await issueOwnerOtpCode(c, resolved.owner.email, 'delete_shop');
      if (!issued.ok) return issued.res;

      return c.json({
        ok: true,
        email: resolved.owner.email,
        message: 'Enviamos un código de 6 dígitos a tu correo para confirmar la eliminación.',
        cooldownSeconds: issued.cooldownSeconds
      });
    }

    const email = (body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return c.json({ error: 'Ingresa un correo electrónico válido.' }, 400);
    }

    const purpose: OwnerOtpPurpose = purposeRaw;

    if (purpose === 'register') {
      const isClaimFlow = Boolean(body.claimSlug?.trim() || body.claimCode?.trim());
      if (isClaimFlow) {
        const cleanClaimSlug = (body.claimSlug || '').trim().toLowerCase();
        const cleanClaimCode = (body.claimCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!cleanClaimCode) {
          return c.json({ error: 'Ingresa el código de invitación de 6 caracteres.' }, 400);
        }
        const claimRow = cleanClaimSlug
          ? (
              await query<{ id: string; is_claimed: number; claim_code: string | null }>(
                c.env.DB,
                `SELECT id, is_claimed, claim_code FROM shops WHERE slug = ? LIMIT 1`,
                [cleanClaimSlug]
              )
            ).rows[0]
          : (
              await query<{ id: string; is_claimed: number; claim_code: string | null }>(
                c.env.DB,
                `SELECT id, is_claimed, claim_code FROM shops WHERE is_claimed = 0 AND UPPER(claim_code) = ? LIMIT 1`,
                [cleanClaimCode]
              )
            ).rows[0];

        if (!claimRow || Number(claimRow.is_claimed ?? 1) !== 0 || !claimRow.claim_code) {
          return c.json(
            { error: 'Código de invitación inválido o este negocio ya fue reclamado.' },
            400
          );
        }
        const matches = await timingSafeEqualStrings(
          cleanClaimCode,
          claimRow.claim_code.trim().toUpperCase()
        );
        if (!matches) {
          return c.json({ error: 'El código de invitación no coincide con este negocio.' }, 400);
        }
      }

      const existingEmail = await query<{ id: string }>(
        c.env.DB,
        `SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`,
        [email]
      );
      if (existingEmail.rows.length > 0) {
        return c.json({ error: 'Ya existe una cuenta registrada con ese correo.' }, 409);
      }

      if (!isClaimFlow && body.phone?.trim()) {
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

    const issued = await issueOwnerOtpCode(c, email, purpose);
    if (!issued.ok) return issued.res;

    return c.json({
      ok: true,
      message:
        purpose === 'register'
          ? 'Enviamos un código de 6 dígitos a tu correo.'
          : RESET_GENERIC_MESSAGE,
      cooldownSeconds: issued.cooldownSeconds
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
    if (!isStrongPassword(newPassword)) {
      return c.json({ error: PASSWORD_POLICY_ERROR }, 400);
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

  app.post('/api/auth/client/send-code', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      email?: string;
      purpose?: string;
    };

    const purposeRaw = (body.purpose || 'reset_client_password').trim();
    if (purposeRaw !== 'reset_client_password') {
      return c.json({ error: 'Propósito de verificación inválido.' }, 400);
    }

    const email = (body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return c.json({ error: 'Ingresa un correo electrónico válido.' }, 400);
    }

    const clientGenericMessage =
      'Si el correo está registrado en una cuenta de cliente, recibirás un código de 6 dígitos en unos momentos.';

    const clientRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM users WHERE LOWER(email) = ? AND role = 'CLIENT' LIMIT 1`,
      [email]
    );
    if (clientRes.rows.length === 0) {
      return c.json({
        ok: true,
        message: clientGenericMessage,
        cooldownSeconds: 60
      });
    }

    const issued = await issueOwnerOtpCode(c, email, 'reset_client_password');
    if (!issued.ok) return issued.res;

    return c.json({
      ok: true,
      message: clientGenericMessage,
      cooldownSeconds: issued.cooldownSeconds
    });
  });

  app.post('/api/auth/client/reset-password', async (c) => {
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
    if (!isStrongPassword(newPassword)) {
      return c.json({ error: PASSWORD_POLICY_ERROR }, 400);
    }

    const clientRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM users WHERE LOWER(email) = ? AND role = 'CLIENT' LIMIT 1`,
      [email]
    );
    const client = clientRes.rows[0];
    if (!client) {
      return c.json({ error: 'Código inválido o expirado. Solicita un nuevo código.' }, 400);
    }

    const verification = await verifyOwnerOtp(c.env.DB, {
      email,
      purpose: 'reset_client_password',
      code
    });
    if (!verification.ok) {
      return c.json({ error: verification.error }, verification.status);
    }

    const passwordHash = await hashPassword(newPassword);
    await query(
      c.env.DB,
      `UPDATE users SET password_hash = ? WHERE id = ? AND role = 'CLIENT'`,
      [passwordHash, client.id]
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
      mapsUrl?: string;
      latitude?: number | null;
      longitude?: number | null;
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

    const rawMapsUrl = body.mapsUrl?.trim() || '';
    const mapsUrl =
      rawMapsUrl && rawMapsUrl.length <= 500 && /^https?:\/\//i.test(rawMapsUrl)
        ? rawMapsUrl
        : null;
    const extractedCoords = extractCoordsFromMapsUrl(mapsUrl);
    let latitude: number | null = null;
    let longitude: number | null = null;
    if (
      typeof body.latitude === 'number' &&
      typeof body.longitude === 'number' &&
      Number.isFinite(body.latitude) &&
      Number.isFinite(body.longitude) &&
      Math.abs(body.latitude) <= 90 &&
      Math.abs(body.longitude) <= 180
    ) {
      latitude = Number(body.latitude.toFixed(6));
      longitude = Number(body.longitude.toFixed(6));
    } else if (extractedCoords) {
      latitude = extractedCoords.lat;
      longitude = extractedCoords.lng;
    }

    if (!fullName || !shopName || phone.length !== 10 || !isValidEmail(email)) {
      return c.json(
        {
          error:
            'Completa nombre del dueño, nombre del negocio, celular a 10 dígitos y correo válido.'
        },
        400
      );
    }

    if (!isStrongPassword(password)) {
      return c.json({ error: PASSWORD_POLICY_ERROR }, 400);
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
    const launchPromoActive = isLaunchProPromoActive();
    const initialPlanTier: PlanTier = launchPromoActive ? 'PRO' : 'FREE';
    const initialPlanExpiresAt: string | null = launchPromoActive ? LAUNCH_PRO_PROMO_END : null;

    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
              VALUES (?, 'OWNER', ?, ?, ?, ?)`,
        params: [userId, fullName, phone, email, passwordHash]
      },
      {
        sql: `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, plan_expires_at, municipality, neighborhood, address_line, maps_url, latitude, longitude, phone_whatsapp, description, onboarding_completed)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        params: [
          shopId,
          userId,
          slug,
          shopName,
          category,
          initialPlanTier,
          initialPlanExpiresAt,
          municipality,
          neighborhood,
          addressLine,
          mapsUrl,
          latitude,
          longitude,
          phone,
          null
        ]
      },
      {
        sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES (?, ?, ?, 1)`,
        params: [staffId, shopId, `${fullName.split(' ')[0]} (Dueño)`]
      }
    ];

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
        shop: {
          id: shopId,
          slug,
          name: shopName,
          planTier: initialPlanTier,
          planExpiresAt: initialPlanExpiresAt,
          onboardingCompleted: false,
          onboarding_completed: 0
        },
        qrCode: assignedQr
      },
      201
    );
  });

  app.post('/api/auth/claim-lookup', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      slug?: string;
      claimCode?: string;
      query?: string;
    };

    const rawQuery = (body.query || '').trim();
    let slugInput = (body.slug || '').trim().toLowerCase();
    let codeInput = (body.claimCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (!slugInput && !codeInput && rawQuery) {
      const urlMatch = rawQuery.match(
        /(?:https?:\/\/)?(?:www\.)?(?:kortea\.adgg\.uk|localhost(?::\d+)?)\/([a-z0-9-]+)(?:[/?#].*)?$/i
      );
      if (urlMatch?.[1]) {
        slugInput = urlMatch[1].toLowerCase();
      } else if (rawQuery.startsWith('/')) {
        slugInput = rawQuery.replace(/^\/+/, '').split(/[/?#]/)[0].toLowerCase();
      } else {
        const alnum = rawQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (/^[A-Z0-9]{6}$/.test(alnum) && !rawQuery.includes('-')) {
          codeInput = alnum;
        } else {
          slugInput = rawQuery.toLowerCase();
        }
      }
    }

    type ClaimShopRow = {
      id: string;
      slug: string;
      name: string;
      category: string;
      municipality: string;
      neighborhood: string;
      address_line: string;
      phone_whatsapp: string;
      is_claimed: number;
      claim_code: string | null;
    };

    let row: ClaimShopRow | undefined;

    if (slugInput) {
      const res = await query<ClaimShopRow>(
        c.env.DB,
        `SELECT id, slug, name, category, municipality, neighborhood, address_line,
                phone_whatsapp, is_claimed, claim_code
         FROM shops
         WHERE slug = ?
         LIMIT 1`,
        [slugInput]
      );
      row = res.rows[0];
    }

    if (!row && codeInput) {
      const res = await query<ClaimShopRow>(
        c.env.DB,
        `SELECT id, slug, name, category, municipality, neighborhood, address_line,
                phone_whatsapp, is_claimed, claim_code
         FROM shops
         WHERE is_claimed = 0 AND UPPER(claim_code) = ?
         LIMIT 1`,
        [codeInput]
      );
      row = res.rows[0];
    }

    if (!row && rawQuery && !slugInput) {
      const fallbackSlug = slugify(rawQuery);
      const res = await query<ClaimShopRow>(
        c.env.DB,
        `SELECT id, slug, name, category, municipality, neighborhood, address_line,
                phone_whatsapp, is_claimed, claim_code
         FROM shops
         WHERE slug = ?
         LIMIT 1`,
        [fallbackSlug]
      );
      row = res.rows[0];
    }

    if (!row) {
      return c.json(
        { error: 'No encontramos un perfil de invitación con ese código o enlace.' },
        404
      );
    }

    if (Number(row.is_claimed ?? 1) !== 0 || !row.claim_code) {
      return c.json(
        { error: 'Este negocio ya fue reclamado y está activo en Kortea.' },
        409
      );
    }

    let codeVerified = false;
    if (codeInput) {
      const matches = await timingSafeEqualStrings(
        codeInput,
        row.claim_code.trim().toUpperCase()
      );
      if (!matches) {
        return c.json(
          { error: 'El código de invitación no coincide con este negocio.' },
          400
        );
      }
      codeVerified = true;
    }

    return c.json({
      ok: true,
      codeVerified,
      shop: {
        id: row.id,
        slug: row.slug,
        name: row.name,
        category: row.category,
        municipality: row.municipality,
        neighborhood: row.neighborhood,
        addressLine: row.address_line,
        phoneWhatsapp: row.phone_whatsapp
      }
    });
  });

  app.post('/api/auth/claim-shop', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      slug?: string;
      claimCode?: string;
      fullName?: string;
      email?: string;
      password?: string;
      verificationCode?: string;
    };

    const slugInput = (body.slug || '').trim().toLowerCase();
    const claimCodeInput = (body.claimCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const fullName = body.fullName?.trim() || '';
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const verificationCode = (body.verificationCode || '').trim();

    if (!claimCodeInput) {
      return c.json({ error: 'Ingresa el código de invitación de 6 caracteres.' }, 400);
    }
    if (!fullName || !isValidEmail(email)) {
      return c.json({ error: 'Completa tu nombre y un correo electrónico válido.' }, 400);
    }
    if (!isStrongPassword(password)) {
      return c.json({ error: PASSWORD_POLICY_ERROR }, 400);
    }
    if (!SIX_DIGIT_REGEX.test(verificationCode)) {
      return c.json(
        { error: 'Ingresa el código de verificación de 6 dígitos enviado a tu correo.' },
        400
      );
    }

    const shopRes = slugInput
      ? await query<{
          id: string;
          slug: string;
          name: string;
          plan_tier: string;
          plan_expires_at: string | null;
          phone_whatsapp: string;
          is_claimed: number;
          claim_code: string | null;
        }>(
          c.env.DB,
          `SELECT id, slug, name, plan_tier, plan_expires_at, phone_whatsapp, is_claimed, claim_code
           FROM shops
           WHERE slug = ?
           LIMIT 1`,
          [slugInput]
        )
      : await query<{
          id: string;
          slug: string;
          name: string;
          plan_tier: string;
          plan_expires_at: string | null;
          phone_whatsapp: string;
          is_claimed: number;
          claim_code: string | null;
        }>(
          c.env.DB,
          `SELECT id, slug, name, plan_tier, plan_expires_at, phone_whatsapp, is_claimed, claim_code
           FROM shops
           WHERE is_claimed = 0 AND UPPER(claim_code) = ?
           LIMIT 1`,
          [claimCodeInput]
        );

    const shop = shopRes.rows[0];
    if (!shop || Number(shop.is_claimed ?? 1) !== 0 || !shop.claim_code) {
      return c.json(
        { error: 'Código de invitación inválido o este negocio ya fue reclamado.' },
        400
      );
    }

    const codeMatches = await timingSafeEqualStrings(
      claimCodeInput,
      shop.claim_code.trim().toUpperCase()
    );
    if (!codeMatches) {
      return c.json({ error: 'El código de invitación no coincide con este negocio.' }, 400);
    }

    const existingEmail = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`,
      [email]
    );
    if (existingEmail.rows.length > 0) {
      return c.json({ error: 'Ya existe una cuenta registrada con ese correo.' }, 409);
    }

    const verification = await verifyOwnerOtp(c.env.DB, {
      email,
      purpose: 'register',
      code: verificationCode
    });
    if (!verification.ok) {
      return c.json({ error: verification.error }, verification.status);
    }

    let ownerPhone: string | null = null;
    const shopPhone = normalizePhone(shop.phone_whatsapp || '');
    if (shopPhone.length === 10) {
      const existingPhone = await query<{ id: string }>(
        c.env.DB,
        `SELECT id FROM users WHERE phone = ? LIMIT 1`,
        [shopPhone]
      );
      if (existingPhone.rows.length === 0) {
        ownerPhone = shopPhone;
      }
    }

    const existingChairRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM shop_staff
       WHERE shop_id = ? AND is_owner_chair = 1
       ORDER BY created_at ASC
       LIMIT 1`,
      [shop.id]
    );
    const existingChair = existingChairRes.rows[0];

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const ownerChairLabel = `${fullName.split(' ')[0]} (Dueño)`;

    const launchPromoActive = isLaunchProPromoActive();
    const existingTier = normalizePlanTier(shop.plan_tier);
    const existingExpDate = shop.plan_expires_at?.trim().slice(0, 10) || null;
    const shouldGrantLaunchPromo =
      launchPromoActive &&
      !(
        existingTier === 'PRO' &&
        existingExpDate !== null &&
        existingExpDate > LAUNCH_PRO_PROMO_END_DATE
      );
    const nextPlanTier: PlanTier = shouldGrantLaunchPromo ? 'PRO' : existingTier;
    const nextPlanExpiresAt: string | null = shouldGrantLaunchPromo
      ? LAUNCH_PRO_PROMO_END
      : shop.plan_expires_at;

    const statements: Array<{ sql: string; params?: unknown[] }> = [
      {
        sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
              VALUES (?, 'OWNER', ?, ?, ?, ?)`,
        params: [userId, fullName, ownerPhone, email, passwordHash]
      },
      {
        sql: `UPDATE shops
              SET owner_id = ?, is_claimed = 1, claim_code = NULL, is_published = 1, plan_tier = ?, plan_expires_at = ?
              WHERE id = ? AND is_claimed = 0`,
        params: [userId, nextPlanTier, nextPlanExpiresAt, shop.id]
      }
    ];

    if (existingChair) {
      statements.push({
        sql: `UPDATE shop_staff SET display_name = ?, is_active = 1 WHERE id = ?`,
        params: [ownerChairLabel, existingChair.id]
      });
    } else {
      statements.push({
        sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES (?, ?, ?, 1)`,
        params: [crypto.randomUUID(), shop.id, ownerChairLabel]
      });
    }

    await batch(c.env.DB, statements);

    const verifyClaimRes = await query<{ id: string }>(
      c.env.DB,
      `SELECT id FROM shops WHERE id = ? AND owner_id = ? AND is_claimed = 1 LIMIT 1`,
      [shop.id, userId]
    );
    if (!verifyClaimRes.rows[0]) {
      await query(c.env.DB, `DELETE FROM users WHERE id = ?`, [userId]).catch(() => {});
      return c.json(
        { error: 'Este negocio ya fue reclamado hace un momento por otra cuenta.' },
        409
      );
    }

    const resolvedPlan = resolveEffectivePlan({
      plan_tier: nextPlanTier,
      plan_expires_at: nextPlanExpiresAt
    });
    const token = await signToken({ userId, role: 'OWNER', shopId: shop.id }, getJwtSecret(c.env));
    return c.json({
      token,
      user: { id: userId, fullName, email, phone: ownerPhone, role: 'OWNER' },
      shop: {
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        planTier: resolvedPlan.effectiveTier,
        planExpiresAt: nextPlanExpiresAt,
        onboardingCompleted: false,
        onboarding_completed: 0
      }
    });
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

    const shopRes = await query<{
      id: string;
      slug: string;
      name: string;
      plan_tier: string;
      plan_expires_at: string | null;
      onboarding_completed: number;
    }>(
      c.env.DB,
      `SELECT id, slug, name, plan_tier, plan_expires_at, onboarding_completed FROM shops WHERE owner_id = ? LIMIT 1`,
      [user.id]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      return c.json({ error: 'No se encontró una barbería asociada a esta cuenta.' }, 404);
    }

    const resolvedPlan = resolveEffectivePlan(shop);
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
        planTier: resolvedPlan.effectiveTier,
        planExpiresAt: resolvedPlan.planExpiresAt,
        onboardingCompleted: Number(shop.onboarding_completed ?? 1) !== 0,
        onboarding_completed: Number(shop.onboarding_completed ?? 1) === 0 ? 0 : 1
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
      query<{
        id: string;
        slug: string;
        name: string;
        plan_tier: string;
        plan_expires_at: string | null;
        onboarding_completed: number;
      }>(
        c.env.DB,
        `SELECT id, slug, name, plan_tier, plan_expires_at, onboarding_completed FROM shops WHERE id = ?`,
        [auth.shopId]
      ),
      query<{ code: string; scans_count: number }>(
        c.env.DB,
        `SELECT code, scans_count FROM qr_codes WHERE shop_id = ? LIMIT 1`,
        [auth.shopId]
      )
    ]);

    const shopRow = shopRes.rows[0];
    const resolvedPlan = shopRow ? resolveEffectivePlan(shopRow) : null;
    const onboardingVal = shopRow
      ? Number(shopRow.onboarding_completed ?? 1) === 0
        ? 0
        : 1
      : 1;
    return c.json({
      user: userRes.rows[0],
      shop: shopRow
        ? {
            ...shopRow,
            plan_tier: resolvedPlan!.effectiveTier,
            planTier: resolvedPlan!.effectiveTier,
            planExpiresAt: resolvedPlan!.planExpiresAt,
            onboarding_completed: onboardingVal,
            onboardingCompleted: onboardingVal === 1
          }
        : null,
      qr: qrRes.rows[0] || null
    });
  });

  app.post('/api/owner/delete-shop/send-code', async (c) => {
    const resolved = await resolveAuthenticatedOwnerForDelete(c);
    if (!resolved.ok) return resolved.res;

    const issued = await issueOwnerOtpCode(c, resolved.owner.email, 'delete_shop');
    if (!issued.ok) return issued.res;

    return c.json({
      ok: true,
      email: resolved.owner.email,
      message: 'Enviamos un código de 6 dígitos a tu correo para confirmar la eliminación.',
      cooldownSeconds: issued.cooldownSeconds
    });
  });

  app.post('/api/owner/delete-shop', async (c) => {
    const resolved = await resolveAuthenticatedOwnerForDelete(c);
    if (!resolved.ok) return resolved.res;

    const body = (await c.req.json().catch(() => ({}))) as {
      code?: string;
    };
    const code = (body.code || '').trim();

    const verification = await verifyOwnerOtp(c.env.DB, {
      email: resolved.owner.email,
      purpose: 'delete_shop',
      code
    });
    if (!verification.ok) {
      return c.json({ error: verification.error }, verification.status);
    }

    const { owner, shop } = resolved;

    const productImagesRes = await query<{ image_url: string | null }>(
      c.env.DB,
      `SELECT image_url FROM products WHERE shop_id = ? AND image_url IS NOT NULL`,
      [shop.id]
    );

    const mediaKeys = new Set<string>();
    const addMediaKey = (rawUrl: string | null | undefined) => {
      if (!rawUrl || typeof rawUrl !== 'string') return;
      const trimmed = rawUrl.trim();
      const match = VALID_MEDIA_URL_RE.exec(trimmed);
      if (match && match[1] && !match[1].includes('..')) {
        mediaKeys.add(match[1]);
      }
    };

    addMediaKey(shop.logo_url);
    if (shop.gallery_urls) {
      try {
        const parsed = JSON.parse(shop.gallery_urls);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string') addMediaKey(item);
          }
        }
      } catch {
        // ignore invalid gallery JSON
      }
    }
    for (const row of productImagesRes.rows) {
      addMediaKey(row.image_url);
    }

    const deleteStatements: Array<{ sql: string; params: unknown[] }> = [
      {
        sql: `DELETE FROM appointment_products WHERE appointment_id IN (SELECT id FROM appointments WHERE shop_id = ?)`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM cash_movements WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM appointments WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM promotions WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM products WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM services WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM shop_schedules WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM shop_staff WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM subscriptions_log WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM blocked_phones WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM push_subscriptions WHERE shop_id = ? OR user_id = ?`,
        params: [shop.id, owner.id]
      },
      {
        sql: `UPDATE qr_codes SET shop_id = NULL, assigned_at = NULL, scans_count = 0 WHERE shop_id = ?`,
        params: [shop.id]
      },
      {
        sql: `DELETE FROM shops WHERE id = ? AND owner_id = ?`,
        params: [shop.id, owner.id]
      },
      {
        sql: `UPDATE appointments SET client_user_id = NULL WHERE client_user_id = ?`,
        params: [owner.id]
      },
      {
        sql: `DELETE FROM owner_verification_codes WHERE LOWER(email) = ? AND purpose != 'delete_shop'`,
        params: [owner.email]
      },
      {
        sql: `DELETE FROM users WHERE id = ? AND role = 'OWNER' AND id != ? AND NOT EXISTS (SELECT 1 FROM shops WHERE owner_id = users.id)`,
        params: [owner.id, SUPER_ADMIN_ID]
      }
    ];

    await batch(c.env.DB, deleteStatements);

    if (mediaKeys.size > 0) {
      try {
        const tasks: Array<Promise<unknown>> = [];
        for (const key of mediaKeys) {
          if (c.env.MEDIA_BUCKET) tasks.push(c.env.MEDIA_BUCKET.delete(key));
          if (c.env.MEDIA_KV) tasks.push(c.env.MEDIA_KV.delete(key));
        }
        await Promise.allSettled(tasks);
      } catch {
        // Best-effort media cleanup; never fail shop deletion
      }
    }

    return c.json({ ok: true });
  });
}
