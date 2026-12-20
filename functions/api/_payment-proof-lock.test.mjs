// Payment screenshot lock: the rules and the exact SQL the API runs, checked
// against SQLite (D1 is SQLite) with the tables from server/schema.sql.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {
  CONFIRM_PAYMENT_SQL,
  PROOF_REPLACE_WINDOW_MS,
  SUBMIT_PROOF_IMAGE_SQL,
  SUBMIT_PROOF_STATUS_SQL,
  parseSeenProofAt,
  proofMatchesSeen,
  proofReplaceUntil,
  proofUploadState,
} from './_payments.js'

const MIN = 60 * 1000
const T0 = 1_800_000_000_000
const TEACHER = 7

/* ───────────────────────────── rules ───────────────────────────── */

test('first upload is allowed while awaiting payment or after a rejection', () => {
  assert.deepEqual(proofUploadState({ status: 'awaiting_payment', submittedAt: null, now: T0 }), {
    ok: true,
    replacing: false,
  })
  assert.deepEqual(proofUploadState({ status: 'rejected', submittedAt: T0 - 999 * MIN, now: T0 }), {
    ok: true,
    replacing: false,
  })
})

test('a sent screenshot can be replaced only inside the window', () => {
  assert.equal(proofUploadState({ status: 'submitted', submittedAt: T0, now: T0 + 1 }).ok, true)
  assert.equal(
    proofUploadState({ status: 'submitted', submittedAt: T0, now: T0 + PROOF_REPLACE_WINDOW_MS }).ok,
    true,
  )
  assert.deepEqual(
    proofUploadState({ status: 'submitted', submittedAt: T0, now: T0 + PROOF_REPLACE_WINDOW_MS + 1 }),
    { ok: false, reason: 'locked' },
  )
})

test('a submitted payment with no timestamp is treated as locked', () => {
  assert.equal(proofUploadState({ status: 'submitted', submittedAt: null, now: T0 }).ok, false)
})

test('settled payments never accept a screenshot', () => {
  for (const status of ['confirmed', 'waived', 'refunded', 'bogus', undefined]) {
    assert.deepEqual(proofUploadState({ status, submittedAt: T0, now: T0 }), { ok: false, reason: 'settled' })
  }
})

test('replace deadline is only reported for a submitted payment', () => {
  assert.equal(proofReplaceUntil({ status: 'submitted', submittedAt: T0 }), T0 + PROOF_REPLACE_WINDOW_MS)
  assert.equal(proofReplaceUntil({ status: 'submitted', submittedAt: null }), null)
  assert.equal(proofReplaceUntil({ status: 'confirmed', submittedAt: T0 }), null)
})

test('the seen screenshot version must be a positive safe integer', () => {
  assert.equal(parseSeenProofAt(T0), T0)
  for (const bad of [undefined, null, '1800000000000', 1.5, -1, 0, NaN, Infinity, 2 ** 60, {}, [T0], true]) {
    assert.equal(parseSeenProofAt(bad), null, String(bad))
  }
})

test('a confirm matches only the screenshot the teacher saw', () => {
  assert.equal(proofMatchesSeen(T0, T0), true)
  assert.equal(proofMatchesSeen(T0, T0 + 1), false)
  assert.equal(proofMatchesSeen(T0, null), false)
  assert.equal(proofMatchesSeen(null, null), true)
  assert.equal(proofMatchesSeen(undefined, T0), true)
})

/* ───────────────────────────── SQL ───────────────────────────── */

function tableSql(name) {
  const schema = readFileSync(new URL('../../server/schema.sql', import.meta.url), 'utf8')
  const start = schema.indexOf(`CREATE TABLE IF NOT EXISTS ${name} (`)
  assert.ok(start >= 0, `${name} missing from schema.sql`)
  return schema.slice(start, schema.indexOf('\n);', start) + 3)
}

function freshDb(status = 'awaiting_payment', submittedAt = null) {
  const db = new DatabaseSync(':memory:')
  db.exec(tableSql('course_payments'))
  db.exec(tableSql('payment_proofs'))
  db.prepare(
    `INSERT INTO course_payments (id, plan_id, user_id, course_id, teacher_id, installment_no, amount_minor,
       due_at, code, status, submitted_at, created_at, updated_at)
     VALUES (1, 1, 'student', 17, ?, 1, 123400, ?, 'EMP-AAAA-BBBB', ?, ?, ?, ?)`,
  ).run(TEACHER, T0, status, submittedAt, T0 - 60 * MIN, T0 - 60 * MIN)
  return db
}

/** The upload batch, run as one transaction the way D1 runs a batch. */
function upload(db, now, image) {
  db.exec('BEGIN')
  try {
    const status = db
      .prepare(SUBMIT_PROOF_STATUS_SQL)
      .run(now, 'LEDGER-1', 1, now - PROOF_REPLACE_WINDOW_MS)
    db.prepare(SUBMIT_PROOF_IMAGE_SQL).run(1, image, 'image/png', image.length, '01000000000', now)
    db.exec('COMMIT')
    return Number(status.changes)
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

const confirm = (db, now, seen, teacher = TEACHER) =>
  Number(db.prepare(CONFIRM_PAYMENT_SQL).run(now, 1, teacher, seen).changes)
const payment = (db) => db.prepare('SELECT * FROM course_payments WHERE id = 1').get()
const proof = (db) => db.prepare('SELECT * FROM payment_proofs WHERE payment_id = 1').get()

test('first upload marks the payment submitted and stores the screenshot', () => {
  const db = freshDb()
  assert.equal(upload(db, T0, 'A'), 1)
  assert.equal(payment(db).status, 'submitted')
  assert.equal(payment(db).submitted_at, T0)
  assert.equal(proof(db).image, 'A')
  assert.equal(proof(db).created_at, T0)
})

test('replacing inside the window swaps the screenshot but keeps submitted_at', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(upload(db, T0 + 10 * MIN, 'B'), 1)
  assert.equal(proof(db).image, 'B')
  assert.equal(proof(db).created_at, T0 + 10 * MIN)
  assert.equal(payment(db).submitted_at, T0)
})

test('replacing after the window changes nothing', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(upload(db, T0 + PROOF_REPLACE_WINDOW_MS + 1, 'B'), 0)
  assert.equal(proof(db).image, 'A')
  assert.equal(proof(db).created_at, T0)
})

test('repeated replacements cannot extend the window', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(upload(db, T0 + 25 * MIN, 'B'), 1)
  assert.equal(upload(db, T0 + 35 * MIN, 'C'), 0)
  assert.equal(proof(db).image, 'B')
})

test('a confirmed payment keeps its screenshot even if an upload races in', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(confirm(db, T0 + MIN, T0), 1)
  assert.equal(upload(db, T0 + 2 * MIN, 'SWAP'), 0)
  assert.equal(payment(db).status, 'confirmed')
  assert.equal(proof(db).image, 'A')
})

test('waived and refunded payments refuse uploads', () => {
  for (const status of ['waived', 'refunded']) {
    const db = freshDb(status, T0)
    assert.equal(upload(db, T0 + MIN, 'X'), 0)
    assert.equal(proof(db), undefined)
  }
})

test('after a rejection the student can upload again and the window restarts', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  db.prepare(`UPDATE course_payments SET status = 'rejected' WHERE id = 1`).run()
  const later = T0 + 5 * 60 * MIN
  assert.equal(upload(db, later, 'B'), 1)
  assert.equal(payment(db).submitted_at, later)
  assert.equal(proof(db).image, 'B')
  assert.equal(upload(db, later + 10 * MIN, 'C'), 1)
})

test('confirm succeeds for the screenshot the teacher saw', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(confirm(db, T0 + MIN, T0), 1)
  assert.equal(payment(db).status, 'confirmed')
})

test('confirm fails when the screenshot changed after the teacher saw it', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  upload(db, T0 + 5 * MIN, 'B')
  assert.equal(confirm(db, T0 + 6 * MIN, T0), 0)
  assert.equal(payment(db).status, 'submitted')
  // Reviewing the new screenshot and confirming that version works.
  assert.equal(confirm(db, T0 + 7 * MIN, T0 + 5 * MIN), 1)
})

test('confirm without a version fails when a screenshot exists', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(confirm(db, T0 + MIN, null), 0)
})

test('confirm without a screenshot on file still works', () => {
  const db = freshDb('submitted', T0)
  assert.equal(confirm(db, T0 + MIN, null), 1)
})

test('another teacher cannot confirm the payment', () => {
  const db = freshDb()
  upload(db, T0, 'A')
  assert.equal(confirm(db, T0 + MIN, T0, TEACHER + 1), 0)
})
