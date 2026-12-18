import type { Hono } from 'hono';
import { getJwtSecret, requireOwnerAuth, verifyToken } from '../auth.js';
import { nowIso, query, type Env } from '../db.js';
import { notifyShopPush } from '../webpush.js';

export function registerPushRoutes(app: Hono<{ Bindings: Env }>) {
  app.get('/api/public/push/vapid-key', (c) => {
    const publicKey = c.env.VAPID_PUBLIC_KEY?.trim() || null;
    const hasPrivate = Boolean(c.env.VAPID_PRIVATE_KEY?.trim());
    return c.json({
      enabled: Boolean(publicKey && hasPrivate),
      publicKey
    });
  });

  app.post('/api/push/subscribe', async (c) => {
    const authHeader = c.req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Inicia sesión para activar notificaciones.' }, 401);
    }
    const token = authHeader.slice(7).trim();
    const payload = await verifyToken(token, getJwtSecret(c.env));
    if (!payload) {
      return c.json({ error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }, 401);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
      scope?: 'OWNER' | 'CLIENT';
    };

    const endpoint = body.endpoint?.trim();
    const p256dh = body.keys?.p256dh?.trim();
    const auth = body.keys?.auth?.trim();

    if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
      return c.json({ error: 'Endpoint de suscripción push inválido.' }, 400);
    }
    if (!p256dh || !auth || p256dh.length < 40 || auth.length < 16) {
      return c.json({ error: 'Llaves criptográficas Web Push incompletas.' }, 400);
    }

    let role: 'OWNER' | 'STAFF' | 'CLIENT' = 'CLIENT';
    let shopId: string | null = null;
    const userId = payload.userId || null;

    if (
      body.scope !== 'CLIENT' &&
      payload.shopId &&
      payload.role !== 'CLIENT' &&
      payload.role !== 'STAFF'
    ) {
      role = 'OWNER';
      shopId = payload.shopId;
    } else if (body.scope !== 'CLIENT' && payload.role === 'STAFF' && payload.shopId) {
      role = 'STAFF';
      shopId = payload.shopId;
    }

    const userAgent = (c.req.header('user-agent') || '').slice(0, 200) || null;
    const createdAt = nowIso();

    await query(
      c.env.DB,
      `INSERT INTO push_subscriptions (id, user_id, shop_id, role, endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE
         SET user_id = excluded.user_id,
             shop_id = excluded.shop_id,
             role = excluded.role,
             p256dh = excluded.p256dh,
             auth = excluded.auth,
             user_agent = excluded.user_agent`,
      [crypto.randomUUID(), userId, shopId, role, endpoint, p256dh, auth, userAgent, createdAt]
    );

    return c.json({ ok: true, role, subscribed: true });
  });

  app.post('/api/push/unsubscribe', async (c) => {
    const authHeader = c.req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Sesión requerida.' }, 401);
    }
    const token = authHeader.slice(7).trim();
    const payload = await verifyToken(token, getJwtSecret(c.env));
    if (!payload) {
      return c.json({ error: 'Sesión inválida.' }, 401);
    }

    const body = (await c.req.json().catch(() => ({}))) as { endpoint?: string };
    const endpoint = body.endpoint?.trim();
    if (!endpoint) {
      return c.json({ error: 'Endpoint requerido.' }, 400);
    }

    if (payload.shopId) {
      await query(
        c.env.DB,
        `DELETE FROM push_subscriptions WHERE endpoint = ? AND (user_id = ? OR shop_id = ?)`,
        [endpoint, payload.userId, payload.shopId]
      );
    } else {
      await query(
        c.env.DB,
        `DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?`,
        [endpoint, payload.userId]
      );
    }

    return c.json({ ok: true, subscribed: false });
  });

  app.post('/api/panel/push/test', async (c) => {
    const authRes = await requireOwnerAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const result = await notifyShopPush(c.env, auth.shopId!, {
      title: '🔔 Notificaciones Kortea activas',
      body: 'Las nuevas citas de tus clientes llegarán aquí al instante.',
      url: '/panel',
      tag: 'kortea-test'
    });

    return c.json({ ok: true, ...result });
  });
}
