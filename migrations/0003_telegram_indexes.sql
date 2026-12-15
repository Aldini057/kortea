-- Indexes for instant Telegram webhook lookup by chat_id and one-click link token

CREATE INDEX IF NOT EXISTS idx_shops_telegram_chat ON shops(telegram_chat_id);
CREATE INDEX IF NOT EXISTS idx_shops_telegram_token ON shops(telegram_link_token);
