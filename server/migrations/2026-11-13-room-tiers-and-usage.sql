-- Teacher Room student gap tiers (s15 | s60 | s200 | s500), 720p lesson
-- resolution/byte tracking, live usage telemetry logs, and platform free-vs-paid
-- billing config for Admin Cashflow (/admin/money).
--
--   npm run db:migrate:room-tiers:local
--   npm run db:migrate:room-tiers
--
-- Additive & revertable: existing teachers default cleanly to 's15' (up to 15
-- students), lessons work identically when max_height/size_bytes are NULL, and
-- dropping room_usage_logs / platform_billing_config leaves core data intact.

ALTER TABLE teachers ADD COLUMN student_tier TEXT DEFAULT 's15';
ALTER TABLE teacher_plan_history ADD COLUMN student_tier TEXT;

ALTER TABLE room_plan_payments ADD COLUMN student_tier TEXT DEFAULT 's15';
ALTER TABLE room_plan_payments ADD COLUMN max_students INTEGER DEFAULT 15;

ALTER TABLE lessons ADD COLUMN max_height INTEGER;
ALTER TABLE lessons ADD COLUMN source_height INTEGER;
ALTER TABLE lessons ADD COLUMN size_bytes INTEGER;

CREATE TABLE IF NOT EXISTS room_usage_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id      INTEGER NOT NULL,
  session_id      INTEGER,
  kind            TEXT NOT NULL,     -- 'live_ping' | 'board_ping' | 'downscale_live' | 'downscale_lesson' | 'r2_upload' | 'limit_block' | 'email_sent'
  room_name       TEXT,
  duration_sec    INTEGER NOT NULL DEFAULT 0,
  participants    INTEGER NOT NULL DEFAULT 1,
  bytes_estimated INTEGER NOT NULL DEFAULT 0,
  quality         TEXT,
  note            TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_usage_teacher ON room_usage_logs(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_room_usage_kind ON room_usage_logs(kind, created_at DESC);

CREATE TABLE IF NOT EXISTS platform_billing_config (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  livekit_plan TEXT NOT NULL DEFAULT 'build', -- 'build' (5k mins/50GB free) | 'ship' ($50/mo 150k mins/250GB)
  workers_paid INTEGER NOT NULL DEFAULT 0,       -- 0 = Workers Free, 1 = $5/mo Workers Paid
  usd_to_egp   REAL NOT NULL DEFAULT 53.45,
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT
);
INSERT OR IGNORE INTO platform_billing_config (id, livekit_plan, workers_paid, usd_to_egp, updated_at)
VALUES (1, 'build', 0, 53.45, 0);
