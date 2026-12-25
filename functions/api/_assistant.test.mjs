import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  ASSISTANT_SCHEMA, CANCELLABLE_SESSION_SQL, COURSES_SQL, COURSE_SQL, HOMEWORK_COURSE_SQL, HOMEWORK_SQL, SESSIONS_SQL,
  STUDENTS_SQL, parseCourseIds,
} from './_assistant-rules.js'

const read = (p) => readFileSync(new URL(`../../server/${p}`, import.meta.url), 'utf8')

/** Assistant "as" helps with course 1 (teacher 1). Course 2 is teacher 1's, course 3 is teacher 2's. */
function db() {
  const d = new DatabaseSync(':memory:')
  d.exec('PRAGMA foreign_keys = ON')
  d.exec(read('schema.sql'))
  const user = d.prepare("INSERT INTO users (id, email, password_hash, salt, first_name, role, whatsapp, created_at) VALUES (?, ? || '@x.invalid', 'h', 's', ?, ?, '+201001234567', 1)")
  for (const [id, role] of [['t1', 'teacher'], ['t2', 'teacher'], ['as', 'assistant'], ['s1', 'student'], ['s2', 'student']]) user.run(id, id, id, role)
  d.exec("INSERT INTO teachers (id, user_id, name) VALUES (1, 't1', 'T1'), (2, 't2', 'T2')")
  d.exec("INSERT INTO courses (id, teacher_id, name, subject, level, price, created_at) VALUES (1,1,'C1','Biology','AS',0,1),(2,1,'C2','Biology','AS',0,1),(3,2,'C3','Biology','AS',0,1)")
  d.exec("INSERT INTO enrollments (user_id, course_id, created_at) VALUES ('s1',1,1),('s2',2,1),('s2',3,1)")
  d.exec("INSERT INTO homework (id, course_id, teacher_id, title, created_at) VALUES (1,1,'t1','H1',1),(2,2,'t1','H2',1),(3,3,'t2','H3',1)")
  d.exec("INSERT INTO teacher_sessions (id, teacher_id, course_id, title, starts_at, ends_at, created_at) VALUES (1,1,1,'mine',10,20,1),(2,1,1,'theirs',10,20,1),(3,1,2,'other course',10,20,1)")
  d.exec("INSERT INTO course_assistants VALUES (1,'as',1)")
  d.exec("INSERT INTO assistant_sessions VALUES (1,'as',1)")
  return d
}
const all = (d, sql, ...a) => d.prepare(sql).all(...a)
const ids = (rows) => rows.map((r) => r.id)

test('an assistant sees only the courses, students, homework and sessions they help with', () => {
  const d = db()
  assert.deepEqual(ids(all(d, COURSES_SQL, 'as')), [1])
  assert.deepEqual(ids(all(d, STUDENTS_SQL, 'as')), ['s1'])
  assert.deepEqual(ids(all(d, HOMEWORK_SQL, 'as')), [1])
  assert.deepEqual(all(d, SESSIONS_SQL, 'as', 0).map((s) => [s.id, s.mine]).sort(), [[1, 1], [2, 0]])
  assert.equal(all(d, COURSE_SQL, 'as', 1).length, 1)
  for (const other of [2, 3]) {
    assert.equal(all(d, COURSE_SQL, 'as', other).length, 0)
    assert.equal(all(d, HOMEWORK_COURSE_SQL, 'as', other).length, 0)
  }
})

test('an assistant may change only the homework they set', () => {
  const d = db()
  assert.equal(all(d, HOMEWORK_COURSE_SQL, 'as', 1)[0].mine, 0)
  assert.equal(all(d, HOMEWORK_SQL, 'as')[0].mine, 0)
  d.exec("INSERT INTO homework (id, course_id, teacher_id, title, created_at) VALUES (9,1,'as','Mine',2)")
  assert.equal(all(d, HOMEWORK_COURSE_SQL, 'as', 9)[0].mine, 1)
  d.exec('DELETE FROM course_assistants')
  assert.equal(all(d, HOMEWORK_COURSE_SQL, 'as', 9).length, 0, 'even their own, once the course is taken away')
})

test('contact details and payments are never selected', () => {
  const [student] = all(db(), STUDENTS_SQL, 'as')
  for (const key of ['email', 'whatsapp', 'price_paid']) assert.equal(key in student, false, key)
})

test('access ends at once: course removed, role changed or room suspended', () => {
  for (const change of [
    'DELETE FROM course_assistants',
    "UPDATE users SET role = 'student' WHERE id = 'as'",
    "UPDATE teachers SET room_status = 'suspended' WHERE id = 1",
  ]) {
    const d = db()
    d.exec(change)
    assert.equal(all(d, COURSES_SQL, 'as').length, 0, change)
    assert.equal(all(d, STUDENTS_SQL, 'as').length, 0, change)
    assert.equal(all(d, HOMEWORK_COURSE_SQL, 'as', 1).length, 0, change)
    assert.equal(all(d, CANCELLABLE_SESSION_SQL, 'as', 1).length, 0, change)
  }
})

test('only an unused session they scheduled can be cancelled', () => {
  const d = db()
  assert.equal(all(d, CANCELLABLE_SESSION_SQL, 'as', 1).length, 1)
  assert.equal(all(d, CANCELLABLE_SESSION_SQL, 'as', 2).length, 0, 'the teacher’s session')
  d.exec('UPDATE teacher_sessions SET board_bytes = 5 WHERE id = 1')
  assert.equal(all(d, CANCELLABLE_SESSION_SQL, 'as', 1).length, 0, 'the teacher added pages')
  d.exec('UPDATE teacher_sessions SET board_bytes = 0, started_at = 11 WHERE id = 1')
  assert.equal(all(d, CANCELLABLE_SESSION_SQL, 'as', 1).length, 0, 'already started')
})

test('deleting the account, course or session leaves nothing behind', () => {
  const d = db()
  d.exec("DELETE FROM users WHERE id = 'as'")
  assert.equal(all(d, 'SELECT * FROM course_assistants').length + all(d, 'SELECT * FROM assistant_sessions').length, 0)
  const e = db()
  e.exec('DELETE FROM teacher_sessions WHERE id = 1')
  assert.equal(all(e, 'SELECT * FROM assistant_sessions').length, 0)
})

test('course ids are validated', () => {
  assert.deepEqual(parseCourseIds([1, '2', 2]), [1, 2])
  assert.deepEqual(parseCourseIds([]), [])
  for (const bad of [null, 'x', [0], [1.5], ['a'], new Array(101).fill(1)]) assert.equal(parseCourseIds(bad), null)
})

test('schema.sql, the migration and the code create the same tables', () => {
  const shape = (d) => ['course_assistants', 'assistant_sessions'].map((t) => [
    all(d, `SELECT name, type, "notnull", pk FROM pragma_table_info('${t}')`).map((r) => ({ ...r })),
    all(d, `SELECT "table", "from", on_delete FROM pragma_foreign_key_list('${t}') ORDER BY "table"`).map((r) => ({ ...r })),
  ])
  const code = new DatabaseSync(':memory:')
  for (const sql of ASSISTANT_SCHEMA) code.exec(sql)
  const migrated = new DatabaseSync(':memory:')
  migrated.exec(read('migrations/2026-12-25-course-assistants.sql'))
  assert.deepEqual(shape(db()), shape(code))
  assert.deepEqual(shape(migrated), shape(code))
})
