-- Kortea Phase 5 Schema: Geolocation ("Cerca de mí"), Daily Cash Goal bar, and Web Push VAPID subscriptions

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  shop_id TEXT REFERENCES shops(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'CLIENT',
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_push_subs_shop ON push_subscriptions(shop_id);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

ALTER TABLE shops ADD COLUMN latitude REAL;
ALTER TABLE shops ADD COLUMN longitude REAL;
ALTER TABLE shops ADD COLUMN daily_goal_mxn REAL NOT NULL DEFAULT 1500;

CREATE INDEX IF NOT EXISTS idx_shops_coords ON shops(is_published, latitude, longitude);

-- Seed Guadalajara coordinates and daily cash goals on demo shops
UPDATE shops
SET latitude = 20.6748,
    longitude = -103.3694,
    daily_goal_mxn = 1500
WHERE id = '22222222-2222-4222-8222-222222222201';

UPDATE shops
SET latitude = 20.7024,
    longitude = -103.3768,
    daily_goal_mxn = 1800
WHERE id = '22222222-2222-4222-8222-222222222202';
