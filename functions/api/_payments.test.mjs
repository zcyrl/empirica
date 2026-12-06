import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DAY_MS,
  computeCourseAccess,
  generatePaymentCode,
  isValidPaymentCode,
  maskInstapayLink,
  normalizeSenderNumber,
  selectReminderStage,
  splitInstallments,
  validateInstallmentAmounts,
  validateInstapayLink,
  validateSenderNumber,
} from './_payments.js'

/* ─────────────────────── installment split ─────────────────────── */

test('split 12,000 EGP into 3 equal installments', () => {
  assert.deepEqual(splitInstallments(1_200_000, 3), [400_000, 400_000, 400_000])
})

test('split 10,000 EGP into 3 puts the remainder on the first installment', () => {
  assert.deepEqual(splitInstallments(1_000_000, 3), [333_400, 333_300, 333_300])
})

test('split 1 EGP paid in full', () => {
  assert.deepEqual(splitInstallments(100, 1), [100])
})

test('reject installments below 1 EGP each', () => {
  assert.throws(() => splitInstallments(100, 3), /at least 1 EGP/)
  assert.throws(() => splitInstallments(200, 3), /at least 1 EGP/)
  assert.deepEqual(splitInstallments(300, 3), [100, 100, 100])
})

test('reject invalid split inputs', () => {
  assert.throws(() => splitInstallments(0, 1))
  assert.throws(() => splitInstallments(10_050, 1), /whole Egyptian pounds/)
  assert.throws(() => splitInstallments(1_000, 0))
  assert.throws(() => splitInstallments(1_000, 4))
})

/* ───────────────── custom teacher-defined splits ───────────────── */

test('accept custom installment amounts that add up to the course price', () => {
  const result = validateInstallmentAmounts([500_000, 400_000, 300_000], 1_200_000, 3)
  assert.equal(result.ok, true)
  assert.deepEqual(result.amounts, [500_000, 400_000, 300_000])

  const two = validateInstallmentAmounts([700_000, 500_000], 1_200_000, 2)
  assert.equal(two.ok, true)
  assert.deepEqual(two.amounts, [700_000, 500_000])
})

test('one payment must equal the full course price', () => {
  assert.deepEqual(validateInstallmentAmounts(null, 1_200_000, 1), {
    ok: true,
    amounts: [1_200_000],
  })
  assert.equal(validateInstallmentAmounts([1_200_000], 1_200_000, 1).ok, true)
  assert.equal(validateInstallmentAmounts([1_100_000], 1_200_000, 1).ok, false)
  assert.equal(validateInstallmentAmounts([600_000, 600_000], 1_200_000, 1).ok, false)
})

test('reject custom splits that do not add up to the set price', () => {
  const mismatch = validateInstallmentAmounts([500_000, 400_000], 1_200_000, 2)
  assert.equal(mismatch.ok, false)
  assert.match(mismatch.error, /add up/)

  const short = validateInstallmentAmounts([400_000, 400_000, 400_000], 1_200_000, 2)
  assert.equal(short.ok, false)
})

test('reject invalid custom installment values', () => {
  assert.equal(validateInstallmentAmounts([0, 1_200_000], 1_200_000, 2).ok, false)
  assert.equal(validateInstallmentAmounts([100_050, 1_099_950], 1_200_000, 2).ok, false)
  assert.equal(validateInstallmentAmounts([99, 1_199_901], 1_200_000, 2).ok, false)
  assert.equal(validateInstallmentAmounts('nope', 1_200_000, 2).ok, false)
  assert.equal(validateInstallmentAmounts([600_000, 600_000], 1_200_050, 2).ok, false)
})

/* ───────────────────── transaction codes ───────────────────── */

test('generated payment codes match the public format', () => {
  for (let i = 0; i < 500; i++) {
    const code = generatePaymentCode()
    assert.match(code, /^EMP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    assert.equal(isValidPaymentCode(code), true)
    assert.equal(/[ILOU]/.test(code.slice(4)), false)
  }
})

test('generated payment codes are unique', () => {
  const codes = new Set()
  for (let i = 0; i < 2000; i++) codes.add(generatePaymentCode())
  assert.equal(codes.size, 2000)
})

test('malformed payment codes are rejected', () => {
  assert.equal(isValidPaymentCode(''), false)
  assert.equal(isValidPaymentCode('EMP-1234-5678'), true)
  assert.equal(isValidPaymentCode('EMP-1234-567'), false)
  assert.equal(isValidPaymentCode('EMP-123I-5678'), false)
  assert.equal(isValidPaymentCode('emp-1234-5678'), false)
  assert.equal(isValidPaymentCode(null), false)
})

/* ───────────────────── InstaPay link allowlist ───────────────────── */

test('accept real-shaped InstaPay links', () => {
  for (const link of [
    'https://ipn.eg/S/example/instapay/abc123',
    'https://ipn.eg/S/example/instapay/abc123?x=1',
    'https://pay.ipn.eg/S/example/instapay/abc123',
    'https://instapay.eg/S/example/instapay/abc123',
    'https://links.instapay.eg/pay/abc',
  ]) {
    const result = validateInstapayLink(link)
    assert.equal(result.ok, true, `${link}: ${result.error || ''}`)
    assert.ok(result.value.startsWith('https://'))
  }
})

test('reject non-HTTPS, lookalike and credential hosts', () => {
  for (const link of [
    'http://ipn.eg/S/example/instapay/abc123',
    'https://ipn.eg.evil.com/S/example/instapay/abc123',
    'https://evilipn.eg/S/example/instapay/abc123',
    'https://evil.com/S/example/instapay/abc123',
    'https://user:pass@ipn.eg/S/example/instapay/abc123',
    'https://ipn.eg@evil.com/S/example/instapay/abc123',
    'https://ipn.eg:444/S/example/instapay/abc123',
    'javascript:alert(1)',
    'ftp://ipn.eg/S/example/instapay/abc123',
  ]) {
    const result = validateInstapayLink(link)
    assert.equal(result.ok, false, link)
    assert.ok(result.error)
  }
})

test('reject empty, non-string and oversized links', () => {
  assert.equal(validateInstapayLink('').ok, false)
  assert.equal(validateInstapayLink(null).ok, false)
  assert.equal(validateInstapayLink('https://ipn.eg/' + 'a'.repeat(501)).ok, false)
})

test('the masked link never contains the full URL', () => {
  const link = 'https://ipn.eg/S/very-secret-handle/instapay/abc123'
  const masked = maskInstapayLink(link)
  assert.match(masked, /^ipn\.eg\/S\/••••••\/…/)
  assert.equal(masked.includes('very-secret-handle'), false)
  assert.equal(masked.includes(link), false)
})

/* ─────────────────── sender phone number on proofs ─────────────────── */

test('normalise the phone number a transfer was sent from', () => {
  assert.equal(normalizeSenderNumber('01012345678'), '01012345678')
  assert.equal(normalizeSenderNumber('0101 234 5678'), '01012345678')
  assert.equal(normalizeSenderNumber('0101-234-5678'), '01012345678')
  assert.equal(normalizeSenderNumber('(010) 1234-5678'), '01012345678')
  assert.equal(normalizeSenderNumber('+20 101 234 5678'), '+201012345678')
  assert.equal(normalizeSenderNumber('+201012345678'), '+201012345678')
})

test('reject missing or malformed sender numbers', () => {
  for (const value of ['', '   ', 'abc', '0101234', '1234567890123456', '+', '0101/234/5678', null, 12345]) {
    assert.equal(validateSenderNumber(value).ok, false, String(value))
  }
  assert.equal(validateSenderNumber('01012345678').ok, true)
  assert.equal(validateSenderNumber('+201012345678').value, '+201012345678')
  assert.ok(validateSenderNumber('01012345678').value)
})

/* ───────────────────── course access rule ───────────────────── */

const pay = (id, no, status, dueAt) => ({ id, installment_no: no, status, due_at: dueAt })

test('access requires the first installment to be confirmed or waived', () => {
  const now = Date.now()
  assert.equal(computeCourseAccess([pay(1, 1, 'awaiting_payment', now)], now).allowed, false)
  assert.equal(computeCourseAccess([pay(1, 1, 'submitted', now)], now).allowed, false)
  assert.equal(computeCourseAccess([pay(1, 1, 'confirmed', now), pay(2, 2, 'awaiting_payment', now + DAY_MS)], now).allowed, true)
  assert.equal(computeCourseAccess([pay(1, 1, 'waived', now), pay(2, 2, 'awaiting_payment', now + DAY_MS)], now).allowed, true)
})

test('a later installment within the 14-day grace period keeps access', () => {
  const now = Date.now()
  const rows = [pay(1, 1, 'confirmed', now - 60 * DAY_MS), pay(2, 2, 'awaiting_payment', now - 14 * DAY_MS)]
  const access = computeCourseAccess(rows, now)
  assert.equal(access.allowed, true)
  assert.equal(access.locked, false)
})

test('a later installment more than 14 days overdue locks the course', () => {
  const now = Date.now()
  const rows = [pay(1, 1, 'confirmed', now - 60 * DAY_MS), pay(2, 2, 'awaiting_payment', now - 15 * DAY_MS)]
  const access = computeCourseAccess(rows, now)
  assert.equal(access.allowed, false)
  assert.equal(access.locked, true)
  assert.equal(access.paymentId, 2)
})

test('a submitted installment keeps access past the grace period until rejected', () => {
  const now = Date.now()
  const rows = [pay(1, 1, 'confirmed', now - 90 * DAY_MS), pay(2, 2, 'submitted', now - 30 * DAY_MS)]
  assert.equal(computeCourseAccess(rows, now).allowed, true)

  const rejected = [pay(1, 1, 'confirmed', now - 90 * DAY_MS), pay(2, 2, 'rejected', now - 14 * DAY_MS)]
  assert.equal(computeCourseAccess(rejected, now).allowed, true) // still within 14 days
  const rejectedOld = [pay(1, 1, 'confirmed', now - 90 * DAY_MS), pay(2, 2, 'rejected', now - 16 * DAY_MS)]
  assert.equal(computeCourseAccess(rejectedOld, now).locked, true)
})

test('confirmed and waived later installments never lock access', () => {
  const now = Date.now()
  const rows = [
    pay(1, 1, 'confirmed', now - 90 * DAY_MS),
    pay(2, 2, 'waived', now - 30 * DAY_MS),
    pay(3, 3, 'confirmed', now - 60 * DAY_MS),
  ]
  assert.equal(computeCourseAccess(rows, now).allowed, true)
})

/* ───────────────────── reminder stages ───────────────────── */

test('selects each reminder stage once, in order', () => {
  const due = Date.UTC(2026, 0, 20)
  const at = (days) => due + days * DAY_MS
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(-4) }), null)
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(-3) }), 'due_3d')
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(0) }), 'due_0d')
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(7) }), 'overdue_7d')
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(13) }), 'overdue_13d')
  assert.equal(selectReminderStage({ dueAt: due, status: 'awaiting_payment', now: at(14) }), 'locked')
})

test('skips stages already sent and never repeats', () => {
  const due = Date.UTC(2026, 0, 20)
  const at = (days) => due + days * DAY_MS
  assert.equal(
    selectReminderStage({
      dueAt: due,
      status: 'awaiting_payment',
      now: at(0),
      sentStages: ['due_3d'],
    }),
    'due_0d',
  )
  assert.equal(
    selectReminderStage({
      dueAt: due,
      status: 'awaiting_payment',
      now: at(14),
      sentStages: ['due_3d', 'due_0d', 'overdue_7d', 'overdue_13d', 'locked'],
    }),
    null,
  )
})

test('no reminders after the payment is submitted or settled', () => {
  const due = Date.UTC(2026, 0, 20)
  const now = due + 20 * DAY_MS
  for (const status of ['submitted', 'confirmed', 'waived', 'refunded']) {
    assert.equal(selectReminderStage({ dueAt: due, status, now }), null)
  }
})
