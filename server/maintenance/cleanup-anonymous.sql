-- Delete anonymous and unverified accounts inactive for 7+ days, plus expired
-- auth rows and stale rate-limit counters.
--
-- Run manually:
--   npm run db:cleanup-anonymous
-- or directly:
--   npx wrangler d1 execute empirica --remote --file=server/maintenance/cleanup-anonymous.sql
--
-- Cloudflare Pages Functions cannot be triggered by a Cron Trigger directly in
-- this project, so this is the supported scheduled-job equivalent. You can also
-- call it from an external cron (GitHub Actions, a tiny Worker, etc.).

-- Expired auth artefacts first.
DELETE FROM sessions
WHERE expires_at < CAST(strftime('%s', 'now') AS INTEGER) * 1000;

DELETE FROM magic_links
WHERE expires_at < CAST(strftime('%s', 'now') AS INTEGER) * 1000;

DELETE FROM password_resets
WHERE expires_at < CAST(strftime('%s', 'now') AS INTEGER) * 1000;

-- Stale fixed-window rate limits (7 days of history is plenty).
DELETE FROM rate_limits
WHERE window_start < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000;

-- Child rows for inactive anonymous accounts.
DELETE FROM sessions
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM password_resets
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM magic_links
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM enrollments
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM lesson_progress
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM watch_positions
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM feedback
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM live_join_requests
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM therapy_requests
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

UPDATE therapy_slots SET booked_by = NULL
WHERE booked_by IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

UPDATE teachers SET user_id = NULL
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

UPDATE therapists SET user_id = NULL
WHERE user_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

UPDATE homework SET teacher_id = NULL
WHERE teacher_id IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

UPDATE announcements SET sent_by = NULL
WHERE sent_by IN (
  SELECT id FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

-- Verification rows are keyed by email, not user id.
DELETE FROM email_verification_codes
WHERE email IN (
  SELECT email FROM users
  WHERE (is_anonymous = 1 OR email_verified = 0)
    AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000
);

DELETE FROM users
WHERE (is_anonymous = 1 OR email_verified = 0)
  AND COALESCE(last_active, created_at) < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 604800000;
