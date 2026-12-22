-- Códigos OTP de 6 dígitos para verificación de correo y recuperación de contraseña de dueños
CREATE TABLE IF NOT EXISTS owner_verification_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_owner_verification_codes_email_purpose_created
  ON owner_verification_codes (email, purpose, created_at);
