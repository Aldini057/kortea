import type { Context } from 'hono';
import type { Env } from './db.js';

const DEV_JWT_FALLBACK = 'kortea-dev-secret-change-in-production-gdl-2026';
const PBKDF2_ITERATIONS = 100_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface AuthPayload {
  userId: string;
  role: string;
  shopId?: string | null;
  staffId?: string | null;
  exp: number;
}

export function getJwtSecret(env?: { JWT_SECRET?: string }): string {
  return env?.JWT_SECRET?.trim() || DEV_JWT_FALLBACK;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b))
  ]);
  return timingSafeEqualBytes(new Uint8Array(hashA), new Uint8Array(hashB));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function strToBase64Url(str: string): string {
  return bytesToBase64Url(encoder.encode(str));
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const pad = 4 - (b64url.length % 4 || 4);
  const base64 =
    b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad === 4 ? 0 : pad);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToStr(b64url: string): string {
  return decoder.decode(base64UrlToBytes(b64url));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: PBKDF2_ITERATIONS
    },
    keyMaterial,
    256
  );
  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hashHex}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = storedHash.split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 100_000) {
      return false;
    }
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    if (!salt || !expected || expected.length === 0) return false;

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt,
        iterations
      },
      keyMaterial,
      expected.length * 8
    );
    return timingSafeEqualBytes(new Uint8Array(derivedBits), expected);
  } catch {
    return false;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

export async function signToken(
  payload: Omit<AuthPayload, 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 30
): Promise<string> {
  const fullPayload: AuthPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const header = strToBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = strToBase64Url(JSON.stringify(fullPayload));
  const signingInput = `${header}.${body}`;

  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const signature = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${signingInput}.${signature}`;
}

export async function verifyToken(token: string, secret: string): Promise<AuthPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const signingInput = `${header}.${body}`;

    const key = await importHmacKey(secret);
    const expectedBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
    const expectedBytes = new Uint8Array(expectedBuf);
    const actualBytes = base64UrlToBytes(sig);
    if (!timingSafeEqualBytes(actualBytes, expectedBytes)) {
      return null;
    }

    const parsed = JSON.parse(base64UrlToStr(body)) as AuthPayload;
    if (!parsed.userId || !parsed.role || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function requireOwnerAuth(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; auth: AuthPayload } | { ok: false; res: Response }> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      res: c.json({ error: 'Sesión requerida. Inicia sesión en tu cuenta.' }, 401)
    };
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyToken(token, getJwtSecret(c.env));
  if (!payload) {
    return {
      ok: false,
      res: c.json({ error: 'Tu sesión expiró o es inválida. Inicia sesión de nuevo.' }, 401)
    };
  }
  if (!payload.shopId) {
    return {
      ok: false,
      res: c.json({ error: 'Acceso exclusivo para cuentas de barbería/estética.' }, 403)
    };
  }
  return { ok: true, auth: payload };
}

export async function requireClientAuth(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; auth: AuthPayload } | { ok: false; res: Response }> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      res: c.json({ error: 'Inicia sesión con tu cuenta de cliente para continuar.' }, 401)
    };
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyToken(token, getJwtSecret(c.env));
  if (!payload) {
    return {
      ok: false,
      res: c.json({ error: 'Inicia sesión con tu cuenta de cliente para continuar.' }, 401)
    };
  }
  return { ok: true, auth: payload };
}

export async function requireStaffAuth(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; auth: AuthPayload } | { ok: false; res: Response }> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      res: c.json({ error: 'Sesión de silla requerida. Inicia sesión con tu PIN.' }, 401)
    };
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyToken(token, getJwtSecret(c.env));
  if (!payload) {
    return {
      ok: false,
      res: c.json({ error: 'Tu sesión de silla expiró. Ingresa tu PIN de nuevo.' }, 401)
    };
  }
  if (payload.role !== 'STAFF' || !payload.shopId || !payload.staffId) {
    return {
      ok: false,
      res: c.json({ error: 'Acceso exclusivo para cuentas de silla / barbero.' }, 403)
    };
  }
  return { ok: true, auth: payload };
}

export async function requireAdminAuth(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; auth: AuthPayload } | { ok: false; res: Response }> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      res: c.json({ error: 'Sesión de administrador requerida.' }, 401)
    };
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyToken(token, getJwtSecret(c.env));
  if (!payload) {
    return {
      ok: false,
      res: c.json({ error: 'Tu sesión de administrador expiró o es inválida.' }, 401)
    };
  }
  if (payload.role !== 'SUPER_ADMIN') {
    return {
      ok: false,
      res: c.json({ error: 'Acceso exclusivo para Super Admin de Kortea.' }, 403)
    };
  }
  return { ok: true, auth: payload };
}

export async function requireMediaUploadAuth(
  c: Context<{ Bindings: Env }>
): Promise<{ ok: true; auth: AuthPayload } | { ok: false; res: Response }> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      res: c.json({ error: 'Sesión requerida para subir imágenes.' }, 401)
    };
  }
  const token = authHeader.slice(7).trim();
  const payload = await verifyToken(token, getJwtSecret(c.env));
  if (!payload) {
    return {
      ok: false,
      res: c.json({ error: 'Tu sesión expiró o es inválida.' }, 401)
    };
  }
  const isOwner = Boolean(payload.shopId) && payload.role !== 'CLIENT' && payload.role !== 'STAFF';
  const isAdmin = payload.role === 'SUPER_ADMIN';
  if (!isOwner && !isAdmin) {
    return {
      ok: false,
      res: c.json({ error: 'Sin permiso para subir archivos.' }, 403)
    };
  }
  return { ok: true, auth: payload };
}
