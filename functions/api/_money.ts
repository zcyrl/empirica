/**
 * Admin money dashboard — server side.
 *
 * Security model
 *  - Only admins reach this (checked by the /api/admin gate in [[route]].ts),
 *    and every money endpoint additionally requires a **step-up unlock**: the
 *    admin re-enters their password and that session may read money data for
 *    15 minutes (`admin_stepup`, keyed by the hashed session id). Another
 *    device, a stolen cookie without the password, or an expired unlock gets 423.
 *  - Unlock attempts are rate-limited (5 per 15 minutes) and audited, as are
 *    unlocks, manual entries, status changes, imports and CSV exports.
 *  - Responses are JSON with `no-store`; CSV exports are formula-injection safe.
 *  - The ledger itself is append-only (see _ledger.ts and the migration).
 */

import { liveKitConfig, livekitRoomApi, type Env } from './[[route]]'
import { ensureHomeworkSchema } from './_homework'
import { notesStub } from './_notes'
import {
  FREE_POOL_LIMITS,
  INFRA_UNIT_RATES,
  PLAN_ORDER,
  USD_TO_EGP,
  calculatePlanQuote,
  normalizeConferenceMode,
  normalizeStudentTier,
} from './_room-plans.js'
import {
  LEDGER_KINDS,
  LEDGER_METHODS,
  LEDGER_PARTIES,
  LEDGER_STATUSES,
  recordLedger,
  recordLedgerSafe,
  setLedgerStatus,
  type LedgerKind,
  type LedgerMethod,
  type LedgerPartyType,
  type LedgerStatus,
} from './_ledger'

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => Response

const STEPUP_MS = 15 * 60 * 1000
const DAY = 86_400_000
const MAX_SUMMARY_ROWS = 50_000

interface MoneyUser {
  id: string
  is_admin: number
  session_id: string
  password_hash: string
  salt: string
}

export interface MoneyCtx {
  request: Request
  env: Env
  path: string
  method: string
  user: MoneyUser
  json: Json
  readJson: <T>(r: Request) => Promise<T>
  checkRate: (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>
  verifyPassword: (password: string, stored: string, salt: string) => Promise<{ ok: boolean }>
  audit: (action: string, target?: string | null, detail?: string | null) => Promise<void>
  proofBytesFromDataUrl: (dataUrl: string, mime: string) => { body: ArrayBuffer; ext: string } | null
  plans: Record<string, { priceEgp: number; label: string }>
}

/* ───────────────────────────── names ───────────────────────────── */

const personName = (u: {
  display_name?: string | null
  first_name?: string | null
  last_name?: string | null
  email?: string | null
}) => u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.email || '').split('@')[0] || 'User'

async function studentLabel(env: Env, userId: string) {
  const u = await env.DB.prepare(
    'SELECT display_name, first_name, last_name, email, student_code FROM users WHERE id = ?1',
  )
    .bind(userId)
    .first<{ display_name: string | null; first_name: string | null; last_name: string | null; email: string; student_code: string | null }>()
  if (!u) return 'Deleted user'
  return u.student_code ? `${personName(u)} (${u.student_code})` : personName(u)
}

/* ─────────────────────── hooks for existing flows ─────────────────────── */

/** Therapy: client → therapist. Pending when the client says they paid, confirmed when the therapist confirms. */
export async function ledgerTherapyPayment(env: Env, requestId: number, status: 'pending' | 'confirmed', actorId: string) {
  try {
    const r = await env.DB.prepare(
      `SELECT tr.id, tr.user_id, tr.price_egp, tr.payment_reference, tr.therapist_id, th.name AS therapist_name,
              COALESCE(tr.payment_confirmed_at, tr.paid_at, tr.updated_at) AS at
       FROM therapy_requests tr JOIN therapists th ON th.id = tr.therapist_id WHERE tr.id = ?1`,
    )
      .bind(requestId)
      .first<{ id: number; user_id: string; price_egp: number | null; payment_reference: string | null; therapist_id: number; therapist_name: string; at: number }>()
    if (!r || !r.price_egp || r.price_egp <= 0) return
    const rec = await recordLedger(env, {
      kind: 'therapy_payment',
      amountMinor: Math.round(r.price_egp * 100),
      from: { type: 'student', id: r.user_id, label: await studentLabel(env, r.user_id) },
      to: { type: 'therapist', id: r.therapist_id, label: r.therapist_name },
      method: 'manual',
      status,
      source: { type: 'therapy_request', id: r.id },
      reference: r.payment_reference,
      note: 'Therapy session',
      occurredAt: r.at || Date.now(),
      createdBy: actorId,
    })
    if (!rec.created && status === 'confirmed')
      await setLedgerStatus(env, { id: rec.id }, 'confirmed', actorId, 'Therapist confirmed payment')
  } catch (err) {
    console.error('Ledger therapy hook failed:', err)
  }
}

/** Room plan: teacher → platform, once a paid plan is active. Keyed by plan start, so re-saving is harmless. */
export async function ledgerPlanPayment(
  env: Env,
  teacherId: number,
  plans: MoneyCtx['plans'],
  actorId: string,
) {
  try {
    const t = await env.DB.prepare(
      'SELECT id, name, plan, conference_mode, student_tier, plan_started_at, plan_expires_at, room_status FROM teachers WHERE id = ?1',
    )
      .bind(teacherId)
      .first<{
        id: number
        name: string
        plan: string | null
        conference_mode: string | null
        student_tier: string | null
        plan_started_at: number | null
        plan_expires_at: number | null
        room_status: string
      }>()
    const plan =
      t?.plan && PLAN_ORDER.includes(t.plan)
        ? calculatePlanQuote(
            t.plan,
            normalizeStudentTier(t.student_tier),
            normalizeConferenceMode(t.conference_mode),
          )
        : t?.plan
          ? plans[t.plan]
          : null
    if (!t || !plan || plan.priceEgp <= 0 || t.room_status !== 'active' || !t.plan_started_at) return
    const existingInstaPay = await env.DB.prepare(
      `SELECT 1 FROM room_plan_payments
       WHERE teacher_id = ?1 AND status = 'confirmed'
         AND (
           (?2 IS NOT NULL AND activated_expires_at = ?2)
           OR activated_started_at = ?3
           OR (confirmed_at IS NOT NULL AND ABS(confirmed_at - ?3) < 86400000)
         )
       LIMIT 1`,
    )
      .bind(t.id, t.plan_expires_at, t.plan_started_at)
      .first()
      .catch(() => null)
    if (existingInstaPay) return
    const existingLedgerInstaPay = await env.DB.prepare(
      "SELECT 1 FROM ledger_entries WHERE source_type = 'room_plan_payment' AND teacher_id = ?1 AND occurred_at = ?2 LIMIT 1",
    )
      .bind(t.id, t.plan_started_at)
      .first()
    if (existingLedgerInstaPay) return
    await recordLedgerSafe(env, {
      kind: 'plan_payment',
      amountMinor: plan.priceEgp * 100,
      from: { type: 'teacher', id: t.id, label: t.name },
      to: { type: 'platform', label: 'Empirica' },
      method: 'manual',
      status: 'confirmed',
      source: { type: 'teacher_plan', id: `${t.id}:${t.plan_started_at}` },
      teacherId: t.id,
      note: `${plan.label} room plan`,
      occurredAt: t.plan_started_at,
      createdBy: actorId,
    })
  } catch (err) {
    console.error('Ledger plan hook failed:', err)
  }
}

/** Import money that already happened before the ledger existed. Idempotent. */
export async function syncLedger(env: Env, plans: MoneyCtx['plans'], actorId: string) {
  const counts = { enrollments: 0, therapy: 0, plans: 0 }

  const { results: enrolls } = await env.DB.prepare(
    `SELECT e.id, e.user_id, e.course_id, e.price_paid, e.created_at, c.name AS course_name,
            t.id AS teacher_id, t.name AS teacher_name
     FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN teachers t ON t.id = c.teacher_id
     WHERE e.price_paid > 0 LIMIT 5000`,
  ).all<{ id: number; user_id: string; course_id: number; price_paid: number; created_at: number; course_name: string; teacher_id: number; teacher_name: string }>()
  for (const e of enrolls || []) {
    const rec = await recordLedgerSafe(env, {
      kind: 'course_payment',
      amountMinor: Math.round(e.price_paid * 100),
      from: { type: 'student', id: e.user_id, label: await studentLabel(env, e.user_id) },
      to: { type: 'teacher', id: e.teacher_id, label: e.teacher_name },
      method: 'manual',
      status: 'confirmed',
      source: { type: 'enrollment', id: e.id },
      courseId: e.course_id,
      teacherId: e.teacher_id,
      note: `Enrollment · ${e.course_name}`,
      occurredAt: e.created_at,
      createdBy: actorId,
    })
    if (rec?.created) counts.enrollments++
  }

  const { results: therapy } = await env.DB.prepare(
    `SELECT id, status FROM therapy_requests
     WHERE price_egp > 0 AND status IN ('payment_review', 'paid', 'completed') LIMIT 5000`,
  ).all<{ id: number; status: string }>()
  for (const r of therapy || []) {
    const before = await env.DB.prepare(
      "SELECT 1 FROM ledger_entries WHERE source_type = 'therapy_request' AND source_id = ?1",
    )
      .bind(String(r.id))
      .first()
    await ledgerTherapyPayment(env, r.id, r.status === 'payment_review' ? 'pending' : 'confirmed', actorId)
    if (!before) counts.therapy++
  }

  const { results: teachers } = await env.DB.prepare(
    "SELECT id FROM teachers WHERE room_status = 'active' AND plan IN ('monthly', 'quarterly', 'yearly') AND plan_started_at IS NOT NULL",
  ).all<{ id: number }>()
  for (const t of teachers || []) {
    const before = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ledger_entries WHERE source_type = 'teacher_plan' AND teacher_id = ?1",
    )
      .bind(t.id)
      .first<{ n: number }>()
    await ledgerPlanPayment(env, t.id, plans, actorId)
    const after = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM ledger_entries WHERE source_type = 'teacher_plan' AND teacher_id = ?1",
    )
      .bind(t.id)
      .first<{ n: number }>()
    counts.plans += (after?.n ?? 0) - (before?.n ?? 0)
  }

  try {
    const { results: roomPays } = await env.DB.prepare(
      `SELECT id, teacher_id, teacher_name, plan_key, conference_mode, student_tier, amount_minor, code,
              confirmed_at, created_at
       FROM room_plan_payments WHERE status = 'confirmed' LIMIT 5000`,
    ).all<{
      id: number
      teacher_id: number
      teacher_name: string
      plan_key: string
      conference_mode: string | null
      student_tier: string | null
      amount_minor: number
      code: string
      confirmed_at: number | null
      created_at: number
    }>()
    for (const rp of roomPays || []) {
      const q = calculatePlanQuote(
        PLAN_ORDER.includes(rp.plan_key) ? rp.plan_key : 'monthly',
        normalizeStudentTier(rp.student_tier),
        normalizeConferenceMode(rp.conference_mode),
      )
      const rec = await recordLedgerSafe(env, {
        kind: 'plan_payment',
        amountMinor: rp.amount_minor,
        from: { type: 'teacher', id: rp.teacher_id, label: rp.teacher_name },
        to: { type: 'platform', label: 'Empirica' },
        method: 'instapay',
        status: 'confirmed',
        source: { type: 'room_plan_payment', id: rp.id },
        reference: rp.code,
        teacherId: rp.teacher_id,
        note: `${q.label} room plan (${q.studentTierLabel})`,
        occurredAt: rp.confirmed_at || rp.created_at,
        createdBy: actorId,
      })
      if (rec?.created) counts.plans++
    }
  } catch {
    // Migration 2026-11-13-room-tiers-and-usage may not exist on older environments.
  }

  return counts
}

/* ───────────────────────────── helpers ───────────────────────────── */

interface EntryRow {
  id: number
  ref: string
  kind: LedgerKind
  amount_minor: number
  currency: string
  from_type: LedgerPartyType
  from_id: string | null
  from_label: string
  to_type: LedgerPartyType
  to_id: string | null
  to_label: string
  method: LedgerMethod
  status: LedgerStatus
  source_type: string | null
  source_id: string | null
  reference: string | null
  course_id: number | null
  teacher_id: number | null
  note: string | null
  created_by: string | null
  occurred_at: number
  created_at: number
  updated_at: number
}

const mapEntry = (r: EntryRow) => ({
  id: r.id,
  ref: r.ref,
  kind: r.kind,
  amountMinor: r.amount_minor,
  currency: r.currency,
  from: { type: r.from_type, id: r.from_id, label: r.from_label },
  to: { type: r.to_type, id: r.to_id, label: r.to_label },
  method: r.method,
  status: r.status,
  source: r.source_type ? { type: r.source_type, id: r.source_id } : null,
  reference: r.reference,
  courseId: r.course_id,
  teacherId: r.teacher_id,
  note: r.note,
  createdBy: r.created_by,
  occurredAt: r.occurred_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const ENTRY_COLS = `id, ref, kind, amount_minor, currency, from_type, from_id, from_label, to_type, to_id, to_label,
  method, status, source_type, source_id, reference, course_id, teacher_id, note, created_by, occurred_at, created_at, updated_at`

function parsePositiveIntId(v: string | null | undefined): number | null {
  const n = Number(v)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

async function fetchProofMeta(
  env: Env,
  table: 'room_plan_payment_proofs' | 'payment_proofs',
  ids: number[],
) {
  const found = new Map<number, string | null>()
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80)
    if (chunk.length === 0) continue
    try {
      const ph = chunk.map((_, idx) => `?${idx + 1}`).join(',')
      const { results } = await env.DB.prepare(
        `SELECT payment_id, sender_number FROM ${table} WHERE payment_id IN (${ph})`,
      )
        .bind(...chunk)
        .all<{ payment_id: number; sender_number: string | null }>()
      for (const row of results || []) found.set(row.payment_id, row.sender_number ?? null)
    } catch {
      break
    }
  }
  return found
}

async function enrichEntriesProof(env: Env, rows: EntryRow[]) {
  const roomIds = new Set<number>()
  const courseIds = new Set<number>()
  for (const r of rows) {
    const pid = parsePositiveIntId(r.source_id)
    if (!pid) continue
    if (r.source_type === 'room_plan_payment') roomIds.add(pid)
    else if (r.source_type === 'course_payment') courseIds.add(pid)
  }
  const [roomProofs, courseProofs] = await Promise.all([
    roomIds.size > 0
      ? fetchProofMeta(env, 'room_plan_payment_proofs', [...roomIds])
      : Promise.resolve(new Map<number, string | null>()),
    courseIds.size > 0
      ? fetchProofMeta(env, 'payment_proofs', [...courseIds])
      : Promise.resolve(new Map<number, string | null>()),
  ])
  return rows.map((r) => {
    const pid = parsePositiveIntId(r.source_id)
    const proofs =
      r.source_type === 'room_plan_payment'
        ? roomProofs
        : r.source_type === 'course_payment'
          ? courseProofs
          : null
    const hasProof = !!pid && !!proofs?.has(pid)
    return {
      ...mapEntry(r),
      hasProof,
      senderNumber: hasProof && proofs ? (proofs.get(pid!) ?? null) : null,
    }
  })
}

async function fetchProofBySource(
  env: Env,
  sourceType: string | null | undefined,
  sourceId: string | number | null | undefined,
): Promise<{ image: string; mime: string } | null> {
  const pid = typeof sourceId === 'number' ? (Number.isSafeInteger(sourceId) && sourceId > 0 ? sourceId : null) : parsePositiveIntId(sourceId)
  if (!pid) return null
  const table =
    sourceType === 'room_plan_payment'
      ? 'room_plan_payment_proofs'
      : sourceType === 'course_payment'
        ? 'payment_proofs'
        : null
  if (!table) return null
  try {
    const row = await env.DB.prepare(`SELECT image, mime FROM ${table} WHERE payment_id = ?1`)
      .bind(pid)
      .first<{ image: string; mime: string }>()
    return row ?? null
  } catch {
    return null
  }
}

function serveProofResponse(
  ctx: MoneyCtx,
  proof: { image: string; mime: string } | null,
  filenamePrefix: string,
  id: number,
): Response {
  if (!proof) return ctx.json({ error: 'No payment screenshot uploaded.' }, 404)
  const decoded = ctx.proofBytesFromDataUrl(proof.image, proof.mime)
  if (!decoded) return ctx.json({ error: 'Payment screenshot unavailable.' }, 404)
  return new Response(decoded.body, {
    headers: {
      'content-type': proof.mime,
      'content-security-policy': "default-src 'none'",
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename="${filenamePrefix}-${id}.${decoded.ext}"`,
    },
  })
}

/** Money that actually moved: confirmed, plus refunded (it moved, then moved back via a refund entry). */
const COUNTED = "status IN ('confirmed', 'refunded')"

function range(url: URL) {
  const now = Date.now()
  // Default end is a day ahead so anything dated "today" is always included.
  const to = Math.min(Number(url.searchParams.get('to')) || now + DAY, now + DAY)
  const fromRaw = Number(url.searchParams.get('from'))
  const from = Number.isFinite(fromRaw) && fromRaw > 0 ? fromRaw : 0
  return { from: Math.max(0, Math.min(from, to)), to }
}

/** Shared WHERE for list/export filters. Every value is bound, never interpolated. */
function filters(url: URL) {
  const { from, to } = range(url)
  const where: string[] = ['occurred_at >= ?', 'occurred_at <= ?']
  const args: (string | number)[] = [from, to]
  const kind = url.searchParams.get('kind')
  if (kind && LEDGER_KINDS.includes(kind as LedgerKind)) {
    where.push('kind = ?')
    args.push(kind)
  }
  const status = url.searchParams.get('status')
  if (status && LEDGER_STATUSES.includes(status as LedgerStatus)) {
    where.push('status = ?')
    args.push(status)
  }
  const method = url.searchParams.get('method')
  if (method && LEDGER_METHODS.includes(method as LedgerMethod)) {
    where.push('method = ?')
    args.push(method)
  }
  const ptype = url.searchParams.get('partyType')
  const pid = url.searchParams.get('partyId')
  if (ptype && LEDGER_PARTIES.includes(ptype as LedgerPartyType)) {
    if (pid) {
      where.push('((from_type = ? AND from_id = ?) OR (to_type = ? AND to_id = ?))')
      args.push(ptype, pid, ptype, pid)
    } else {
      where.push('(from_type = ? OR to_type = ?)')
      args.push(ptype, ptype)
    }
  }
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80)
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    where.push(
      "(ref LIKE ? ESCAPE '\\' OR from_label LIKE ? ESCAPE '\\' OR to_label LIKE ? ESCAPE '\\' OR reference LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\')",
    )
    args.push(like, like, like, like, like)
  }
  return { sql: where.join(' AND '), args, from, to }
}

const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' })
const bucketKey = (ts: number, monthly: boolean) => {
  const d = cairoDay.format(new Date(ts)) // YYYY-MM-DD
  return monthly ? d.slice(0, 7) : d
}

const csvCell = (v: unknown) => {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // formula-injection guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function parseAmount(v: unknown): number | null {
  const s = typeof v === 'number' ? v.toFixed(2) : typeof v === 'string' ? v.trim().replace(/,/g, '') : ''
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  return minor > 0 ? minor : null
}

/* ───────────────────────────── handler ───────────────────────────── */

/** Bytes in each free storage pool (admin usage meters). */
async function platformStorage(env: Env) {
  await ensureHomeworkSchema(env)
  const res = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(board_bytes), 0) FROM teacher_sessions) AS boards,
            (SELECT COALESCE(SUM(bytes), 0) FROM homework_storage) AS homework`,
  ).all<{ boards: number; homework: number }>()
  let noteBytes = 0
  if (env.NOTES) {
    const { results } = await env.DB.prepare('SELECT id FROM teachers ORDER BY id LIMIT 200').all<{ id: number }>()
    const sizes = await Promise.all(
      (results || []).map(async ({ id }) => {
        try {
          const info = await notesStub(env, id).fetch('https://notes/info')
          return info.ok ? Number(((await info.json()) as { bytes?: number }).bytes) || 0 : 0
        } catch {
          return 0
        }
      }),
    )
    noteBytes = sizes.reduce((a, b) => a + b, 0)
  }
  return {
    boardBytes: res.results[0]?.boards ?? 0,
    homeworkBytes: res.results[0]?.homework ?? 0,
    noteBytes,
    databaseBytes: Number(res.meta.size_after ?? 0),
  }
}

export async function handleAdminMoney(ctx: MoneyCtx): Promise<Response> {
  const { request, env, method, user, json } = ctx
  const url = new URL(request.url)
  const sub = ctx.path.slice('/api/admin/money'.length) || '/'
  const now = Date.now()

  const stepup = await env.DB.prepare(
    "SELECT expires_at FROM admin_stepup WHERE session_id = ?1 AND user_id = ?2 AND scope = 'money'",
  )
    .bind(user.session_id, user.id)
    .first<{ expires_at: number }>()
  const unlockedUntil = stepup && stepup.expires_at > now ? stepup.expires_at : null

  if (sub === '/status' && method === 'GET') return json({ unlocked: !!unlockedUntil, expiresAt: unlockedUntil })

  if (sub === '/unlock' && method === 'POST') {
    if (!(await ctx.checkRate(env, `money-unlock:${user.id}`, 5, 15 * 60 * 1000)))
      return json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429)
    const body = await ctx.readJson<{ password?: string }>(request)
    const password = typeof body.password === 'string' ? body.password : ''
    const { ok } = password ? await ctx.verifyPassword(password, user.password_hash, user.salt) : { ok: false }
    if (!ok) {
      await ctx.audit('money.unlock_failed')
      return json({ error: 'Wrong password.' }, 401)
    }
    const expiresAt = now + STEPUP_MS
    await env.DB.prepare(
      `INSERT INTO admin_stepup (session_id, user_id, scope, expires_at) VALUES (?1, ?2, 'money', ?3)
       ON CONFLICT(session_id) DO UPDATE SET user_id = excluded.user_id, scope = 'money', expires_at = excluded.expires_at`,
    )
      .bind(user.session_id, user.id, expiresAt)
      .run()
    await env.DB.prepare('DELETE FROM admin_stepup WHERE expires_at < ?1').bind(now).run()
    await ctx.audit('money.unlock')
    return json({ unlocked: true, expiresAt })
  }

  if (sub === '/lock' && method === 'POST') {
    await env.DB.prepare('DELETE FROM admin_stepup WHERE session_id = ?1').bind(user.session_id).run()
    return json({ unlocked: false })
  }

  // Everything below requires a fresh step-up unlock on this session.
  if (!unlockedUntil) return json({ error: 'Money data is locked. Confirm your password to continue.', locked: true }, 423)

  /* ---- summary ---- */
  if (sub === '/summary' && method === 'GET') {
    const { from, to } = range(url)
    const { results } = await env.DB.prepare(
      `SELECT kind, status, amount_minor, from_type, from_id, from_label, to_type, to_id, to_label, method, occurred_at
       FROM ledger_entries WHERE occurred_at >= ?1 AND occurred_at <= ?2 ORDER BY occurred_at LIMIT ${MAX_SUMMARY_ROWS}`,
    )
      .bind(from, to)
      .all<Pick<EntryRow, 'kind' | 'status' | 'amount_minor' | 'from_type' | 'from_id' | 'from_label' | 'to_type' | 'to_id' | 'to_label' | 'method' | 'occurred_at'>>()
    const rows = results || []
    const firstTs = rows.length ? rows[0].occurred_at : from || now
    const axisEnd = Math.max(Math.min(to, now), rows.length ? rows[rows.length - 1].occurred_at : 0)
    const spanDays = (axisEnd - Math.max(from, firstTs)) / DAY
    const monthly = spanDays > 120

    const totals = {
      volume: 0,
      platformIn: 0,
      platformOut: 0,
      toTeachers: 0,
      toTherapists: 0,
      toStudents: 0,
      refunds: 0,
      pending: 0,
      pendingCount: 0,
      rejected: 0,
      rejectedCount: 0,
      confirmedCount: 0,
      entries: rows.length,
    }
    const byKind: Record<string, { amount: number; count: number }> = {}
    const byMethod: Record<string, { amount: number; count: number }> = {}
    const flows: Record<string, { from: string; to: string; amount: number; count: number }> = {}
    const series: Record<string, { platformIn: number; platformOut: number; teachers: number; therapists: number; other: number }> = {}
    const teacherIn: Record<string, { label: string; amount: number; count: number }> = {}
    const payers: Record<string, { label: string; type: string; amount: number; count: number }> = {}
    const expenses: Record<string, { label: string; amount: number; count: number }> = {}

    for (const r of rows) {
      if (r.status === 'pending') {
        totals.pending += r.amount_minor
        totals.pendingCount++
        continue
      }
      if (r.status === 'rejected' || r.status === 'void') {
        if (r.status === 'rejected') {
          totals.rejected += r.amount_minor
          totals.rejectedCount++
        }
        continue
      }
      // confirmed or refunded: money moved
      const a = r.amount_minor
      totals.volume += a
      totals.confirmedCount++
      if (r.to_type === 'platform') totals.platformIn += a
      if (r.from_type === 'platform') totals.platformOut += a
      if (r.to_type === 'teacher') totals.toTeachers += a
      if (r.to_type === 'therapist') totals.toTherapists += a
      if (r.to_type === 'student') totals.toStudents += a
      if (r.kind === 'refund') totals.refunds += a
      ;(byKind[r.kind] ??= { amount: 0, count: 0 }).amount += a
      byKind[r.kind].count++
      ;(byMethod[r.method] ??= { amount: 0, count: 0 }).amount += a
      byMethod[r.method].count++
      const fk = `${r.from_type}>${r.to_type}`
      ;(flows[fk] ??= { from: r.from_type, to: r.to_type, amount: 0, count: 0 }).amount += a
      flows[fk].count++
      const b = (series[bucketKey(r.occurred_at, monthly)] ??= { platformIn: 0, platformOut: 0, teachers: 0, therapists: 0, other: 0 })
      if (r.to_type === 'platform') b.platformIn += a
      else if (r.from_type === 'platform') b.platformOut += a
      else if (r.to_type === 'teacher') b.teachers += a
      else if (r.to_type === 'therapist') b.therapists += a
      else b.other += a
      if (r.to_type === 'teacher' && r.to_id) {
        const t = (teacherIn[r.to_id] ??= { label: r.to_label, amount: 0, count: 0 })
        t.amount += a
        t.count++
      }
      if ((r.from_type === 'student' || r.from_type === 'teacher') && r.from_id) {
        const k = `${r.from_type}:${r.from_id}`
        const p = (payers[k] ??= { label: r.from_label, type: r.from_type, amount: 0, count: 0 })
        p.amount += a
        p.count++
      }
      if (r.kind === 'expense') {
        const e = (expenses[r.to_label] ??= { label: r.to_label, amount: 0, count: 0 })
        e.amount += a
        e.count++
      }
    }

    // Fill empty buckets so the chart has a continuous axis.
    const keys: string[] = []
    if (rows.length) {
      const start = Math.max(from, firstTs)
      const step = monthly ? 28 * DAY : DAY
      for (let t = start; t <= axisEnd + step; t += step) {
        const k = bucketKey(Math.min(t, axisEnd), monthly)
        if (!keys.includes(k)) keys.push(k)
      }
    }
    const top = <T extends { amount: number }>(o: Record<string, T>, n: number) =>
      Object.entries(o)
        .map(([id, v]) => ({ id, ...v }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, n)

    return json({
      range: { from, to },
      bucket: monthly ? 'month' : 'day',
      truncated: rows.length >= MAX_SUMMARY_ROWS,
      totals: { ...totals, platformNet: totals.platformIn - totals.platformOut },
      byKind,
      byMethod,
      flows: Object.values(flows).sort((a, b) => b.amount - a.amount),
      series: keys.map((k) => ({ key: k, ...(series[k] ?? { platformIn: 0, platformOut: 0, teachers: 0, therapists: 0, other: 0 }) })),
      topTeachers: top(teacherIn, 6),
      topPayers: top(payers, 6),
      topExpenses: top(expenses, 6),
    })
  }

  /* ---- entries list ---- */
  if (sub === '/entries' && method === 'GET') {
    const f = filters(url)
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50))
    const offset = Math.max(0, Math.min(1_000_000, Number(url.searchParams.get('offset')) || 0))
    const { results } = await env.DB.prepare(
      `SELECT ${ENTRY_COLS} FROM ledger_entries WHERE ${f.sql} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
      .bind(...f.args, limit, offset)
      .all<EntryRow>()
    const totalRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ${COUNTED} THEN amount_minor ELSE 0 END), 0) AS moved
       FROM ledger_entries WHERE ${f.sql}`,
    )
      .bind(...f.args)
      .first<{ n: number; moved: number }>()
    const entries = await enrichEntriesProof(env, results || [])
    return json({ entries, total: totalRow?.n ?? 0, moved: totalRow?.moved ?? 0, limit, offset })
  }

  /* ---- binary payment proof attached to a ledger entry ---- */
  const entryProof = sub.match(/^\/entries\/(\d+)\/proof$/)
  if (entryProof && method === 'GET') {
    const id = Number(entryProof[1])
    const row = await env.DB.prepare(
      'SELECT id, source_type, source_id FROM ledger_entries WHERE id = ?1',
    )
      .bind(id)
      .first<{ id: number; source_type: string | null; source_id: string | null }>()
    if (!row) return json({ error: 'Entry not found.' }, 404)
    const proof = await fetchProofBySource(env, row.source_type, row.source_id)
    return serveProofResponse(ctx, proof, 'ledger-proof', row.id)
  }

  /* ---- one entry with its history ---- */
  const one = sub.match(/^\/entries\/(\d+)$/)
  if (one && method === 'GET') {
    const row = await env.DB.prepare(`SELECT ${ENTRY_COLS} FROM ledger_entries WHERE id = ?1`).bind(Number(one[1])).first<EntryRow>()
    if (!row) return json({ error: 'Entry not found.' }, 404)
    const { results: events } = await env.DB.prepare(
      `SELECT e.from_status, e.to_status, e.note, e.created_at, e.actor_id,
              COALESCE(u.display_name, TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')), u.email) AS actor_name
       FROM ledger_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.entry_id = ?1 ORDER BY e.created_at, e.id`,
    )
      .bind(row.id)
      .all<{ from_status: string | null; to_status: string; note: string | null; created_at: number; actor_id: string | null; actor_name: string | null }>()
    const [entry] = await enrichEntriesProof(env, [row])
    return json({
      entry,
      events: (events || []).map((e) => ({
        from: e.from_status,
        to: e.to_status,
        note: e.note,
        at: e.created_at,
        actor: e.actor_id === 'system' ? 'System' : e.actor_name?.trim() || (e.actor_id ? 'User' : 'System'),
      })),
    })
  }

  /* ---- manual entry (expenses, other income, refunds, payouts, adjustments) ---- */
  if (sub === '/entries' && method === 'POST') {
    const body = await ctx.readJson<{
      kind?: string
      amount?: string | number
      from?: { type?: string; id?: string | null; label?: string }
      to?: { type?: string; id?: string | null; label?: string }
      method?: string
      status?: string
      occurredAt?: number
      reference?: string
      note?: string
    }>(request)
    const manualKinds: LedgerKind[] = ['expense', 'income', 'refund', 'payout', 'adjustment', 'course_payment', 'plan_payment', 'therapy_payment']
    if (!manualKinds.includes(body.kind as LedgerKind)) return json({ error: 'Choose a valid type.' }, 400)
    const amountMinor = parseAmount(body.amount)
    if (!amountMinor) return json({ error: 'Enter an amount like 450 or 450.50.' }, 400)
    const party = (p: typeof body.from) => {
      if (!p || !LEDGER_PARTIES.includes(p.type as LedgerPartyType)) return null
      const label = typeof p.label === 'string' ? p.label.trim().slice(0, 160) : ''
      if (p.type === 'platform') return { type: 'platform' as const, id: null, label: 'Empirica' }
      if (!label) return null
      const id = typeof p.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(p.id) ? p.id : null
      return { type: p.type as LedgerPartyType, id, label }
    }
    const from = party(body.from)
    const to = party(body.to)
    if (!from || !to) return json({ error: 'Choose who paid and who received, with a name.' }, 400)
    if (from.type === to.type && from.id === to.id && from.label === to.label)
      return json({ error: 'The payer and the receiver must be different.' }, 400)
    const occurredAt = Number(body.occurredAt)
    if (!Number.isFinite(occurredAt) || occurredAt < Date.UTC(2020, 0, 1) || occurredAt > now + DAY)
      return json({ error: 'Choose a valid date.' }, 400)
    const status = (body.status === 'pending' ? 'pending' : 'confirmed') as LedgerStatus
    const methodVal = LEDGER_METHODS.includes(body.method as LedgerMethod) ? (body.method as LedgerMethod) : 'manual'
    const rec = await recordLedger(env, {
      kind: body.kind as LedgerKind,
      amountMinor,
      from,
      to,
      method: methodVal,
      status,
      occurredAt,
      reference: body.reference ?? null,
      note: body.note ?? null,
      teacherId: from.type === 'teacher' && from.id ? Number(from.id) || null : to.type === 'teacher' && to.id ? Number(to.id) || null : null,
      createdBy: user.id,
    })
    await ctx.audit('money.entry', rec.ref, `${body.kind} ${amountMinor}`)
    return json({ ok: true, id: rec.id, ref: rec.ref })
  }

  /* ---- status change ---- */
  const st = sub.match(/^\/entries\/(\d+)\/status$/)
  if (st && method === 'POST') {
    const body = await ctx.readJson<{ status?: string; note?: string }>(request)
    if (!LEDGER_STATUSES.includes(body.status as LedgerStatus)) return json({ error: 'Unknown status.' }, 400)
    const note = typeof body.note === 'string' ? body.note.trim() : ''
    if ((body.status === 'void' || body.status === 'rejected' || body.status === 'refunded') && !note)
      return json({ error: 'Add a short reason.' }, 400)
    const res = await setLedgerStatus(env, { id: Number(st[1]) }, body.status as LedgerStatus, user.id, note)
    if (!res.ok) return json({ error: (res as { error: string }).error }, 409)
    await ctx.audit('money.status', st[1], `${res.from}->${body.status}`)
    return json({ ok: true })
  }

  /* ---- party lookup for the manual-entry form ---- */
  if (sub === '/parties' && method === 'GET') {
    const type = url.searchParams.get('type')
    const q = (url.searchParams.get('q') || '').trim().slice(0, 60)
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    if (type === 'teacher') {
      const { results } = await env.DB.prepare(
        "SELECT id, name FROM teachers WHERE name LIKE ?1 ESCAPE '\\' ORDER BY name LIMIT 20",
      )
        .bind(like)
        .all<{ id: number; name: string }>()
      return json((results || []).map((r) => ({ id: String(r.id), label: r.name })))
    }
    if (type === 'therapist') {
      const { results } = await env.DB.prepare(
        "SELECT id, name FROM therapists WHERE name LIKE ?1 ESCAPE '\\' ORDER BY name LIMIT 20",
      )
        .bind(like)
        .all<{ id: number; name: string }>()
      return json((results || []).map((r) => ({ id: String(r.id), label: r.name })))
    }
    if (type === 'student') {
      if (q.length < 2) return json([])
      const { results } = await env.DB.prepare(
        `SELECT id, email, display_name, first_name, last_name, student_code FROM users
         WHERE email LIKE ?1 ESCAPE '\\' OR display_name LIKE ?1 ESCAPE '\\' OR student_code LIKE ?1 ESCAPE '\\'
            OR first_name LIKE ?1 ESCAPE '\\' OR last_name LIKE ?1 ESCAPE '\\'
         ORDER BY created_at DESC LIMIT 20`,
      )
        .bind(like)
        .all<{ id: string; email: string; display_name: string | null; first_name: string | null; last_name: string | null; student_code: string | null }>()
      return json(
        (results || []).map((u) => ({
          id: u.id,
          label: u.student_code ? `${personName(u)} (${u.student_code})` : personName(u),
          hint: u.email,
        })),
      )
    }
    return json([])
  }

  /* ---- statement for one party ---- */
  if (sub === '/party' && method === 'GET') {
    const type = url.searchParams.get('type') as LedgerPartyType
    const id = url.searchParams.get('id')
    if (!LEDGER_PARTIES.includes(type)) return json({ error: 'Unknown party.' }, 400)
    const where = type === 'platform' ? "(from_type = 'platform' OR to_type = 'platform')" : '((from_type = ?1 AND from_id = ?2) OR (to_type = ?1 AND to_id = ?2))'
    const args = type === 'platform' ? [] : [type, id || '']
    const agg = await env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN ${COUNTED} AND ${type === 'platform' ? "to_type = 'platform'" : 'to_type = ?1 AND to_id = ?2'} THEN amount_minor END), 0) AS received,
         COALESCE(SUM(CASE WHEN ${COUNTED} AND ${type === 'platform' ? "from_type = 'platform'" : 'from_type = ?1 AND from_id = ?2'} THEN amount_minor END), 0) AS paid,
         COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_minor END), 0) AS pending,
         COUNT(*) AS n
       FROM ledger_entries WHERE ${where}`,
    )
      .bind(...args)
      .first<{ received: number; paid: number; pending: number; n: number }>()
    const { results } = await env.DB.prepare(
      `SELECT ${ENTRY_COLS} FROM ledger_entries WHERE ${where} ORDER BY occurred_at DESC, id DESC LIMIT 200`,
    )
      .bind(...args)
      .all<EntryRow>()
    const list = await enrichEntriesProof(env, results || [])
    const label =
      type === 'platform'
        ? 'Empirica'
        : list.find((e) => e.from.type === type && e.from.id === id)?.from.label ??
          list.find((e) => e.to.type === type && e.to.id === id)?.to.label ??
          'Unknown'
    return json({ party: { type, id, label }, received: agg?.received ?? 0, paid: agg?.paid ?? 0, pending: agg?.pending ?? 0, count: agg?.n ?? 0, entries: list })
  }

  /* ---- CSV export ---- */
  if (sub === '/export.csv' && method === 'GET') {
    const f = filters(url)
    const { results } = await env.DB.prepare(
      `SELECT ${ENTRY_COLS} FROM ledger_entries WHERE ${f.sql} ORDER BY occurred_at DESC, id DESC LIMIT 50000`,
    )
      .bind(...f.args)
      .all<EntryRow>()
    const head = ['Reference', 'Date (UTC)', 'Type', 'Status', 'Amount (EGP)', 'From type', 'From', 'To type', 'To', 'Method', 'External reference', 'Note', 'Recorded (UTC)']
    const lines = [head.map(csvCell).join(',')]
    for (const r of results || [])
      lines.push(
        [
          r.ref,
          new Date(r.occurred_at).toISOString(),
          r.kind,
          r.status,
          (r.amount_minor / 100).toFixed(2),
          r.from_type,
          r.from_label,
          r.to_type,
          r.to_label,
          r.method,
          r.reference,
          r.note,
          new Date(r.created_at).toISOString(),
        ]
          .map(csvCell)
          .join(','),
      )
    await ctx.audit('money.export', null, `${(results || []).length} rows`)
    return new Response('﻿' + lines.join('\r\n'), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="empirica-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      },
    })
  }

  /* ---- import existing records ---- */
  if (sub === '/sync' && method === 'POST') {
    const counts = await syncLedger(env, ctx.plans, user.id)
    await ctx.audit('money.sync', null, JSON.stringify(counts))
    return json({ ok: true, imported: counts })
  }

  /* ---- live-time teacher cashflow & free-vs-paid infra quota telemetry ---- */
  if (sub === '/telemetry' && method === 'GET') {
    let config = { livekitPlan: 'build' as 'build' | 'ship', workersPaid: false, usdToEgp: USD_TO_EGP }
    try {
      const cfgRow = await env.DB.prepare(
        'SELECT livekit_plan, workers_paid, usd_to_egp FROM platform_billing_config WHERE id = 1',
      ).first<{ livekit_plan: string; workers_paid: number; usd_to_egp: number }>()
      if (cfgRow) {
        config = {
          livekitPlan: cfgRow.livekit_plan === 'ship' ? 'ship' : 'build',
          workersPaid: cfgRow.workers_paid === 1,
          usdToEgp: Number(cfgRow.usd_to_egp) || USD_TO_EGP,
        }
      }
    } catch {
      /* default config */
    }
    const lkParam = url.searchParams.get('livekitPlan')
    if (lkParam === 'build' || lkParam === 'ship') config.livekitPlan = lkParam

    const { from: qFrom, to: qTo } = range(url)
    const monthStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)
    const periodFrom = qFrom > 0 ? qFrom : 0
    const periodTo = qTo || now

    // 1. Live active LiveKit rooms right now (best effort)
    const liveRoomsByTeacher = new Map<
      number,
      { kind: 'live' | 'board'; roomName: string; participants: number }[]
    >()
    let livekitConfigured = !!liveKitConfig(env)
    let livekitActiveRoomsTotal = 0
    let livekitActiveParticipantsTotal = 0
    if (livekitConfigured) {
      try {
        const res = await livekitRoomApi<{
          rooms?: Array<{
            name?: string
            numParticipants?: number
            num_participants?: number
          }>
        }>(env, 'ListRooms', {})
        const rooms = res.rooms || []
        const boardSessionIds: number[] = []
        for (const r of rooms) {
          const name = String(r.name || '')
          const bm = name.match(/^empirica-board-(\d+)$/)
          if (bm) boardSessionIds.push(Number(bm[1]))
        }
        const boardTeacherMap = new Map<number, number>()
        if (boardSessionIds.length > 0) {
          const ph = boardSessionIds.map((_, i) => `?${i + 1}`).join(',')
          const bRows = await env.DB.prepare(
            `SELECT id, teacher_id FROM teacher_sessions WHERE id IN (${ph})`,
          )
            .bind(...boardSessionIds)
            .all<{ id: number; teacher_id: number }>()
          for (const br of bRows.results || []) boardTeacherMap.set(br.id, br.teacher_id)
        }
        for (const r of rooms) {
          const name = String(r.name || '')
          const count = Number(r.numParticipants ?? r.num_participants ?? 0)
          livekitActiveRoomsTotal++
          livekitActiveParticipantsTotal += count
          const rm = name.match(/^empirica-room-(\d+)$/)
          if (rm) {
            const tid = Number(rm[1])
            const arr = liveRoomsByTeacher.get(tid) || []
            arr.push({ kind: 'live', roomName: name, participants: count })
            liveRoomsByTeacher.set(tid, arr)
            continue
          }
          const bm = name.match(/^empirica-board-(\d+)$/)
          if (bm) {
            const tid = boardTeacherMap.get(Number(bm[1]))
            if (tid) {
              const arr = liveRoomsByTeacher.get(tid) || []
              arr.push({ kind: 'board', roomName: name, participants: count })
              liveRoomsByTeacher.set(tid, arr)
            }
          }
        }
      } catch {
        // Non-fatal if LiveKit credentials or unreachable locally
      }
    }

    // 2. Active teachers roster (excluding platform admin demo rooms)
    const { results: teacherRows } = await env.DB.prepare(
      `SELECT t.id, t.name, t.plan, t.conference_mode, t.student_tier, t.plan_started_at, t.plan_expires_at,
              t.room_status, t.override_unlimited, u.email
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id
       WHERE COALESCE(u.is_admin, 0) = 0
       ORDER BY t.id ASC`,
    ).all<{
      id: number
      name: string
      plan: string | null
      conference_mode: string | null
      student_tier: string | null
      plan_started_at: number | null
      plan_expires_at: number | null
      room_status: string
      override_unlimited: number | null
      email: string | null
    }>()

    // 3. Per-teacher subscriptions, student GMV, enrollments, R2 storage, sessions, proof counts & usage pings
    const [
      subRows,
      pendingSubRows,
      gmvRows,
      enrollRows,
      storageRows,
      sessionRows,
      periodUsageRows,
      monthUsageRows,
      roomProofRows,
      courseProofRows,
    ] =
      await Promise.all([
        env.DB.prepare(
          `SELECT teacher_id, COALESCE(SUM(amount_minor), 0) AS minor, COUNT(*) AS n
           FROM ledger_entries
           WHERE kind = 'plan_payment' AND status = 'confirmed' AND teacher_id IS NOT NULL
             AND occurred_at >= ?1 AND occurred_at <= ?2
           GROUP BY teacher_id`,
        )
          .bind(periodFrom, periodTo)
          .all<{ teacher_id: number; minor: number; n: number }>(),
        env.DB.prepare(
          `SELECT teacher_id, COALESCE(SUM(amount_minor), 0) AS minor, COUNT(*) AS n
           FROM room_plan_payments WHERE status IN ('awaiting_payment', 'submitted')
           GROUP BY teacher_id`,
        )
          .all<{ teacher_id: number; minor: number; n: number }>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT teacher_id, COALESCE(SUM(amount_minor), 0) AS minor, COUNT(*) AS n
           FROM ledger_entries
           WHERE kind = 'course_payment' AND status = 'confirmed' AND teacher_id IS NOT NULL
             AND occurred_at >= ?1 AND occurred_at <= ?2
           GROUP BY teacher_id`,
        )
          .bind(periodFrom, periodTo)
          .all<{ teacher_id: number; minor: number; n: number }>(),
        env.DB.prepare(
          `SELECT c.teacher_id, COUNT(DISTINCT e.user_id) AS students, COUNT(DISTINCT c.id) AS courses
           FROM courses c LEFT JOIN enrollments e ON e.course_id = c.id
           GROUP BY c.teacher_id`,
        ).all<{ teacher_id: number; students: number; courses: number }>(),
        env.DB.prepare(
          `SELECT c.teacher_id,
                  COUNT(l.id) AS lessons,
                  SUM(CASE WHEN l.storage_path IS NOT NULL THEN 1 ELSE 0 END) AS hosted,
                  COALESCE(SUM(COALESCE(l.size_bytes, CASE WHEN l.storage_path IS NOT NULL THEN 350000000 ELSE 0 END)), 0) AS est_bytes
           FROM courses c LEFT JOIN lessons l ON l.course_id = c.id
           GROUP BY c.teacher_id`,
        )
          .all<{ teacher_id: number; lessons: number; hosted: number; est_bytes: number }>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT teacher_id,
                  SUM(CASE WHEN COALESCE(kind, 'live') != 'board' AND COALESCE(provider, 'empirica_live') NOT IN ('google_meet', 'zoom') THEN 1 ELSE 0 END) AS live_sessions,
                  SUM(CASE WHEN COALESCE(kind, 'live') != 'board' AND provider IN ('google_meet', 'zoom') THEN 1 ELSE 0 END) AS external_sessions,
                  SUM(CASE WHEN kind = 'board' THEN 1 ELSE 0 END) AS board_sessions
           FROM teacher_sessions
           WHERE starts_at >= ?1 AND starts_at <= ?2
           GROUP BY teacher_id`,
        )
          .bind(periodFrom, periodTo)
          .all<{ teacher_id: number; live_sessions: number; external_sessions: number; board_sessions: number }>(),
        env.DB.prepare(
          `SELECT teacher_id,
                  SUM(CASE WHEN kind = 'live_ping' THEN duration_sec * participants ELSE 0 END) AS live_psec,
                  SUM(CASE WHEN kind = 'live_ping' THEN bytes_estimated ELSE 0 END) AS live_bytes,
                  SUM(CASE WHEN kind = 'live_rt_ping' THEN duration_sec * participants ELSE 0 END) AS live_rt_psec,
                  SUM(CASE WHEN kind = 'live_rt_ping' THEN bytes_estimated ELSE 0 END) AS live_rt_bytes,
                  SUM(CASE WHEN kind = 'board_ping' THEN duration_sec * participants ELSE 0 END) AS board_psec,
                  SUM(CASE WHEN kind = 'board_ping' THEN bytes_estimated ELSE 0 END) AS board_bytes,
                  SUM(CASE WHEN kind = 'board_rt_ping' THEN duration_sec * participants ELSE 0 END) AS rt_psec,
                  SUM(CASE WHEN kind = 'board_rt_ping' THEN bytes_estimated ELSE 0 END) AS rt_bytes,
                  SUM(CASE WHEN kind IN ('downscale_live', 'downscale_lesson') THEN 1 ELSE 0 END) AS downscales,
                  SUM(CASE WHEN kind = 'limit_block' THEN 1 ELSE 0 END) AS blocks,
                  SUM(CASE WHEN kind = 'email_sent' THEN 1 ELSE 0 END) AS emails
           FROM room_usage_logs
           WHERE created_at >= ?1 AND created_at <= ?2
           GROUP BY teacher_id`,
        )
          .bind(periodFrom, periodTo)
          .all<{
            teacher_id: number
            live_psec: number
            live_bytes: number
            live_rt_psec: number
            live_rt_bytes: number
            board_psec: number
            board_bytes: number
            rt_psec: number
            rt_bytes: number
            downscales: number
            blocks: number
            emails: number
          }>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN kind IN ('live_ping', 'board_ping') THEN duration_sec * participants ELSE 0 END), 0) AS psec,
             COALESCE(SUM(CASE WHEN kind IN ('live_ping', 'board_ping') THEN bytes_estimated ELSE 0 END), 0) AS bytes,
             COALESCE(SUM(CASE WHEN kind = 'email_sent' THEN 1 ELSE 0 END), 0) AS emails,
             COALESCE(SUM(CASE WHEN kind IN ('board_ping', 'board_rt_ping') THEN 1 ELSE 0 END), 0) AS board_pings,
             COALESCE(SUM(CASE WHEN kind IN ('board_rt_ping', 'live_rt_ping') THEN bytes_estimated ELSE 0 END), 0) AS rt_bytes
           FROM room_usage_logs WHERE created_at >= ?1`,
        )
          .bind(monthStart)
          .first<{ psec: number; bytes: number; emails: number; board_pings: number; rt_bytes: number }>()
          .catch(() => ({ psec: 0, bytes: 0, emails: 0, board_pings: 0, rt_bytes: 0 })),
        env.DB.prepare(
          `SELECT rp.teacher_id,
                  COUNT(pp.payment_id) AS total_proofs,
                  SUM(CASE WHEN rp.status IN ('submitted', 'awaiting_payment') AND pp.payment_id IS NOT NULL THEN 1 ELSE 0 END) AS pending_proofs,
                  SUM(CASE WHEN rp.status IN ('confirmed', 'rejected') AND pp.payment_id IS NOT NULL THEN 1 ELSE 0 END) AS done_proofs
           FROM room_plan_payments rp
           LEFT JOIN room_plan_payment_proofs pp ON pp.payment_id = rp.id
           GROUP BY rp.teacher_id`,
        )
          .all<{ teacher_id: number; total_proofs: number; pending_proofs: number; done_proofs: number }>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(
          `SELECT cp.teacher_id,
                  COUNT(pp.payment_id) AS total_proofs,
                  SUM(CASE WHEN cp.status = 'submitted' AND pp.payment_id IS NOT NULL THEN 1 ELSE 0 END) AS pending_proofs,
                  SUM(CASE WHEN cp.status IN ('confirmed', 'rejected', 'waived') AND pp.payment_id IS NOT NULL THEN 1 ELSE 0 END) AS done_proofs
           FROM course_payments cp
           INNER JOIN payment_proofs pp ON pp.payment_id = cp.id
           GROUP BY cp.teacher_id`,
        )
          .all<{ teacher_id: number; total_proofs: number; pending_proofs: number; done_proofs: number }>()
          .catch(() => ({ results: [] })),
      ])

    const toMap = <T extends { teacher_id: number }>(rows: T[] | undefined) => {
      const m = new Map<number, T>()
      for (const r of rows || []) m.set(r.teacher_id, r)
      return m
    }
    const subMap = toMap(subRows.results)
    const pendingSubMap = toMap(pendingSubRows.results as Array<{ teacher_id: number; minor: number; n: number }>)
    const gmvMap = toMap(gmvRows.results)
    const enrollMap = toMap(enrollRows.results)
    const storageMap = toMap(
      storageRows.results as Array<{ teacher_id: number; lessons: number; hosted: number; est_bytes: number }>,
    )
    const sessionMap = toMap(sessionRows.results)
    const usageMap = toMap(
      periodUsageRows.results as Array<{
        teacher_id: number
        live_psec: number
        live_bytes: number
        live_rt_psec: number
        live_rt_bytes: number
        board_psec: number
        board_bytes: number
        rt_psec: number
        rt_bytes: number
        downscales: number
        blocks: number
        emails: number
      }>,
    )
    const roomProofMap = toMap(
      roomProofRows.results as Array<{ teacher_id: number; total_proofs: number; pending_proofs: number; done_proofs: number }>,
    )
    const courseProofMap = toMap(
      courseProofRows.results as Array<{ teacher_id: number; total_proofs: number; pending_proofs: number; done_proofs: number }>,
    )

    const rate = config.usdToEgp
    const teacherItems = (teacherRows || []).map((t) => {
      const planKey = PLAN_ORDER.includes(t.plan || '') ? t.plan! : 'free'
      const tierKey = t.plan === 'free' ? 'free' : normalizeStudentTier(t.student_tier)
      const conferenceMode = normalizeConferenceMode(t.conference_mode)
      const quote = calculatePlanQuote(planKey, tierKey === 'free' ? 's15' : tierKey, conferenceMode)
      const subRow = subMap.get(t.id)
      const pendingRow = pendingSubMap.get(t.id)
      const gmvRow = gmvMap.get(t.id)
      const enrollRow = enrollMap.get(t.id)
      const storeRow = storageMap.get(t.id)
      const sessRow = sessionMap.get(t.id)
      const useRow = usageMap.get(t.id)

      const subRevenueMinor = subRow?.minor ?? 0
      const pendingSubMinor = pendingRow?.minor ?? 0
      const studentGmvMinor = gmvRow?.minor ?? 0
      const students = enrollRow?.students ?? 0
      const courses = enrollRow?.courses ?? 0
      const lessons = storeRow?.lessons ?? 0
      const storageGb = Number(((storeRow?.est_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))

      const liveSessions = sessRow?.live_sessions ?? 0
      const externalSessions = sessRow?.external_sessions ?? 0
      const boardSessions = sessRow?.board_sessions ?? 0
      const liveMins = Math.round(((useRow?.live_psec ?? 0) / 60) * 10) / 10
      const liveGb = Number(((useRow?.live_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
      // Live classes on Cloudflare Realtime (`live_rt_ping`): egress GB only.
      const liveRtMins = Math.round(((useRow?.live_rt_psec ?? 0) / 60) * 10) / 10
      const liveRtGb = Number(((useRow?.live_rt_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
      // Board voice: LiveKit (fallback, `board_ping`) or Cloudflare Realtime (`board_rt_ping`).
      const lkBoardMins = Math.round(((useRow?.board_psec ?? 0) / 60) * 10) / 10
      const lkBoardGb = Number(((useRow?.board_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
      const rtBoardMins = Math.round(((useRow?.rt_psec ?? 0) / 60) * 10) / 10
      const rtBoardGb = Number(((useRow?.rt_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
      const boardMins = Math.round((lkBoardMins + rtBoardMins) * 10) / 10
      const boardGb = Number((lkBoardGb + rtBoardGb).toFixed(3))
      const totalLkMins = liveMins + lkBoardMins
      const totalLkGb = liveGb + lkBoardGb

      // Paid-Rate metered cost from actual recorded telemetry (+ R2 + DO ops)
      const lkCostUsd =
        totalLkMins * INFRA_UNIT_RATES.livekitPerMinUsd +
        totalLkGb * INFRA_UNIT_RATES.livekitPerGbDownUsd +
        (rtBoardGb + liveRtGb) * INFRA_UNIT_RATES.realtimePerGbEgressUsd
      const r2CostUsd = storageGb * INFRA_UNIT_RATES.r2StoragePerGbMonthUsd + (useRow ? 0.02 : 0)
      const doCostUsd = boardSessions * 0.0045
      const opsCostUsd = (useRow?.emails ?? 0) * 0.001 + (t.plan && t.plan !== 'free' ? 0.15 : 0.05)

      const meteredCostUsd = Number((lkCostUsd + r2CostUsd + doCostUsd + opsCostUsd).toFixed(3))
      const meteredCostEgp = Number((meteredCostUsd * rate).toFixed(2))
      const subRevenueEgp = Math.round(subRevenueMinor / 100)
      const netCashflowEgp = Number((subRevenueEgp - meteredCostEgp).toFixed(2))
      const marginPct =
        subRevenueEgp > 0 ? Number((((subRevenueEgp - meteredCostEgp) / subRevenueEgp) * 100).toFixed(1)) : null

      const activeRooms = liveRoomsByTeacher.get(t.id) || []
      const rpProof = roomProofMap.get(t.id)
      const cpProof = courseProofMap.get(t.id)
      const proofTotal = (rpProof?.total_proofs ?? 0) + (cpProof?.total_proofs ?? 0)
      const proofPending = (rpProof?.pending_proofs ?? 0) + (cpProof?.pending_proofs ?? 0)
      const proofDone = (rpProof?.done_proofs ?? 0) + (cpProof?.done_proofs ?? 0)
      return {
        id: t.id,
        name: t.name,
        email: t.email,
        roomStatus: t.room_status,
        unlimited: t.override_unlimited === 1,
        planKey: t.plan,
        planLabel: t.plan ? quote.label : 'No plan',
        conferenceMode,
        studentTier: t.plan === 'free' ? 'free' : normalizeStudentTier(t.student_tier),
        studentTierLabel: quote.studentTierLabel,
        maxStudents: t.override_unlimited === 1 ? null : quote.maxStudents,
        maxOnlineSessions: t.override_unlimited === 1 ? null : quote.maxOnlineSessions,
        maxVideoQuality: t.override_unlimited === 1 ? '1080p' : quote.maxVideoQuality,
        planPriceEgp: quote.priceEgp,
        worstCaseCostEgp: quote.baseCostEgp,
        enrolledStudents: students,
        courses,
        lessons,
        storageGb,
        liveSessions,
        externalSessions,
        boardSessions,
        liveMins,
        liveGb,
        liveRtMins,
        liveRtGb,
        boardMins,
        boardGb,
        downscaleEvents: useRow?.downscales ?? 0,
        limitBlocks: useRow?.blocks ?? 0,
        subRevenueMinor,
        pendingSubMinor,
        studentGmvMinor,
        proofTotal,
        proofPending,
        proofDone,
        meteredCostUsd,
        meteredCostEgp,
        netCashflowEgp,
        marginPct,
        liveNow: activeRooms.length > 0,
        liveRooms: activeRooms,
        planExpiresAt: t.plan_expires_at,
      }
    })

    // Platform totals & Monthly Free-Pool vs Paid-Rate Quota Audit
    const totals = teacherItems.reduce(
      (acc, x) => {
        acc.subRevenueMinor += x.subRevenueMinor
        acc.pendingSubMinor += x.pendingSubMinor
        acc.studentGmvMinor += x.studentGmvMinor
        acc.proofTotal += x.proofTotal
        acc.proofPending += x.proofPending
        acc.proofDone += x.proofDone
        acc.meteredCostUsd += x.meteredCostUsd
        acc.meteredCostEgp += x.meteredCostEgp
        acc.storageGb += x.storageGb
        acc.liveMins += x.liveMins
        acc.liveRtMins += x.liveRtMins
        acc.liveRtGb += x.liveRtGb
        acc.boardMins += x.boardMins
        acc.liveGb += x.liveGb
        acc.boardGb += x.boardGb
        acc.enrolledStudents += x.enrolledStudents
        acc.downscaleEvents += x.downscaleEvents
        acc.limitBlocks += x.limitBlocks
        if (x.liveNow) acc.activeTeachersLiveNow++
        return acc
      },
      {
        subRevenueMinor: 0,
        pendingSubMinor: 0,
        studentGmvMinor: 0,
        proofTotal: 0,
        proofPending: 0,
        proofDone: 0,
        meteredCostUsd: 0,
        meteredCostEgp: 0,
        storageGb: 0,
        liveMins: 0,
        liveRtMins: 0,
        liveRtGb: 0,
        boardMins: 0,
        liveGb: 0,
        boardGb: 0,
        enrolledStudents: 0,
        downscaleEvents: 0,
        limitBlocks: 0,
        activeTeachersLiveNow: 0,
      },
    )

    const storage = await platformStorage(env)

    const monthLkMins = Math.round(((monthUsageRows?.psec ?? 0) / 60) * 10) / 10
    const monthLkGb = Number(((monthUsageRows?.bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
    const monthR2Gb = Number(totals.storageGb.toFixed(3))
    const monthEmails = monthUsageRows?.emails ?? 0
    const totalBoardSessionsAll = teacherItems.reduce((s, x) => s + x.boardSessions, 0)
    const estDoReqs = totalBoardSessionsAll * 2500

    const lkPool =
      config.livekitPlan === 'ship' ? FREE_POOL_LIMITS.livekitShip : FREE_POOL_LIMITS.livekitBuild
    const lkExtraMins = Math.max(0, monthLkMins - lkPool.includedMinutes)
    const lkExtraGb = Math.max(0, monthLkGb - lkPool.includedBandwidthGb)
    const lkActualBillUsd =
      lkPool.monthlyBaseUsd +
      (config.livekitPlan === 'ship'
        ? lkExtraMins * INFRA_UNIT_RATES.livekitPerMinUsd +
          lkExtraGb * INFRA_UNIT_RATES.livekitPerGbDownUsd
        : 0)

    const rtPool = FREE_POOL_LIMITS.cloudflareRealtime
    const monthRtGb = Number(((monthUsageRows?.rt_bytes ?? 0) / (1024 * 1024 * 1024)).toFixed(3))
    const rtActualBillUsd = Math.max(0, monthRtGb - rtPool.freeEgressGbPerMonth) * rtPool.perGbUsd

    const r2ExtraGb = Math.max(0, monthR2Gb - FREE_POOL_LIMITS.r2.freeStorageGbMonth)
    const r2ActualBillUsd = r2ExtraGb * INFRA_UNIT_RATES.r2StoragePerGbMonthUsd

    const workersActualBillUsd = config.workersPaid ? FREE_POOL_LIMITS.cloudflareDo.workersPaidBaseMonthlyUsd : 0
    const actualOutOfPocketUsd = Number(
      (lkActualBillUsd + rtActualBillUsd + r2ActualBillUsd + workersActualBillUsd).toFixed(2),
    )
    const actualOutOfPocketEgp = Math.round(actualOutOfPocketUsd * rate)

    const totalSubRevenueEgp = Math.round(totals.subRevenueMinor / 100)
    const totalMeteredCostEgp = Math.round(totals.meteredCostEgp)
    const paidRateNetProfitEgp = totalSubRevenueEgp - totalMeteredCostEgp
    const actualNetProfitEgp = totalSubRevenueEgp - actualOutOfPocketEgp

    const lkPaidEquivalentUsd = Number(
      (
        monthLkMins * INFRA_UNIT_RATES.livekitPerMinUsd +
        monthLkGb * INFRA_UNIT_RATES.livekitPerGbDownUsd
      ).toFixed(2),
    )

    return json({
      config,
      liveNow: {
        configured: livekitConfigured,
        activeRooms: livekitActiveRoomsTotal,
        activeParticipants: livekitActiveParticipantsTotal,
        activeTeachers: totals.activeTeachersLiveNow,
      },
      totals: {
        subRevenueMinor: totals.subRevenueMinor,
        pendingSubMinor: totals.pendingSubMinor,
        studentGmvMinor: totals.studentGmvMinor,
        proofTotal: totals.proofTotal,
        proofPending: totals.proofPending,
        proofDone: totals.proofDone,
        meteredCostUsd: Number(totals.meteredCostUsd.toFixed(2)),
        meteredCostEgp: totalMeteredCostEgp,
        paidRateNetProfitEgp,
        paidRateMarginPct:
          totalSubRevenueEgp > 0
            ? Number(((paidRateNetProfitEgp / totalSubRevenueEgp) * 100).toFixed(1))
            : null,
        actualOutOfPocketUsd,
        actualOutOfPocketEgp,
        actualNetProfitEgp,
        actualMarginPct:
          totalSubRevenueEgp > 0
            ? Number(((actualNetProfitEgp / totalSubRevenueEgp) * 100).toFixed(1))
            : null,
        enrolledStudents: totals.enrolledStudents,
        storageGb: Number(totals.storageGb.toFixed(3)),
        liveMins: totals.liveMins,
        liveRtMins: totals.liveRtMins,
        liveRtGb: totals.liveRtGb,
        boardMins: totals.boardMins,
        downscaleEvents: totals.downscaleEvents,
        limitBlocks: totals.limitBlocks,
      },
      freeVsPaid: {
        policyNote:
          'Plan subscription prices are costed at 100% Paid Cloud Unit Rates (+15% profit) so Empirica never loses money once monthly Free Limits fill up. Usage inside monthly Free Pools increases real net profit above 15%.',
        monthStart,
        livekit: {
          plan: config.livekitPlan,
          label: lkPool.label,
          note: lkPool.note,
          usedMins: monthLkMins,
          includedMins: lkPool.includedMinutes,
          minsPct: Math.min(100, Math.round((monthLkMins / lkPool.includedMinutes) * 1000) / 10),
          usedGb: monthLkGb,
          includedGb: lkPool.includedBandwidthGb,
          gbPct: Math.min(100, Math.round((monthLkGb / lkPool.includedBandwidthGb) * 1000) / 10),
          withinIncludedPool:
            monthLkMins <= lkPool.includedMinutes && monthLkGb <= lkPool.includedBandwidthGb,
          monthlyBaseUsd: lkPool.monthlyBaseUsd,
          actualMonthlyBillUsd: Number(lkActualBillUsd.toFixed(2)),
          paidRateEquivalentUsd: lkPaidEquivalentUsd,
          hardCapped: lkPool.hardCap,
        },
        r2: {
          label: FREE_POOL_LIMITS.r2.label,
          usedGb: monthR2Gb,
          freeGb: FREE_POOL_LIMITS.r2.freeStorageGbMonth,
          pct: Math.min(
            100,
            Math.round((monthR2Gb / FREE_POOL_LIMITS.r2.freeStorageGbMonth) * 1000) / 10,
          ),
          withinFreeLimit: monthR2Gb <= FREE_POOL_LIMITS.r2.freeStorageGbMonth,
          actualBillUsd: Number(r2ActualBillUsd.toFixed(2)),
          paidRateEquivalentUsd: Number((monthR2Gb * INFRA_UNIT_RATES.r2StoragePerGbMonthUsd).toFixed(2)),
        },
        fileStorage: {
          label: FREE_POOL_LIMITS.durableObjectStorage.label,
          note: FREE_POOL_LIMITS.durableObjectStorage.note,
          boardBytes: storage.boardBytes,
          noteBytes: storage.noteBytes,
          homeworkBytes: storage.homeworkBytes,
          usedBytes: storage.boardBytes + storage.noteBytes + storage.homeworkBytes,
          freeBytes: FREE_POOL_LIMITS.durableObjectStorage.freeBytes,
        },
        database: {
          label: FREE_POOL_LIMITS.d1Database.label,
          note: FREE_POOL_LIMITS.d1Database.note,
          usedBytes: storage.databaseBytes,
          freeBytes: FREE_POOL_LIMITS.d1Database.freeBytes,
        },
        cloudflareRealtime: {
          label: rtPool.label,
          note: rtPool.note,
          usedGb: monthRtGb,
          freeGb: rtPool.freeEgressGbPerMonth,
          pct: Math.min(100, Math.round((monthRtGb / rtPool.freeEgressGbPerMonth) * 1000) / 10),
          withinFreeLimit: monthRtGb <= rtPool.freeEgressGbPerMonth,
          actualBillUsd: Number(rtActualBillUsd.toFixed(2)),
          paidRateEquivalentUsd: Number((monthRtGb * rtPool.perGbUsd).toFixed(2)),
        },
        cloudflareDo: {
          label: FREE_POOL_LIMITS.cloudflareDo.label,
          estimatedRequests: estDoReqs,
          freeRequests: FREE_POOL_LIMITS.cloudflareDo.freeRequestsPerMonth,
          pct: Math.min(
            100,
            Math.round((estDoReqs / FREE_POOL_LIMITS.cloudflareDo.freeRequestsPerMonth) * 1000) / 10,
          ),
          workersPaid: config.workersPaid,
          actualBillUsd: workersActualBillUsd,
        },
        resend: {
          label: FREE_POOL_LIMITS.resend.label,
          usedEmails: monthEmails,
          freeEmails: FREE_POOL_LIMITS.resend.freeEmailsPerMonth,
          pct: Math.min(
            100,
            Math.round((monthEmails / FREE_POOL_LIMITS.resend.freeEmailsPerMonth) * 1000) / 10,
          ),
          withinFreeLimit: monthEmails <= FREE_POOL_LIMITS.resend.freeEmailsPerMonth,
        },
      },
      teachers: teacherItems,
    })
  }

  if (sub === '/billing-config' && method === 'POST') {
    const body = await ctx.readJson<{
      livekitPlan?: string
      workersPaid?: boolean
      usdToEgp?: number
    }>(request)
    const livekitPlan = body.livekitPlan === 'ship' ? 'ship' : 'build'
    const workersPaid = body.workersPaid ? 1 : 0
    const usdToEgp =
      Number.isFinite(Number(body.usdToEgp)) && Number(body.usdToEgp) >= 10 && Number(body.usdToEgp) <= 200
        ? Number(body.usdToEgp)
        : USD_TO_EGP
    await env.DB.prepare(
      `INSERT INTO platform_billing_config (id, livekit_plan, workers_paid, usd_to_egp, updated_at, updated_by)
       VALUES (1, ?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(id) DO UPDATE SET
         livekit_plan = excluded.livekit_plan,
         workers_paid = excluded.workers_paid,
         usd_to_egp = excluded.usd_to_egp,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    )
      .bind(livekitPlan, workersPaid, usdToEgp, now, user.id)
      .run()
    await ctx.audit('money.billing_config', null, JSON.stringify({ livekitPlan, workersPaid, usdToEgp }))
    return json({ ok: true, livekitPlan, workersPaid: workersPaid === 1, usdToEgp })
  }

  /* ---- unified InstaPay screenshots browser (pending + done across room plans & course tuition) ---- */
  const instapayImgMatch = sub.match(/^\/instapay-proofs\/(room|course)\/(\d+)$/)
  if (instapayImgMatch && method === 'GET') {
    const srcType = instapayImgMatch[1] === 'room' ? 'room_plan_payment' : 'course_payment'
    const id = Number(instapayImgMatch[2])
    const proof = await fetchProofBySource(env, srcType, id)
    return serveProofResponse(ctx, proof, `${instapayImgMatch[1]}-proof`, id)
  }

  if (sub === '/instapay-proofs' && method === 'GET') {
    const rawTeacherId = Number(url.searchParams.get('teacherId'))
    const teacherId = Number.isSafeInteger(rawTeacherId) && rawTeacherId > 0 ? rawTeacherId : null
    const statusFilter = (url.searchParams.get('status') || 'all').trim()

    type ProofItem = {
      uid: string
      kind: 'room_plan' | 'course_payment'
      paymentId: number
      teacherId: number
      teacherName: string
      payerLabel: string
      payeeLabel: string
      title: string
      code: string
      amountMinor: number
      status: string
      bucket: 'pending' | 'done'
      hasProof: boolean
      senderNumber: string | null
      proofUrl: string | null
      ledgerRef: string | null
      rejectReason: string | null
      createdAt: number
      submittedAt: number | null
      completedAt: number | null
    }

    const items: ProofItem[] = []
    try {
      const rpSql = `
        SELECT rp.id, rp.teacher_id, COALESCE(t.name, rp.teacher_name) AS teacher_name,
               rp.teacher_email, rp.plan_key, rp.conference_mode, rp.student_tier,
               rp.amount_minor, rp.code, rp.status, rp.reject_reason, rp.ledger_ref,
               rp.created_at, rp.submitted_at, rp.confirmed_at, rp.rejected_at,
               (SELECT 1 FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS has_proof,
               (SELECT pp.sender_number FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS sender_number
        FROM room_plan_payments rp
        LEFT JOIN teachers t ON t.id = rp.teacher_id
        ${teacherId ? 'WHERE rp.teacher_id = ?1' : ''}
        ORDER BY COALESCE(rp.submitted_at, rp.confirmed_at, rp.rejected_at, rp.created_at) DESC
        LIMIT 250`
      const rpStmt = env.DB.prepare(rpSql)
      const { results: rpRows } = await (teacherId ? rpStmt.bind(teacherId) : rpStmt).all<{
        id: number
        teacher_id: number
        teacher_name: string
        teacher_email: string
        plan_key: string
        conference_mode: string | null
        student_tier: string | null
        amount_minor: number
        code: string
        status: string
        reject_reason: string | null
        ledger_ref: string | null
        created_at: number
        submitted_at: number | null
        confirmed_at: number | null
        rejected_at: number | null
        has_proof: number | null
        sender_number: string | null
      }>()
      for (const r of rpRows || []) {
        const mode = normalizeConferenceMode(r.conference_mode)
        const quote = calculatePlanQuote(
          PLAN_ORDER.includes(r.plan_key) ? r.plan_key : 'monthly',
          normalizeStudentTier(r.student_tier),
          mode,
        )
        const hasProof = r.has_proof === 1
        const bucket: 'pending' | 'done' =
          r.status === 'submitted' || r.status === 'awaiting_payment' ? 'pending' : 'done'
        items.push({
          uid: `room-${r.id}`,
          kind: 'room_plan',
          paymentId: r.id,
          teacherId: r.teacher_id,
          teacherName: r.teacher_name,
          payerLabel: `${r.teacher_name} (${r.teacher_email})`,
          payeeLabel: 'Empirica',
          title: `${quote.label} · ${mode === 'external' ? 'External Meet/Zoom' : 'Empirica Live'} · ${quote.studentTierLabel}`,
          code: r.code,
          amountMinor: r.amount_minor,
          status: r.status,
          bucket,
          hasProof,
          senderNumber: r.sender_number ?? null,
          proofUrl: hasProof ? `/api/admin/money/instapay-proofs/room/${r.id}` : null,
          ledgerRef: r.ledger_ref,
          rejectReason: r.reject_reason,
          createdAt: r.created_at,
          submittedAt: r.submitted_at,
          completedAt: r.confirmed_at || r.rejected_at || null,
        })
      }
    } catch {
      /* room_plan_payments may be unavailable in partial schemas */
    }

    try {
      const cpWhere = teacherId
        ? "WHERE cp.teacher_id = ?1 AND (pp.payment_id IS NOT NULL OR cp.status IN ('submitted', 'confirmed', 'rejected'))"
        : "WHERE pp.payment_id IS NOT NULL OR cp.status IN ('submitted', 'confirmed', 'rejected')"
      const cpSql = `
        SELECT cp.id, cp.teacher_id, t.name AS teacher_name, c.name AS course_name,
               cp.installment_no, cp.amount_minor, cp.code, cp.status, cp.reject_reason, cp.ledger_ref,
               cp.created_at, cp.submitted_at, cp.confirmed_at, cp.rejected_at, cp.waived_at,
               u.display_name, u.first_name, u.last_name, u.email, u.student_code,
               pp.sender_number AS sender_number,
               CASE WHEN pp.payment_id IS NOT NULL THEN 1 ELSE 0 END AS has_proof
        FROM course_payments cp
        LEFT JOIN payment_proofs pp ON pp.payment_id = cp.id
        LEFT JOIN courses c ON c.id = cp.course_id
        LEFT JOIN teachers t ON t.id = cp.teacher_id
        LEFT JOIN users u ON u.id = cp.user_id
        ${cpWhere}
        ORDER BY COALESCE(cp.submitted_at, cp.confirmed_at, cp.rejected_at, cp.created_at) DESC
        LIMIT 250`
      const cpStmt = env.DB.prepare(cpSql)
      const { results: cpRows } = await (teacherId ? cpStmt.bind(teacherId) : cpStmt).all<{
        id: number
        teacher_id: number
        teacher_name: string | null
        course_name: string | null
        installment_no: number
        amount_minor: number
        code: string
        status: string
        reject_reason: string | null
        ledger_ref: string | null
        created_at: number
        submitted_at: number | null
        confirmed_at: number | null
        rejected_at: number | null
        waived_at: number | null
        display_name: string | null
        first_name: string | null
        last_name: string | null
        email: string | null
        student_code: string | null
        sender_number: string | null
        has_proof: number
      }>()
      for (const c of cpRows || []) {
        const stuName = personName(c)
        const payer = c.student_code ? `${stuName} (${c.student_code})` : stuName
        const hasProof = c.has_proof === 1
        const bucket: 'pending' | 'done' =
          c.status === 'submitted' || c.status === 'awaiting_payment' ? 'pending' : 'done'
        items.push({
          uid: `course-${c.id}`,
          kind: 'course_payment',
          paymentId: c.id,
          teacherId: c.teacher_id,
          teacherName: c.teacher_name || `Teacher #${c.teacher_id}`,
          payerLabel: payer,
          payeeLabel: c.teacher_name || `Teacher #${c.teacher_id}`,
          title: `${c.course_name || 'Course'} · Installment #${c.installment_no}`,
          code: c.code,
          amountMinor: c.amount_minor,
          status: c.status,
          bucket,
          hasProof,
          senderNumber: c.sender_number ?? null,
          proofUrl: hasProof ? `/api/admin/money/instapay-proofs/course/${c.id}` : null,
          ledgerRef: c.ledger_ref,
          rejectReason: c.reject_reason,
          createdAt: c.created_at,
          submittedAt: c.submitted_at,
          completedAt: c.confirmed_at || c.rejected_at || c.waived_at || null,
        })
      }
    } catch {
      /* course_payments / payment_proofs may be unavailable in partial schemas */
    }

    const filtered = items
      .filter((x) => {
        if (statusFilter === 'pending') return x.bucket === 'pending'
        if (statusFilter === 'done') return x.bucket === 'done'
        if (statusFilter !== 'all') return x.status === statusFilter
        return true
      })
      .sort(
        (a, b) =>
          (b.submittedAt || b.completedAt || b.createdAt) -
          (a.submittedAt || a.completedAt || a.createdAt),
      )
      .slice(0, 250)

    return json(filtered)
  }

  /* ---- recent money-related audit trail ---- */
  if (sub === '/audit' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT a.action, a.target, a.detail, a.created_at,
              COALESCE(u.display_name, u.email) AS actor
       FROM admin_audit_log a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.action LIKE 'money.%' ORDER BY a.created_at DESC LIMIT 100`,
    ).all<{ action: string; target: string | null; detail: string | null; created_at: number; actor: string | null }>()
    return json(results || [])
  }

  return json({ error: 'Not found' }, 404)
}
