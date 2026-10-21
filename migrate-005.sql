-- Cloud blobs: MY SETTINGS JSON, MIDI map presets (no audio).
CREATE TABLE IF NOT EXISTS user_blobs (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_user_blobs_kind ON user_blobs(kind);
