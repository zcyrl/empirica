-- Email verification (6-digit code) + middle name support.
--
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-email-verification.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-email-verification.sql
--
-- Fresh installs already get these from server/schema.sql.

-- Middle name on the account (optional, shown between first/last).
ALTER TABLE users ADD COLUMN middle_name TEXT;

-- One row per verification attempt. The 6-digit code is stored as SHA-256
-- (never plaintext). After the code is confirmed, a single-use verification
-- token is issued; signup must present that token to prove email ownership.
CREATE TABLE IF NOT EXISTS email_verification_codes (
  id                 TEXT PRIMARY KEY,   -- random UUID per send
  email              TEXT NOT NULL,       -- lowercased
  code_hash          TEXT NOT NULL,       -- SHA-256 of the 6-digit code
  verification_token TEXT,               -- SHA-256 of the post-verify token (NULL until verified)
  verified           INTEGER NOT NULL DEFAULT 0,
  attempts           INTEGER NOT NULL DEFAULT 0,
  expires_at         INTEGER NOT NULL,    -- code expiry, then token expiry after verify
  created_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_verify_email_created
  ON email_verification_codes(email, created_at DESC);
