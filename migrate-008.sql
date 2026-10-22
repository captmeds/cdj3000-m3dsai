-- Run once at app-subscription launch, immediately before enabling APP_BILLING_ENABLED.
-- The launch marker makes reruns safe: later registrations are never grandfathered.
CREATE TABLE IF NOT EXISTS app_billing_launch (id INTEGER PRIMARY KEY CHECK(id=1), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS app_accounts (
 user_id TEXT PRIMARY KEY, grandfathered INTEGER NOT NULL DEFAULT 0 CHECK(grandfathered IN (0,1)),
 stripe_customer TEXT UNIQUE, stripe_subscription TEXT UNIQUE, checkout_session TEXT,
 paid_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS app_billing_events (id TEXT PRIMARY KEY, event_type TEXT NOT NULL, processed_at INTEGER NOT NULL);
INSERT INTO app_accounts(user_id,grandfathered)
 SELECT id,1 FROM users WHERE NOT EXISTS (SELECT 1 FROM app_billing_launch WHERE id=1)
 ON CONFLICT(user_id) DO UPDATE SET grandfathered=1;
INSERT INTO app_billing_launch(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
