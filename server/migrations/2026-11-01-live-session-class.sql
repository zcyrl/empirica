-- Live session class state: teacher starts a class, students then see Join.
-- Apply before deploying the live session status UI:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-live-session-class.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-live-session-class.sql

ALTER TABLE teacher_sessions ADD COLUMN started_at INTEGER;
ALTER TABLE teacher_sessions ADD COLUMN ended_at INTEGER;
