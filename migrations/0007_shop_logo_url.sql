-- Logo de negocio por barbería/estética y logos demo .webp

ALTER TABLE shops ADD COLUMN logo_url TEXT;

UPDATE shops
SET logo_url = '/demo/logo-imperial.webp'
WHERE slug = 'barberia-imperial'
  AND (logo_url IS NULL OR logo_url = '');

UPDATE shops
SET logo_url = '/demo/logo-providencia.webp'
WHERE slug = 'studio-providencia'
  AND (logo_url IS NULL OR logo_url = '');
