-- Account security centre (Profile → Security):
--   * WhatsApp contact number on the user (E.164, unverified, format-checked only)
--   * device details on each session (for "Where you're signed in")
--   * trusted devices (sign-ins from untrusted devices raise a "new sign-in" alert)
--   * a short sign-in history per user (last 20 kept by the API)
-- Additive only: existing sessions keep working with NULL device details.

ALTER TABLE users ADD COLUMN whatsapp TEXT;              -- '+201001234567' or NULL

ALTER TABLE sessions ADD COLUMN created_at INTEGER;      -- ms; NULL for sessions made before this migration
ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER;    -- ms; bumped at most every 5 minutes
ALTER TABLE sessions ADD COLUMN user_agent TEXT;         -- truncated to 300 chars
ALTER TABLE sessions ADD COLUMN device_id TEXT;          -- SHA-256 of the empr_device cookie
ALTER TABLE sessions ADD COLUMN city TEXT;               -- Cloudflare request.cf.city (coarse)
ALTER TABLE sessions ADD COLUMN country TEXT;            -- Cloudflare request.cf.country (ISO-2)

CREATE TABLE IF NOT EXISTS trusted_devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    TEXT NOT NULL,                           -- SHA-256 of the empr_device cookie
  label        TEXT,                                    -- e.g. 'Chrome on Windows'
  user_agent   TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  UNIQUE (user_id, device_id)
);
CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id);

CREATE TABLE IF NOT EXISTS login_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id  TEXT,                                      -- SHA-256 of the empr_device cookie
  user_agent TEXT,
  city       TEXT,
  country    TEXT,
  method     TEXT NOT NULL,                             -- 'password' | 'magic_link' | 'reset'
  trusted    INTEGER NOT NULL DEFAULT 0,                -- device was trusted at sign-in time
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(user_id, created_at);
