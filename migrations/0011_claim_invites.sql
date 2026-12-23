-- Perfiles de invitación / Reclamar negocio con QR permanente
ALTER TABLE shops ADD COLUMN is_claimed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shops ADD COLUMN claim_code TEXT;

CREATE INDEX IF NOT EXISTS idx_shops_claim_code ON shops(claim_code);
CREATE INDEX IF NOT EXISTS idx_shops_is_claimed ON shops(is_claimed);
