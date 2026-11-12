-- InstaPay course payments, installment plans, proofs, reminders and inbox.
--
--   npm run db:migrate:payments:local
--   npm run db:migrate:payments
--
-- Fresh installs get the same tables/columns from server/schema.sql.
-- Money is stored in integer piastres (*_minor, 1 EGP = 100), never floats.
--
-- Financial records (course_payment_plans / course_payments / ledger rows) are
-- intentionally NOT linked with ON DELETE CASCADE: they must survive a user,
-- enrollment or course being removed. The buyer's name is copied onto the
-- ledger entry when the first proof is submitted.

ALTER TABLE teachers ADD COLUMN instapay_link_enc TEXT;
ALTER TABLE teachers ADD COLUMN instapay_updated_at INTEGER;

ALTER TABLE courses ADD COLUMN installments INTEGER NOT NULL DEFAULT 1;
ALTER TABLE courses ADD COLUMN installment_interval_days INTEGER NOT NULL DEFAULT 30;

CREATE TABLE IF NOT EXISTS course_payment_plans (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  enrollment_id INTEGER NOT NULL,
  user_id       TEXT NOT NULL,
  course_id     INTEGER NOT NULL,
  teacher_id    INTEGER NOT NULL,
  total_minor   INTEGER NOT NULL,
  installments  INTEGER NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 30,
  created_at    INTEGER NOT NULL,
  UNIQUE (enrollment_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_plans_user ON course_payment_plans(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_plans_course ON course_payment_plans(course_id);
CREATE INDEX IF NOT EXISTS idx_payment_plans_teacher ON course_payment_plans(teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS course_payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id       INTEGER NOT NULL,
  user_id       TEXT NOT NULL,
  course_id     INTEGER NOT NULL,
  teacher_id    INTEGER NOT NULL,
  installment_no INTEGER NOT NULL,
  amount_minor  INTEGER NOT NULL,
  due_at        INTEGER NOT NULL,
  code          TEXT NOT NULL UNIQUE,              -- EMP-XXXX-XXXX, Crockford Base32
  status        TEXT NOT NULL DEFAULT 'awaiting_payment'
                CHECK (status IN ('awaiting_payment', 'submitted', 'confirmed', 'rejected', 'refunded', 'waived')),
  submitted_at  INTEGER,
  confirmed_at  INTEGER,
  rejected_at   INTEGER,
  reject_reason TEXT,
  waived_at     INTEGER,
  waive_reason  TEXT,
  ledger_ref    TEXT,                               -- ledger_entries.ref of the latest attempt
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE (plan_id, installment_no)
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON course_payments(user_id, due_at);
CREATE INDEX IF NOT EXISTS idx_payments_teacher_status ON course_payments(teacher_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_payments_course ON course_payments(course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_due ON course_payments(status, due_at);

-- Screenshots are private: only the paying student, that course's teacher and
-- admins can read them. Images are purged 12 months after confirmation by the
-- jobs worker; the payment row itself is kept.
CREATE TABLE IF NOT EXISTS payment_proofs (
  payment_id INTEGER PRIMARY KEY,
  image      TEXT NOT NULL,                          -- data:image/(png|jpeg|webp);base64,…
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- Exactly one row per (installment, reminder stage), so a reminder can never
-- be sent twice even if the lazy scan and the daily cron race.
CREATE TABLE IF NOT EXISTS payment_reminders (
  payment_id INTEGER NOT NULL,
  stage      TEXT NOT NULL,
  sent_at    INTEGER NOT NULL,
  PRIMARY KEY (payment_id, stage)
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  read_at    INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user
  ON notifications(user_id, read_at, created_at DESC);
