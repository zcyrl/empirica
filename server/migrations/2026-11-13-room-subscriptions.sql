-- Teacher Room 4-tier subscriptions, trial rollover / IGCSE session expiry,
-- and InstaPay checkout / admin confirmation tables.
--
--   npm run db:migrate:room-plans:local
--   npm run db:migrate:room-plans
--
-- Additive & revertable: leaves course_payments, payment_proofs, and all existing
-- teachers/users rows untouched (plan_expires_at defaults to NULL and falls back
-- to plan_started_at + plan.days when unset).

ALTER TABLE teachers ADD COLUMN plan_expires_at INTEGER;
ALTER TABLE teacher_plan_history ADD COLUMN expires_at INTEGER;

CREATE TABLE IF NOT EXISTS room_plan_payments (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id           INTEGER NOT NULL,
  user_id              TEXT NOT NULL,
  teacher_name         TEXT NOT NULL,
  teacher_email        TEXT NOT NULL,
  plan_key             TEXT NOT NULL,
  is_renewal           INTEGER NOT NULL DEFAULT 0,
  base_days            INTEGER NOT NULL,
  bonus_trial_days     INTEGER NOT NULL DEFAULT 0,
  bonus_trial_ms       INTEGER NOT NULL DEFAULT 0,
  target_expires_at    INTEGER,
  igcse_session_label  TEXT,
  amount_minor         INTEGER NOT NULL,
  code                 TEXT NOT NULL UNIQUE,
  status               TEXT NOT NULL DEFAULT 'awaiting_payment',
  submitted_at         INTEGER,
  confirmed_at         INTEGER,
  confirmed_by         TEXT,
  rejected_at          INTEGER,
  rejected_by          TEXT,
  reject_reason        TEXT,
  activated_started_at INTEGER,
  activated_expires_at INTEGER,
  welcome_email_sent   INTEGER NOT NULL DEFAULT 0,
  ledger_ref           TEXT,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_payments_teacher ON room_plan_payments(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_room_payments_status ON room_plan_payments(status, submitted_at DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS room_plan_payment_proofs (
  payment_id INTEGER PRIMARY KEY,
  image      TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
