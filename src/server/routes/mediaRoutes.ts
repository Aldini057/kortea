import type { Hono } from 'hono';
import type { Env } from '../db.js';
import { requireMediaUploadAuth } from '../auth.js';
import { getGdlNow } from '../slots.js';

const MAX_IMAGE_BYTES = 92_160; // 90 KB limit after client-side WebP compression
const ALLOWED_TYPES: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png'
};

export function registerMediaRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/panel/media/upload', async (c) => {
    const authRes = await requireMediaUploadAuth(c);
    if (!authRes.ok) return authRes.res;

    const rawHeader = (c.req.header('content-type') || '').toLowerCase();
    let contentType = rawHeader.split(';')[0].trim();
    let bytes: ArrayBuffer;

    if (rawHeader.includes('multipart/form-data')) {
      const form = await c.req.formData().catch(() => null);
      const file = form?.get('file');
      if (!file || typeof file === 'string') {
        return c.json({ error: 'Adjunta un archivo de imagen válido.' }, 400);
      }
      const typedFile = file as File;
      contentType = (typedFile.type || 'image/webp').toLowerCase().split(';')[0].trim();
      bytes = await typedFile.arrayBuffer();
    } else {
      bytes = await c.req.arrayBuffer();
    }

    const ext = ALLOWED_TYPES[contentType];
    if (!ext) {
      return c.json(
        { error: 'Formato no permitido. Sube WebP, JPEG o PNG comprimido.' },
        400
      );
    }

    if (!bytes || bytes.byteLength < 1 || bytes.byteLength > MAX_IMAGE_BYTES) {
      return c.json(
        {
          error: `La imagen debe pesar entre 1 byte y 90 KB (recibidos: ${bytes?.byteLength || 0} bytes).`
        },
        400
      );
    }

    const monthPrefix = getGdlNow().date.slice(0, 7);
    const key = `img/${monthPrefix}/${crypto.randomUUID()}.${ext}`;

    if (c.env.MEDIA_BUCKET) {
      await c.env.MEDIA_BUCKET.put(key, bytes, {
        httpMetadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable'
        }
      });
    } else if (c.env.MEDIA_KV) {
      await c.env.MEDIA_KV.put(key, bytes, {
        metadata: { contentType }
      });
    } else {
      return c.json({ error: 'Almacenamiento de medios no configurado.' }, 500);
    }

    return c.json(
      {
        key,
        url: `/api/media/${key}`,
        sizeBytes: bytes.byteLength,
        contentType
      },
      201
    );
  });

  app.get('/api/media/*', async (c) => {
    const key = c.req.path.replace(/^\/api\/media\//, '').trim();
    if (!key || key.includes('..') || !/^[a-zA-Z0-9_./-]+$/.test(key)) {
      return c.json({ error: 'Clave de imagen inválida.' }, 400);
    }

    const edgeCache = (caches as unknown as { default?: Cache }).default;
    if (edgeCache) {
      try {
        const cached = await edgeCache.match(c.req.raw);
        if (cached) return cached;
      } catch {
        // Ignore cache lookup failure in local dev
      }
    }

    let body: ArrayBuffer | ReadableStream | null = null;
    let contentType = 'image/webp';

    if (c.env.MEDIA_BUCKET) {
      const obj = await c.env.MEDIA_BUCKET.get(key);
      if (obj) {
        body = obj.body;
        contentType = obj.httpMetadata?.contentType || 'image/webp';
      }
    }

    if (!body && c.env.MEDIA_KV) {
      const kvRes = await c.env.MEDIA_KV.getWithMetadata<{ contentType?: string }>(
        key,
        'arrayBuffer'
      );
      if (kvRes.value) {
        body = kvRes.value;
        contentType = kvRes.metadata?.contentType || 'image/webp';
      }
    }

    if (!body) {
      return c.json({ error: 'Imagen no encontrada.' }, 404);
    }

    const res = new Response(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    });

    if (edgeCache) {
      try {
        c.executionCtx.waitUntil(edgeCache.put(c.req.raw, res.clone()));
      } catch {
        // Ignore when executionCtx is unavailable
      }
    }

    return res;
  });
}
