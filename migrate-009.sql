-- Snapshot existing users once, immediately before enabling paid app access.
CREATE TABLE IF NOT EXISTS app_billing_launch (id INTEGER PRIMARY KEY CHECK(id=1), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS app_free_accounts (user_id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
INSERT INTO app_free_accounts(user_id) SELECT id FROM users WHERE NOT EXISTS (SELECT 1 FROM app_billing_launch WHERE id=1) ON CONFLICT(user_id) DO NOTHING;
INSERT INTO app_billing_launch(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
