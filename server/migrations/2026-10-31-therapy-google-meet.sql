-- Existing databases only: store the Google Calendar event that backs each
-- auto-created therapy Meet link, so deleting a slot can remove the event.
--
-- Apply before deploying the Google Meet auto-creation code:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-10-31-therapy-google-meet.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-10-31-therapy-google-meet.sql

ALTER TABLE therapy_slots ADD COLUMN google_event_id TEXT;
