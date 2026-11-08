-- Terms/Privacy acceptance records (run once on existing databases).
--
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-08-terms-consent.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-08-terms-consent.sql
--
-- Fresh installs already get these columns from server/schema.sql.
--
-- The API records acceptance on the next successful login / signup / magic-link
-- verification. Until this migration is applied the recorder logs an error and
-- authentication still works, so the code can be deployed before the migration.

ALTER TABLE users ADD COLUMN terms_accepted_at INTEGER;
ALTER TABLE users ADD COLUMN terms_version TEXT;
