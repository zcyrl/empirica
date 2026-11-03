-- Backfill for pre-v1.4.0 databases: v1.4.0 added `target_teacher` to the
-- feedback table (schema.sql) and the API selects/inserts it. Without this
-- column, GET /api/feedback and POST /api/feedback (general) throw and the
-- catch-all returns 500 "Something went wrong. Please try again."
--
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-feedback-target-teacher.sql
--
-- Run once. If the column already exists D1 reports "duplicate column name" —
-- that error is harmless and means there is nothing to do.
ALTER TABLE feedback ADD COLUMN target_teacher TEXT;
