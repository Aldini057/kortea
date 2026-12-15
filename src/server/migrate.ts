import { batch, nowIso, query } from './db.js';
import { hashPassword } from './auth.js';
import { addDaysToDateStr, getGdlNow } from './slots.js';

const initializedDbs = new WeakMap<D1Database, Promise<void>>();

export async function ensureInitialized(db: D1Database): Promise<void> {
  let promise = initializedDbs.get(db);
  if (!promise) {
    promise = runMigrationsAndSeed(db).catch((err) => {
      initializedDbs.delete(db);
      throw err;
    });
    initializedDbs.set(db, promise);
  }
  return promise;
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
        is_verified INTEGER NOT NULL DEFAULT 0,
        municipality TEXT NOT NULL,
        neighborhood TEXT NOT NULL,
        address_line TEXT NOT NULL,
        maps_url TEXT,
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
      sql: `CREATE INDEX IF NOT EXISTS idx_shops_search ON shops(is_published, municipality, neighborhood, category)`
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
    }
  ];

  await batch(db, schemaStatements);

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

  // Idempotent seed for Demo Client (Diego Ramírez)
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

  const existingShops = await query<{ count: number }>(
    db,
    `SELECT COUNT(*) AS count FROM shops`
  );
  if (Number(existingShops.rows[0]?.count || 0) > 0) {
    return;
  }

  const nowGdl = getGdlNow();
  const tomorrowGdl = addDaysToDateStr(nowGdl.date, 1);
  const demoHash = await hashPassword('kortea123');
  const assignedAt = nowIso();

  // Demo 1: Barbería Imperial Chapultepec
  const owner1Id = crypto.randomUUID();
  const shop1Id = crypto.randomUUID();
  const staff1Id = crypto.randomUUID();
  const svc1Id = crypto.randomUUID();
  const svc2Id = crypto.randomUUID();
  const svc3Id = crypto.randomUUID();

  // Demo 2: Studio & Estética Providencia
  const owner2Id = crypto.randomUUID();
  const shop2Id = crypto.randomUUID();
  const staff2Id = crypto.randomUUID();
  const svc4Id = crypto.randomUUID();
  const svc5Id = crypto.randomUUID();

  const seedStatements: Array<{ sql: string; params?: unknown[] }> = [
    {
      sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
            VALUES (?, 'OWNER', ?, ?, ?, ?)`,
      params: [owner1Id, 'Carlos Mendoza', '3314001122', 'demo@kortea.mx', demoHash]
    },
    {
      sql: `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, phone_whatsapp, description, slot_interval_min)
            VALUES (?, ?, ?, ?, 'BARBERSHOP', 'FREE', 1, ?, ?, ?, ?, ?, ?, 30)`,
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
        'Cortes clásicos, fade con navaja y ritual de barba con toalla caliente. Aceptamos citas bajo confirmación rápida.'
      ]
    },
    {
      sql: `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES (?, ?, ?, 1)`,
      params: [staff1Id, shop1Id, 'Carlos (Dueño)']
    }
  ];

  for (let dow = 0; dow <= 6; dow++) {
    seedStatements.push({
      sql: `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
            VALUES (?, ?, '10:00', '20:00', '14:30', '15:30', ?)`,
      params: [shop1Id, dow, dow === 0 ? 1 : 0]
    });
  }

  seedStatements.push(
    {
      sql: `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
            (?, ?, 'Corte Clásico / Fade', 'Desvanecido con máquina, tijera y terminado a navaja.', 30, 150, 1),
            (?, ?, 'Corte + Barba Toalla Caliente', 'Corte completo más perfilado de barba con vapor y aceite.', 45, 220, 2),
            (?, ?, 'Delineado de Barba', 'Perfilado de contorno a navaja y bálsamo hidratante.', 30, 110, 3)`,
      params: [svc1Id, shop1Id, svc2Id, shop1Id, svc3Id, shop1Id]
    },
    {
      sql: `UPDATE qr_codes SET shop_id = ?, assigned_at = ? WHERE code = '001'`,
      params: [shop1Id, assignedAt]
    },
    {
      sql: `INSERT INTO appointments (id, shop_id, staff_id, service_id, client_user_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status)
            VALUES (?, ?, ?, ?, ?, 'Diego Ramírez', '3318429910', 'Fade medio con navaja', ?, '17:00', '17:45', 220, 'PENDING')`,
      params: [crypto.randomUUID(), shop1Id, staff1Id, svc2Id, demoClientId, tomorrowGdl]
    },
    {
      sql: `INSERT INTO appointments (id, shop_id, staff_id, service_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, responded_at)
            VALUES (?, ?, ?, ?, 'Marco Antonio', '3320914412', 'Corte escolar limpio', ?, '12:00', '12:30', 150, 'CONFIRMED', ?)`,
      params: [crypto.randomUUID(), shop1Id, staff1Id, svc1Id, tomorrowGdl, assignedAt]
    },
    {
      sql: `INSERT INTO users (id, role, full_name, phone, email, password_hash)
            VALUES (?, 'OWNER', ?, ?, ?, ?)`,
      params: [owner2Id, 'Valeria Navarro', '3319882233', 'estetica@kortea.mx', demoHash]
    },
    {
      sql: `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, phone_whatsapp, description, slot_interval_min)
            VALUES (?, ?, ?, ?, 'SALON', 'FREE', 0, ?, ?, ?, ?, ?, ?, 30)`,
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
