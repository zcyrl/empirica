-- Stable public student IDs (support lookup + video watermark).
--
-- Run once before deploying the code that reads/writes `student_code`:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-11-student-codes.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-11-student-codes.sql
--
-- Then backfill existing accounts:
--   npm run db:student-codes:local
--   npm run db:student-codes
--
-- Fresh installs already get the column and index from server/schema.sql.

ALTER TABLE users ADD COLUMN student_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_code
  ON users(student_code) WHERE student_code IS NOT NULL;
