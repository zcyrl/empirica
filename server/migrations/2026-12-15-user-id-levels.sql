-- User ID level segments: EMP-XXXX-XXXX-XXXX -> EMP-<ADM|STU|TEA|THE>-XXXX-XXXX-XXXX.
-- The suffix (derived from users.id) is unchanged; only the level segment
-- matching the account's current level is inserted. Idempotent: rows that
-- already carry a segment (length 22) are skipped, as are NULL codes
-- (backfill-student-codes.mjs assigns those, with the segment).
--
-- Run: npm run db:migrate:user-id-levels        (production)
--      npm run db:migrate:user-id-levels:local  (local)

UPDATE users
SET student_code =
  'EMP-' ||
  CASE
    WHEN is_admin = 1 THEN 'ADM'
    WHEN role = 'teacher' THEN 'TEA'
    WHEN role = 'therapist' THEN 'THE'
    ELSE 'STU'
  END || '-' || substr(student_code, 5)
WHERE student_code IS NOT NULL
  AND length(student_code) = 18
  AND student_code LIKE 'EMP-%';
