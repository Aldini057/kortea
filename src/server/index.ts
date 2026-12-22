import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { query, type Env } from './db.js';
import { ensureInitialized } from './migrate.js';
import { getGdlNow } from './slots.js';
import { registerAuthRoutes } from './routes/authRoutes.js';
import { registerClientRoutes } from './routes/clientRoutes.js';
import { registerPublicRoutes } from './routes/publicRoutes.js';
import { registerPanelRoutes } from './routes/panelRoutes.js';
import { registerTelegramRoutes } from './routes/telegramRoutes.js';
import { registerMediaRoutes } from './routes/mediaRoutes.js';
import { registerStaffRoutes } from './routes/staffRoutes.js';
import { registerAdminRoutes } from './routes/adminRoutes.js';
import { registerPushRoutes } from './routes/pushRoutes.js';
import { HttpError } from './services/shopOps.js';

const app = new Hono<{ Bindings: Env }>();

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.message }, err.statusCode as 400 | 401 | 403 | 404 | 409);
  }
  console.error(
    '[kortea-api-error]',
    c.req.method,
    c.req.path,
    err instanceof Error ? err.message : String(err),
    err instanceof Error ? err.stack : ''
  );
  return c.json(
    { error: 'Error interno del servidor. Intenta nuevamente en unos momentos.' },
    500
  );
});

app.use('*', cors());

app.use('/api/*', async (c, next) => {
  if (c.req.path !== '/api/health' && !c.req.path.startsWith('/api/media/')) {
    await ensureInitialized(c.env.DB);
  }
  await next();
});

app.use('/q/*', async (c, next) => {
  await ensureInitialized(c.env.DB);
  await next();
});

app.get('/api/health', async (c) => {
  try {
    await ensureInitialized(c.env.DB);
    await query(c.env.DB, 'SELECT 1 AS ok');
    return c.json({
      ok: true,
      service: 'kortea',
      mode: 'd1',
      gdlNow: getGdlNow()
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Database error'
      },
      500
    );
  }
});

app.get('/q/:code', async (c) => {
  const cleanCode = c.req.param('code').trim();
  const res = await query<{ code: string; shop_id: string | null; slug: string | null }>(
    c.env.DB,
    `SELECT q.code, q.shop_id, s.slug
     FROM qr_codes q
     LEFT JOIN shops s ON s.id = q.shop_id
     WHERE q.code = ?
     LIMIT 1`,
    [cleanCode]
  );
  const row = res.rows[0];
  if (!row) {
    return c.redirect('/', 302);
  }
  if (row.shop_id && row.slug) {
    await query(c.env.DB, `UPDATE qr_codes SET scans_count = scans_count + 1 WHERE code = ?`, [
      cleanCode
    ]);
    return c.redirect(`/${row.slug}`, 302);
  }
  return c.redirect(`/registro?qr=${encodeURIComponent(cleanCode)}`, 302);
});

registerAuthRoutes(app);
registerClientRoutes(app);
registerPublicRoutes(app);
registerPanelRoutes(app);
registerTelegramRoutes(app);
registerMediaRoutes(app);
registerStaffRoutes(app);
registerAdminRoutes(app);
registerPushRoutes(app);

app.all('/api/*', (c) => c.json({ error: 'Endpoint no encontrado.' }, 404));

app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
