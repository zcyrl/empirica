-- Admin audit trail for high-risk account/room/broadcast mutations.
--
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-11-admin-audit.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-11-admin-audit.sql
--
-- Fresh installs already get the table from server/schema.sql.

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_log(actor_id, created_at DESC);
