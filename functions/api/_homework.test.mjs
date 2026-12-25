import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  ADD_LINKS_SQL, CLEAR_LINKS_SQL, COMPLETE_SQL, DOCX_MIME, ENSURE_DRAFT_SQL, FILE_READY_SQL, HOMEWORK_LIMITS, HOMEWORK_SCHEMA, MATERIALS_SQL, RECOUNT_STORAGE_SQL,
  REMOVE_FILE_SQL, RESERVE_FILE_SQL, RESERVE_MATERIAL_SQL, REVIEW_SQL, SUBMIT_SQL, TAKE_BACK_SQL, USAGE_SQL,
  cleanFileName, cleanLongText, parseDueAt, parseLinks, reserveError, sniffHomeworkFile,
} from './_homework-rules.js'

const NOW = 1_800_000_000_000
const read = (p) => readFileSync(new URL(`../../server/${p}`, import.meta.url), 'utf8')

/** Homework 1 and 2 belong to teacher 1, homework 3 to teacher 2. */
function db() {
  const d = new DatabaseSync(':memory:')
  d.exec('CREATE TABLE courses (id INTEGER PRIMARY KEY, teacher_id INTEGER); CREATE TABLE homework (id INTEGER PRIMARY KEY, course_id INTEGER); CREATE TABLE enrollments (course_id INTEGER)')
  d.exec('INSERT INTO courses VALUES (1,1),(2,2); INSERT INTO homework VALUES (1,1),(2,1),(3,2)')
  for (const sql of HOMEWORK_SCHEMA) d.exec(sql)
  return d
}
const run = (d, sql, ...args) => Number(d.prepare(sql).run(...args).changes)
const draft = (d, hw = 1, user = 'u1') => run(d, ENSURE_DRAFT_SQL, hw, user, NOW)
function reserve(d, id, size, { hw = 1, user = 'u1', limits = HOMEWORK_LIMITS } = {}) {
  const ok = run(d, RESERVE_FILE_SQL, hw, user, id, `${id}.pdf`, 'application/pdf', size, NOW,
    limits.filesPerSubmission, limits.submissionBytes, limits.teacherBytes, limits.platformBytes)
  run(d, RECOUNT_STORAGE_SQL, hw)
  return ok
}
const row = (d, user = 'u1') => d.prepare('SELECT * FROM homework_submissions WHERE homework_id = 1 AND user_id = ?').get(user)

test('hand in, take back, hand in again, mark', () => {
  const d = db()
  draft(d)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u1', null, NOW, null), 0, 'nothing to hand in')
  assert.equal(reserve(d, 'f1', 1000), 1)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u1', null, NOW, null), 0, 'an unfinished upload does not count')
  assert.equal(run(d, FILE_READY_SQL, 'f1', 1, 'u1'), 1)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u1', null, NOW, NOW + 1), 1)
  assert.equal(row(d).late, 0)
  assert.equal(reserve(d, 'f2', 1000), 0, 'locked after hand-in')
  assert.equal(run(d, REMOVE_FILE_SQL, 'f1', 1, 'u1'), 0, 'locked after hand-in')
  assert.equal(run(d, TAKE_BACK_SQL, 1, 'u1', NOW), 1)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u1', 'x < 5', NOW + 10, NOW + 1), 1)
  assert.equal(row(d).late, 1)
  assert.equal(run(d, REVIEW_SQL, 1, 'u1', 'graded', '9/10', null, NOW, NOW, 't1'), 0, 'teacher saw an older version')
  assert.equal(run(d, REVIEW_SQL, 1, 'u1', 'graded', '9/10', null, NOW, NOW + 10, 't1'), 1)
  assert.equal(row(d).reviewed_by, 't1')
  assert.equal(run(d, TAKE_BACK_SQL, 1, 'u1', NOW), 0, 'marked work stays')
})

test('returned work can be changed and handed in again', () => {
  const d = db()
  draft(d)
  run(d, SUBMIT_SQL, 1, 'u1', 'first', NOW, null)
  assert.equal(run(d, REVIEW_SQL, 1, 'u1', 'returned', null, 'Show working', NOW, NOW, 't1'), 1)
  assert.equal(reserve(d, 'f1', 1000), 1)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u1', 'second', NOW + 5, null), 1)
  assert.equal(row(d).status, 'submitted')
})

test('a student cannot touch another student’s file or work', () => {
  const d = db()
  draft(d)
  draft(d, 1, 'u2')
  reserve(d, 'f1', 1000)
  assert.equal(run(d, REMOVE_FILE_SQL, 'f1', 1, 'u2'), 0)
  assert.equal(run(d, FILE_READY_SQL, 'f1', 1, 'u2'), 0)
  assert.equal(run(d, SUBMIT_SQL, 1, 'u2', null, NOW, null), 0)
})

test('every storage limit is enforced in the insert, and freed space is reusable', () => {
  const limits = { filesPerSubmission: 2, submissionBytes: 100, teacherBytes: 150, platformBytes: 200 }
  const d = db()
  for (const [hw, u] of [[1, 'u1'], [1, 'u2'], [2, 'u1'], [3, 'u1']]) draft(d, hw, u)
  assert.equal(reserve(d, 'a', 101, { limits }), 0, 'submission bytes')
  assert.equal(reserve(d, 'a', 50, { limits }), 1)
  assert.equal(reserve(d, 'b', 50, { limits }), 1)
  assert.equal(reserve(d, 'c', 1, { limits }), 0, 'file count')
  assert.equal(reserve(d, 'd', 51, { hw: 2, limits }), 0, 'teacher bytes across homework')
  assert.equal(reserve(d, 'd', 50, { hw: 2, limits }), 1)
  assert.equal(reserve(d, 'e', 51, { hw: 3, limits }), 0, 'platform bytes')
  assert.equal(reserve(d, 'e', 50, { hw: 3, limits }), 1)
  assert.equal(run(d, REMOVE_FILE_SQL, 'a', 1, 'u1'), 1)
  run(d, RECOUNT_STORAGE_SQL, 1)
  assert.equal(reserve(d, 'g', 50, { user: 'u2', limits }), 1)
  const usage = d.prepare(USAGE_SQL).get(1, 'u1')
  assert.deepEqual({ ...usage }, { status: 'draft', files: 1, submission_bytes: 50, teacher_bytes: 150 })
})

test('a refused upload says why', () => {
  assert.equal(reserveError({ status: 'submitted' }, 1).status, 409)
  assert.equal(reserveError({ status: 'draft', files: 10 }, 1).status, 413)
  assert.equal(reserveError({ status: 'draft', files: 1, submission_bytes: 24_999_999 }, 2).status, 413)
  assert.equal(reserveError({ status: 'draft', files: 0, submission_bytes: 0 }, 2).status, 507)
})

test('file type comes from the bytes, never from the name', () => {
  const b = (...v) => new Uint8Array([...v, ...new Array(16).fill(0)])
  const text = (s) => new TextEncoder().encode(s)
  assert.equal(sniffHomeworkFile(text('%PDF-1.7'), 'a.exe'), 'application/pdf')
  assert.equal(sniffHomeworkFile(b(0xff, 0xd8, 0xff), 'a'), 'image/jpeg')
  assert.equal(sniffHomeworkFile(b(0x50, 0x4b, 3, 4), 'essay.docx'), DOCX_MIME)
  assert.equal(sniffHomeworkFile(b(0x50, 0x4b, 3, 4), 'stuff.zip'), null)
  assert.equal(sniffHomeworkFile(text('<svg onload=alert(1)>'), 'a.png'), null)
  assert.equal(sniffHomeworkFile(text('<html>'), 'a.pdf'), null)
  assert.equal(sniffHomeworkFile(new Uint8Array(0), 'a.pdf'), null)
})

test('names, text and dates are cleaned', () => {
  assert.equal(cleanFileName('../../etc/pass\u202ewd.pdf').includes('/'), false)
  assert.equal(cleanFileName('واجب الأحياء.pdf'), 'واجب الأحياء.pdf')
  assert.equal(cleanFileName('a'.repeat(300) + '.pdf').length, 120)
  assert.equal(cleanFileName('a'.repeat(300) + '.pdf').endsWith('.pdf'), true)
  assert.equal(cleanFileName(null), 'homework')
  assert.equal(cleanLongText(' if x < 5 && y > 2\r\nthen ', 100), 'if x < 5 && y > 2\nthen')
  assert.equal(cleanLongText('   ', 100), null)
  assert.equal(parseDueAt(null), null)
  assert.equal(parseDueAt(NOW), NOW)
  assert.equal(parseDueAt('tomorrow'), undefined)
})

test('worksheets share the storage limits with hand-ins', () => {
  const d = db()
  const L = { materialFiles: 2, materialBytes: 100, teacherBytes: 150, platformBytes: 160 }
  const attach = (id, size, hw = 1) => {
    const ok = run(d, RESERVE_MATERIAL_SQL, hw, id, `${id}.pdf`, 'application/pdf', size, NOW, L.materialFiles, L.materialBytes, L.teacherBytes, L.platformBytes)
    run(d, RECOUNT_STORAGE_SQL, hw)
    return ok
  }
  assert.equal(attach('a', 60), 1)
  assert.equal(attach('b', 41), 0, 'homework total')
  assert.equal(attach('b', 10), 1)
  assert.equal(attach('c', 10), 0, 'file count')
  assert.equal(attach('x', 1, 99), 0, 'no such homework')
  draft(d)
  reserve(d, 'f1', 50)
  assert.equal(d.prepare('SELECT bytes FROM homework_storage WHERE homework_id = 1').get().bytes, 120, 'files and worksheets are counted together')
  assert.equal(attach('d', 31, 2), 0, 'teacher limit counts students’ files')
  assert.equal(attach('e', 41, 3), 0, 'platform limit')
  assert.equal(attach('e', 40, 3), 1)
  assert.equal(d.prepare(MATERIALS_SQL).all('[1,3]').length, 0, 'an unfinished upload is never listed')
})

test('links are replaced as a set and keep their order', () => {
  const d = db()
  run(d, RESERVE_MATERIAL_SQL, 1, 'file', 'w.pdf', 'application/pdf', 5, NOW, 5, 100, 100, 100)
  d.exec('UPDATE homework_materials SET ready = 1')
  const save = (links) => {
    run(d, CLEAR_LINKS_SQL, 1)
    run(d, ADD_LINKS_SQL, 1, JSON.stringify(parseLinks(links)), NOW)
    return d.prepare(MATERIALS_SQL).all('[1]').map((m) => m.url)
  }
  assert.deepEqual(save(['z.com/1', 'a.com/2']), [null, 'https://z.com/1', 'https://a.com/2'])
  assert.deepEqual(save(['b.com/3']), [null, 'https://b.com/3'], 'the file stays')
  assert.deepEqual(save([]), [null])
  assert.match(d.prepare('SELECT id FROM homework_materials').get().id, /./)
})

test('only real web links are accepted', () => {
  assert.deepEqual(parseLinks([' www.drive.google.com/file?a=1&b=2 ', 'https://www.drive.google.com/file?a=1&b=2']),
    [{ name: 'drive.google.com', url: 'https://www.drive.google.com/file?a=1&b=2' }], 'tidied, repeats dropped')
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://bank.com@evil.com', 'homework', '', 'https://', `https://a.com/${'x'.repeat(2000)}`, 5, null])
    assert.equal(parseLinks([bad]), null, String(bad).slice(0, 40))
  assert.equal(parseLinks(['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com']), null, 'too many')
  assert.equal(parseLinks('a.com'), null)
})

test('schema.sql, the migration and the code create the same tables', () => {
  const shape = (d) => {
    const out = {}
    for (const t of ['homework_completions', 'homework_submissions', 'homework_files', 'homework_materials', 'homework_storage'])
      out[t] = d.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${t}')`).all().map((r) => ({ ...r }))
    return out
  }
  const code = db()
  const full = new DatabaseSync(':memory:')
  full.exec(read('schema.sql'))
  assert.deepEqual(shape(full), shape(code))
  full.exec(read('migrations/2026-12-25-homework-submissions.sql'))
  const migrated = new DatabaseSync(':memory:')
  migrated.exec('CREATE TABLE enrollments (course_id INTEGER)')
  migrated.exec(read('migrations/2026-12-25-homework-submissions.sql'))
  migrated.exec(read('migrations/2026-12-25-homework-materials.sql'))
  assert.deepEqual(shape(migrated), shape(code))
  assert.equal(run(code, COMPLETE_SQL, 'u1', 1, NOW), 1)
})
