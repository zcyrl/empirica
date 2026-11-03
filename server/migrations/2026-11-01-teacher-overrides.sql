-- Backfill for pre-v1.4.1 databases: the API reads/writes per-teacher limit
-- overrides and a plan-change history that fresh installs get from schema.sql.
-- Without these, teacher room state, admin user/teacher pages, plan changes
-- and limit overrides throw and the catch-all returns 500.
--
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-teacher-overrides.sql
--
-- Run once. ALTER TABLE has no IF NOT EXISTS in D1: a "duplicate column name"
-- error for an ALTER line means that column is already there — the rest of the
-- file still applies. CREATE TABLE/INDEX lines are safe to re-run.
ALTER TABLE teachers ADD COLUMN override_unlimited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE teachers ADD COLUMN override_max_courses INTEGER;
ALTER TABLE teachers ADD COLUMN override_max_lessons INTEGER;
ALTER TABLE teachers ADD COLUMN override_max_sessions INTEGER;

CREATE TABLE IF NOT EXISTS teacher_plan_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id  INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  plan        TEXT,
  started_at  INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teacher_plan_history
  ON teacher_plan_history(teacher_id, created_at DESC);
