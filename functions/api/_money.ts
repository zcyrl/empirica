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

import type { Env } from './[[route]]'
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
      'SELECT id, name, plan, plan_started_at, room_status FROM teachers WHERE id = ?1',
    )
      .bind(teacherId)
      .first<{ id: number; name: string; plan: string | null; plan_started_at: number | null; room_status: string }>()
    const plan = t?.plan ? plans[t.plan] : null
    if (!t || !plan || plan.priceEgp <= 0 || t.room_status !== 'active' || !t.plan_started_at) return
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
    "SELECT id FROM teachers WHERE room_status = 'active' AND plan IN ('monthly', 'yearly') AND plan_started_at IS NOT NULL",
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
    return json({ entries: (results || []).map(mapEntry), total: totalRow?.n ?? 0, moved: totalRow?.moved ?? 0, limit, offset })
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
    return json({
      entry: mapEntry(row),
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
    const list = (results || []).map(mapEntry)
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
