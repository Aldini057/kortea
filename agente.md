# KORTEA — Archivo Maestro de Contexto y Continuidad para Agentes (`agente.md`)

**Última actualización:** 2026-12-21 • **Estado actual:** **PROYECTO COMPLETO — Fases 1–5 + Auditoría QA (Bloques 1–3, QA-01 a QA-12) completas y en vivo** (buscador ZMG + **Geolocalización "Cerca de mí"**, citas con aprobación manual y expiración automática, QR espejo, sesiones independientes, alertas inteligentes + **Web Push VAPID**, lealtad ON/OFF, Caja Registradora con meta diaria animada/PDF/WhatsApp/CSV, **Bot Único de Telegram `@kortea_bot`**, **Planes $0/$50/$150**, **Mi Tienda + Productos en Caja**, galería Básico/Pro, **Sillas `/silla`**, **Banners Patrocinados**, **Super Admin `/admin`**, **Paleta Dual Adaptativa**, **Bottom Sheets móviles**, **PWA instalable**, descarga `.ics` y **páginas legales `/terminos` y `/privacidad`**), desplegadas al **100% en Cloudflare ($0/mes)** y verificadas en vivo en **`https://kortea.adgg.uk`** • **Mercado objetivo:** Zona Metropolitana de Guadalajara (ZMG), Jalisco, México.

---

## 1. Instrucciones Críticas para el Siguiente Agente

Si estás retomando este proyecto en una nueva conversación, **lee este archivo completo antes de tocar una sola línea de código**. El usuario diseñó este proyecto paso a paso con reglas muy claras de negocio, arquitectura $0/mes en Cloudflare y flujo de entrega.

### 1.1 Flujo de Trabajo Acordado con el Usuario
1. **Todas las fases base (1–5) están completadas y desplegadas en vivo.** Para futuras mejoras (ej. pasarela Stripe/Mercado Pago con Google Pay/Apple Pay cuando se formalice RESICO, métricas avanzadas o expansión de ciudades), mantener la misma disciplina incremental sobre Cloudflare Workers + D1.
2. **Ciclo obligatorio en cada entrega o corrección:**
   - Implementar los cambios localmente en `C:\Users\darie\.gemini\antigravity\scratch\kortea`.
   - Validar compilación, migraciones D1 locales y pruebas E2E contra Wrangler local:
     - `npx.cmd tsc --noEmit`
     - `npm.cmd run typecheck`
     - `npm.cmd run build`
     - `npx.cmd wrangler d1 migrations apply kortea-db --local`
     - `npx.cmd wrangler dev --local` (puerto `8787`) + pruebas HTTP/E2E.
   - Si agregaste tablas o columnas nuevas, crear archivo incremental en `migrations/` (ej. `0005_...sql`) y aplicarlo en producción con `npx.cmd wrangler d1 migrations apply kortea-db --remote` (además de mantener `src/server/migrate.ts` idempotente).
   - Desplegar a Cloudflare Workers + Static Assets: `npm.cmd run deploy` (o `npx.cmd wrangler deploy`).
   - Verificar en vivo contra **`https://kortea.adgg.uk`** (nunca asumir éxito sin probar endpoints reales).
   - Actualizar `agente.md` (en el repositorio y en Google Drive ID `1Ny7OchxhEzAJ7i2NtNBIPTcIE835HL_w`) y subir a GitHub (`git add .`, `git commit`, `git push origin main`).
   - Entregar al usuario la URL pública (`https://kortea.adgg.uk`) y pasos exactos de qué probar desde su navegador.
3. **Skills instaladas relevantes (leer `SKILL.md` si vas a operar sus herramientas):**
   - Cloudflare / Wrangler (`wrangler`, `cloudflare`, `workers-best-practices` del plugin Cloudflare).
   - Google Drive (`gdrive` CLI).
   - Google Docs (`gdocs` CLI).

---

## 2. Resumen Ejecutivo del Negocio y Modelo Comercial

**Kortea** es una Web App Progresiva (PWA) para barberías y estéticas en Guadalajara que resuelve dos necesidades en una sola plataforma sin obligar a descargar apps nativas:
1. **Buscador / Directorio Hiperlocal GDL (`/`):** El usuario busca barberías o estéticas por municipio/colonia de la ZMG y giro (*Barbería, Estética, Unisex*), ve disponibilidad real del día y accede al perfil (`/:slug`) o escanea el sticker QR pegado en el espejo (`/q/:code`).
2. **Herramienta Operativa con Aprobación Manual (`PENDIENTE → CONFIRMADA / CONTRAPROPUESTA / RECHAZADA`):** A diferencia de Booksy o Fresha (que confirman automáticamente a ciegas), en Kortea el dueño/barbero recibe la solicitud de cita y decide manualmente si la acepta, la rechaza con motivo rápido o sugiere otro horario, además de contar con un botón de emergencia *"Cerrar resto de hoy"*. Los pagos de cortes y productos ocurren **directamente en el establecimiento físico** (Kortea no procesa dinero de terceros).

### Escalera de 3 Planes (Pesos Mexicanos — MXN)

| Módulo / Beneficio | Plan Gratis (`FREE` — $0 MXN/mes) | Plan Básico (`BASIC` — $50 MXN/mes) | Plan Pro (`PRO` — $150 MXN/mes) |
| :--- | :--- | :--- | :--- |
| **Buscador ZMG + Link + QR Espejo** | Perfil básico | Perfil completo (fotos y horarios) | Prioridad en búsquedas + Insignia **"Verificado"** |
| **Citas con Aprobación Manual** | Sí (**1 barbero / silla**) | Sí (**hasta 2 barberos / sillas**) | **Barberos ilimitados** + detector *No-Show* |
| **Caja (Entradas y Salidas)** | **Resumen del día actual** (`+ Venta Rápida`, `- Gasto`) **+ descarga PDF del día y mensaje pre-escrito WhatsApp (`wa.me`)** | Resumen **diario y semanal (7 días)** | Historial **mensual y anual**, comisiones por barbero y exportación CSV |
| **Tienda / Mini-Marketplace** | No incluido | Vitrina de **hasta 5 productos** apartables al agendar cita (+ venta rápida en Caja) | **Productos ilimitados** + control automático de **inventario (stock)** + venta directa en Caja + **promociones/combos** |
| **Publicidad (Banners)** | **1 banner discreto** en su perfil y panel | **Sin anuncios** | **Sin anuncios** |

- **Monetización complementaria:**
  - **Banners patrocinados locales directos (B2B/B2C en Guadalajara)** mostrados únicamente en cuentas `FREE` ($1,000–$3,000 MXN/mes a distribuidoras de máquinas/ceras, academias o marcas locales), mucho más rentables que AdSense/AdMob en México.
  - **Cobro de suscripciones:** Tarjeta o **paquetes trimestrales/anuales por transferencia SPEI** activados en 1 clic desde `/admin` (evita comisiones de ~11% en tickets de $50 MXN). Si un negocio no renueva, aplica **Graceful Downgrade** a `FREE` sin borrar nunca sus datos ni historial.

---

## 3. Directorio Exacto de Infraestructura, Repositorio, URLs e IDs

### 3.1 Código Local y GitHub
- **Ruta local del proyecto (Windows):** `C:\Users\darie\.gemini\antigravity\scratch\kortea`
- **Repositorio GitHub:** `https://github.com/Aldini057/kortea`
- **Remoto Git (`origin`):** `https://github.com/Aldini057/kortea.git` (rama `main`, visibilidad pública).
- **Historial reciente:**
  - `548de6e` — MVP Fase 1.
  - `6d49714` — Sesiones independientes de cliente, alertas en vivo y contador de visitas.
  - `bd91189` — Fase 2 completa (Caja Registradora Diaria, PDF con `jspdf`, WhatsApp, cobro atómico, lealtad ON/OFF).
  - `fc1e695` — Migración completa a Cloudflare (Workers + Hono + D1 SQLite + Static Assets + dominio `kortea.adgg.uk` + optimización de polling).
  - `5158744` — Fase 3 completa (Bot Único de Telegram `@kortea_bot` por Webhook HTTPS, vinculación en 1 clic y comandos rápidos).
  - Fase 4 completa (Planes $0/$50/$150, Graceful Downgrade 3 días, Mi Tienda + Productos en Caja con descuento de stock, Combos PRO, `/silla` con PIN, Banners GDL y `/admin` con 6 KPIs + SPEI) en el commit actual.

### 3.2 Cloudflare (Infraestructura Activa — $0 MXN/mes)
- **URL Pública en Vivo (HTTPS):** `https://kortea.adgg.uk`
- **Cuenta Cloudflare:** `aldodarielgonzalez@gmail.com` • `accountId`: `788027eb279c83bde4a2bbac692477ee`
- **Subdominio base de Workers:** `aldodarielgonzalez.workers.dev`
- **Zona DNS:** `adgg.uk` • `zoneId`: `c2b612ff139e0fcf0f79501a0d6373aa` (Custom Domain `kortea.adgg.uk` vinculado en `wrangler.jsonc`).
- **Worker Principal (`kortea`):**
  - Entrypoint: `src/server/index.ts` usando **Hono** (`hono`).
  - `compatibility_date`: `2026-12-08` • `observability` (logs + traces) habilitado.
  - **Static Assets (`ASSETS`):** sirve `./dist/public` con `not_found_handling: "single-page-application"` y `run_worker_first: ["/api/*", "/q/*"]`. Las rutas de UI (`/:slug`, `/c/:id`, `/panel`, `/silla`, `/admin`, `/mis-citas`, `/cliente`, `/acceso`, `/registro`) se sirven directo desde el Edge Asset Worker sin consumir cuota de invocaciones del Worker.
- **Base de Datos Cloudflare D1 (SQLite Edge):**
  - Nombre: **`kortea-db`** • Binding: **`DB`** • Región: `ENAM`
  - `database_id`: **`ac7003d7-7e60-4e6e-b59c-13f766b7d77a`**
  - Directorio de migraciones: `migrations/` (`0001_init.sql`, `0002_seed_demo.sql`, `0003_telegram_indexes.sql`, `0004_phase4.sql`, `0005_phase5.sql`).
- **Almacenamiento de Imágenes `.webp` (< 80 KB, cero binarios en D1):**
  - Binding activo: **`MEDIA_KV`** (Cloudflare Workers KV namespace `88463d9054df4b008e1208f3817f0fcc`) + soporte opcional **`MEDIA_BUCKET`** (Cloudflare R2 listo para activarse sin cambiar código cuando se encienda R2 en el dashboard) + caché Edge inmutable (`caches.default`, `max-age=31536000`).
- **Variables y Secretos en Worker:**
  - Secrets: `JWT_SECRET`, `TELEGRAM_BOT_TOKEN` (`@kortea_bot`), `TELEGRAM_WEBHOOK_SECRET` (validación `X-Telegram-Bot-Api-Secret-Token`), `VAPID_PRIVATE_KEY` (Web Push ES256 RFC 8292).
  - Vars (`wrangler.jsonc`): `TZ = "America/Mexico_City"`, `TELEGRAM_BOT_USERNAME = "kortea_bot"`, `VAPID_SUBJECT = "mailto:soporte@kortea.adgg.uk"`, `VAPID_PUBLIC_KEY`.
  - Webhook Telegram activo: `https://kortea.adgg.uk/api/telegram/webhook`.
- **Infraestructura Legado (Railway — Ya NO recibe tráfico de producción):**
  - Proyecto Railway `kortea` (`22503eae-dcff-458e-8339-2a4926ec0e20`), entorno `production` (`5974f494-b013-47cd-8c7b-a289dce75597`), servicio `kortea-app` (`8e80a4f3-9c4d-46b3-96ad-84247673937e`) y `Postgres` (`21f26452-5028-448f-aa65-715375a8e55a`). Dejado intacto por seguridad; no eliminar sin permiso explícito del usuario.

### 3.3 Google Drive y Documentación Oficial (`darielgameplay@gmail.com`)
- **Carpeta Principal:** `Kortea - Documentación Oficial del Proyecto`
  - `folderId`: `1f26IGqSHQzobsIwEwetWoMVsGXlSwVoj`
  - URL: `https://drive.google.com/drive/folders/1f26IGqSHQzobsIwEwetWoMVsGXlSwVoj`
- **Este archivo en Drive (`agente.md`):** ID `1Ny7OchxhEzAJ7i2NtNBIPTcIE835HL_w` (`gdrive mutate update 1Ny7OchxhEzAJ7i2NtNBIPTcIE835HL_w agente.md`).
- **Documentos Google Docs dentro de la carpeta:**
  - `DOC 00 — Índice Maestro y Visión General de Kortea` (`1zpMXW4bubueizdbOkqRrQE1ZnjV1AEGBBDcRfibKXg8`)
  - `DOC 01 — Plan de Negocios, Monetización y Proyecciones Financieras` (`11FiF2lm_Kkfi1TMEOexP2xrn4q-EbuP4OFN7pINLONY`)
  - `DOC 02 — Especificación Funcional del Producto (PRD) y Flujos de Usuario` (`17SpBn4NRYRa4wJvqsQy9dpsTA7M-L7Wsy_3wIfZAeI0`)
  - `DOC 03 — Arquitectura Técnica, Base de Datos y Estrategia para Economizar` (`1FhMs3jiJO4ZRPWcNHu_c6GFKldLgF644YtEGMD7qmIM`)
  - `DOC 04 — Estrategia Go-To-Market, Ventas y Reclutamiento en Guadalajara` (`1GyQA8cwuLGiBiV3z8I-tQURzctq-qc5UwKMYaGvvaqQ`)
  - `DOC 05 — Instructivos Operativos y Manuales de Uso (Barbero, Cliente y Admin)` (`1R7_tSH2OKwY5pPGb6nYswB8rIWhoma6lcZj9UCRWLcI`)
  - `DOC 06 — Marco Legal, Privacidad, Políticas y Hoja de Ruta de Ejecución` (`17MbXR_SB5ResacEdwJRPVeqfEgk7Y591AnOyPHpeJR8`)
- *(Nota menor: En esa carpeta de Drive quedó también un archivo residual `17i2S2JvAyyAYVu6VMZTTTD07zmPxb30O` de tipo `text/markdown` del DOC 05; no estorba, nunca borrar archivos sin pedir permiso).*

---

## 4. Reglas Críticas del Entorno, Pitfalls Cloudflare y Protección de Cuota

1. **Windows PowerShell 5.1 (Entorno Local del Usuario):**
   - La máquina local corre Windows PowerShell 5.1 con ExecutionPolicy restringida: `npm.ps1` y `npx.ps1` fallan con `UnauthorizedAccess`. **Usa SIEMPRE `npm.cmd` y `npx.cmd`** en terminal local, y `;` + `$LASTEXITCODE` en lugar de `&&` / `||`.
   - En `package.json`, conserva comandos estándar POSIX (`tsc --noEmit && tsc -p tsconfig.server.json --noEmit && vite build`) para compatibilidad multiplataforma.
2. **Runtime de Cloudflare Workers (Cero dependencias Node.js):**
   - No usar `node:crypto`, `node:fs`, `Buffer`, `pg`, `fastify` ni `process.env` en código del Worker.
   - Usar `c.env.DB` (`D1Database`), `c.env.ASSETS` (`Fetcher`) y `getJwtSecret(c.env)` en Hono.
   - `tsconfig.server.json` compila con `"moduleResolution": "bundler"` y `"types": ["@cloudflare/workers-types"]`.
3. **Autenticación Web Crypto (`src/server/auth.ts`):**
   - Usa `crypto.subtle` (`PBKDF2` SHA-256 + `HMAC` SHA-256) y `crypto.getRandomValues`.
   - **Límite duro de `workerd`:** `PBKDF2` en Cloudflare Workers permite como máximo **`100,000` iteraciones** (`PBKDF2_ITERATIONS = 100_000`). Nunca subir ese número o `deriveBits` lanzará `NotSupportedError`. Formato guardado: `pbkdf2_sha256$100000$<saltHex>$<hashHex>`.
4. **QR Compatible con Workers (`src/server/routes/panelRoutes.ts` & `OwnerPanelPage.tsx`):**
   - En Workers **NO** existe `<canvas>` ni DOM. Usar `QRCode.toString(qrTargetUrl, { type: 'svg', ... })` importando `qrcode/lib/browser.js` para generar `data:image/svg+xml;utf8,...` en el backend, y en el navegador (`OwnerPanelPage.tsx`) generar la versión PNG descargable vía `import('qrcode')` + `toDataURL`.
5. **Reglas de Cloudflare D1 (SQLite):**
   - Todos los placeholders SQL usan `?` (no `$1, $2`), `nowIso()` (`new Date().toISOString()`) y defaults `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))` para que `new Date(...)` interprete UTC correctamente.
   - SQLite guarda booleanos como `0`/`1`: `db.ts` normaliza `boolean` a `0`/`1` al hacer `.bind()`, y cada ruta convierte `0`/`1` a `Boolean(...)` en las respuestas JSON (`isVerified`, `isActive`, `is_closed`, `loyaltyEnabled`, `isRegisteredClient`).
   - D1 no usa `BEGIN` / `COMMIT` interactivo: operaciones atómicas (como cobrar cita + registrar ingreso en caja) se ejecutan con **`db.batch([...])`** (`batch()` en `src/server/db.ts`).
   - **Migraciones futuras:** crear `migrations/0003_...sql` y ejecutar `npx.cmd wrangler d1 migrations apply kortea-db --remote` (NUNCA usar `ADD COLUMN IF NOT EXISTS` en SQLite porque SQLite no lo soporta; en migraciones incrementales usar `ALTER TABLE ... ADD COLUMN ...` estándar en archivos versionados de `migrations/`).
6. **Protección de Cuota Gratuita (100,000 req/día en Cloudflare Workers):**
   - En `src/client/App.tsx`: el polling a `/api/client/me` es de **50 segundos** (`50_000` ms; 45 s en `/c/:id` y 50 s en `/mis-citas`), se **pausa automáticamente cuando `document.hidden === true`** (refresca al volver con `visibilitychange`), y **solo se activa cuando el cliente tiene sesión iniciada AND `hasActivePendingAppointments === true`** (citas en estado `PENDING` o `COUNTER_PROPOSED`).
7. **Zona horaria Guadalajara (`America/Mexico_City`):**
   - Usar siempre `getGdlNow()` de `src/server/slots.ts` para fechas (`YYYY-MM-DD`) y horas (`HH:MM`). Nunca usar `new Date().toISOString().slice(0, 10)` para fechas de negocio o cortes de caja porque después de las 6:00 PM GDL ya cambió el día en UTC.
8. **Reglas de Economía Cloud ($0 MXN/mes):**
   - **Cero APIs pagadas** de Google Maps o WhatsApp Business API: usar catálogo `src/shared/zmgZones.ts` + enlaces `maps.google.com` y `wa.me`.
   - **PDF y mensajes WhatsApp generados en el navegador del cliente** (`jspdf` en cliente).
   - **Fotos en Fase 4:** comprimir en el navegador con `HTMLCanvasElement.toBlob('image/webp', 0.78)` (< 80 KB) y subir a **Cloudflare R2** ($0 egress, 10 GB gratis). Nunca guardar binarios en D1.
   - **Telegram Bot en Fase 3:** usar **Webhook HTTPS** (`POST https://kortea.adgg.uk/api/telegram/webhook`), **NUNCA `getUpdates` polling**.

---

## 5. Estado Actual del Código (Fases 1, 2, 3, 4 y 5 Completas en Cloudflare)

### 5.1 Inventario de Archivos Clave
- `package.json` — Scripts `dev`, `dev:worker`, `dev:client`, `typecheck`, `build`, `deploy`, `db:migrate:local`, `db:migrate:remote`. Dependencias: `hono`, `jspdf`, `lucide-react`, `qrcode`, `react`, `react-dom`, `react-router-dom` (+ `vite-plugin-pwa`, `wrangler`, `@cloudflare/workers-types`, `vite`, `tailwindcss` en devDependencies).
- `wrangler.jsonc` — Bindings D1 (`DB` → `kortea-db`), KV (`MEDIA_KV` → `88463d9054df4b008e1208f3817f0fcc`), Static Assets (`ASSETS`, SPA fallback, `run_worker_first: ["/api/*", "/q/*"]`), Custom Domain `kortea.adgg.uk`, `TZ=America/Mexico_City`, `TELEGRAM_BOT_USERNAME=kortea_bot`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, observability habilitada.
- `vite.config.ts` — Configura `vite-plugin-pwa` (`manifest.webmanifest`, `sw.js` importando `/sw-push.js`, `navigateFallbackDenylist: [/^\/api\//, /^\/q\//]`, caché `NetworkFirst` para `/api/public/shops`).
- `public/sw-push.js` & `public/icons/*` — Manejador Service Worker para eventos `push` y `notificationclick`, más íconos `icon.svg`, `icon-192.png`, `icon-512.png` y `apple-touch-icon.png` (Obsidiana `#141210` / Oro Latón `#D97706`).
- `migrations/0001_init.sql`..`0005_phase5.sql` — Esquema completo SQLite (15 tablas + índices + QR `001`–`020`) y datos semilla de cuentas demo (`PRO`, `FREE`, `CLIENT`, `SUPER_ADMIN`, coordenadas GDL, meta diaria, productos, combo y banners).
- `src/shared/zmgZones.ts` — Catálogo de colonias ZMG (`ZMG_ZONES`), `DAY_NAMES_ES`, `CATEGORY_LABELS`.
- `src/shared/geo.ts` — Extracción regex de coordenadas desde `maps_url` (`extractCoordsFromMapsUrl`), distancia Haversine (`haversineDistanceKm`) y formato legible (`formatDistanceKm`) con **$0 en APIs pagadas**.
- `src/server/db.ts` — Adaptador Cloudflare D1 (`query`, `batch`, `nowIso`, interfaz `Env` con bindings DB/ASSETS/MEDIA_BUCKET/MEDIA_KV/JWT/Telegram/VAPID).
- `src/server/plans.ts` — Límites de planes `FREE`/`BASIC`/`PRO`, periodo de gracia de 3 días y **Graceful Downgrade** (`resolveEffectivePlan`).
- `src/server/auth.ts` — Web Crypto `hashPassword`/`verifyPassword` (`PBKDF2-SHA256` 100k iter), `signToken`/`verifyToken` (`HMAC-SHA256`), `requireOwnerAuth`, `requireClientAuth`, `requireStaffAuth`, `requireAdminAuth` y `requireMediaUploadAuth`.
- `src/server/slots.ts` — `getGdlNow`, `calculateAvailableSlots`.
- `src/server/migrate.ts` — `ensureInitialized(db)` idempotente + verificación de columnas `PRAGMA table_info` + semillas demo.
- `src/server/webpush.ts` — Motor Web Push **VAPID** en Web Crypto API puro (JWT ES256 RFC 8292 + cifrado `aes128gcm` RFC 8291), disparo paralelo a dueños/clientes y limpieza automática en `404/410`.
- `src/server/services/shopOps.ts` — Operaciones compartidas de citas (`applyAppointmentDecisionOp`, `completeAppointmentOp` con `extraProducts` y descuento atómico de stock `PRO`), Caja (`getCashSummaryOp` para `today`/`week`/`month`/`year`, comisiones por barbero, productos top, `recordWalkInOp` con venta de producto/stock, `recordExpenseOp`), agenda del día (`getTodayAgendaOp`) y cierre (`setShopClosedTodayOp`).
- `src/server/telegram.ts` — Helper Telegram Bot API (`sendTelegramMessage`, `editTelegramMessage`, `answerTelegramCallback`, `notifyShopNewAppointmentTelegram` con productos apartados/combos y botones inline).
- `src/server/index.ts` — App Hono (`/api/health`, `/q/:code`, auth/client/public/panel/telegram/media/staff/admin/push, fallback 404 `/api/*` y `env.ASSETS.fetch` SPA).
- `src/server/routes/authRoutes.ts` & `clientRoutes.ts` — Registro/login dueño y cliente, `/api/client/me` (alertas y `hasActivePendingAppointments`).
- `src/server/routes/publicRoutes.ts` — Buscador con prioridad `PRO`/`BASIC`/`FREE` y ordenamiento `?lat=&lng=` por distancia Haversine, `/api/public/shops/:slug` (servicios, productos, combos PRO, coordenadas, banner `PUBLIC_FREE_SHOP`), `/api/public/banners/:id/click`, y creación/seguimiento de citas con apartado de productos, bloqueo anti-spam y disparo Web Push al dueño.
- `src/server/routes/panelRoutes.ts` — Resumen con capacidades de plan, `latitude`/`longitude`/`dailyGoalMxn` y banner `OWNER_FREE_DASHBOARD`, extracción automática de coords en `PUT /api/panel/profile`, Telegram link/unlink, CRUD servicios, staff/sillas, productos + stock `PATCH /stock`, combos PRO, teléfonos bloqueados, horarios, Caja multiperiodo + `GET /api/panel/cash/export.csv` y Web Push al cliente en decisiones.
- `src/server/routes/pushRoutes.ts` — `/api/public/push/vapid-key`, `/api/push/subscribe`, `/api/push/unsubscribe` y `/api/panel/push/test`.
- `src/server/routes/telegramRoutes.ts` — `POST /api/telegram/webhook` seguro con `X-Telegram-Bot-Api-Secret-Token`, `/start`, callbacks (con notificación Web Push al cliente) y comandos.
- `src/server/routes/mediaRoutes.ts` — `POST /api/panel/media/upload` (<90 KB) y `GET /api/media/*` sobre `MEDIA_BUCKET`/`MEDIA_KV` + caché Edge.
- `src/server/routes/staffRoutes.ts` — `/api/staff/shop-chairs`, login por PIN (`/silla`), agenda y cobro aislado por silla (con Web Push al cliente en decisiones).
- `src/server/routes/adminRoutes.ts` — `/api/admin/login`, `/api/admin/overview` (6 KPIs semanales), activación manual SPEI en 1 clic, `enforce-downgrades`, verificación y CRUD de banners.
- `src/client/api.ts`, `src/client/imageCompress.ts` & `src/client/pwa.ts` — 4 tokens independientes (`owner`, `client`, `staff`, `admin`), compresión cliente a `.webp` <80 KB y registro PWA + suscripción Web Push VAPID.
- `src/client/App.tsx` — Header Obsidiana/Marfil, botón instalable PWA (`beforeinstallprompt`), barra de avisos, polling optimizado cada 50 s y rutas incluyendo `/silla`, `/admin`, `/terminos` y `/privacidad` (antes de `/:slug`).
- `src/client/pages/*` — `HomeSearchPage` (botón GPS **"📍 Cerca de mí"**, badge de distancia, badges adaptativos Barbería vs Estética), `ShopProfilePage` (`data-shop-theme`, vitrina + combos + barra inferior fija en móvil + banner FREE), `AppointmentTrackPage`, `AuthPage` (demos Pro y Gratis), `ClientAuthPage`, `ClientDashboardPage` (botón Web Push 1 clic), `OwnerPanelPage` (Agenda con *bottom sheets* móviles, **Caja con barra animada de meta diaria y productos en 1 clic**, **Mi Tienda**, Servicios, **Equipo y Planes**, Horarios, QR/Telegram/**Alertas Push** y Perfil con **GPS + extractor regex de Google Maps**), `StaffChairPage` (`/silla`), `AdminPanelPage` (`/admin`) y `LegalPage` (`/terminos`, `/privacidad`).

### 5.2 Tablas Actuales en Cloudflare D1 (`kortea-db`)
1. `users (id, role, full_name, phone, email, password_hash, created_at)`
2. `shops (id, owner_id, slug, name, category, plan_tier, plan_expires_at, is_verified, municipality, neighborhood, address_line, maps_url, latitude, longitude, daily_goal_mxn, phone_whatsapp, description, gallery_urls, slot_interval_min, closed_today_override, telegram_chat_id, telegram_link_token, is_published, loyalty_target_visits, loyalty_enabled, loyalty_reward_text, created_at)`
3. `shop_staff (id, shop_id, display_name, is_owner_chair, is_active, pin_code, commission_pct, created_at)`
4. `shop_schedules (id, shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)`
5. `services (id, shop_id, name, description, duration_min, price_mxn, sort_order, is_active)`
6. `products (id, shop_id, name, category, description, image_url, price_mxn, cost_mxn, track_inventory, stock_qty, low_stock_alert, is_active, created_at)`
7. `promotions (id, shop_id, title, description, service_id, included_product_id, regular_price_mxn, promo_price_mxn, valid_days, valid_until, is_active, created_at)`
8. `qr_codes (code, shop_id, scans_count, assigned_at)`
9. `appointments (id, shop_id, staff_id, service_id, promotion_id, client_user_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, client_ack_status, rejection_reason, proposed_date, proposed_start_time, proposed_end_time, created_at, responded_at)`
10. `appointment_products (id, appointment_id, product_id, product_name, qty, unit_price_mxn)`
11. `cash_movements (id, shop_id, staff_id, appointment_id, movement_type, source_category, concept, amount_mxn, payment_method, occurred_at, local_date)`
12. `subscriptions_log (id, shop_id, plan_tier, months_paid, amount_mxn, payment_channel, external_ref, approved_at, expires_at, created_at)`
13. `blocked_phones (shop_id, phone, reason, created_at)`
14. `ad_banners (id, placement, sponsor_name, headline, subtext, cta_label, image_url, target_url, municipality_filter, impressions_count, clicks_count, active_until, is_active, created_at)`
15. `push_subscriptions (id, user_id, shop_id, role, endpoint, p256dh, auth, user_agent, created_at)`

### 5.3 Cuentas Demo Activas en Producción (`https://kortea.adgg.uk`)
- **Dueño Barbería (Plan PRO $150 Demo):** `demo@kortea.mx` / `kortea123` (`Barbería Imperial Chapultepec`, slug `barberia-imperial`, QR `001`, coords `20.6748, -103.3694`, meta diaria `$1,500`, 4 productos con stock, 1 combo, 2 sillas, botón 1 clic en `/acceso`).
- **Barbero Silla Secundaria (`/silla`):** Negocio `barberia-imperial` • `Miguel (Silla 2)` • PIN **`1234`** (botón 1 clic en `/silla`).
- **Dueño Estética (Plan Gratis $0 Demo):** `estetica@kortea.mx` / `kortea123` (`Studio & Estética Providencia`, slug `studio-providencia`, QR `002`, coords `20.7024, -103.3768`, muestra banner patrocinado y tema Terracota Editorial, botón 1 clic en `/acceso`).
- **Cliente Demo:** `cliente@kortea.mx` o `3318429910` / `kortea123` (`Diego Ramírez`, botón 1 clic en `/cliente` y `/:slug`).
- **Super Admin Kortea (`/admin`):** `admin@kortea.mx` / `kortea123` (`Admin Kortea GDL`, botón 1 clic en `/admin`).

---

## 6. Hoja de Ruta Detallada de Fases

### FASE 2 — COMPLETADA Y EN VIVO: Caja Registradora Diaria, Lealtad ON/OFF, PDF y WhatsApp
- Implementado y desplegado: tabla `cash_movements`, cobro atómico con `db.batch()`, `walk-in` (servicio/producto), gastos por método de pago, borrado de movimientos del día, gating semanal en `FREE`, cierre diario con **`jspdf`** en navegador + impresión + resumen formateado en `wa.me`, interruptor **Lealtad ON/OFF** con meta/premio configurables y preservación de servicios activos.

### FASE 3 — COMPLETADA Y EN VIVO: Bot Único de Telegram (`@kortea_bot`) por Webhook
- Implementado y verificado en `https://kortea.adgg.uk/api/telegram/webhook`: validación `X-Telegram-Bot-Api-Secret-Token`, vinculación en 1 clic desde `/panel` (`POST /api/panel/telegram/link-token` → `https://t.me/kortea_bot?start=<token>`), alertas instantáneas al recibir citas `PENDING` con botones inline (`✅ Aceptar`, `🕒 Mover +30 min`, `❌ Rechazar`), edición de mensaje tras respuesta y comandos `/hoy`, `/caja`, `/venta <monto> <concepto>`, `/gasto <monto> <concepto>`, `/cerrar`, `/abrir` y `/ayuda`.

### FASE 4 — COMPLETADA Y EN VIVO: Planes ($0 / $50 / $150), Mi Tienda + Productos en Caja, `/silla`, Banners y `/admin`
- Implementado, migrado (`0004_phase4.sql`) y verificado en `https://kortea.adgg.uk`:
  - **Límites por plan y Graceful Downgrade (+3 días gracia):** `src/server/plans.ts` (`FREE` 1 silla / 0 productos / caja hoy / con anuncios; `BASIC` 2 sillas / 5 productos / caja 7 días / sin anuncios; `PRO` sillas y productos ilimitados / inventario automático / combos / caja mensual+anual+comisiones+CSV / detector No-Show y bloqueo de teléfonos / sin anuncios).
  - **Mi Tienda + Venta Rápida en Caja:** Alta de productos con compresión cliente a `.webp` (<80 KB) en `MEDIA_KV`/Edge, apartado de productos y combos al agendar en `/:slug`, acceso en 1 clic a productos registrados dentro de **Caja -> `+ Venta Rápida`** y dentro del cobro de citas con descuento atómico de stock (`batch`).
  - **Multi-Barbero (`/silla`):** Acceso móvil por PIN para barberos secundarios con agenda aislada y cálculo de comisiones.
  - **Banners GDL & Super Admin (`/admin`):** 6 KPIs semanales del fundador, activación manual SPEI en 1 clic (`subscriptions_log`), ejecución de `Graceful Downgrade` sin pérdida de datos y CRUD de `ad_banners` (`PUBLIC_FREE_SHOP` / `OWNER_FREE_DASHBOARD`) con conteo de impresiones, clics y CTR.

### FASE 5 — COMPLETADA Y EN VIVO: Pulido Visual (Dual Adaptativa), Geolocalización "Cerca de mí", PWA + Web Push VAPID y Legales
- Implementado, migrado (`0005_phase5.sql`) y verificado en `https://kortea.adgg.uk`:
  - **Paleta Dual Adaptativa por Giro:** Tipografía `Plus Jakarta Sans` + `Inter`. Barberías y shell global en **Carbón Obsidiana `#141210`**, **Carbón Elevado `#1F1C18`**, **Marfil `#FAF8F5`**, **Oro Latón `#D97706`** y **Esmeralda `#059669`**; Estéticas/Salones (`SALON`/`UNISEX`) en **Espresso `#261F1D`**, **Terracota Editorial `#C26D53`** y **Arena Rosada `#FBF0EC`** (`data-shop-theme`).
  - **UX Móvil & Caja:** *Bottom Sheets* deslizables en `/panel` Agenda (`Otra hora`, `Rechazar`, `Cobrar y completar`), barra de resumen fija en móvil en `/:slug` y **barra animada de Meta Diaria** (`daily_goal_mxn`) dentro de Caja.
  - **Geolocalización *"Cerca de mí"* ($0 APIs pagadas):** Botón GPS en `/panel` Perfil + extracción automática regex de `maps_url` (`src/shared/geo.ts`), ordenamiento Haversine en `/api/public/shops?lat=&lng=` y botón **"📍 Cerca de mí"** con badges de distancia en `/`.
  - **PWA Instalable + Web Push VAPID ($0):** `vite-plugin-pwa` (`manifest.webmanifest`, `sw.js` importando `/sw-push.js`, `navigateFallbackDenylist: [/^\/api\//, /^\/q\//]`, íconos `192`/`512`/`apple-touch-icon` y botón `beforeinstallprompt`). Motor Web Push ES256/AES-128-GCM en Web Crypto puro (`src/server/webpush.ts`, `push_subscriptions`), disparo a dueños en nuevas citas y a clientes al confirmar/contraproponer/rechazar desde `/panel`, `/silla` o Telegram, con limpieza automática `404/410`.
  - **Páginas Legales (`/terminos` y `/privacidad`):** Términos y Condiciones y Aviso de Privacidad Integral (LFPDPPP México) enlazados desde el footer y registrados antes de `/:slug`.

### AUDITORÍA QA (BLOQUES 1–3, QA-01 a QA-12) — COMPLETADA Y EN VIVO (2026-12-21)
- **Bloque 1 (QA-01 a QA-07):** expiración automática de citas `PENDING` vencidas (`expireStalePendingAppointments`), edición in-place de servicios/sillas (`PUT /api/panel/services/:id` y `/staff/:id`), sincronización exacta de slots entre `/` y `/:slug`, horario partido (`break_start`/`break_end`), `/terminos` con 3 planes + ícono `Mail`, PIN oculto con ojo/copiar y jerarquía `PLAN_RANK`.
- **Bloque 2 (QA-08 a QA-09):** días cerrados deshabilitados con auto-selección de primer día hábil en `/:slug`, migración `0006_gallery_urls.sql` (galería Básico/Pro + 4 fotos `.webp` en `public/demo/`), filtros extra en `/` (`Abierto en domingo`, `Con tienda`, `Con promociones`) y descarga `.ics` cliente (`src/client/ics.ts`).
- **Bloque 3 (QA-10 a QA-12):** copy neutro de carga en `/:slug`, selector de fecha `es-MX` en `/panel → Agenda`, botón *"Cerca de mí"* sin emoji duplicado, placeholder acortado, carrusel sin scrollbar con flechas en escritorio, `line-clamp-2` en productos, *Horario habitual* espaciado e `items-start` en grids de *Caja* y *Perfil y QR*.

---
*Fin del documento de contexto `agente.md` — Kortea Guadalajara*
