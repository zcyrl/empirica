-- Empirica D1 schema (fresh installs)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  first_name    TEXT,
  middle_name   TEXT,
  last_name     TEXT,
  display_name  TEXT,
  student_code  TEXT,                              -- stable public ID for support & video watermarks
  avatar_url    TEXT,
  banner_url    TEXT,
  whatsapp      TEXT,                              -- E.164 contact number (unverified), e.g. '+201001234567'
  newsletter_opt_in INTEGER NOT NULL DEFAULT 1,
  role          TEXT NOT NULL DEFAULT 'student',   -- 'student' | 'teacher' | 'therapist' | 'assistant'
  is_admin      INTEGER NOT NULL DEFAULT 0,
  active_session TEXT,                             -- SHA-256 of the single active session (device kick)
  banned        INTEGER NOT NULL DEFAULT 0,         -- admin suspension
  ban_reason    TEXT,
  banned_at     INTEGER,
  is_anonymous  INTEGER NOT NULL DEFAULT 0,         -- guest/trial accounts: read-only
  email_verified INTEGER NOT NULL DEFAULT 1,        -- 0 = unverified/anonymous
  terms_accepted_at INTEGER,                        -- when current Terms version was accepted
  terms_version TEXT,                               -- e.g. '2026-10-31'
  student_tour_done_at INTEGER,                     -- first-login guided tour completed/skipped
  created_at    INTEGER NOT NULL,
  last_active   INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,          -- SHA-256 of the cookie token
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL,
  created_at   INTEGER,                   -- ms; NULL for sessions made before this migration
  last_seen_at INTEGER,                   -- ms; bumped at most every 5 minutes
  user_agent   TEXT,                      -- truncated to 300 chars
  device_id    TEXT,                      -- SHA-256 of the empr_device cookie
  city         TEXT,                      -- Cloudflare request.cf.city (coarse)
  country      TEXT                       -- Cloudflare request.cf.country (ISO-2)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Account security centre (migration 2026-12-16-account-security.sql)
CREATE TABLE IF NOT EXISTS trusted_devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    TEXT NOT NULL,                           -- SHA-256 of the empr_device cookie
  label        TEXT,                                    -- e.g. 'Chrome on Windows'
  user_agent   TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  UNIQUE (user_id, device_id)
);
CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id);

CREATE TABLE IF NOT EXISTS login_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id  TEXT,
  user_agent TEXT,
  city       TEXT,
  country    TEXT,
  method     TEXT NOT NULL,                             -- 'password' | 'magic_link' | 'reset'
  trusted    INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(user_id, created_at);

-- Owner's admin browsers + single-use ops-console sign-in links (migration 2026-12-16-admin-browsers.sql)
CREATE TABLE IF NOT EXISTS admin_devices (
  device_id    TEXT PRIMARY KEY,
  label        TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS admin_signin_links (
  id         TEXT PRIMARY KEY,                              -- SHA-256 of the link token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by TEXT,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_signin_links_user ON admin_signin_links(user_id);

CREATE TABLE IF NOT EXISTS password_resets (
  id         TEXT PRIMARY KEY,          -- SHA-256 of the reset token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,             -- Deprecated: stores SHA-256 hash only, never the raw secret
  expires_at INTEGER NOT NULL,          -- Timestamp in ms (e.g. 1 hour)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

CREATE TABLE IF NOT EXISTS magic_links (
  id         TEXT PRIMARY KEY,          -- SHA-256 of the magic token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,             -- Deprecated: stores SHA-256 hash only, never the raw secret
  expires_at INTEGER NOT NULL,          -- Timestamp in ms (e.g. 15 minutes)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_magic_links_user ON magic_links(user_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);

CREATE INDEX IF NOT EXISTS idx_users_anonymous_last_active
  ON users(is_anonymous, last_active);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_student_code
  ON users(student_code) WHERE student_code IS NOT NULL;

-- Email verification (6-digit code). Code stored as SHA-256; after the code
-- is confirmed a single-use verification token is issued for signup.
CREATE TABLE IF NOT EXISTS email_verification_codes (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL,
  code_hash          TEXT NOT NULL,
  verification_token TEXT,
  verified           INTEGER NOT NULL DEFAULT 0,
  attempts           INTEGER NOT NULL DEFAULT 0,
  expires_at         INTEGER NOT NULL,
  created_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_verify_email_created
  ON email_verification_codes(email, created_at DESC);

-- Teachers (seeded platform teachers; user_id links a login to a teacher)
CREATE TABLE IF NOT EXISTS teachers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
  name            TEXT NOT NULL,
  title           TEXT,
  bio             TEXT,
  subjects        TEXT,
  plan            TEXT,                    -- 'free' | 'monthly' | 'quarterly' | 'yearly'
  conference_mode TEXT NOT NULL DEFAULT 'empirica', -- 'empirica' | 'external'
  student_tier    TEXT DEFAULT 's15',      -- 's15' | 's60' | 's200' | 's500'
  plan_started_at INTEGER,
  plan_expires_at INTEGER,
  room_status     TEXT NOT NULL DEFAULT 'active',
  override_unlimited INTEGER NOT NULL DEFAULT 0,  -- admin override: ignore plan limits
  override_max_courses INTEGER,                   -- admin override: custom caps (NULL = plan default)
  override_max_lessons INTEGER,
  override_max_sessions INTEGER,
  avatar_url      TEXT,
  instapay_link_enc   TEXT,                 -- teacher's InstaPay payment link, AES-GCM at rest
  instapay_updated_at INTEGER,
  external_meet_url_enc TEXT,               -- default Google Meet or Zoom URL for external mode
  external_provider TEXT,                   -- 'google_meet' | 'zoom'
  welcome_seen_started_at INTEGER           -- plan_started_at for which "Welcome to Empirica" was shown
);

-- History of room plan changes (written on every teacher/admin plan update).
CREATE TABLE IF NOT EXISTS teacher_plan_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id  INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  plan        TEXT,
  conference_mode TEXT DEFAULT 'empirica',
  student_tier TEXT,
  started_at  INTEGER,
  expires_at  INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_teacher_plan_history
  ON teacher_plan_history(teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS courses (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id   INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  subject      TEXT NOT NULL,
  subject_code TEXT,                -- syllabus/qualification code, e.g. 9700
  board        TEXT,                -- Cambridge | Edexcel | AQA | OCR
  level        TEXT NOT NULL,
  exam_session TEXT,
  price        INTEGER,            -- EGP; NULL/0 = free
  description  TEXT,
  banner_url   TEXT,               -- uploaded course cover image (data URL)
  installments INTEGER NOT NULL DEFAULT 1,          -- 1, 2 or 3 payments
  installment_interval_days INTEGER NOT NULL DEFAULT 30, -- 14, 30 or 60 days
  installment_amounts_minor TEXT,   -- JSON array of piastres; NULL = equal split
  status        TEXT NOT NULL DEFAULT 'approved', -- approved | pending | rejected (admin review)
  approval_note TEXT,
  submitted_at  INTEGER,
  reviewed_at   INTEGER,
  reviewed_by   TEXT,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_courses_status ON courses(status);

CREATE TABLE IF NOT EXISTS lessons (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  description   TEXT,
  video_url     TEXT,
  storage_path  TEXT,              -- R2 folder of an encoded HLS video
  video_key_enc TEXT,              -- AES-128 HLS key, encrypted at rest
  max_height    INTEGER,           -- enforced max vertical resolution (e.g. 720 or 1080)
  source_height INTEGER,           -- detected original height before downscaling
  size_bytes    INTEGER,           -- recorded R2 object sum in bytes (for accurate GB metering)
  position      INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lessons_course ON lessons(course_id);

CREATE TABLE IF NOT EXISTS enrollments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id  INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  price_paid INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(course_id);

CREATE TABLE IF NOT EXISTS lesson_progress (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id    INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  completed_at INTEGER NOT NULL,
  UNIQUE (user_id, lesson_id)
);
CREATE INDEX IF NOT EXISTS idx_progress_user ON lesson_progress(user_id);

CREATE TABLE IF NOT EXISTS homework (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  teacher_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  description TEXT,
  due_at      INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_homework_course ON homework(course_id);

-- Homework hand-ins. File bytes live in the HomeworkRoom Durable Object (one per
-- homework); these tables hold the metadata. No cascades: the API erases the
-- stored bytes first, then these rows. Same statements as HOMEWORK_SCHEMA in
-- functions/api/_homework-rules.js.
CREATE TABLE IF NOT EXISTS homework_completions (
  user_id      TEXT NOT NULL,
  homework_id  INTEGER NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, homework_id)
);
CREATE TABLE IF NOT EXISTS homework_submissions (
  homework_id  INTEGER NOT NULL,
  user_id      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'submitted', 'returned', 'graded')),
  answer       TEXT,
  submitted_at INTEGER,
  late         INTEGER NOT NULL DEFAULT 0,
  mark         TEXT,
  feedback     TEXT,
  reviewed_at  INTEGER,
  reviewed_by  TEXT,                         -- users.id of the teacher or assistant who marked it
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (homework_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_user ON homework_submissions(user_id);
CREATE TABLE IF NOT EXISTS homework_files (
  id          TEXT PRIMARY KEY,
  homework_id INTEGER NOT NULL,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  ready       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_homework_files_owner ON homework_files(homework_id, user_id);
CREATE INDEX IF NOT EXISTS idx_homework_files_user ON homework_files(user_id);
-- Worksheets and links set with a homework (file bytes are in the HomeworkRoom Durable Object).
CREATE TABLE IF NOT EXISTS homework_materials (
  id          TEXT PRIMARY KEY,
  homework_id INTEGER NOT NULL,
  name        TEXT NOT NULL,
  url         TEXT,                          -- set for links, NULL for files
  mime        TEXT,
  size        INTEGER NOT NULL DEFAULT 0,
  ready       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_homework_materials_homework ON homework_materials(homework_id);
CREATE TABLE IF NOT EXISTS homework_storage (
  homework_id INTEGER PRIMARY KEY,
  bytes       INTEGER NOT NULL DEFAULT 0
);

-- Which live/board sessions a student joined (activity graph).
CREATE TABLE IF NOT EXISTS student_session_attendance (
  user_id     TEXT NOT NULL,
  session_key TEXT NOT NULL,
  kind        TEXT NOT NULL,
  title       TEXT,
  attended_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, session_key)
);

-- Scheduled teacher live sessions. A teacher opens the actual class from a row;
-- started_at/ended_at let students see the Join button only while it is running.
CREATE TABLE IF NOT EXISTS teacher_sessions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id        INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  starts_at         INTEGER NOT NULL,
  ends_at           INTEGER NOT NULL,
  started_at        INTEGER,
  ended_at          INTEGER,
  host_last_seen_at INTEGER,
  host_left_at      INTEGER,
  ended_reason      TEXT,
  provider          TEXT NOT NULL DEFAULT 'empirica', -- 'empirica' | 'google_meet' | 'zoom' | 'board'
  meet_url_enc      TEXT,
  created_at        INTEGER NOT NULL,
  kind              TEXT NOT NULL DEFAULT 'live',  -- live (LiveKit / External class) | board (writing board)
  course_id         INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  board_bytes       INTEGER NOT NULL DEFAULT 0  -- bytes in this board's DO (page images + strokes)
);
CREATE INDEX IF NOT EXISTS idx_teacher_sessions ON teacher_sessions(teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_sessions_course ON teacher_sessions(course_id);

-- Waiting room for live classes. A student cannot receive a LiveKit token until
-- the teacher accepts their request for that room.
CREATE TABLE IF NOT EXISTS live_join_requests (
  room_name    TEXT NOT NULL,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  identity     TEXT NOT NULL,
  teacher_id   INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | declined
  requested_at INTEGER NOT NULL,
  decided_at   INTEGER,
  expires_at   INTEGER NOT NULL,
  PRIMARY KEY (room_name, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_join_room_status
  ON live_join_requests(room_name, status, requested_at);

-- Resume positions for in-progress lessons (completion stays in lesson_progress)
CREATE TABLE IF NOT EXISTS watch_positions (
  user_id      TEXT NOT NULL,
  lesson_id    INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  position_sec INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

-- ── Psychotherapy ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS therapists (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  name     TEXT NOT NULL,
  title    TEXT,
  bio      TEXT
);

-- Concrete bookable time windows created by the therapist
CREATE TABLE IF NOT EXISTS therapy_slots (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  therapist_id      INTEGER NOT NULL REFERENCES therapists(id) ON DELETE CASCADE,
  starts_at         INTEGER NOT NULL,
  ends_at           INTEGER NOT NULL,
  booked_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  booked_at         INTEGER,
  meet_uri_enc      TEXT,                            -- AES-GCM at rest
  google_event_id   TEXT,                            -- Google Calendar event backing the Meet link
  meet_ended        INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_slots_therapist ON therapy_slots(therapist_id);

-- Request-based therapy flow: client submits a request, therapist confirms a
-- date and price, client pays, therapist confirms payment, then the Meet link
-- is generated and unlocked on the session date.
CREATE TABLE IF NOT EXISTS therapy_requests (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  therapist_id         INTEGER NOT NULL REFERENCES therapists(id) ON DELETE CASCADE,
  user_id              TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | payment_review | paid | completed | declined | cancelled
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

-- ── Feedback & teacher room requests ─────────────────────────────────
CREATE TABLE IF NOT EXISTS feedback (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         TEXT NOT NULL DEFAULT 'general',  -- 'general' | 'room_request'
  target_type  TEXT DEFAULT 'platform',          -- 'platform' | 'teacher'
  target_teacher TEXT,                            -- teacher name for teacher-targeted feedback
  category     TEXT DEFAULT 'Feature',           -- 'Feature' | 'Bug' | 'Course' | 'Question'
  subject      TEXT DEFAULT '',
  message      TEXT,
  contact      TEXT,
  rating       INTEGER,
  upvotes      INTEGER DEFAULT 1,
  teacher_name TEXT,
  headline     TEXT,
  subjects     TEXT,
  experience   TEXT,
  bio          TEXT,
  avatar_url   TEXT,
  status       TEXT NOT NULL DEFAULT 'Under Review',
  review_note  TEXT,
  created_at   INTEGER NOT NULL,
  reviewed_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_user_created ON feedback(user_id, created_at DESC);
-- One pending teacher-room application per user (also enforced in the API).
CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_one_pending_room_request
  ON feedback(user_id) WHERE type = 'room_request' AND status = 'pending';

-- ── Announcements & Resend broadcasts ────────────────────────────────
CREATE TABLE IF NOT EXISTS announcements (
  id              TEXT PRIMARY KEY,
  subject         TEXT NOT NULL,
  banner_url      TEXT,
  description     TEXT NOT NULL,
  action_text     TEXT,
  action_url      TEXT,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  sent_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcements_created ON announcements(created_at DESC);

-- ── Admin audit trail ────────────────────────────────────────────────
-- High-risk admin mutations (roles, bans, deletion, plans, broadcasts).
-- The actor is linked to users; the target is stored as text so the record
-- survives the target account being deleted.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_log(actor_id, created_at DESC);


-- ── Money ledger (append-only; amounts in piastres) ─────────────────
CREATE TABLE IF NOT EXISTS ledger_entries (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ref          TEXT NOT NULL UNIQUE,              -- public reference, e.g. LG-7K4Q9M2X
  kind         TEXT NOT NULL,                     -- course_payment | plan_payment | therapy_payment | refund | expense | income | adjustment | payout
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency     TEXT NOT NULL DEFAULT 'EGP',
  from_type    TEXT NOT NULL,                     -- student | teacher | therapist | platform | external
  from_id      TEXT,
  from_label   TEXT NOT NULL,
  to_type      TEXT NOT NULL,
  to_id        TEXT,
  to_label     TEXT NOT NULL,
  method       TEXT NOT NULL DEFAULT 'manual',    -- instapay | manual | cash | bank_transfer | card | wallet | other
  status       TEXT NOT NULL DEFAULT 'pending',   -- pending | confirmed | rejected | refunded | void
  source_type  TEXT,                              -- what created it (idempotency key with source_id)
  source_id    TEXT,
  reference    TEXT,                              -- external transaction reference (e.g. InstaPay note code)
  course_id    INTEGER,
  teacher_id   INTEGER,
  note         TEXT,
  created_by   TEXT,                              -- user id, or 'system'
  occurred_at  INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_source ON ledger_entries(source_type, source_id, kind)
  WHERE source_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_occurred ON ledger_entries(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_from ON ledger_entries(from_type, from_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_to ON ledger_entries(to_type, to_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_status ON ledger_entries(status, occurred_at DESC);

-- Every status change, with who did it and why.
CREATE TABLE IF NOT EXISTS ledger_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id    INTEGER NOT NULL REFERENCES ledger_entries(id),
  from_status TEXT,
  to_status   TEXT NOT NULL,
  actor_id    TEXT,
  note        TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_events_entry ON ledger_events(entry_id, created_at);

-- Append-only: money records are never deleted, and the amount, parties and
-- dates of a record can never be edited. Corrections are new entries
-- (refund / adjustment) or a status change, which is logged in ledger_events.
CREATE TRIGGER IF NOT EXISTS ledger_entries_no_delete
BEFORE DELETE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger entries are append-only');
END;

CREATE TRIGGER IF NOT EXISTS ledger_entries_immutable
BEFORE UPDATE OF ref, kind, amount_minor, currency, from_type, from_id, to_type, to_id, occurred_at, created_at, source_type, source_id
ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger amounts and parties cannot be changed');
END;

CREATE TRIGGER IF NOT EXISTS ledger_events_no_delete
BEFORE DELETE ON ledger_events
BEGIN
  SELECT RAISE(ABORT, 'ledger events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS ledger_events_no_update
BEFORE UPDATE ON ledger_events
BEGIN
  SELECT RAISE(ABORT, 'ledger events are append-only');
END;

-- Step-up unlock for the admin money dashboard: the admin re-enters their
-- password and this session may read money data for 15 minutes.
CREATE TABLE IF NOT EXISTS admin_stepup (
  session_id TEXT PRIMARY KEY,                    -- SHA-256 of the session cookie (sessions.id)
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope      TEXT NOT NULL DEFAULT 'money',
  expires_at INTEGER NOT NULL
);

-- ── InstaPay course payments & installments ──────────────────────────
-- Financial rows are kept even if the student, enrollment or course is
-- removed (no cascade), for accounting and dispute handling. Amounts are
-- integer piastres (1 EGP = 100).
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
  ledger_ref    TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE (plan_id, installment_no)
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON course_payments(user_id, due_at);
CREATE INDEX IF NOT EXISTS idx_payments_teacher_status ON course_payments(teacher_id, status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_payments_course ON course_payments(course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_due ON course_payments(status, due_at);

CREATE TABLE IF NOT EXISTS payment_proofs (
  payment_id    INTEGER PRIMARY KEY,
  image         TEXT NOT NULL,                     -- data:image/(png|jpeg|webp);base64,…
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  sender_number TEXT,                              -- phone number the transfer was sent from
  created_at    INTEGER NOT NULL
);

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

CREATE TABLE IF NOT EXISTS room_plan_payments (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id           INTEGER NOT NULL,
  user_id              TEXT NOT NULL,
  teacher_name         TEXT NOT NULL,
  teacher_email        TEXT NOT NULL,
  plan_key             TEXT NOT NULL,
  conference_mode      TEXT NOT NULL DEFAULT 'empirica',
  student_tier         TEXT DEFAULT 's15',
  max_students         INTEGER DEFAULT 15,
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
  payment_id    INTEGER PRIMARY KEY,
  image         TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  sender_number TEXT,                              -- phone number the transfer was sent from
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS room_usage_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id      INTEGER NOT NULL,
  session_id      INTEGER,
  kind            TEXT NOT NULL,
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
  livekit_plan TEXT NOT NULL DEFAULT 'build',
  workers_paid INTEGER NOT NULL DEFAULT 0,
  usd_to_egp   REAL NOT NULL DEFAULT 53.45,
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT
);
INSERT OR IGNORE INTO platform_billing_config (id, livekit_plan, workers_paid, usd_to_egp, updated_at)
VALUES (1, 'build', 0, 53.45, 0);

-- Invite links for board sessions and live video classes.
-- An invite token is HMAC(server key, scope|nonce|expiry); only the nonce is
-- stored. Resetting the link replaces the nonce, which invalidates every token
-- and every grant made with the old one.

CREATE TABLE IF NOT EXISTS session_invites (
  scope       TEXT PRIMARY KEY,          -- 'board:<teacher_sessions.id>' | 'live:<teachers.id>'
  nonce       TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  created_by  TEXT
);

-- Who has used a valid invite. Valid only while `nonce` matches the scope's
-- current nonce and (for live classes) before `expires_at`.
CREATE TABLE IF NOT EXISTS session_invite_grants (
  scope       TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nonce       TEXT NOT NULL,
  granted_at  INTEGER NOT NULL,
  expires_at  INTEGER,                   -- NULL = for the life of the session (boards)
  PRIMARY KEY (scope, user_id)
);
CREATE INDEX IF NOT EXISTS idx_invite_grants_user ON session_invite_grants(user_id);

-- Assistants (role 'assistant'): which courses they help with, and the sessions they scheduled.
CREATE TABLE IF NOT EXISTS course_assistants (
  course_id  INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (course_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_course_assistants_user ON course_assistants(user_id);
CREATE TABLE IF NOT EXISTS assistant_sessions (
  session_id INTEGER PRIMARY KEY REFERENCES teacher_sessions(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
