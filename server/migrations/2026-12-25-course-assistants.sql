-- Optional: the API creates these on first use (functions/api/_assistant-rules.js).
-- Safe to run more than once.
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
