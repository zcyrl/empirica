/**
 * Course assistants: tables and the exact SQL the API runs.
 * No runtime imports, so node:test runs the same statements against SQLite.
 *
 * An assistant is an account with role 'assistant' plus one course_assistants
 * row per course. Every query below starts from those rows, so taking a course
 * away works on the very next request.
 */

/** Created on first use; same statements as server/schema.sql. */
export const ASSISTANT_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS course_assistants (
     course_id  INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
     user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (course_id, user_id)
   )`,
  'CREATE INDEX IF NOT EXISTS idx_course_assistants_user ON course_assistants(user_id)',
  `CREATE TABLE IF NOT EXISTS assistant_sessions (
     session_id INTEGER PRIMARY KEY REFERENCES teacher_sessions(id) ON DELETE CASCADE,
     user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL
   )`,
]

/** Courses this account assists. A suspended teacher room is closed to its assistants too. */
const ASSISTED = `course_assistants a
  JOIN users au ON au.id = a.user_id AND au.role = 'assistant'
  JOIN courses c ON c.id = a.course_id
  JOIN teachers t ON t.id = c.teacher_id AND t.room_status != 'suspended'`

/** ?1 assistant */
export const COURSES_SQL = `SELECT c.id, c.name, c.subject, c.level, t.name AS teacher_name,
    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS students
  FROM ${ASSISTED} WHERE a.user_id = ?1 ORDER BY c.name COLLATE NOCASE`

/** ?1 assistant, ?2 course */
export const COURSE_SQL = `SELECT c.id, c.name, c.teacher_id, t.user_id AS teacher_user_id
  FROM ${ASSISTED} WHERE a.user_id = ?1 AND c.id = ?2`

/** ?1 assistant, ?2 homework */
export const HOMEWORK_COURSE_SQL = `SELECT c.id, c.teacher_id, h.teacher_id = a.user_id AS mine
  FROM ${ASSISTED} JOIN homework h ON h.course_id = c.id WHERE a.user_id = ?1 AND h.id = ?2`

/** No email, phone or payment details: those stay with the teacher. ?1 assistant */
export const STUDENTS_SQL = `SELECT u.id, u.display_name, u.first_name, u.last_name, u.student_code,
    c.id AS course_id, c.name AS course_name, e.created_at AS enrolled_at,
    (SELECT COUNT(*) FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
      WHERE p.user_id = u.id AND l.course_id = c.id) AS lessons_done,
    (SELECT COUNT(*) FROM homework_submissions s JOIN homework h ON h.id = s.homework_id
      WHERE s.user_id = u.id AND h.course_id = c.id AND s.status IN ('submitted', 'graded')) AS handed_in,
    (SELECT COUNT(*) FROM homework h WHERE h.course_id = c.id) AS homework_total
  FROM ${ASSISTED} JOIN enrollments e ON e.course_id = c.id JOIN users u ON u.id = e.user_id
  WHERE a.user_id = ?1 ORDER BY e.created_at DESC LIMIT 2000`

/** ?1 assistant */
export const HOMEWORK_SQL = `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.teacher_id = a.user_id AS mine, c.id AS course_id,
    c.name AS course_name, t.name AS teacher_name,
    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS students,
    (SELECT COUNT(*) FROM homework_submissions s WHERE s.homework_id = h.id AND s.status = 'submitted') AS to_mark,
    (SELECT COUNT(*) FROM homework_submissions s WHERE s.homework_id = h.id AND s.status = 'graded') AS graded
  FROM ${ASSISTED} JOIN homework h ON h.course_id = c.id
  WHERE a.user_id = ?1 ORDER BY to_mark > 0 DESC, h.created_at DESC LIMIT 200`

/** ?1 assistant, ?2 oldest end time to show */
export const SESSIONS_SQL = `SELECT s.id, s.title, s.starts_at, s.ends_at, s.started_at, s.ended_at, s.kind,
    c.id AS course_id, c.name AS course_name, t.name AS teacher_name, asg.user_id IS NOT NULL AS mine
  FROM ${ASSISTED} JOIN teacher_sessions s ON s.course_id = c.id AND s.teacher_id = c.teacher_id
  LEFT JOIN assistant_sessions asg ON asg.session_id = s.id AND asg.user_id = a.user_id
  WHERE a.user_id = ?1 AND s.ends_at >= ?2 ORDER BY s.starts_at DESC LIMIT 200`

/**
 * An assistant may cancel only what they scheduled, and only before the teacher
 * opened it or added pages to its board. ?1 assistant, ?2 session
 */
export const CANCELLABLE_SESSION_SQL = `SELECT s.id, s.teacher_id
  FROM ${ASSISTED} JOIN teacher_sessions s ON s.course_id = c.id AND s.teacher_id = c.teacher_id
  JOIN assistant_sessions asg ON asg.session_id = s.id AND asg.user_id = a.user_id
  WHERE a.user_id = ?1 AND s.id = ?2 AND s.started_at IS NULL AND s.ended_at IS NULL AND s.board_bytes = 0`

/** Clean, unique course ids; null when the input is not a list of ids. */
export function parseCourseIds(raw, max = 100) {
  if (!Array.isArray(raw) || raw.length > max) return null
  const ids = raw.map(Number)
  return ids.every((n) => Number.isSafeInteger(n) && n > 0) ? [...new Set(ids)] : null
}
