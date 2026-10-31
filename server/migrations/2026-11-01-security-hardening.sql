-- Security hardening migration (run once on existing databases).
--
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-security-hardening.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-security-hardening.sql
--
-- Fresh installs already get these columns/indexes from server/schema.sql.

-- Anonymous / unverified accounts are read-only. Existing password accounts
-- are marked verified so the change is backwards compatible.
ALTER TABLE users ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_users_anonymous_last_active
  ON users(is_anonymous, last_active);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);
CREATE INDEX IF NOT EXISTS idx_feedback_user_created ON feedback(user_id, created_at DESC);

-- Keep only the newest pending teacher-room application per user before adding
-- the partial unique index. This is a no-op on clean data.
UPDATE feedback
SET status = 'rejected',
    reviewed_at = COALESCE(
      reviewed_at,
      CAST(strftime('%s', 'now') AS INTEGER) * 1000
    )
WHERE type = 'room_request'
  AND status = 'pending'
  AND id NOT IN (
    SELECT MAX(id)
    FROM feedback
    WHERE type = 'room_request' AND status = 'pending'
    GROUP BY user_id
  );

-- Final database-level guarantee: at most ONE pending room request per user.
CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_one_pending_room_request
  ON feedback(user_id)
  WHERE type = 'room_request' AND status = 'pending';
