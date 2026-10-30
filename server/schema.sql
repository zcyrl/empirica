-- Empirica D1 schema (fresh installs)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  first_name    TEXT,
  last_name     TEXT,
  display_name  TEXT,
  role          TEXT NOT NULL DEFAULT 'student',   -- 'student' | 'teacher'
  is_admin      INTEGER NOT NULL DEFAULT 0,
  active_session TEXT,                             -- SHA-256 of the single active session (device kick)
  created_at    INTEGER NOT NULL,
  last_active   INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,          -- SHA-256 of the cookie token
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- Teachers (seeded platform teachers; user_id links a login to a teacher)
CREATE TABLE IF NOT EXISTS teachers (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  name     TEXT NOT NULL,
  title    TEXT,
  bio      TEXT,
  subjects TEXT
);

CREATE TABLE IF NOT EXISTS courses (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id   INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  subject      TEXT NOT NULL,
  level        TEXT NOT NULL,
  exam_session TEXT,
  price        INTEGER,            -- EGP; NULL/0 = free
  description  TEXT,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lessons (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  description TEXT,
  video_url   TEXT,
  position    INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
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
  meet_ended        INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_slots_therapist ON therapy_slots(therapist_id);
