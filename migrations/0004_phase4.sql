-- Kortea Phase 4 Schema: Plans ($0/$50/$150), Multi-Staff (/silla), Mi Tienda (products + promotions + appointment_products), Subscriptions Log, Blocked Phones, and Sponsored Banners

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'STYLING',
  description TEXT,
  image_url TEXT,
  price_mxn REAL NOT NULL CHECK (price_mxn >= 0),
  cost_mxn REAL,
  track_inventory INTEGER NOT NULL DEFAULT 0,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  low_stock_alert INTEGER NOT NULL DEFAULT 2,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id, is_active);

CREATE TABLE IF NOT EXISTS promotions (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  included_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  regular_price_mxn REAL NOT NULL,
  promo_price_mxn REAL NOT NULL,
  valid_days TEXT,
  valid_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_promotions_shop ON promotions(shop_id, is_active);

CREATE TABLE IF NOT EXISTS appointment_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_price_mxn REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_appointment_products_appt ON appointment_products(appointment_id);

CREATE TABLE IF NOT EXISTS subscriptions_log (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  plan_tier TEXT NOT NULL,
  months_paid INTEGER NOT NULL DEFAULT 1,
  amount_mxn REAL NOT NULL DEFAULT 0,
  payment_channel TEXT NOT NULL DEFAULT 'SPEI_MANUAL',
  external_ref TEXT,
  approved_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_shop ON subscriptions_log(shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS blocked_phones (
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (shop_id, phone)
);

CREATE TABLE IF NOT EXISTS ad_banners (
  id TEXT PRIMARY KEY,
  placement TEXT NOT NULL,
  sponsor_name TEXT NOT NULL,
  headline TEXT NOT NULL,
  subtext TEXT,
  cta_label TEXT NOT NULL DEFAULT 'Ver oferta',
  image_url TEXT,
  target_url TEXT NOT NULL,
  municipality_filter TEXT,
  impressions_count INTEGER NOT NULL DEFAULT 0,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  active_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ad_banners_placement ON ad_banners(placement, is_active);

ALTER TABLE shops ADD COLUMN plan_expires_at TEXT;
ALTER TABLE shop_staff ADD COLUMN pin_code TEXT;
ALTER TABLE shop_staff ADD COLUMN commission_pct REAL NOT NULL DEFAULT 50;
ALTER TABLE appointments ADD COLUMN promotion_id TEXT REFERENCES promotions(id) ON DELETE SET NULL;

-- Super Admin Demo Account (admin@kortea.mx / kortea123)
INSERT OR IGNORE INTO users (id, role, full_name, phone, email, password_hash) VALUES
  (
    '11111111-1111-4111-8111-111111111199',
    'SUPER_ADMIN',
    'Admin Kortea GDL',
    '3310000000',
    'admin@kortea.mx',
    'pbkdf2_sha256$100000$d42f67e937db04c8670350364f29fa17$9a7339d3879311794af980572c9ced50ecf1c0fdebfd07021ec95b2417183305'
  );

-- Upgrade Demo Barbería Imperial to Plan PRO ($150/mes) with 2 chairs & commission config
UPDATE shops
SET plan_tier = 'PRO',
    plan_expires_at = '2027-12-31',
    is_verified = 1
WHERE id = '22222222-2222-4222-8222-222222222201';

UPDATE shop_staff
SET commission_pct = 100
WHERE id = '33333333-3333-4333-8333-333333333301';

INSERT OR IGNORE INTO shop_staff (id, shop_id, display_name, is_owner_chair, is_active, pin_code, commission_pct) VALUES
  ('33333333-3333-4333-8333-333333333303', '22222222-2222-4222-8222-222222222201', 'Miguel (Silla 2)', 0, 1, '1234', 50);

INSERT OR IGNORE INTO subscriptions_log (
  id, shop_id, plan_tier, months_paid, amount_mxn, payment_channel, external_ref, approved_at, expires_at
) VALUES
  (
    '88888888-8888-4888-8888-888888888801',
    '22222222-2222-4222-8222-222222222201',
    'PRO',
    3,
    400,
    'SPEI_MANUAL',
    'SPEI-DEMO-GDL-001',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    '2027-12-31'
  );

-- Seed 4 demo products for Barbería Imperial (ceras, gel, aceite, polvo)
INSERT OR IGNORE INTO products (
  id, shop_id, name, category, description, image_url, price_mxn, cost_mxn, track_inventory, stock_qty, low_stock_alert, is_active
) VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    '22222222-2222-4222-8222-222222222201',
    'Cera Mate Fijación Fuerte 120g',
    'STYLING',
    'Acabado natural sin brillo y fijación todo el día para fade o crop.',
    NULL,
    140,
    65,
    1,
    8,
    2,
    1
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    '22222222-2222-4222-8222-222222222201',
    'Gel Ultra Hold Barber 250ml',
    'STYLING',
    'Sin residuos blancos ni alcohol, aroma fresco cítrico.',
    NULL,
    110,
    45,
    1,
    10,
    3,
    1
  ),
  (
    '66666666-6666-4666-8666-666666666603',
    '22222222-2222-4222-8222-222222222201',
    'Aceite Hidratante de Barba 30ml',
    'BEARD',
    'Argán y jojoba orgánica para suavizar la barba y evitar picazón.',
    NULL,
    180,
    80,
    1,
    5,
    2,
    1
  ),
  (
    '66666666-6666-4666-8666-666666666604',
    '22222222-2222-4222-8222-222222222201',
    'Polvo Texturizador Volumen',
    'HAIR',
    'Volumen inmediato y textura seca en 3 segundos.',
    NULL,
    190,
    85,
    1,
    2,
    2,
    1
  );

-- Seed 1 PRO Combo Promotion for Barbería Imperial
INSERT OR IGNORE INTO promotions (
  id, shop_id, title, description, service_id, included_product_id, regular_price_mxn, promo_price_mxn, valid_days, valid_until, is_active
) VALUES
  (
    '77777777-7777-4777-8777-777777777701',
    '22222222-2222-4222-8222-222222222201',
    'Combo Corte Clásico + Cera Mate',
    'Llévate tu Corte Clásico / Fade más una Cera Mate 120g con $40 de ahorro.',
    '44444444-4444-4444-8444-444444444401',
    '66666666-6666-4666-8666-666666666601',
    290,
    250,
    NULL,
    '2027-12-31',
    1
  );

-- Seed 2 Local Guadalajara Sponsored Banners (Shown ONLY on FREE accounts)
INSERT OR IGNORE INTO ad_banners (
  id, placement, sponsor_name, headline, subtext, cta_label, image_url, target_url, municipality_filter, is_active
) VALUES
  (
    '99999999-9999-4999-8999-999999999901',
    'OWNER_FREE_DASHBOARD',
    'Distribuidora Tapatía Barber Supply',
    'Surte navajas, ceras y capas con envío mismo día en ZMG',
    '10% de descuento por mayoreo en tu primer pedido desde Guadalajara Centro.',
    'Cotizar por WhatsApp',
    NULL,
    'https://wa.me/5213314001122?text=Hola%20vi%20el%20anuncio%20en%20Kortea%20GDL%20para%20insumos',
    NULL,
    1
  ),
  (
    '99999999-9999-4999-8999-999999999902',
    'PUBLIC_FREE_SHOP',
    'Academia Jalisco Barber & Styling',
    'Cuidado capilar profesional y kits de regalo en Providencia',
    'Pregunta por kits de styling y tratamientos recomendados en Guadalajara.',
    'Ver catálogo',
    NULL,
    'https://wa.me/5213319882233?text=Hola%20vi%20el%20banner%20en%20Kortea%20GDL',
    NULL,
    1
  );
