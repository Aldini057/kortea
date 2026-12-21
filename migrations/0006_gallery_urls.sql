-- QA-09: Galería de trabajos (Básico/Pro) y fotos .webp para productos demo

ALTER TABLE shops ADD COLUMN gallery_urls TEXT NOT NULL DEFAULT '[]';

UPDATE products
SET image_url = '/demo/cera-mate.webp'
WHERE id = '66666666-6666-4666-8666-666666666601'
  AND (image_url IS NULL OR image_url = '');

UPDATE products
SET image_url = '/demo/gel-ultra-hold.webp'
WHERE id = '66666666-6666-4666-8666-666666666602'
  AND (image_url IS NULL OR image_url = '');

UPDATE products
SET image_url = '/demo/aceite-barba.webp'
WHERE id = '66666666-6666-4666-8666-666666666603'
  AND (image_url IS NULL OR image_url = '');

UPDATE products
SET image_url = '/demo/polvo-texturizador.webp'
WHERE id = '66666666-6666-4666-8666-666666666604'
  AND (image_url IS NULL OR image_url = '');
