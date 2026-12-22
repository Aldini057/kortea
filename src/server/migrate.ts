import { batch, nowIso, query } from './db.js';
import { hashPassword } from './auth.js';
import { addDaysToDateStr, getGdlNow } from './slots.js';

const initializedDbs = new WeakSet<D1Database>();

async function isSchemaReadyFastPath(db: D1Database): Promise<boolean> {
  try {
    const res = await query<{
      shops_count: number;
      admin_count: number;
      client_count: number;
    }>(
      db,
      `SELECT
         (SELECT COUNT(*) FROM shops) AS shops_count,
         (SELECT COUNT(*) FROM users WHERE email = 'admin@kortea.mx') AS admin_count,
         (SELECT COUNT(*) FROM users WHERE email = 'cliente@kortea.mx') AS client_count,
         (SELECT can_collect FROM shop_staff LIMIT 1) AS can_collect_probe,
         (SELECT logo_url FROM shops LIMIT 1) AS logo_probe,
         (SELECT gallery_urls FROM shops LIMIT 1) AS gallery_probe,
         (SELECT description FROM products LIMIT 1) AS desc_probe,
         (SELECT promotion_id FROM appointments LIMIT 1) AS promo_probe`
    );
    const row = res.rows[0];
    return (
      Number(row?.shops_count ?? 0) > 0 &&
      Number(row?.admin_count ?? 0) > 0 &&
      Number(row?.client_count ?? 0) > 0
    );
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

  // Ensure demo shop barberia-imperial keeps active services if all were archived during tests
  await query(
    db,
    `UPDATE services
     SET is_active = 1
     WHERE shop_id IN (SELECT id FROM shops WHERE slug = 'barberia-imperial')
       AND NOT EXISTS (
         SELECT 1 FROM services s2
         WHERE s2.shop_id = services.shop_id AND s2.is_active = 1
       )`
  );

  // Idempotent seed for Demo Client (Diego Ramírez) & Super Admin (admin@kortea.mx)
  let demoClientId: string;
  const existingClient = await query<{ id: string }>(
    db,
    `SELECT id FROM users WHERE email = 'cliente@kortea.mx' OR phone = '3318429910' LIMIT 1`
  );
  if (existingClient.rows[0]) {
    demoClientId = existingClient.rows[0].id;
  } else {
    demoClientId = crypto.randomUUID();
    await query(
      db,
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES (?, 'CLIENT', 'Diego Ramírez', '3318429910', 'cliente@kortea.mx', ?)`,
      [demoClientId, await hashPassword('kortea123')]
    );
  }
  await query(
    db,
    `UPDATE appointments SET client_user_id = ? WHERE client_phone = '3318429910' AND client_user_id IS NULL`,
    [demoClientId]
  );

  const existingAdmin = await query<{ id: string }>(
    db,
    `SELECT id FROM users WHERE email = 'admin@kortea.mx' LIMIT 1`
  );
  if (!existingAdmin.rows[0]) {
    await query(
      db,
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES ('11111111-1111-4111-8111-111111111199', 'SUPER_ADMIN', 'Admin Kortea GDL', '3310000000', 'admin@kortea.mx', ?)`,
      [await hashPassword('kortea123')]
    );
  }

  // Idempotent seed for sponsored banners on FREE tier
  await batch(db, [
    {
      sql: `INSERT OR IGNORE INTO ad_banners (
              id, placement, sponsor_name, headline, subtext, cta_label, image_url, target_url, municipality_filter, is_active
            ) VALUES (?, 'OWNER_FREE_DASHBOARD', ?, ?, ?, 'Cotizar por WhatsApp', NULL, ?, NULL, 1)`,
      params: [
        '99999999-9999-4999-8999-999999999901',
        'Distribuidora Tapatía Barber Supply',
        'Surte navajas, ceras y capas con envío mismo día en ZMG',
        '10% de descuento por mayoreo en tu primer pedido desde Guadalajara Centro.',
        'https://wa.me/5213314001122?text=Hola%20vi%20el%20anuncio%20en%20Kortea%20GDL%20para%20insumos'
      ]
    },
    {
      sql: `INSERT OR IGNORE INTO ad_banners (
              id, placement, sponsor_name, headline, subtext, cta_label, image_url, target_url, municipality_filter, is_active
            ) VALUES (?, 'PUBLIC_FREE_SHOP', ?, ?, ?, 'Ver catálogo', NULL, ?, NULL, 1)`,
      params: [
        '99999999-9999-4999-8999-999999999902',
        'Academia Jalisco Barber & Styling',
        'Cuidado capilar profesional y kits de regalo en Providencia',
        'Pregunta por kits de styling y tratamientos recomendados en Guadalajara.',
        'https://wa.me/5213319882233?text=Hola%20vi%20el%20banner%20en%20Kortea%20GDL'
      ]
    }
  ]);

  // Ensure demo products have lightweight static .webp photos
  await batch(db, [
    {
      sql: `UPDATE products SET image_url = '/demo/cera-mate.webp' WHERE id = '66666666-6666-4666-8666-666666666601' AND (image_url IS NULL OR image_url = '')`
    },
    {
      sql: `UPDATE products SET image_url = '/demo/gel-ultra-hold.webp' WHERE id = '66666666-6666-4666-8666-666666666602' AND (image_url IS NULL OR image_url = '')`
    },
    {
      sql: `UPDATE products SET image_url = '/demo/aceite-barba.webp' WHERE id = '66666666-6666-4666-8666-666666666603' AND (image_url IS NULL OR image_url = '')`
    },
    {
      sql: `UPDATE products SET image_url = '/demo/polvo-texturizador.webp' WHERE id = '66666666-6666-4666-8666-666666666604' AND (image_url IS NULL OR image_url = '')`
    }
  ]);

  // Ensure demo products have attractive short descriptions if empty
  await batch(db, [
    {
      sql: `UPDATE products SET description = 'Fijación firme con acabado 100% mate sin sensación grasosa. Ideal para fade, crop y estilos con textura que duran todo el día.' WHERE id = '66666666-6666-4666-8666-666666666601' AND (description IS NULL OR description = '')`
    },
    {
      sql: `UPDATE products SET description = 'Control extremo sin alcohol ni residuos blancos. Fórmula ligera de aroma cítrico fresco que se retira fácil con agua.' WHERE id = '66666666-6666-4666-8666-666666666602' AND (description IS NULL OR description = '')`
    },
    {
      sql: `UPDATE products SET description = 'Elixir con argán y jojoba orgánica que suaviza el vello, hidrata la piel y elimina la picazón con notas amaderadas.' WHERE id = '66666666-6666-4666-8666-666666666603' AND (description IS NULL OR description = '')`
    },
    {
      sql: `UPDATE products SET description = 'Volumen instantáneo y acabado seco en segundos sin apelmazar. Perfecto para dar cuerpo y movimiento natural al peinado.' WHERE id = '66666666-6666-4666-8666-666666666604' AND (description IS NULL OR description = '')`
    }
  ]);

  // Ensure demo shop barberia-imperial has demo gallery photos if empty
  await query(
    db,
    `UPDATE shops
     SET gallery_urls = '["/demo/galeria-1.webp","/demo/galeria-2.webp","/demo/galeria-3.webp"]'
     WHERE slug = 'barberia-imperial'
       AND (gallery_urls IS NULL OR gallery_urls = '' OR gallery_urls = '[]')`
  );

  // Ensure demo shops have static square .webp logos
  await batch(db, [
    {
      sql: `UPDATE shops SET logo_url = '/demo/logo-imperial.webp' WHERE slug = 'barberia-imperial' AND (logo_url IS NULL OR logo_url = '')`
    },
    {
      sql: `UPDATE shops SET logo_url = '/demo/logo-providencia.webp' WHERE slug = 'studio-providencia' AND (logo_url IS NULL OR logo_url = '')`
    }
  ]);

  const nowGdl = getGdlNow();
  const yesterdayGdl = addDaysToDateStr(nowGdl.date, -1);

  await query(
    db,
    `UPDATE appointments
     SET appointment_date = COALESCE(
       (SELECT cm.local_date FROM cash_movements cm WHERE cm.appointment_id = appointments.id AND cm.local_date < ? LIMIT 1),
       ?
     )
     WHERE shop_id IN (SELECT id FROM shops WHERE slug IN ('barberia-imperial', 'studio-providencia'))
       AND status = 'COMPLETED'
       AND (appointment_date > ? OR (appointment_date = ? AND start_time > ?))`,
    [nowGdl.date, yesterdayGdl, nowGdl.date, nowGdl.date, nowGdl.time]
  );

  const existingShops = await query<{ count: number }>(
    db,
    `SELECT COUNT(*) AS count FROM shops`
  );
  if (Number(existingShops.rows[0]?.count || 0) > 0) {
    return;
  }

  const tomorrowGdl = addDaysToDateStr(nowGdl.date, 1);
  const demoHash = await hashPassword('kortea123');
  const assignedAt = nowIso();

  // Demo 1: Barbería Imperial Chapultepec (Plan PRO demo)
  const owner1Id = '11111111-1111-4111-8111-111111111101';
  const shop1Id = '22222222-2222-4222-8222-222222222201';
  const staff1Id = '33333333-3333-4333-8333-333333333301';
  const staff3Id = '33333333-3333-4333-8333-333333333303';
  const svc1Id = '44444444-4444-4444-8444-444444444401';
  const svc2Id = '44444444-4444-4444-8444-444444444402';
  const svc3Id = '44444444-4444-4444-8444-444444444403';
  const prod1Id = '66666666-6666-4666-8666-666666666601';

  // Demo 2: Studio & Estética Providencia (Plan FREE demo)
  const owner2Id = '11111111-1111-4111-8111-111111111102';
  const shop2Id = '22222222-2222-4222-8222-222222222202';
  const staff2Id = '33333333-3333-4333-8333-333333333302';
  const svc4Id = '44444444-4444-4444-8444-444444444404';
  const svc5Id = '44444444-4444-4444-8444-444444444405';

  const seedStatements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `INSERT OR IGNORE INTO users (id, role, full_name, phone, email, password_hash)
            VALUES (?, 'OWNER', ?, ?, ?, ?)`,
      params: [owner1Id, 'Carlos Mendoza', '3314001122', 'demo@kortea.mx', demoHash]
    },
    {
      sql: `INSERT OR IGNORE INTO shops (id, owner_id, slug, name, category, plan_tier, plan_expires_at, is_verified, municipality, neighborhood, address_line, maps_url, latitude, longitude, daily_goal_mxn, phone_whatsapp, description, slot_interval_min, gallery_urls, logo_url)
            VALUES (?, ?, ?, ?, 'BARBERSHOP', 'PRO', '2027-12-31', 1, ?, ?, ?, ?, 20.6748, -103.3694, 1500, ?, ?, 30, ?, '/demo/logo-imperial.webp')`,
      params: [
        shop1Id,
        owner1Id,
        'barberia-imperial',
        'Barbería Imperial Chapultepec',
        'Guadalajara',
        'Chapultepec / Americana',
        'Av. Hidalgo 1420, Col. Americana, Guadalajara, Jal.',
        'https://www.google.com/maps/search/?api=1&query=Av+Hidalgo+1420+Guadalajara',
        '3314001122',
        'Cortes clásicos, fade con navaja y ritual de barba con toalla caliente. Aceptamos citas bajo confirmación rápida.',
        '["/demo/galeria-1.webp","/demo/galeria-2.webp","/demo/galeria-3.webp"]'
      ]
    },
    {
      sql: `INSERT OR IGNORE INTO shop_staff (id, shop_id, display_name, is_owner_chair, commission_pct) VALUES (?, ?, ?, 1, 100)`,
      params: [staff1Id, shop1Id, 'Carlos (Dueño)']
    },
    {
      sql: `INSERT OR IGNORE INTO shop_staff (id, shop_id, display_name, is_owner_chair, is_active, pin_code, commission_pct) VALUES (?, ?, ?, 0, 1, '1234', 50)`,
      params: [staff3Id, shop1Id, 'Miguel (Silla 2)']
    },
    {
      sql: `INSERT OR IGNORE INTO subscriptions_log (id, shop_id, plan_tier, months_paid, amount_mxn, payment_channel, external_ref, approved_at, expires_at)
            VALUES ('88888888-8888-4888-8888-888888888801', ?, 'PRO', 3, 400, 'SPEI_MANUAL', 'SPEI-DEMO-GDL-001', ?, '2027-12-31')`,
      params: [shop1Id, assignedAt]
    }
  ];

  for (let dow = 0; dow <= 6; dow++) {
    seedStatements.push({
      sql: `INSERT OR IGNORE INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
            VALUES (?, ?, '10:00', '20:00', '14:30', '15:30', ?)`,
      params: [shop1Id, dow, dow === 0 ? 1 : 0]
    });
  }

  seedStatements.push(
    {
      sql: `INSERT OR IGNORE INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
            (?, ?, 'Corte Clásico / Fade', 'Desvanecido con máquina, tijera y terminado a navaja.', 30, 150, 1),
            (?, ?, 'Corte + Barba Toalla Caliente', 'Corte completo más perfilado de barba con vapor y aceite.', 45, 220, 2),
            (?, ?, 'Delineado de Barba', 'Perfilado de contorno a navaja y bálsamo hidratante.', 30, 110, 3)`,
      params: [svc1Id, shop1Id, svc2Id, shop1Id, svc3Id, shop1Id]
    },
    {
      sql: `INSERT OR IGNORE INTO products (id, shop_id, name, category, description, image_url, price_mxn, cost_mxn, track_inventory, stock_qty, low_stock_alert, is_active) VALUES
            (?, ?, 'Cera Mate Fijación Fuerte 120g', 'STYLING', 'Fijación firme con acabado 100% mate sin sensación grasosa. Ideal para fade, crop y estilos con textura que duran todo el día.', '/demo/cera-mate.webp', 140, 65, 1, 8, 2, 1),
            ('66666666-6666-4666-8666-666666666602', ?, 'Gel Ultra Hold Barber 250ml', 'STYLING', 'Control extremo sin alcohol ni residuos blancos. Fórmula ligera de aroma cítrico fresco que se retira fácil con agua.', '/demo/gel-ultra-hold.webp', 110, 45, 1, 10, 3, 1),
            ('66666666-6666-4666-8666-666666666603', ?, 'Aceite Hidratante de Barba 30ml', 'BEARD', 'Elixir con argán y jojoba orgánica que suaviza el vello, hidrata la piel y elimina la picazón con notas amaderadas.', '/demo/aceite-barba.webp', 180, 80, 1, 5, 2, 1),
            ('66666666-6666-4666-8666-666666666604', ?, 'Polvo Texturizador Volumen', 'HAIR', 'Volumen instantáneo y acabado seco en segundos sin apelmazar. Perfecto para dar cuerpo y movimiento natural al peinado.', '/demo/polvo-texturizador.webp', 190, 85, 1, 2, 2, 1)`,
      params: [prod1Id, shop1Id, shop1Id, shop1Id, shop1Id]
    },
    {
      sql: `INSERT OR IGNORE INTO promotions (id, shop_id, title, description, service_id, included_product_id, regular_price_mxn, promo_price_mxn, valid_until, is_active)
            VALUES ('77777777-7777-4777-8777-777777777701', ?, 'Combo Corte Clásico + Cera Mate', 'Llévate tu Corte Clásico / Fade más una Cera Mate 120g con $40 de ahorro.', ?, ?, 290, 250, '2027-12-31', 1)`,
      params: [shop1Id, svc1Id, prod1Id]
    },
    {
      sql: `UPDATE qr_codes SET shop_id = ?, assigned_at = ? WHERE code = '001'`,
      params: [shop1Id, assignedAt]
    },
    {
      sql: `INSERT OR IGNORE INTO appointments (id, shop_id, staff_id, service_id, client_user_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status)
            VALUES (?, ?, ?, ?, ?, 'Diego Ramírez', '3318429910', 'Fade medio con navaja', ?, '17:00', '17:45', 220, 'PENDING')`,
      params: ['55555555-5555-4555-8555-555555555501', shop1Id, staff1Id, svc2Id, demoClientId, tomorrowGdl]
    },
    {
      sql: `INSERT OR IGNORE INTO appointments (id, shop_id, staff_id, service_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, responded_at)
            VALUES (?, ?, ?, ?, 'Marco Antonio', '3320914412', 'Corte escolar limpio', ?, '12:00', '12:30', 150, 'CONFIRMED', ?)`,
      params: ['55555555-5555-4555-8555-555555555502', shop1Id, staff1Id, svc1Id, tomorrowGdl, assignedAt]
    },
    {
      sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
            VALUES (?, 'OWNER', ?, ?, ?, ?)`,
      params: [owner2Id, 'Valeria Navarro', '3319882233', 'estetica@kortea.mx', demoHash]
    },
    {
      sql: `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, latitude, longitude, daily_goal_mxn, phone_whatsapp, description, slot_interval_min, logo_url)
            VALUES (?, ?, ?, ?, 'SALON', 'FREE', 0, ?, ?, ?, ?, 20.7024, -103.3768, 1800, ?, ?, 30, '/demo/logo-providencia.webp')`,
      params: [
        shop2Id,
        owner2Id,
        'studio-providencia',
        'Studio & Estética Providencia',
        'Guadalajara',
        'Providencia',
        'C. Pablo Neruda 2840, Providencia, Guadalajara, Jal.',
        'https://www.google.com/maps/search/?api=1&query=Pablo+Neruda+2840+Guadalajara',
        '3319882233',
        'Estilismo unisex, despunte, diseño de ceja y tratamientos capilares con atención personalizada.'
      ]
    },
    {
      sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES (?, ?, ?, 1)`,
      params: [staff2Id, shop2Id, 'Valeria (Estilista)']
    }
  );

  for (let dow = 0; dow <= 6; dow++) {
    seedStatements.push({
      sql: `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
            VALUES (?, ?, '09:30', '19:30', '14:00', '15:00', ?)`,
      params: [shop2Id, dow, dow === 0 ? 1 : 0]
    });
  }

  seedStatements.push(
    {
      sql: `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
            (?, ?, 'Corte Estilizado & Secado', 'Asesoría de imagen, lavado y corte a tijera.', 45, 240, 1),
            (?, ?, 'Despunte & Peinado Express', 'Limpieza de puntas y estilizado rápido.', 30, 160, 2)`,
      params: [svc4Id, shop2Id, svc5Id, shop2Id]
    },
    {
      sql: `UPDATE qr_codes SET shop_id = ?, assigned_at = ? WHERE code = '002'`,
      params: [shop2Id, assignedAt]
    }
  );

  await batch(db, seedStatements);
}
