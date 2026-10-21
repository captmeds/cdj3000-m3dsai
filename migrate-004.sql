-- Product-updates opt-in (owner, 21 Oct 2026). Additive only: existing users default to NOT opted in.
ALTER TABLE users ADD COLUMN marketing_opt_in INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN opt_in_at TEXT;
ALTER TABLE users ADD COLUMN opt_out_at TEXT;
-- 1 = consent change not yet confirmed by the CRM; retried later.
ALTER TABLE users ADD COLUMN crm_consent_pending INTEGER NOT NULL DEFAULT 0;
