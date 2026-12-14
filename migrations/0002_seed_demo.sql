-- Kortea D1 idempotent seed for 3 demo accounts, 2 demo shops, schedules, services, QR 001-002, and demo appointments
-- Shared password for all 3 demo accounts: "kortea123" (PBKDF2-SHA256 100,000 iterations)

INSERT OR IGNORE INTO users (id, role, full_name, phone, email, password_hash) VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'OWNER',
    'Carlos Mendoza',
    '3314001122',
    'demo@kortea.mx',
    'pbkdf2_sha256$100000$d42f67e937db04c8670350364f29fa17$9a7339d3879311794af980572c9ced50ecf1c0fdebfd07021ec95b2417183305'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'OWNER',
    'Valeria Navarro',
    '3319882233',
    'estetica@kortea.mx',
    'pbkdf2_sha256$100000$d42f67e937db04c8670350364f29fa17$9a7339d3879311794af980572c9ced50ecf1c0fdebfd07021ec95b2417183305'
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'CLIENT',
    'Diego Ramírez',
    '3318429910',
    'cliente@kortea.mx',
    'pbkdf2_sha256$100000$d42f67e937db04c8670350364f29fa17$9a7339d3879311794af980572c9ced50ecf1c0fdebfd07021ec95b2417183305'
  );

INSERT OR IGNORE INTO shops (
  id, owner_id, slug, name, category, plan_tier, is_verified,
  municipality, neighborhood, address_line, maps_url, phone_whatsapp,
  description, slot_interval_min
) VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'barberia-imperial',
    'Barbería Imperial Chapultepec',
    'BARBERSHOP',
    'FREE',
    1,
    'Guadalajara',
    'Chapultepec / Americana',
    'Av. Hidalgo 1420, Col. Americana, Guadalajara, Jal.',
    'https://www.google.com/maps/search/?api=1&query=Av+Hidalgo+1420+Guadalajara',
    '3314001122',
    'Cortes clásicos, fade con navaja y ritual de barba con toalla caliente. Aceptamos citas bajo confirmación rápida.',
    30
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    'studio-providencia',
    'Studio & Estética Providencia',
    'SALON',
    'FREE',
    0,
    'Guadalajara',
    'Providencia',
    'C. Pablo Neruda 2840, Providencia, Guadalajara, Jal.',
    'https://www.google.com/maps/search/?api=1&query=Pablo+Neruda+2840+Guadalajara',
    '3319882233',
    'Estilismo unisex, despunte, diseño de ceja y tratamientos capilares con atención personalizada.',
    30
  );

INSERT OR IGNORE INTO shop_staff (id, shop_id, display_name, is_owner_chair) VALUES
  ('33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', 'Carlos (Dueño)', 1),
  ('33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 'Valeria (Estilista)', 1);

INSERT OR IGNORE INTO shop_schedules (shop_id, day_of_week, open_time, close_time, break_start, break_end, is_closed) VALUES
  ('22222222-2222-4222-8222-222222222201', 0, '10:00', '20:00', '14:30', '15:30', 1),
  ('22222222-2222-4222-8222-222222222201', 1, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222201', 2, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222201', 3, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222201', 4, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222201', 5, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222201', 6, '10:00', '20:00', '14:30', '15:30', 0),
  ('22222222-2222-4222-8222-222222222202', 0, '09:30', '19:30', '14:00', '15:00', 1),
  ('22222222-2222-4222-8222-222222222202', 1, '09:30', '19:30', '14:00', '15:00', 0),
  ('22222222-2222-4222-8222-222222222202', 2, '09:30', '19:30', '14:00', '15:00', 0),
  ('22222222-2222-4222-8222-222222222202', 3, '09:30', '19:30', '14:00', '15:00', 0),
  ('22222222-2222-4222-8222-222222222202', 4, '09:30', '19:30', '14:00', '15:00', 0),
  ('22222222-2222-4222-8222-222222222202', 5, '09:30', '19:30', '14:00', '15:00', 0),
  ('22222222-2222-4222-8222-222222222202', 6, '09:30', '19:30', '14:00', '15:00', 0);

INSERT OR IGNORE INTO services (id, shop_id, name, description, duration_min, price_mxn, sort_order) VALUES
  ('44444444-4444-4444-8444-444444444401', '22222222-2222-4222-8222-222222222201', 'Corte Clásico / Fade', 'Desvanecido con máquina, tijera y terminado a navaja.', 30, 150, 1),
  ('44444444-4444-4444-8444-444444444402', '22222222-2222-4222-8222-222222222201', 'Corte + Barba Toalla Caliente', 'Corte completo más perfilado de barba con vapor y aceite.', 45, 220, 2),
  ('44444444-4444-4444-8444-444444444403', '22222222-2222-4222-8222-222222222201', 'Delineado de Barba', 'Perfilado de contorno a navaja y bálsamo hidratante.', 30, 110, 3),
  ('44444444-4444-4444-8444-444444444404', '22222222-2222-4222-8222-222222222202', 'Corte Estilizado & Secado', 'Asesoría de imagen, lavado y corte a tijera.', 45, 240, 1),
  ('44444444-4444-4444-8444-444444444405', '22222222-2222-4222-8222-222222222202', 'Despunte & Peinado Express', 'Limpieza de puntas y estilizado rápido.', 30, 160, 2);

UPDATE qr_codes
SET shop_id = '22222222-2222-4222-8222-222222222201',
    assigned_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE code = '001' AND shop_id IS NULL;

UPDATE qr_codes
SET shop_id = '22222222-2222-4222-8222-222222222202',
    assigned_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE code = '002' AND shop_id IS NULL;

INSERT OR IGNORE INTO appointments (
  id, shop_id, staff_id, service_id, client_user_id, client_name, client_phone,
  client_notes, appointment_date, start_time, end_time, quoted_total_mxn, status, responded_at
) VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    '22222222-2222-4222-8222-222222222201',
    '33333333-3333-4333-8333-333333333301',
    '44444444-4444-4444-8444-444444444402',
    '11111111-1111-4111-8111-111111111103',
    'Diego Ramírez',
    '3318429910',
    'Fade medio con navaja',
    date('now', '-6 hours', '+1 day'),
    '17:00',
    '17:45',
    220,
    'PENDING',
    NULL
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    '22222222-2222-4222-8222-222222222201',
    '33333333-3333-4333-8333-333333333301',
    '44444444-4444-4444-8444-444444444401',
    NULL,
    'Marco Antonio',
    '3320914412',
    'Corte escolar limpio',
    date('now', '-6 hours', '+1 day'),
    '12:00',
    '12:30',
    150,
    'CONFIRMED',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  );
