import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { getDb, query } from './db.js';
import { runMigrationsAndSeed } from './migrate.js';
import { getGdlNow } from './slots.js';
import { registerAuthRoutes } from './routes/authRoutes.js';
import { registerClientRoutes } from './routes/clientRoutes.js';
import { registerPublicRoutes } from './routes/publicRoutes.js';
import { registerPanelRoutes } from './routes/panelRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function start(): Promise<void> {
  const db = await getDb();
  await runMigrationsAndSeed();

  const app = Fastify({
    logger: { level: process.env.NODE_ENV === 'production' ? 'warn' : 'info' }
  });

  await app.register(cors, { origin: true });

  app.get('/api/health', async (_request, reply) => {
    try {
      await query('SELECT 1');
      return {
        ok: true,
        service: 'kortea',
        mode: db.mode,
        gdlNow: getGdlNow()
      };
    } catch (err) {
      return reply.code(500).send({
        ok: false,
        error: err instanceof Error ? err.message : 'Database error'
      });
    }
  });

  app.get('/q/:code', async (request, reply) => {
    const { code } = request.params as { code: string };
    const cleanCode = code.trim();
    const res = await query<{ code: string; shop_id: string | null; slug: string | null }>(
      `SELECT q.code, q.shop_id, s.slug
       FROM qr_codes q
       LEFT JOIN shops s ON s.id = q.shop_id
       WHERE q.code = $1
       LIMIT 1`,
      [cleanCode]
    );
    const row = res.rows[0];
    if (!row) {
      return reply.redirect('/');
    }
    if (row.shop_id && row.slug) {
      await query(`UPDATE qr_codes SET scans_count = scans_count + 1 WHERE code = $1`, [cleanCode]);
      return reply.redirect(`/${row.slug}`);
    }
    return reply.redirect(`/registro?qr=${encodeURIComponent(cleanCode)}`);
  });

  await registerAuthRoutes(app);
  await registerClientRoutes(app);
  await registerPublicRoutes(app);
  await registerPanelRoutes(app);

  // Serve built React SPA in production (or whenever dist/public exists)
  const publicDirCandidates = [
    path.resolve(__dirname, '../public'),
    path.resolve(process.cwd(), 'dist/public')
  ];
  const publicDir = publicDirCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (publicDir) {
    await app.register(fastifyStatic, {
      root: publicDir,
      prefix: '/'
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Endpoint no encontrado.' });
      }
      return reply.sendFile('index.html');
    });
  }

  const port = Number(process.env.PORT) || 3000;
  await app.listen({ host: '0.0.0.0', port });
  console.log(`Kortea corriendo en http://0.0.0.0:${port} (DB: ${db.mode})`);
}

start().catch((err) => {
  console.error('Error fatal al iniciar Kortea:', err);
  process.exit(1);
});
