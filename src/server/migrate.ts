import crypto from 'node:crypto';
import { query } from './db.js';
import { hashPassword } from './auth.js';
import { getGdlNow, addDaysToDateStr } from './slots.js';

export async function runMigrationsAndSeed(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL DEFAULT 'OWNER',
      full_name TEXT NOT NULL,
      phone TEXT UNIQUE,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id),
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'BARBERSHOP',
      plan_tier TEXT NOT NULL DEFAULT 'FREE',
      is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      municipality TEXT NOT NULL,
      neighborhood TEXT NOT NULL,
      address_line TEXT NOT NULL,
      maps_url TEXT,
      phone_whatsapp TEXT NOT NULL,
      description TEXT,
      slot_interval_min INT NOT NULL DEFAULT 30,
      closed_today_override TEXT,
      telegram_chat_id TEXT,
      telegram_link_token TEXT,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS shop_staff (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      is_owner_chair BOOLEAN NOT NULL DEFAULT TRUE,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS shop_schedules (
      id SERIAL PRIMARY KEY,
      shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      day_of_week INT NOT NULL,
      open_time TEXT NOT NULL,
      close_time TEXT NOT NULL,
      break_start TEXT,
      break_end TEXT,
      is_closed BOOLEAN NOT NULL DEFAULT FALSE,
      UNIQUE (shop_id, day_of_week)
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      duration_min INT NOT NULL DEFAULT 30,
      price_mxn NUMERIC(10,2) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS qr_codes (
      code TEXT PRIMARY KEY,
      shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
      scans_count INT NOT NULL DEFAULT 0,
      assigned_at TIMESTAMPTZ
    );
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      staff_id TEXT NOT NULL REFERENCES shop_staff(id),
      service_id TEXT NOT NULL REFERENCES services(id),
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL,
      client_notes TEXT,
      appointment_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      quoted_total_mxn NUMERIC(10,2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      rejection_reason TEXT,
      proposed_date TEXT,
      proposed_start_time TEXT,
      proposed_end_time TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      responded_at TIMESTAMPTZ
    );
  `);

  await query(`CREATE INDEX IF NOT EXISTS idx_shops_search ON shops(is_published, municipality, neighborhood, category);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_appointments_agenda ON appointments(shop_id, appointment_date, status);`);

  // Idempotent schema migrations for existing PostgreSQL deployments
  await query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS client_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;`);
  await query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS client_ack_status TEXT NOT NULL DEFAULT 'PENDING';`);
  await query(`ALTER TABLE shops ADD COLUMN IF NOT EXISTS loyalty_target_visits INT NOT NULL DEFAULT 9;`);
  await query(`ALTER TABLE shops ADD COLUMN IF NOT EXISTS loyalty_enabled BOOLEAN NOT NULL DEFAULT FALSE;`);
  await query(`ALTER TABLE shops ADD COLUMN IF NOT EXISTS loyalty_reward_text TEXT NOT NULL DEFAULT '10° corte gratis';`);
  await query(`CREATE INDEX IF NOT EXISTS idx_appointments_client_user ON appointments(client_user_id, appointment_date DESC);`);

  await query(`
    CREATE TABLE IF NOT EXISTS cash_movements (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
      staff_id TEXT REFERENCES shop_staff(id) ON DELETE SET NULL,
      appointment_id TEXT UNIQUE REFERENCES appointments(id) ON DELETE SET NULL,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('IN', 'OUT')),
      source_category TEXT NOT NULL,
      concept TEXT NOT NULL,
      amount_mxn NUMERIC(10,2) NOT NULL CHECK (amount_mxn > 0),
      payment_method TEXT NOT NULL DEFAULT 'CASH',
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      local_date TEXT NOT NULL
    );
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_cash_shop_date ON cash_movements(shop_id, local_date);`);

  // Idempotent seed for Demo Client (Diego Ramírez)
  let demoClientId: string;
  const existingClient = await query<{ id: string }>(
    `SELECT id FROM users WHERE email = 'cliente@kortea.mx' OR phone = '3318429910' LIMIT 1`
  );
  if (existingClient.rows[0]) {
    demoClientId = existingClient.rows[0].id;
  } else {
    demoClientId = crypto.randomUUID();
    await query(
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES ($1, 'CLIENT', 'Diego Ramírez', '3318429910', 'cliente@kortea.mx', $2)`,
      [demoClientId, hashPassword('kortea123')]
    );
  }
  await query(
    `UPDATE appointments SET client_user_id = $1 WHERE client_phone = '3318429910' AND client_user_id IS NULL`,
    [demoClientId]
  );

  // Pre-seed QR codes 001..020
  for (let i = 1; i <= 20; i++) {
    const code = String(i).padStart(3, '0');
    await query(
      `INSERT INTO qr_codes (code) VALUES ($1) ON CONFLICT (code) DO NOTHING`,
      [code]
    );
  }

  // Ensure demo shop barberia-imperial keeps active services if all were archived during tests
  await query(`
    UPDATE services
    SET is_active = TRUE
    WHERE shop_id IN (SELECT id FROM shops WHERE slug = 'barberia-imperial')
      AND NOT EXISTS (
        SELECT 1 FROM services s2
        WHERE s2.shop_id = services.shop_id AND s2.is_active = TRUE
      );
  `);

  const existingShops = await query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM shops`);
  if (Number(existingShops.rows[0]?.count || '0') > 0) {
    return;
  }

  const nowGdl = getGdlNow();
  const tomorrowGdl = addDaysToDateStr(nowGdl.date, 1);

  // Demo 1: Barbería Imperial Chapultepec
  const owner1Id = crypto.randomUUID();
  const shop1Id = crypto.randomUUID();
  const staff1Id = crypto.randomUUID();
  const svc1Id = crypto.randomUUID();
  const svc2Id = crypto.randomUUID();
  const svc3Id = crypto.randomUUID();

  await query(
    `INSERT INTO users (id, role, full_name, phone, email, password_hash)
     VALUES ($1, 'OWNER', $2, $3, $4, $5)`,
    [owner1Id, 'Carlos Mendoza', '3314001122', 'demo@kortea.mx', hashPassword('kortea123')]
  );

  await query(
    `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, phone_whatsapp, description, slot_interval_min)
     VALUES ($1, $2, $3, $4, 'BARBERSHOP', 'FREE', TRUE, $5, $6, $7, $8, $9, $10, 30)`,
    [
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
  );

  await query(
    `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES ($1, $2, $3, TRUE)`,
    [staff1Id, shop1Id, 'Carlos (Dueño)']
  );

  for (let dow = 0; dow <= 6; dow++) {
    const isClosed = dow === 0;
    await query(
      `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
       VALUES ($1, $2, '10:00', '20:00', '14:30', '15:30', $3)`,
      [shop1Id, dow, isClosed]
    );
  }

  await query(
    `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
     ($1, $4, 'Corte Clásico / Fade', 'Desvanecido con máquina, tijera y terminado a navaja.', 30, 150, 1),
     ($2, $4, 'Corte + Barba Toalla Caliente', 'Corte completo más perfilado de barba con vapor y aceite.', 45, 220, 2),
     ($3, $4, 'Delineado de Barba', 'Perfilado de contorno a navaja y bálsamo hidratante.', 30, 110, 3)`,
    [svc1Id, svc2Id, svc3Id, shop1Id]
  );

  await query(
    `UPDATE qr_codes SET shop_id = $1, assigned_at = NOW() WHERE code = '001'`,
    [shop1Id]
  );

  // Citas iniciales de demostración
  await query(
    `INSERT INTO appointments (id, shop_id, staff_id, service_id, client_user_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status)
     VALUES ($1, $2, $3, $4, $5, 'Diego Ramírez', '3318429910', 'Fade medio con navaja', $6, '17:00', '17:45', 220, 'PENDING')`,
    [crypto.randomUUID(), shop1Id, staff1Id, svc2Id, demoClientId, tomorrowGdl]
  );

  await query(
    `INSERT INTO appointments (id, shop_id, staff_id, service_id, client_name, client_phone, client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, responded_at)
     VALUES ($1, $2, $3, $4, 'Marco Antonio', '3320914412', 'Corte escolar limpio', $5, '12:00', '12:30', 150, 'CONFIRMED', NOW())`,
    [crypto.randomUUID(), shop1Id, staff1Id, svc1Id, tomorrowGdl]
  );

  // Demo 2: Studio & Estética Providencia
  const owner2Id = crypto.randomUUID();
  const shop2Id = crypto.randomUUID();
  const staff2Id = crypto.randomUUID();
  const svc4Id = crypto.randomUUID();
  const svc5Id = crypto.randomUUID();

  await query(
    `INSERT INTO users (id, role, full_name, phone, email, password_hash)
     VALUES ($1, 'OWNER', $2, $3, $4, $5)`,
    [owner2Id, 'Valeria Navarro', '3319882233', 'estetica@kortea.mx', hashPassword('kortea123')]
  );

  await query(
    `INSERT INTO shops (id, owner_id, slug, name, category, plan_tier, is_verified, municipality, neighborhood, address_line, maps_url, phone_whatsapp, description, slot_interval_min)
     VALUES ($1, $2, $3, $4, 'SALON', 'FREE', FALSE, $5, $6, $7, $8, $9, $10, 30)`,
    [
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
  );

  await query(
    `INSERT INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES ($1, $2, $3, TRUE)`,
    [staff2Id, shop2Id, 'Valeria (Estilista)']
  );

  for (let dow = 0; dow <= 6; dow++) {
    const isClosed = dow === 0;
    await query(
      `INSERT INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed)
       VALUES ($1, $2, '09:30', '19:30', '14:00', '15:00', $3)`,
      [shop2Id, dow, isClosed]
    );
  }

  await query(
    `INSERT INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
     ($1, $3, 'Corte Estilizado & Secado', 'Asesoría de imagen, lavado y corte a tijera.', 45, 240, 1),
     ($2, $3, 'Despunte & Peinado Express', 'Limpieza de puntas y estilizado rápido.', 30, 160, 2)`,
    [svc4Id, svc5Id, shop2Id]
  );

  await query(
    `UPDATE qr_codes SET shop_id = $1, assigned_at = NOW() WHERE code = '002'`,
    [shop2Id]
  );
}
