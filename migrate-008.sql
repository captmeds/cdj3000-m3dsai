-- PRODJ3000 app membership, separate from optional music storage.
CREATE TABLE IF NOT EXISTS app_subscriptions (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 stripe_customer TEXT UNIQUE, stripe_subscription TEXT UNIQUE, checkout_session TEXT,
 status TEXT NOT NULL DEFAULT 'none', paid_until INTEGER NOT NULL DEFAULT 0,
 renews_at INTEGER NOT NULL DEFAULT 0, cancel_at INTEGER NOT NULL DEFAULT 0,
 crm_synced_paid INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS app_subscription_events (
 id TEXT PRIMARY KEY, event_type TEXT NOT NULL, processed_at INTEGER NOT NULL
);
