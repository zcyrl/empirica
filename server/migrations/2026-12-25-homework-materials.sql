-- Optional: the API creates this on first use (functions/api/_homework-rules.js).
-- Safe to run more than once.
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
