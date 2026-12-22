-- Sillas con modo "Socio / Cobro independiente"
ALTER TABLE shop_staff ADD COLUMN can_collect INTEGER NOT NULL DEFAULT 0;
