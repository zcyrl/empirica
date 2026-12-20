/**
 * InstaPay course payments — pure helpers shared by the API, the jobs worker
 * and the unit tests. No D1, fetch or DOM access lives in this file.
 *
 * Money is always integer piastres (1 EGP = 100). Course prices are whole EGP,
 * so installment parts are whole EGP too.
 */

export const DAY_MS = 86_400_000
export const PAYMENT_GRACE_DAYS = 14
export const MAX_INSTAPAY_LINK_LENGTH = 500
export const MAX_INSTALLMENTS = 3
export const INSTALLMENT_INTERVALS = Object.freeze([14, 30, 60])

/**
 * Hosts a teacher may paste as their InstaPay payment link. Keep this as the
 * single allowlist so the owner can extend it in one place. Subdomains of each
 * host are accepted; lookalikes such as `ipn.eg.evil.com` are not.
 */
export const INSTAPAY_ALLOWED_HOSTS = Object.freeze(['ipn.eg', 'instapay.eg'])

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const PAYMENT_CODE_RE = /^EMP-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Split a whole-EGP total into `count` whole-EGP parts. The remainder (in
 * piastres) goes on the FIRST installment.
 *
 *   12,000 EGP / 3 → 4,000 / 4,000 / 4,000
 *   10,000 EGP / 3 → 3,334 / 3,333 / 3,333
 *
 * Throws when the total or count is invalid, or when any part would be less
 * than 1 EGP. `totalMinor` must be a positive safe integer multiple of 100.
 */
export function splitInstallments(totalMinor, count) {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('Total must be a positive whole number of piastres.')
  }
  if (totalMinor % 100 !== 0) {
    throw new Error('Course prices must be whole Egyptian pounds.')
  }
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
    throw new Error(`Installments must be between 1 and ${MAX_INSTALLMENTS}.`)
  }
  const baseMinor = Math.floor(totalMinor / count / 100) * 100
  if (baseMinor < 100) {
    throw new Error('Each installment must be at least 1 EGP.')
  }
  const remainder = totalMinor - baseMinor * count
  const parts = new Array(count).fill(baseMinor)
  parts[0] += remainder
  return parts
}

/**
 * Validate a teacher-defined schedule (integer piastres). For one payment the
 * only valid amount is the full price. For 2–3 payments every amount must be
 * a whole EGP value of at least 1 EGP and the sum must equal the course price
 * exactly — this is the server-side authority for the custom-split UI.
 */
export function validateInstallmentAmounts(amounts, totalMinor, count) {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0 || totalMinor % 100 !== 0) {
    return { ok: false, error: 'The course price must be a positive whole number of EGP.' }
  }
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_INSTALLMENTS) {
    return { ok: false, error: `Installments must be between 1 and ${MAX_INSTALLMENTS}.` }
  }
  if (count === 1) {
    if (amounts == null) return { ok: true, amounts: [totalMinor] }
    if (!Array.isArray(amounts) || amounts.length !== 1) {
      return { ok: false, error: 'A single payment must contain exactly one amount.' }
    }
    if (amounts[0] !== totalMinor) {
      return {
        ok: false,
        error: 'A single payment must equal the full course price.',
      }
    }
    return { ok: true, amounts: [totalMinor] }
  }

  if (!Array.isArray(amounts) || amounts.length !== count) {
    return { ok: false, error: `Enter exactly ${count} installment amounts.` }
  }
  let sum = 0
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount) || amount < 100 || amount % 100 !== 0) {
      return {
        ok: false,
        error: 'Each installment must be a whole number of EGP, at least 1 EGP.',
      }
    }
    sum += amount
  }
  if (sum !== totalMinor) {
    return {
      ok: false,
      error: `The installments add up to ${sum / 100} EGP, but the course price is ${totalMinor / 100} EGP.`,
    }
  }
  return { ok: true, amounts: [...amounts] }
}

/** A random `EMP-XXXX-XXXX` code (Crockford Base32, 40 bits of entropy). */
export function generatePaymentCode(randomBytes) {
  const bytes = randomBytes || crypto.getRandomValues(new Uint8Array(8))
  let out = ''
  for (let i = 0; i < 8; i++) out += CROCKFORD[bytes[i] % 32]
  return `EMP-${out.slice(0, 4)}-${out.slice(4)}`
}

export function isValidPaymentCode(code) {
  return typeof code === 'string' && PAYMENT_CODE_RE.test(code)
}

/**
 * Validate a teacher's InstaPay payment link.
 * HTTPS only, allowlisted hosts (and their subdomains), no credentials, no
 * odd ports, max 500 characters.
 */
export function validateInstapayLink(value) {
  if (typeof value !== 'string') return { ok: false, error: 'Paste your InstaPay payment link.' }
  const raw = value.trim()
  if (!raw) return { ok: false, error: 'Paste your InstaPay payment link.' }
  if (raw.length > MAX_INSTAPAY_LINK_LENGTH) {
    return { ok: false, error: `The link must be ${MAX_INSTAPAY_LINK_LENGTH} characters or fewer.` }
  }
  // URLs never contain whitespace or control characters; reject them before
  // the parser has a chance to silently normalise something weird.
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) {
    return { ok: false, error: 'The link contains invalid characters.' }
  }

  let url
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: 'That is not a valid URL.' }
  }

  if (url.protocol !== 'https:') {
    return { ok: false, error: 'The InstaPay link must start with https://.' }
  }
  if (url.username || url.password) {
    return { ok: false, error: 'The link must not contain a username or password.' }
  }
  if (url.port) {
    return { ok: false, error: 'The link must not use a custom port.' }
  }

  const hostname = url.hostname.toLowerCase()
  const allowed = INSTAPAY_ALLOWED_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  )
  if (!allowed) {
    return {
      ok: false,
      error: `The link host must be ${INSTAPAY_ALLOWED_HOSTS.join(' or ')} (or a subdomain).`,
    }
  }

  return { ok: true, value: url.toString() }
}

/**
 * Normalise the phone number the payer transferred from. Accepts spaces,
 * dashes, dots, parentheses and an optional leading `+`; returns `+<digits>`
 * for international numbers and the plain local digits otherwise. Returns null
 * for anything that is not 8–15 digits.
 */
export const MIN_SENDER_NUMBER_DIGITS = 8
export const MAX_SENDER_NUMBER_DIGITS = 15

export function normalizeSenderNumber(value) {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw || raw.length > 32) return null
  const compact = raw.replace(/[\s().-]/g, '')
  if (!/^\+?\d+$/.test(compact)) return null
  const hasPlus = compact.startsWith('+')
  const digits = hasPlus ? compact.slice(1) : compact
  if (digits.length < MIN_SENDER_NUMBER_DIGITS || digits.length > MAX_SENDER_NUMBER_DIGITS) {
    return null
  }
  return hasPlus ? `+${digits}` : digits
}

/**
 * Validate the sender phone number submitted with an InstaPay screenshot.
 * Required: the teacher/admin needs it to match the transfer to the payer.
 */
export function validateSenderNumber(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return { ok: false, error: 'Enter the phone number you transferred from.' }
  }
  const normalized = normalizeSenderNumber(value)
  if (!normalized) {
    return {
      ok: false,
      error: 'Enter a valid phone number (8–15 digits, optionally starting with +).',
    }
  }
  return { ok: true, value: normalized }
}

/**
 * A non-reversible-looking display mask, e.g. `ipn.eg/S/••••••/…a1b2`.
 * The full link is never returned to any client.
 */
export function maskInstapayLink(link) {
  try {
    const url = new URL(String(link))
    const segments = url.pathname.split('/').filter(Boolean)
    const tailSource = `${url.pathname}${url.search}`.replace(/\/+$/, '')
    const tail = tailSource.length >= 10 ? tailSource.slice(-4) : ''
    const first = segments[0] || ''
    const maskedPath = first
      ? `/${first.slice(0, 12)}/••••••${tail ? `/…${tail}` : ''}`
      : `/••••••${tail ? `/…${tail}` : ''}`
    return `${url.hostname}${maskedPath}`.slice(0, 160)
  } catch {
    return '••••••'
  }
}

/**
 * The single course-access rule for paid plans.
 *
 * Access requires:
 *   1. installment 1 is confirmed or waived; and
 *   2. no later installment is more than 14 days past its due date while it is
 *      not submitted / confirmed / waived.
 *
 * A submitted (not yet confirmed) payment keeps access during the grace
 * period and beyond, until the teacher rejects it — a teacher cannot silently
 * lock a student who did pay and upload a proof.
 */
export function computeCourseAccess(payments, now = Date.now(), graceDays = PAYMENT_GRACE_DAYS) {
  if (!Array.isArray(payments) || payments.length === 0) {
    return { allowed: false, locked: false, reason: 'no_payments', paymentId: null }
  }
  const rows = [...payments].sort(
    (a, b) => Number(a.installment_no) - Number(b.installment_no),
  )
  const first = rows[0]
  const firstPaid = first && (first.status === 'confirmed' || first.status === 'waived')
  if (!firstPaid) {
    return {
      allowed: false,
      locked: false,
      reason: 'first_unconfirmed',
      paymentId: first?.id ?? null,
      installmentNo: first?.installment_no ?? 1,
    }
  }

  for (const row of rows.slice(1)) {
    if (['submitted', 'confirmed', 'waived'].includes(row.status)) continue
    const overdueBy = now - Number(row.due_at)
    if (overdueBy > graceDays * DAY_MS) {
      return {
        allowed: false,
        locked: true,
        reason: 'overdue',
        paymentId: row.id ?? null,
        installmentNo: row.installment_no,
        overdueDays: Math.floor(overdueBy / DAY_MS),
      }
    }
  }

  return { allowed: true, locked: false, reason: 'ok', paymentId: null }
}

/**
 * Reminder ladder, measured from the installment due date. Each stage is sent
 * at most once (payment_reminders has PK (payment_id, stage)).
 */
export const REMINDER_STAGES = Object.freeze([
  { stage: 'due_3d', offsetDays: -3 },
  { stage: 'due_0d', offsetDays: 0 },
  { stage: 'overdue_7d', offsetDays: 7 },
  { stage: 'overdue_13d', offsetDays: 13 },
  { stage: 'locked', offsetDays: 14 },
])

/**
 * Pick the newest reminder whose threshold has passed and that has not been
 * sent yet. Returns null when the payment is settled, submitted, or nothing is
 * due. This deliberately sends one catch-up stage rather than spamming every
 * missed stage after a long outage.
 *
 * @param {{ dueAt: number, status: string, now?: number, sentStages?: string[] }} input
 */
export function selectReminderStage({ dueAt, status, now = Date.now(), sentStages = [] }) {
  if (!['awaiting_payment', 'rejected'].includes(status)) return null
  const due = Number(dueAt)
  if (!Number.isFinite(due)) return null
  const sent = new Set(Array.isArray(sentStages) ? sentStages : [])
  let chosen = null
  for (const definition of REMINDER_STAGES) {
    const at = due + definition.offsetDays * DAY_MS
    if (now >= at && !sent.has(definition.stage)) chosen = definition.stage
  }
  return chosen
}

/** Plain-language EGP amount, e.g. `EGP 3,334` or `EGP 1,234.50`. */
export function formatEgpMinor(minor) {
  const egp = Number(minor) / 100
  if (!Number.isFinite(egp)) return 'EGP 0'
  return `EGP ${egp.toLocaleString('en-EG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`
}

/** Due date text in the time zone people actually read (Africa/Cairo). */
export function formatCairoDate(ts) {
  try {
    return new Date(Number(ts)).toLocaleDateString('en-GB', {
      timeZone: 'Africa/Cairo',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return new Date(Number(ts)).toISOString().slice(0, 10)
  }
}

/** Kept for callers that want to assert the shape before D1 work. */
export function isPaymentStatus(value) {
  return ['awaiting_payment', 'submitted', 'confirmed', 'rejected', 'refunded', 'waived'].includes(value)
}

// Keep `isPlainObject` available for small validation helpers without pulling
// a second utility file into the jobs worker bundle.
export { isPlainObject }

/* ───────────────────── payment screenshot lock ───────────────────── */

/** How long after first sending a screenshot the student may swap it for the
 *  right one. After that it stays locked until the teacher rejects it, so a
 *  teacher never confirms a screenshot that changed after they reviewed it. */
export const PROOF_REPLACE_WINDOW_MS = 30 * 60 * 1000

/** Whether a student may (re)upload a screenshot for a payment right now. */
export function proofUploadState({ status, submittedAt, now = Date.now() }) {
  if (status === 'awaiting_payment' || status === 'rejected') return { ok: true, replacing: false }
  if (status === 'submitted') {
    const sent = Number(submittedAt) || 0
    return now - sent <= PROOF_REPLACE_WINDOW_MS
      ? { ok: true, replacing: true }
      : { ok: false, reason: 'locked' }
  }
  return { ok: false, reason: 'settled' }
}

/** When a sent screenshot stops being replaceable, or null. */
export function proofReplaceUntil({ status, submittedAt }) {
  return status === 'submitted' && submittedAt ? Number(submittedAt) + PROOF_REPLACE_WINDOW_MS : null
}

/** The screenshot version a teacher saw, from a request body, or null. */
export function parseSeenProofAt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

/** A confirm applies only to the screenshot the teacher looked at. With no
 *  screenshot on file (manual payment) there is nothing to match. */
export function proofMatchesSeen(currentProofAt, seenProofAt) {
  if (currentProofAt === null || currentProofAt === undefined) return true
  return currentProofAt === seenProofAt
}

/** Step 1 of the upload batch. ?1 now, ?2 ledger ref, ?3 payment id,
 *  ?4 earliest submitted_at still inside the replace window. A replacement
 *  keeps the original submitted_at, so the window cannot be renewed. */
export const SUBMIT_PROOF_STATUS_SQL = `UPDATE course_payments
  SET status = 'submitted',
      submitted_at = CASE WHEN status = 'submitted' THEN submitted_at ELSE ?1 END,
      ledger_ref = ?2, updated_at = ?1
  WHERE id = ?3
    AND (status IN ('awaiting_payment', 'rejected')
         OR (status = 'submitted' AND COALESCE(submitted_at, 0) >= ?4))`

/** Step 2, in the same batch: the screenshot is written only if step 1 just
 *  matched (status submitted, updated_at stamped with this request's time).
 *  ?1 payment id, ?2 data URL, ?3 mime, ?4 size, ?5 sender, ?6 now. */
export const SUBMIT_PROOF_IMAGE_SQL = `INSERT INTO payment_proofs (payment_id, image, mime, size, sender_number, created_at)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6
  WHERE EXISTS (
    SELECT 1 FROM course_payments WHERE id = ?1 AND status = 'submitted' AND updated_at = ?6
  )
  ON CONFLICT (payment_id) DO UPDATE SET
    image = excluded.image, mime = excluded.mime, size = excluded.size,
    sender_number = excluded.sender_number, created_at = excluded.created_at`

/** Teacher confirm. ?1 now, ?2 payment id, ?3 teacher id, ?4 screenshot
 *  version the teacher saw (null when none). */
export const CONFIRM_PAYMENT_SQL = `UPDATE course_payments SET status = 'confirmed', confirmed_at = ?1, updated_at = ?1
  WHERE id = ?2 AND teacher_id = ?3 AND status = 'submitted'
    AND (NOT EXISTS (SELECT 1 FROM payment_proofs WHERE payment_id = ?2)
         OR EXISTS (SELECT 1 FROM payment_proofs WHERE payment_id = ?2 AND created_at = ?4))`
