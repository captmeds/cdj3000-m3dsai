-- Durable signup/profile/consent synchronization; no email operations.
ALTER TABLE users ADD COLUMN crm_sync_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN crm_sync_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN crm_sync_lease_until INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN crm_sync_lease_token TEXT;
ALTER TABLE users ADD COLUMN crm_sync_attempt_at INTEGER NOT NULL DEFAULT 0;
UPDATE users SET crm_sync_pending = 1 WHERE email_verified_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_crm_pending ON users(crm_sync_pending, crm_sync_attempt_at);
