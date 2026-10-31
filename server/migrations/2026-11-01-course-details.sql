-- Course catalogue details + cover banner.
-- Apply before deploying the course builder UI:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-course-details.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-course-details.sql

ALTER TABLE courses ADD COLUMN subject_code TEXT;
ALTER TABLE courses ADD COLUMN board TEXT;
ALTER TABLE courses ADD COLUMN banner_url TEXT;
