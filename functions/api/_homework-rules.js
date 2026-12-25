/**
 * Homework hand-in rules: limits, file checks and the exact SQL the API runs.
 * No runtime imports, so node:test runs the same statements against SQLite.
 *
 * Storage: file bytes live in one Durable Object per homework (HomeworkRoom in
 * board-worker/), on Cloudflare's free 5 GB. D1 keeps only the metadata. The
 * limits below are checked in one INSERT, so parallel uploads cannot slip past.
 */

const MB = 1_000_000

export const HOMEWORK_LIMITS = {
  /** One file, after the browser has compressed photos. */
  fileBytes: 10 * MB,
  filesPerSubmission: 10,
  submissionBytes: 25 * MB,
  /** What the teacher or assistant attaches to one homework. */
  materialFiles: 5,
  materialLinks: 5,
  materialBytes: 25 * MB,
  /** All homework files across one teacher's courses. */
  teacherBytes: 500 * MB,
  /** Whole platform. Boards, live rooms and notes share the same free 5 GB. */
  platformBytes: 2_000 * MB,
}

export const ANSWER_MAX_CHARS = 5_000
export const FEEDBACK_MAX_CHARS = 2_000
export const MARK_MAX_CHARS = 20
/** A reserved file whose bytes never arrived is dropped after this long. */
export const STALE_UPLOAD_MS = 15 * 60 * 1000

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * Tables, created on first use so a deploy never depends on a manual migration.
 * Same statements as server/schema.sql and the 2026-12-25 migrations.
 */
export const HOMEWORK_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS homework_completions (
     user_id      TEXT NOT NULL,
     homework_id  INTEGER NOT NULL,
     completed_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, homework_id)
   )`,
  `CREATE TABLE IF NOT EXISTS homework_submissions (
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
     reviewed_by  TEXT,
     updated_at   INTEGER NOT NULL,
     PRIMARY KEY (homework_id, user_id)
   )`,
  'CREATE INDEX IF NOT EXISTS idx_homework_submissions_user ON homework_submissions(user_id)',
  `CREATE TABLE IF NOT EXISTS homework_files (
     id          TEXT PRIMARY KEY,
     homework_id INTEGER NOT NULL,
     user_id     TEXT NOT NULL,
     name        TEXT NOT NULL,
     mime        TEXT NOT NULL,
     size        INTEGER NOT NULL,
     ready       INTEGER NOT NULL DEFAULT 0,
     created_at  INTEGER NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_homework_files_owner ON homework_files(homework_id, user_id)',
  'CREATE INDEX IF NOT EXISTS idx_homework_files_user ON homework_files(user_id)',
  // Worksheets and links set with the homework. They belong to the course, not to
  // whoever uploaded them, so deleting that account keeps them.
  `CREATE TABLE IF NOT EXISTS homework_materials (
     id          TEXT PRIMARY KEY,
     homework_id INTEGER NOT NULL,
     name        TEXT NOT NULL,
     url         TEXT,
     mime        TEXT,
     size        INTEGER NOT NULL DEFAULT 0,
     ready       INTEGER NOT NULL DEFAULT 0,
     created_at  INTEGER NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_homework_materials_homework ON homework_materials(homework_id)',
  `CREATE TABLE IF NOT EXISTS homework_storage (
     homework_id INTEGER PRIMARY KEY,
     bytes       INTEGER NOT NULL DEFAULT 0
   )`,
  'CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments(course_id)',
]

/** ?1 homework, ?2 user, ?3 now */
export const ENSURE_DRAFT_SQL = `INSERT INTO homework_submissions (homework_id, user_id, status, updated_at)
  VALUES (?1, ?2, 'draft', ?3) ON CONFLICT (homework_id, user_id) DO NOTHING`

/** Bytes used by every homework of the teacher who owns homework ?1. */
const TEACHER_BYTES = `(SELECT COALESCE(SUM(st.bytes), 0) FROM homework_storage st
     JOIN homework h ON h.id = st.homework_id JOIN courses c ON c.id = h.course_id
     WHERE c.teacher_id = (SELECT c2.teacher_id FROM homework h2 JOIN courses c2 ON c2.id = h2.course_id WHERE h2.id = ?1))`

/** ?1 homework, ?2 user, ?3 file id, ?4 name, ?5 mime, ?6 size, ?7 now, ?8 files, ?9 submission, ?10 teacher, ?11 platform */
export const RESERVE_FILE_SQL = `INSERT INTO homework_files (id, homework_id, user_id, name, mime, size, ready, created_at)
  SELECT ?3, ?1, ?2, ?4, ?5, ?6, 0, ?7
  WHERE EXISTS (SELECT 1 FROM homework_submissions WHERE homework_id = ?1 AND user_id = ?2 AND status IN ('draft', 'returned'))
    AND (SELECT COUNT(*) FROM homework_files WHERE homework_id = ?1 AND user_id = ?2) < ?8
    AND (SELECT COALESCE(SUM(size), 0) FROM homework_files WHERE homework_id = ?1 AND user_id = ?2) + ?6 <= ?9
    AND ${TEACHER_BYTES} + ?6 <= ?10
    AND (SELECT COALESCE(SUM(bytes), 0) FROM homework_storage) + ?6 <= ?11`

/** ?1 homework, ?2 file id, ?3 name, ?4 mime, ?5 size, ?6 now, ?7 files, ?8 per homework, ?9 teacher, ?10 platform */
export const RESERVE_MATERIAL_SQL = `INSERT INTO homework_materials (id, homework_id, name, mime, size, ready, created_at)
  SELECT ?2, ?1, ?3, ?4, ?5, 0, ?6
  WHERE EXISTS (SELECT 1 FROM homework WHERE id = ?1)
    AND (SELECT COUNT(*) FROM homework_materials WHERE homework_id = ?1 AND url IS NULL) < ?7
    AND (SELECT COALESCE(SUM(size), 0) FROM homework_materials WHERE homework_id = ?1) + ?5 <= ?8
    AND ${TEACHER_BYTES} + ?5 <= ?9
    AND (SELECT COALESCE(SUM(bytes), 0) FROM homework_storage) + ?5 <= ?10`

/** Replace the links of a homework, kept in order. ?1 homework, then ?2 JSON [{name, url}], ?3 now */
export const CLEAR_LINKS_SQL = 'DELETE FROM homework_materials WHERE homework_id = ?1 AND url IS NOT NULL'
export const ADD_LINKS_SQL = `INSERT INTO homework_materials (id, homework_id, name, url, ready, created_at)
  SELECT lower(hex(randomblob(16))), ?1, json_extract(value, '$.name'), json_extract(value, '$.url'), 1, ?3 + key
  FROM json_each(?2)`

/** ?1 JSON list of homework ids */
export const MATERIALS_SQL = `SELECT id, homework_id, name, url, mime, size FROM homework_materials
  WHERE ready = 1 AND homework_id IN (SELECT value FROM json_each(?1)) ORDER BY url IS NOT NULL, created_at, id`

/** Why a reservation was refused. ?1 homework, ?2 user */
export const USAGE_SQL = `SELECT
    (SELECT status FROM homework_submissions WHERE homework_id = ?1 AND user_id = ?2) AS status,
    (SELECT COUNT(*) FROM homework_files WHERE homework_id = ?1 AND user_id = ?2) AS files,
    (SELECT COALESCE(SUM(size), 0) FROM homework_files WHERE homework_id = ?1 AND user_id = ?2) AS submission_bytes,
    ${TEACHER_BYTES} AS teacher_bytes`

/** Recount instead of adding, so the counter heals itself. ?1 homework */
export const RECOUNT_STORAGE_SQL = `INSERT INTO homework_storage (homework_id, bytes)
  VALUES (?1, (SELECT COALESCE(SUM(size), 0) FROM homework_files WHERE homework_id = ?1)
            + (SELECT COALESCE(SUM(size), 0) FROM homework_materials WHERE homework_id = ?1))
  ON CONFLICT (homework_id) DO UPDATE SET bytes = excluded.bytes`

/** The bytes arrived; only counts while the work is still being edited. ?1 file, ?2 homework, ?3 user */
export const FILE_READY_SQL = `UPDATE homework_files SET ready = 1
  WHERE id = ?1 AND homework_id = ?2 AND user_id = ?3
    AND EXISTS (SELECT 1 FROM homework_submissions WHERE homework_id = ?2 AND user_id = ?3 AND status IN ('draft', 'returned'))`

/** ?1 file, ?2 homework, ?3 user */
export const REMOVE_FILE_SQL = `DELETE FROM homework_files
  WHERE id = ?1 AND homework_id = ?2 AND user_id = ?3
    AND EXISTS (SELECT 1 FROM homework_submissions WHERE homework_id = ?2 AND user_id = ?3 AND status IN ('draft', 'returned'))`

/** Hand in. Needs an answer or a file. ?1 homework, ?2 user, ?3 answer, ?4 now, ?5 due (null = none) */
export const SUBMIT_SQL = `UPDATE homework_submissions
  SET status = 'submitted', answer = ?3, submitted_at = ?4, updated_at = ?4,
      late = CASE WHEN ?5 IS NOT NULL AND ?4 > ?5 THEN 1 ELSE 0 END
  WHERE homework_id = ?1 AND user_id = ?2 AND status IN ('draft', 'returned')
    AND (?3 IS NOT NULL OR EXISTS (SELECT 1 FROM homework_files WHERE homework_id = ?1 AND user_id = ?2 AND ready = 1))`

/** Take work back to change it, until the teacher has marked it. ?1 homework, ?2 user, ?3 now */
export const TAKE_BACK_SQL = `UPDATE homework_submissions SET status = 'draft', submitted_at = NULL, late = 0, updated_at = ?3
  WHERE homework_id = ?1 AND user_id = ?2 AND status = 'submitted'`

/**
 * Mark the work or ask for it again — only the version the teacher was looking at.
 * ?1 homework, ?2 user, ?3 new status, ?4 mark, ?5 feedback, ?6 now, ?7 submitted_at seen, ?8 marker
 */
export const REVIEW_SQL = `UPDATE homework_submissions
  SET status = ?3, mark = ?4, feedback = ?5, reviewed_at = ?6, updated_at = ?6, reviewed_by = ?8
  WHERE homework_id = ?1 AND user_id = ?2 AND status IN ('submitted', 'graded') AND submitted_at = ?7`

/** Marks count as done on the student's activity graph. ?1 user, ?2 homework, ?3 now */
export const COMPLETE_SQL = `INSERT INTO homework_completions (user_id, homework_id, completed_at) VALUES (?1, ?2, ?3)
  ON CONFLICT (user_id, homework_id) DO UPDATE SET completed_at = excluded.completed_at`

/**
 * Real type from the first bytes; the browser's claim is never trusted.
 *
 * @param {Uint8Array} b
 * @param {string} name
 * @returns {string | null}
 */
export function sniffHomeworkFile(b, name) {
  const at = (sig, from = 0) => sig.every((v, i) => b[from + i] === v)
  if (at([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'
  if (at([0x50, 0x4b, 0x03, 0x04]) && /\.docx$/i.test(name)) return DOCX_MIME
  return null
}

/** Safe display name: no paths, control or direction-changing characters. */
export function cleanFileName(raw) {
  const s = (typeof raw === 'string' ? raw : '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
  if (!s) return 'homework'
  if (s.length <= 120) return s
  const dot = s.lastIndexOf('.')
  const ext = dot > 0 && s.length - dot <= 6 ? s.slice(dot) : ''
  return s.slice(0, 120 - ext.length) + ext
}

/** Free text kept exactly as typed ("x < 5" must survive), minus control characters. */
export function cleanLongText(raw, max) {
  if (typeof raw !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
  return s ? s.slice(0, max) : null
}

/**
 * Links to share with a class: web addresses only, never javascript: or logins.
 *
 * @param {unknown} raw
 * @param {number} [max]
 * @returns {{ name: string, url: string }[] | null} null when the input is not valid
 */
export function parseLinks(raw, max = HOMEWORK_LIMITS.materialLinks) {
  if (!Array.isArray(raw) || raw.length > max) return null
  const links = new Map()
  for (const item of raw) {
    const text = typeof item === 'string' ? item.trim() : ''
    if (!text || text.length > 2000) return null
    let url
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
    } catch {
      return null
    }
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) return null
    links.set(url.href, { name: url.hostname.replace(/^www\./, ''), url: url.href })
  }
  return [...links.values()]
}

/** null = no due date; undefined = invalid. */
export function parseDueAt(raw) {
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  if (!Number.isSafeInteger(n) || n < 1_500_000_000_000 || n > 4_102_444_800_000) return undefined
  return n
}

export function reserveError(usage, size, limits = HOMEWORK_LIMITS) {
  const status = usage?.status
  if (status === 'submitted') return { status: 409, error: 'This work is already handed in. Take it back to change it.' }
  if (status === 'graded') return { status: 409, error: 'This work is already marked, so its files cannot change.' }
  if ((usage?.files ?? 0) >= limits.filesPerSubmission)
    return { status: 413, error: `You can attach up to ${limits.filesPerSubmission} files.` }
  if ((usage?.submission_bytes ?? 0) + size > limits.submissionBytes)
    return { status: 413, error: `Your files can total up to ${limits.submissionBytes / MB} MB. Remove one and try again.` }
  return {
    status: 507,
    error: 'Homework storage is full right now. Ask your teacher to delete old homework, or hand in a written answer.',
  }
}
