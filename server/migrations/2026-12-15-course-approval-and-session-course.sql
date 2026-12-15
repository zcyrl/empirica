-- Teacher course approval workflow + course association on live sessions.
--
-- New courses created by teachers start as 'pending' until an admin approves
-- them (adel@empirica.edu and admins are auto-approved). Existing courses are
-- grandfathered as 'approved'. Sessions may belong to one course so the
-- teacher portal can separate live/board sessions per course.
--
-- Run: npm run db:migrate:course-approval        (production)
--      npm run db:migrate:course-approval:local  (local)

ALTER TABLE courses ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE courses ADD COLUMN approval_note TEXT;
ALTER TABLE courses ADD COLUMN submitted_at INTEGER;
ALTER TABLE courses ADD COLUMN reviewed_at INTEGER;
ALTER TABLE courses ADD COLUMN reviewed_by TEXT;

ALTER TABLE teacher_sessions ADD COLUMN course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_teacher_sessions_course ON teacher_sessions(course_id);
CREATE INDEX IF NOT EXISTS idx_courses_status ON courses(status);
