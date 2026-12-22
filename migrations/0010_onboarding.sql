-- Estado de onboarding inicial para negocios nuevos
ALTER TABLE shops ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 1;
