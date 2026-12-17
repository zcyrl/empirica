/**
 * Chat authority: limits, throttle, blocking and — above all — that no student
 * can ever learn another student's identity.
 *
 *   node --test board-worker/src/chat.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { CHAT_MAX_CHARS, ChatCore, cleanChatText, type ChatSender, type ChatView } from './chat.ts'

function setup(start = 1_000_000) {
  const db = new DatabaseSync(':memory:')
  const sql = {
    exec<T>(q: string, ...b: unknown[]) {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  }
  let now = start
  let n = 0
  const chat = new ChatCore(sql, { now: () => now, newId: () => `m${++n}` })
  return { db, sql, chat, tick: (ms: number) => (now += ms) }
}

const T: ChatSender = { uid: 'teacher-user-1', role: 'teacher', name: 'Adel Mostafa' }
const A: ChatSender = { uid: 'student-aaaa-1111', role: 'viewer', name: 'Mariam Hassan' }
const B: ChatSender = { uid: 'student-bbbb-2222', role: 'viewer', name: 'Omar Khaled' }

const ok = (r: ReturnType<ChatCore['post']>) => {
  if (!r.ok) assert.fail(`expected ok, got ${r.code}`)
  return r.msg
}

/* ───────────── text limits ───────────── */

test('a message of exactly 500 characters is accepted, 501 is refused', () => {
  const t = setup()
  ok(t.chat.post(T, 'a'.repeat(CHAT_MAX_CHARS)))
  const r = t.chat.post(T, 'a'.repeat(CHAT_MAX_CHARS + 1))
  assert.deepEqual(r, { ok: false, code: 'too_long' })
})

test('length counts characters, not UTF-16 units (emoji count once)', () => {
  assert.ok('text' in cleanChatText('😀'.repeat(500)))
  assert.deepEqual(cleanChatText('😀'.repeat(501)), { error: 'too_long' })
  assert.ok('text' in cleanChatText('م'.repeat(500)))
})

test('absurdly large payloads are refused before any processing', () => {
  assert.deepEqual(cleanChatText('x'.repeat(1_000_000)), { error: 'too_long' })
})

test('empty, whitespace-only and non-string messages are refused', () => {
  for (const v of ['', '   ', '\n\n\t', null, undefined, 42, { text: 'hi' }, ['hi']])
    assert.deepEqual(cleanChatText(v), { error: 'empty' }, JSON.stringify(v))
  const t = setup()
  assert.deepEqual(t.chat.post(A, '   '), { ok: false, code: 'empty' })
})

test('control and invisible direction characters are stripped; text is trimmed', () => {
  const r = cleanChatText('  he\u0000llo\u202E wor\u200Bld\u0007  ')
  assert.deepEqual(r, { text: 'hello world' })
})

test('line breaks are kept but long runs collapse to one blank line', () => {
  assert.deepEqual(cleanChatText('a\r\nb\n\n\n\n\nc'), { text: 'a\nb\n\nc' })
})

test('HTML is stored as plain text, untouched (the UI renders text, never HTML)', () => {
  const t = setup()
  const m = ok(t.chat.post(T, '<img src=x onerror=alert(1)>'))
  assert.equal(m.text, '<img src=x onerror=alert(1)>')
})

test('sender names are cleaned and capped at 80 characters, with a fallback', () => {
  const t = setup()
  const long = ok(t.chat.post({ ...A, name: 'N'.repeat(200) }, 'hi'))
  assert.equal([...long.name].length, 80)
  t.tick(10_000)
  const blank = ok(t.chat.post({ ...A, name: ' \u0000 ' }, 'hi'))
  assert.equal(blank.name, 'Student')
  const tBlank = ok(t.chat.post({ ...T, name: '' }, 'hi'))
  assert.equal(tBlank.name, 'Teacher')
})

/* ───────────── throttle ───────────── */

test('a student must wait 5 seconds between messages; the wait is reported', () => {
  const t = setup()
  ok(t.chat.post(A, 'one'))
  t.tick(1_000)
  const r = t.chat.post(A, 'two')
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.code, 'throttled')
    assert.equal(r.retryInMs, 4_000)
  }
  t.tick(4_000)
  ok(t.chat.post(A, 'three'))
})

test('a refused (throttled) message does not reset the timer', () => {
  const t = setup()
  ok(t.chat.post(A, 'one'))
  t.tick(4_999)
  assert.equal(t.chat.post(A, 'spam').ok, false)
  t.tick(1)
  ok(t.chat.post(A, 'now ok'))
})

test('each student has their own timer', () => {
  const t = setup()
  ok(t.chat.post(A, 'a'))
  ok(t.chat.post(B, 'b'))
})

test('the teacher is never throttled', () => {
  const t = setup()
  for (let i = 0; i < 10; i++) ok(t.chat.post(T, `msg ${i}`))
})

test('the throttle survives a restart (it is stored, not in memory)', () => {
  const t = setup()
  ok(t.chat.post(A, 'one'))
  const again = new ChatCore(t.sql, { now: () => 1_000_000 + 1_000 })
  assert.equal(again.post(A, 'two').ok, false)
})

/* ───────────── blocking ───────────── */

test('a blocked student cannot send; unblocking restores it', () => {
  const t = setup()
  t.chat.setBlocked(A.uid, true)
  assert.equal(t.chat.isBlocked(A.uid), true)
  assert.deepEqual(t.chat.post(A, 'hello'), { ok: false, code: 'blocked' })
  assert.deepEqual(t.chat.blocked(), [A.uid])
  ok(t.chat.post(B, 'others still can'))
  t.chat.setBlocked(A.uid, false)
  assert.equal(t.chat.isBlocked(A.uid), false)
  assert.deepEqual(t.chat.blocked(), [])
  ok(t.chat.post(A, 'back'))
})

test('blocking keeps the student\'s earlier messages', () => {
  const t = setup()
  ok(t.chat.post(A, 'before'))
  t.chat.setBlocked(A.uid, true)
  assert.deepEqual(
    t.chat.history({ uid: T.uid, role: 'teacher' }).map((m) => m.text),
    ['before'],
  )
})

test('a block survives a restart', () => {
  const t = setup()
  t.chat.setBlocked(A.uid, true)
  const again = new ChatCore(t.sql)
  assert.equal(again.isBlocked(A.uid), true)
})

/* ───────────── privacy: the blind classroom ───────────── */

function seed() {
  const t = setup()
  ok(t.chat.post(T, 'Welcome everyone'))
  ok(t.chat.post(A, 'Hello from the first student'))
  ok(t.chat.post(B, 'Hi, second student here'))
  return t
}

const leaks = (views: ChatView[], secrets: string[]) => {
  const json = JSON.stringify(views)
  return secrets.filter((s) => json.includes(s))
}

test('the teacher sees every student\'s real name and user id', () => {
  const t = seed()
  const v = t.chat.history({ uid: T.uid, role: 'teacher' })
  assert.deepEqual(
    v.map((m) => m.from),
    [
      { role: 'teacher', name: 'Adel Mostafa' },
      { role: 'student', name: 'Mariam Hassan', uid: A.uid },
      { role: 'student', name: 'Omar Khaled', uid: B.uid },
    ],
  )
  assert.deepEqual(
    v.map((m) => m.mine),
    [true, false, false],
  )
})

test('a student sees the teacher by name, themselves as "You", and others only as "Student"', () => {
  const t = seed()
  const v = t.chat.history({ uid: A.uid, role: 'viewer' })
  assert.deepEqual(
    v.map((m) => ({ ...m.from, mine: m.mine })),
    [
      { role: 'teacher', name: 'Adel Mostafa', mine: false },
      { role: 'student', name: 'You', mine: true },
      { role: 'student', name: 'Student', mine: false },
    ],
  )
})

test('NO student view ever contains any student user id or real name (including their own)', () => {
  const t = seed()
  for (const viewer of [A, B]) {
    const v = t.chat.history({ uid: viewer.uid, role: 'viewer' })
    assert.deepEqual(leaks(v, [A.uid, B.uid, 'Mariam', 'Hassan', 'Omar', 'Khaled']), [])
    for (const m of v) assert.equal('uid' in m.from, false, 'no uid field for students')
  }
})

test('student views never carry the teacher\'s user id either', () => {
  const t = seed()
  const v = t.chat.history({ uid: A.uid, role: 'viewer' })
  assert.deepEqual(leaks(v, [T.uid]), [])
})

test('viewFor on a single live message applies the same rules as history', () => {
  const t = setup()
  const m = ok(t.chat.post(B, 'secret identity test'))
  assert.deepEqual(t.chat.viewFor({ uid: A.uid, role: 'viewer' }, m).from, { role: 'student', name: 'Student' })
  assert.deepEqual(t.chat.viewFor({ uid: B.uid, role: 'viewer' }, m).from, { role: 'student', name: 'You' })
  assert.deepEqual(t.chat.viewFor({ uid: T.uid, role: 'teacher' }, m).from, { role: 'student', name: 'Omar Khaled', uid: B.uid })
})

test('a student pretending to be the teacher in the name field is still a student', () => {
  const t = setup()
  const m = ok(t.chat.post({ ...A, name: 'Adel Mostafa' }, 'fake'))
  assert.deepEqual(t.chat.viewFor({ uid: B.uid, role: 'viewer' }, m).from, { role: 'student', name: 'Student' })
})

test('the blocked list is only exposed through blocked(), never inside message views', () => {
  const t = seed()
  t.chat.setBlocked(A.uid, true)
  const v = t.chat.history({ uid: B.uid, role: 'viewer' })
  assert.deepEqual(leaks(v, [A.uid, 'blocked']), [])
})

/* ───────────── history ───────────── */

test('history is oldest first and keeps only the latest 200 messages', () => {
  const t = setup()
  for (let i = 0; i < 205; i++) ok(t.chat.post(T, `m${i}`))
  const v = t.chat.history({ uid: T.uid, role: 'teacher' })
  assert.equal(v.length, 200)
  assert.equal(v[0].text, 'm5')
  assert.equal(v[199].text, 'm204')
})

test('ids are unique and timestamps come from the server clock', () => {
  const t = setup(5_000)
  const a = ok(t.chat.post(T, 'a'))
  t.tick(10)
  const b = ok(t.chat.post(T, 'b'))
  assert.notEqual(a.id, b.id)
  assert.equal(a.at, 5_000)
  assert.equal(b.at, 5_010)
})

test('clear() wipes messages, throttles and blocks (session ended)', () => {
  const t = seed()
  t.chat.setBlocked(B.uid, true)
  t.chat.clear()
  assert.deepEqual(t.chat.history({ uid: T.uid, role: 'teacher' }), [])
  assert.deepEqual(t.chat.blocked(), [])
  ok(t.chat.post(A, 'fresh session'))
  ok(t.chat.post(B, 'fresh session'))
})
