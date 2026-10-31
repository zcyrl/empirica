-- Request-based therapy flow.
-- Apply before deploying the therapy request UI:
--   npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-therapy-requests.sql
--   npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-therapy-requests.sql

CREATE TABLE IF NOT EXISTS therapy_requests (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  therapist_id         INTEGER NOT NULL REFERENCES therapists(id) ON DELETE CASCADE,
  user_id              TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'pending',
  reason               TEXT NOT NULL,
  goals                TEXT,
  preferred_times      TEXT,
  contact_note         TEXT,
  starts_at            INTEGER,
  ends_at              INTEGER,
  price_egp            INTEGER,
  payment_note         TEXT,
  payment_reference    TEXT,
  decline_reason       TEXT,
  paid_at              INTEGER,
  payment_confirmed_at INTEGER,
  meet_uri_enc         TEXT,
  google_event_id      TEXT,
  meet_ended           INTEGER NOT NULL DEFAULT 0,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_therapy_requests_therapist
  ON therapy_requests(therapist_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_therapy_requests_user
  ON therapy_requests(user_id, created_at DESC);
