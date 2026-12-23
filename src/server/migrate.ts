import { batch, query } from './db.js';

const initializedDbs = new WeakSet<D1Database>();

async function isSchemaReadyFastPath(db: D1Database): Promise<boolean> {
  try {
    await query(
      db,
      `SELECT
         (SELECT can_collect FROM shop_staff LIMIT 1) AS can_collect_probe,
         (SELECT logo_url FROM shops LIMIT 1) AS logo_probe,
         (SELECT gallery_urls FROM shops LIMIT 1) AS gallery_probe,
         (SELECT description FROM products LIMIT 1) AS desc_probe,
         (SELECT promotion_id FROM appointments LIMIT 1) AS promo_probe,
         (SELECT id FROM push_subscriptions LIMIT 1) AS push_probe,
         (SELECT id FROM owner_verification_codes LIMIT 1) AS owner_otp_probe,
         (SELECT onboarding_completed FROM shops LIMIT 1) AS onboarding_probe,
         (SELECT is_claimed FROM shops LIMIT 1) AS claimed_probe,
         (SELECT claim_code FROM shops LIMIT 1) AS claim_code_probe,
         (SELECT instagram_url FROM shops LIMIT 1) AS instagram_probe,
         (SELECT tiktok_url FROM shops LIMIT 1) AS tiktok_probe`
    );
    return true;
  } catch {
    return false;
  }
}

export async function ensureInitialized(db: D1Database): Promise<void> {
  if (initializedDbs.has(db)) return;
  if (await isSchemaReadyFastPath(db)) {
    initializedDbs.add(db);
    return;
  }
  await runMigrationsAndSeed(db);
  initializedDbs.add(db);
}

export async function runMigrationsAndSeed(db: D1Database): Promise<void> {
  const schemaStatements: Array<{ sql: string }> = [
    {
      sql: `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL DEFAULT 'OWNER',
        full_name TEXT NOT NULL,
        phone TEXT UNIQUE,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS shops (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'BARBERSHOP',
        plan_tier TEXT NOT NULL DEFAULT 'FREE',
        plan_expires_at TEXT,
        is_verified INTEGER NOT NULL DEFAULT 0,
        municipality TEXT NOT NULL,
        neighborhood TEXT NOT NULL,
        address_line TEXT NOT NULL,
        maps_url TEXT,
        latitude REAL,
        longitude REAL,
        daily_goal_mxn REAL NOT NULL DEFAULT 1500,
        phone_whatsapp TEXT NOT NULL,
        description TEXT,
        slot_interval_min INTEGER NOT NULL DEFAULT 30,
        closed_today_override TEXT,
        telegram_chat_id TEXT,
        telegram_link_token TEXT,
        is_published INTEGER NOT NULL DEFAULT 1,
        loyalty_target_visits INTEGER NOT NULL DEFAULT 9,
        loyalty_enabled INTEGER NOT NULL DEFAULT 0,
        loyalty_reward_text TEXT NOT NULL DEFAULT '10° corte gratis',
        gallery_urls TEXT NOT NULL DEFAULT '[]',
        logo_url TEXT,
        onboarding_completed INTEGER NOT NULL DEFAULT 1,
        is_claimed INTEGER NOT NULL DEFAULT 1,
        claim_code TEXT,
        instagram_url TEXT,
        tiktok_url TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS shop_staff (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        is_owner_chair INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        pin_code TEXT,
        commission_pct REAL NOT NULL DEFAULT 50,
        can_collect INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS shop_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        day_of_week INTEGER NOT NULL,
        open_time TEXT NOT NULL,
        close_time TEXT NOT NULL,
        break_start TEXT,
        break_end TEXT,
        is_closed INTEGER NOT NULL DEFAULT 0,
        UNIQUE (shop_id, day_of_week)
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS services (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        duration_min INTEGER NOT NULL DEFAULT 30,
        price_mxn REAL NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS products (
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
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS promotions (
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
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS qr_codes (
        code TEXT PRIMARY KEY,
        shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
        scans_count INTEGER NOT NULL DEFAULT 0,
        assigned_at TEXT
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS appointments (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        staff_id TEXT NOT NULL REFERENCES shop_staff(id),
        service_id TEXT NOT NULL REFERENCES services(id),
        promotion_id TEXT REFERENCES promotions(id) ON DELETE SET NULL,
        client_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        client_name TEXT NOT NULL,
        client_phone TEXT NOT NULL,
        client_notes TEXT,
        appointment_date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        quoted_total_mxn REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        client_ack_status TEXT NOT NULL DEFAULT 'PENDING',
        rejection_reason TEXT,
        proposed_date TEXT,
        proposed_start_time TEXT,
        proposed_end_time TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        responded_at TEXT
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS appointment_products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        product_name TEXT NOT NULL,
        qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
        unit_price_mxn REAL NOT NULL
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS cash_movements (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        staff_id TEXT REFERENCES shop_staff(id) ON DELETE SET NULL,
        appointment_id TEXT UNIQUE REFERENCES appointments(id) ON DELETE SET NULL,
        movement_type TEXT NOT NULL CHECK (movement_type IN ('IN', 'OUT')),
        source_category TEXT NOT NULL,
        concept TEXT NOT NULL,
        amount_mxn REAL NOT NULL CHECK (amount_mxn > 0),
        payment_method TEXT NOT NULL DEFAULT 'CASH',
        occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        local_date TEXT NOT NULL
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS subscriptions_log (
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
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS blocked_phones (
        shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        reason TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (shop_id, phone)
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS ad_banners (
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
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        shop_id TEXT REFERENCES shops(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'CLIENT',
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS owner_verification_codes (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        purpose TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        used_at TEXT,
        created_at TEXT NOT NULL
      )`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_shops_search ON shops(is_published, municipality, neighborhood, category)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_shops_coords ON shops(is_published, latitude, longitude)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_appointments_agenda ON appointments(shop_id, appointment_date, status)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_appointments_client_user ON appointments(client_user_id, appointment_date DESC)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cash_shop_date ON cash_movements(shop_id, local_date)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_shops_telegram_chat ON shops(telegram_chat_id)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_shops_telegram_token ON shops(telegram_link_token)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id, is_active)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_promotions_shop ON promotions(shop_id, is_active)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_appointment_products_appt ON appointment_products(appointment_id)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_subscriptions_shop ON subscriptions_log(shop_id, created_at DESC)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_ad_banners_placement ON ad_banners(placement, is_active)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_push_subs_shop ON push_subscriptions(shop_id)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id)`
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_owner_verification_codes_email_purpose_created ON owner_verification_codes(email, purpose, created_at)`
    }
  ];

  await batch(db, schemaStatements);

  // Ensure Phase 4 & Phase 5 columns exist on legacy tables without failing on SQLite
  const ensureColumn = async (table: string, column: string, ddl: string) => {
    const info = await query<{ name: string }>(db, `PRAGMA table_info(${table})`);
    if (!info.rows.some((r) => r.name === column)) {
      try {
        await query(db, `ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/duplicate column name/i.test(msg)) {
          throw err;
        }
      }
    }
  };
  await ensureColumn('shops', 'plan_expires_at', 'plan_expires_at TEXT');
  await ensureColumn('shops', 'latitude', 'latitude REAL');
  await ensureColumn('shops', 'longitude', 'longitude REAL');
  await ensureColumn(
    'shops',
    'daily_goal_mxn',
    'daily_goal_mxn REAL NOT NULL DEFAULT 1500'
  );
  await ensureColumn('shop_staff', 'pin_code', 'pin_code TEXT');
  await ensureColumn(
    'shop_staff',
    'commission_pct',
    'commission_pct REAL NOT NULL DEFAULT 50'
  );
  await ensureColumn(
    'shop_staff',
    'can_collect',
    'can_collect INTEGER NOT NULL DEFAULT 0'
  );
  await ensureColumn(
    'appointments',
    'promotion_id',
    'promotion_id TEXT REFERENCES promotions(id) ON DELETE SET NULL'
  );
  await ensureColumn(
    'shops',
    'gallery_urls',
    "gallery_urls TEXT NOT NULL DEFAULT '[]'"
  );
  await ensureColumn('shops', 'logo_url', 'logo_url TEXT');
  await ensureColumn(
    'shops',
    'onboarding_completed',
    'onboarding_completed INTEGER NOT NULL DEFAULT 1'
  );
  await ensureColumn('shops', 'is_claimed', 'is_claimed INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('shops', 'claim_code', 'claim_code TEXT');
  await ensureColumn('shops', 'instagram_url', 'instagram_url TEXT');
  await ensureColumn('shops', 'tiktok_url', 'tiktok_url TEXT');
  await ensureColumn('products', 'description', 'description TEXT');

  // Pre-seed QR codes 001..020
  const qrStatements: Array<{ sql: string; params: unknown[] }> = [];
  for (let i = 1; i <= 20; i++) {
    const code = String(i).padStart(3, '0');
    qrStatements.push({
      sql: `INSERT OR IGNORE INTO qr_codes (code) VALUES (?)`,
      params: [code]
    });
  }
  await batch(db, qrStatements);

  // Ensure Super Admin record exists (password is validated via env.ADMIN_PASSWORD)
  await query(
    db,
    `INSERT OR IGNORE INTO users (id, role, full_name, phone, email, password_hash)
     VALUES ('11111111-1111-4111-8111-111111111199', 'SUPER_ADMIN', 'Admin Kortea GDL', '3310000000', 'admin@kortea.mx', 'env_secret_managed')`
  );
}
