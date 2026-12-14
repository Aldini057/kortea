-- Kortea D1 (SQLite) initial schema: Phase 1 + Phase 2

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'OWNER',
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS shops (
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
);

CREATE TABLE IF NOT EXISTS shop_staff (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  is_owner_chair INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS shop_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,
  open_time TEXT NOT NULL,
  close_time TEXT NOT NULL,
  break_start TEXT,
  break_end TEXT,
  is_closed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (shop_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  duration_min INTEGER NOT NULL DEFAULT 30,
  price_mxn REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS qr_codes (
  code TEXT PRIMARY KEY,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  scans_count INTEGER NOT NULL DEFAULT 0,
  assigned_at TEXT
);

CREATE TABLE IF NOT EXISTS appointments (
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
);

CREATE TABLE IF NOT EXISTS cash_movements (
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
);

CREATE INDEX IF NOT EXISTS idx_shops_search
  ON shops(is_published, municipality, neighborhood, category);

CREATE INDEX IF NOT EXISTS idx_appointments_agenda
  ON appointments(shop_id, appointment_date, status);

CREATE INDEX IF NOT EXISTS idx_appointments_client_user
  ON appointments(client_user_id, appointment_date DESC);

CREATE INDEX IF NOT EXISTS idx_cash_shop_date
  ON cash_movements(shop_id, local_date);

INSERT OR IGNORE INTO qr_codes (code) VALUES
  ('001'), ('002'), ('003'), ('004'), ('005'),
  ('006'), ('007'), ('008'), ('009'), ('010'),
  ('011'), ('012'), ('013'), ('014'), ('015'),
  ('016'), ('017'), ('018'), ('019'), ('020');
