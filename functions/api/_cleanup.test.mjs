import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { EXPIRED_ROW_SQL, purgeExpiredRows } from './_cleanup.js'

const NOW = 1_800_000_000_000
const DAY = 86_400_000

function setup() {
  const d = new DatabaseSync(':memory:')
  d.exec('PRAGMA foreign_keys = OFF')
  d.exec(readFileSync(new URL('../../server/schema.sql', import.meta.url), 'utf8'))
  const DB = {
    prepare: (sql) => ({ bind: (...a) => ({ run: async () => ({ meta: { changes: Number(d.prepare(sql).run(...a).changes) } }) }) }),
  }
  return { d, env: { DB } }
}

test('every cleanup statement matches the real schema', () => {
  const { d } = setup()
  for (const sql of EXPIRED_ROW_SQL) assert.doesNotThrow(() => d.prepare(sql).run(NOW), sql)
})

test('only expired rows go; permanent upvote records stay', async () => {
  const { d, env } = setup()
  const session = d.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
  session.run('old', 'u', NOW - 1)
  session.run('live', 'u', NOW + 1)
  const rate = d.prepare('INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)')
  rate.run('login:old', NOW - 8 * DAY)
  rate.run('login:recent', NOW - DAY)
  rate.run('upvote:1:u', NOW - 900 * DAY)
  assert.equal(await purgeExpiredRows(env, NOW), 2)
  assert.deepEqual(d.prepare('SELECT id FROM sessions').all().map((r) => r.id), ['live'])
  assert.deepEqual(d.prepare('SELECT key FROM rate_limits ORDER BY key').all().map((r) => r.key), ['login:recent', 'upvote:1:u'])
})

test('one failing step does not stop the rest', async () => {
  const { d, env } = setup()
  d.exec('DROP TABLE sessions')
  d.prepare('INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)').run('x', 0)
  const error = console.error
  console.error = () => {}
  try {
    assert.equal(await purgeExpiredRows(env, NOW), 1)
  } finally {
    console.error = error
  }
})
