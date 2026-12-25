-- Homework hand-ins: submissions, file metadata and storage counters.
-- Optional: the API creates these on first use (functions/api/_homework-rules.js).
-- Safe to run more than once.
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
CREATE TABLE IF NOT EXISTS homework_storage (
  homework_id INTEGER PRIMARY KEY,
  bytes       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(course_id);
CREATE TABLE IF NOT EXISTS student_session_attendance (
  user_id     TEXT NOT NULL,
  session_key TEXT NOT NULL,
  kind        TEXT NOT NULL,
  title       TEXT,
  attended_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, session_key)
);
