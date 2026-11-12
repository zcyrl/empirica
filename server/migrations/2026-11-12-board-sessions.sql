-- Board sessions: a teacher-only live writing board, scheduled like a live class.
-- 'live' rows are LiveKit classes (existing behaviour); 'board' rows open /app/board/<id>.
-- Apply before deploying the board feature:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-12-board-sessions.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-12-board-sessions.sql

ALTER TABLE teacher_sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'live';
