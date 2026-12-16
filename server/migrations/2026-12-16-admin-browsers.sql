-- Admin browsers: the owner's own browser containers, used to sign into test and
-- user accounts during development without disturbing the real account holder.
--   * admin_devices: device ids (SHA-256 of the empr_device cookie) marked as admin browsers.
--     Sign-ins from them raise no alert, record no user-visible sign-in history,
--     are hidden from the user's device list and never kick a student's own device.
--     Every such sign-in is written to admin_audit_log instead (private admin log).
--   * admin_signin_links: single-use, 30-minute sign-in links created by the owner's
--     local ops console (empirica-admin). Only the SHA-256 of the token is stored.

CREATE TABLE IF NOT EXISTS admin_devices (
  device_id    TEXT PRIMARY KEY,
  label        TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS admin_signin_links (
  id         TEXT PRIMARY KEY,                              -- SHA-256 of the link token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by TEXT,                                          -- admin user id
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_signin_links_user ON admin_signin_links(user_id);
