-- Opt-in private MP3 libraries. Decimal MB/GB match the displayed storage plans.
CREATE TABLE IF NOT EXISTS music_accounts (
 user_id TEXT PRIMARY KEY, stripe_customer TEXT UNIQUE, stripe_subscription TEXT UNIQUE,
 checkout_session TEXT, paid_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS music_tracks (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL,
 object_key TEXT NOT NULL UNIQUE, bytes INTEGER NOT NULL CHECK(bytes>0),
 status TEXT NOT NULL CHECK(status IN ('pending','ready','deleting')),
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS music_tracks_user ON music_tracks(user_id,created_at);
CREATE TABLE IF NOT EXISTS music_billing_events (
 id TEXT PRIMARY KEY, event_type TEXT NOT NULL, processed_at INTEGER NOT NULL
);
