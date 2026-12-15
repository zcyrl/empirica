-- Board storage accounting: bytes held in each board session's Durable Object
-- (page images + strokes), summed per teacher against the 100 MB board-storage
-- limit enforced at upload time (functions/api/_board.ts).
-- Existing boards start at 0 and are lazily backfilled from their DO on the
-- next teacher-sessions list / upload.
--
-- Run: npm run db:migrate:board-bytes        (production)
--      npm run db:migrate:board-bytes:local  (local)

ALTER TABLE teacher_sessions ADD COLUMN board_bytes INTEGER NOT NULL DEFAULT 0;
