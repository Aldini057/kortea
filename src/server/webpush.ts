import { query, type Env } from './db.js';

const encoder = new TextEncoder();

export interface WebPushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  data?: Record<string, unknown>;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/').trim();
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, dataBytes: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, dataBytes.buffer as ArrayBuffer);
  return new Uint8Array(sig);
}

function normalizeEcdsaSignature(sig: Uint8Array): Uint8Array {
  if (sig.length === 64) return sig;
  if (sig[0] !== 0x30) return sig;
  let offset = 2;
  if (sig[1] & 0x80) {
    offset = 2 + (sig[1] & 0x7f);
  }
  if (sig[offset] !== 0x02) return sig;
  const rLen = sig[offset + 1];
  const rBytes = sig.slice(offset + 2, offset + 2 + rLen);
  offset = offset + 2 + rLen;
  if (sig[offset] !== 0x02) return sig;
  const sLen = sig[offset + 1];
  const sBytes = sig.slice(offset + 2, offset + 2 + sLen);

  const out = new Uint8Array(64);
  const rTrim = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sTrim = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

async function createVapidJwt(
  endpoint: string,
  publicKeyB64u: string,
  privateKeyB64u: string,
  subject: string
): Promise<string> {
  const rawPub = fromBase64Url(publicKeyB64u);
  if (rawPub.length !== 65 || rawPub[0] !== 0x04) {
    throw new Error('VAPID_PUBLIC_KEY inválida');
  }
  const x = toBase64Url(rawPub.slice(1, 33));
  const y = toBase64Url(rawPub.slice(33, 65));

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: privateKeyB64u.trim(),
      ext: true
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const origin = new URL(endpoint).origin;
  const headerB64u = toBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64u = toBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: subject || 'mailto:soporte@kortea.adgg.uk'
      })
    )
  );
  const unsigned = `${headerB64u}.${payloadB64u}`;
  const rawSig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      encoder.encode(unsigned)
    )
  );
  const jwtSig = toBase64Url(normalizeEcdsaSignature(rawSig));
  return `${unsigned}.${jwtSig}`;
}

async function encryptWebPushAes128Gcm(
  clientPubB64u: string,
  authSecretB64u: string,
  plaintext: Uint8Array
): Promise<Uint8Array> {
  const uaPublic = fromBase64Url(clientPubB64u);
  const authSecret = fromBase64Url(authSecretB64u);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Llave p256dh inválida');
  }
  if (authSecret.length !== 16) {
    throw new Error('Secreto auth inválido');
  }

  const ephemeral = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair;

  const asPublic = new Uint8Array(
    (await crypto.subtle.exportKey('raw', ephemeral.publicKey)) as ArrayBuffer
  );
  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublic.buffer as ArrayBuffer,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey } as unknown as Parameters<
        typeof crypto.subtle.deriveBits
      >[0],
      ephemeral.privateKey,
      256
    )
  );

  // RFC 8291 §3.3 Key Derivation
  const authInfo = concatBytes(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const ikm = (await hmacSha256(prkKey, concatBytes(authInfo, new Uint8Array([1])))).slice(0, 32);

  // RFC 8188 §2.2-2.3 Content Encryption Key & Nonce
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = (
    await hmacSha256(prk, concatBytes(encoder.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))
  ).slice(0, 16);
  const nonce = (
    await hmacSha256(prk, concatBytes(encoder.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))
  ).slice(0, 12);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    cek.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  // Single final record delimiter 0x02 per RFC 8188 §2
  const padded = concatBytes(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce.buffer as ArrayBuffer, tagLength: 128 },
      aesKey,
      padded.buffer as ArrayBuffer
    )
  );

  // RFC 8188 §2.1 Header: salt(16) || rs=4096(4) || idlen=65(1) || keyid(65)
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublic.length;
  header.set(asPublic, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPushNotification(
  env: Env,
  sub: WebPushSubscriptionRow,
  payload: WebPushPayload
): Promise<{ ok: boolean; status: number; removed?: boolean; error?: string }> {
  const pubKey = env.VAPID_PUBLIC_KEY?.trim();
  const privKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!pubKey || !privKey) {
    return { ok: false, status: 0, error: 'VAPID keys not configured' };
  }

  const subject = env.VAPID_SUBJECT?.trim() || 'mailto:soporte@kortea.adgg.uk';
  const fullPayload: WebPushPayload = {
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    ...payload,
    data: {
      url: payload.url || '/',
      ...(payload.data || {})
    }
  };

  try {
    const bodyBytes = await encryptWebPushAes128Gcm(
      sub.p256dh,
      sub.auth,
      encoder.encode(JSON.stringify(fullPayload))
    );
    const jwt = await createVapidJwt(sub.endpoint, pubKey, privKey, subject);

    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${pubKey}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high'
      },
      body: bodyBytes.buffer as ArrayBuffer
    });

    if (res.status === 404 || res.status === 410) {
      await query(env.DB, `DELETE FROM push_subscriptions WHERE id = ?`, [sub.id]);
      return { ok: false, status: res.status, removed: true };
    }

    return { ok: res.ok, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Push delivery error'
    };
  }
}

export async function notifyShopPush(
  env: Env,
  shopId: string,
  payload: WebPushPayload
): Promise<{ sent: number; total: number; removed: number }> {
  if (!env.VAPID_PUBLIC_KEY?.trim() || !env.VAPID_PRIVATE_KEY?.trim()) {
    return { sent: 0, total: 0, removed: 0 };
  }
  const subsRes = await query<WebPushSubscriptionRow>(
    env.DB,
    `SELECT id, endpoint, p256dh, auth
     FROM push_subscriptions
     WHERE shop_id = ?`,
    [shopId]
  );
  if (subsRes.rows.length === 0) return { sent: 0, total: 0, removed: 0 };

  const results = await Promise.allSettled(
    subsRes.rows.map((sub) => sendWebPushNotification(env, sub, payload))
  );
  let sent = 0;
  let removed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.ok) sent++;
      if (r.value.removed) removed++;
    }
  }
  return { sent, total: subsRes.rows.length, removed };
}

export async function notifyUserPush(
  env: Env,
  userId: string,
  payload: WebPushPayload
): Promise<{ sent: number; total: number; removed: number }> {
  if (!userId || !env.VAPID_PUBLIC_KEY?.trim() || !env.VAPID_PRIVATE_KEY?.trim()) {
    return { sent: 0, total: 0, removed: 0 };
  }
  const subsRes = await query<WebPushSubscriptionRow>(
    env.DB,
    `SELECT id, endpoint, p256dh, auth
     FROM push_subscriptions
     WHERE user_id = ? AND role = 'CLIENT'`,
    [userId]
  );
  if (subsRes.rows.length === 0) return { sent: 0, total: 0, removed: 0 };

  const results = await Promise.allSettled(
    subsRes.rows.map((sub) => sendWebPushNotification(env, sub, payload))
  );
  let sent = 0;
  let removed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.ok) sent++;
      if (r.value.removed) removed++;
    }
  }
  return { sent, total: subsRes.rows.length, removed };
}

export async function notifyClientAppointmentDecisionPush(
  env: Env,
  params: {
    clientUserId: string | null;
    shopName: string;
    appointmentId: string;
    status: string;
    serviceName: string;
    date: string;
    startTime: string;
    proposedDate?: string;
    proposedStartTime?: string;
    reason?: string;
  }
): Promise<void> {
  if (!params.clientUserId) return;

  if (params.status === 'CONFIRMED') {
    await notifyUserPush(env, params.clientUserId, {
      title: `✅ Cita confirmada en ${params.shopName}`,
      body: `${params.serviceName} • ${params.date} a las ${params.startTime}`,
      url: `/c/${params.appointmentId}`,
      tag: `appt-${params.appointmentId}`
    });
  } else if (params.status === 'COUNTER_PROPOSED') {
    await notifyUserPush(env, params.clientUserId, {
      title: `🕒 ${params.shopName} propuso otra hora`,
      body: `Nueva hora sugerida: ${params.proposedDate || params.date} ${params.proposedStartTime || params.startTime}. Toca para responder.`,
      url: `/c/${params.appointmentId}`,
      tag: `appt-${params.appointmentId}`
    });
  } else if (params.status === 'REJECTED') {
    await notifyUserPush(env, params.clientUserId, {
      title: `Cita rechazada en ${params.shopName}`,
      body: params.reason || 'Horario no disponible por el momento.',
      url: `/c/${params.appointmentId}`,
      tag: `appt-${params.appointmentId}`
    });
  }
}
