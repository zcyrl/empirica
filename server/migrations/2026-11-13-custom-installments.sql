-- Teacher-defined installment amounts (JSON array of integer piastres).
-- NULL/empty means the equal split is used. The API validates that the
-- amounts add up to the course price before saving.
--
--   npm run db:migrate:installment-splits:local
--   npm run db:migrate:installment-splits

ALTER TABLE courses ADD COLUMN installment_amounts_minor TEXT;
