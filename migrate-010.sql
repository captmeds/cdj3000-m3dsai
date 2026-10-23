-- Once-only account trial and immutable per-login free-session deadlines.
-- No change to payment ledgers, existing accounts, music or session credentials.
CREATE TABLE IF NOT EXISTS app_trials (user_id TEXT PRIMARY KEY, ends_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_free_sessions (session_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, ends_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS app_free_sessions_user ON app_free_sessions(user_id);
