/**
 * Money ledger — the single place every money movement is recorded.
 *
 * Any feature that moves money (course payments, installments, room plans,
 * therapy, refunds, platform expenses) calls `recordLedger` when the payment
 * is created and `setLedgerStatus` when it is confirmed / rejected / refunded.
 * The admin money dashboard (/app/admin/money) reads only from this ledger.
 *
 * Rules (also enforced by triggers in server/migrations/2026-11-12-money-ledger.sql):
 *  - Append-only. Entries are never deleted; amount, parties and dates are
 *    immutable. Fix mistakes with a status change (void/rejected) or a new
 *    refund/adjustment entry.
 *  - Amounts are integer piastres (`amountMinor`, 1 EGP = 100). Never floats.
 *  - Idempotent per (source.type, source.id, kind): calling recordLedger twice
 *    for the same source returns the existing entry instead of duplicating it.
 *  - Ledger rows are admin-only. Never return them from a non-admin endpoint.
 */

import type { Env } from './[[route]]'

export type LedgerKind =
  | 'course_payment' // student → teacher (full price or one installment)
  | 'plan_payment' // teacher → platform (room plan)
  | 'therapy_payment' // client → therapist
  | 'refund' // money returned (from the original receiver back to the payer)
  | 'expense' // platform → external (hosting, email, domain, …)
  | 'income' // external → platform (anything else received)
  | 'payout' // platform → teacher/therapist
  | 'adjustment' // correction between any two parties

export type LedgerPartyType = 'student' | 'teacher' | 'therapist' | 'platform' | 'external'
export type LedgerStatus = 'pending' | 'confirmed' | 'rejected' | 'refunded' | 'void'
export type LedgerMethod = 'instapay' | 'manual' | 'cash' | 'bank_transfer' | 'card' | 'wallet' | 'other'

export const LEDGER_KINDS: LedgerKind[] = [
  'course_payment',
  'plan_payment',
  'therapy_payment',
  'refund',
  'expense',
  'income',
  'payout',
  'adjustment',
]
export const LEDGER_PARTIES: LedgerPartyType[] = ['student', 'teacher', 'therapist', 'platform', 'external']
export const LEDGER_STATUSES: LedgerStatus[] = ['pending', 'confirmed', 'rejected', 'refunded', 'void']
export const LEDGER_METHODS: LedgerMethod[] = ['instapay', 'manual', 'cash', 'bank_transfer', 'card', 'wallet', 'other']

/** Allowed status transitions. Terminal states cannot change again. */
const TRANSITIONS: Record<LedgerStatus, LedgerStatus[]> = {
  pending: ['confirmed', 'rejected', 'void'],
  confirmed: ['refunded', 'void'],
  rejected: [],
  refunded: [],
  void: [],
}

export interface LedgerParty {
  type: LedgerPartyType
  /** users.id for students; teachers.id / therapists.id; null for platform/external. */
  id?: string | number | null
  /** Human-readable name kept with the record (survives account deletion). */
  label: string
}

export interface LedgerInput {
  kind: LedgerKind
  /** Integer piastres (EGP × 100). Must be > 0. */
  amountMinor: number
  currency?: 'EGP'
  from: LedgerParty
  to: LedgerParty
  method?: LedgerMethod
  status?: LedgerStatus
  occurredAt?: number
  /** What created this record, for idempotency, e.g. { type: 'instapay_payment', id: 42 }. */
  source?: { type: string; id: string | number }
  /** External transaction reference, e.g. the code the student typed in InstaPay notes. */
  reference?: string | null
  courseId?: number | null
  teacherId?: number | null
  note?: string | null
  /** users.id of whoever caused it, or 'system'. */
  createdBy?: string | null
}

export interface LedgerRecord {
  id: number
  ref: string
  created: boolean
}

export const toMinor = (egp: number) => Math.round(Number(egp) * 100)

const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford Base32

function newRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  let out = ''
  for (const b of bytes) out += REF_ALPHABET[b % 32]
  return `LG-${out}`
}

const clip = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max) : ''

function validate(input: LedgerInput) {
  if (!LEDGER_KINDS.includes(input.kind)) throw new Error(`Unknown ledger kind: ${input.kind}`)
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > 100_000_000_00)
    throw new Error('Ledger amount must be a positive whole number of piastres.')
  for (const p of [input.from, input.to])
    if (!p || !LEDGER_PARTIES.includes(p.type) || !clip(p.label, 160)) throw new Error('Ledger party is invalid.')
  if (input.method && !LEDGER_METHODS.includes(input.method)) throw new Error('Unknown payment method.')
  if (input.status && !LEDGER_STATUSES.includes(input.status)) throw new Error('Unknown ledger status.')
}

/** Record a money movement. Idempotent when `source` is given. */
export async function recordLedger(env: Env, input: LedgerInput): Promise<LedgerRecord> {
  validate(input)
  const now = Date.now()
  const sourceType = input.source ? clip(input.source.type, 60) : null
  const sourceId = input.source ? clip(String(input.source.id), 120) : null
  if (sourceType && sourceId) {
    const existing = await env.DB.prepare(
      'SELECT id, ref FROM ledger_entries WHERE source_type = ?1 AND source_id = ?2 AND kind = ?3',
    )
      .bind(sourceType, sourceId, input.kind)
      .first<{ id: number; ref: string }>()
    if (existing) return { ...existing, created: false }
  }
  const status = input.status ?? 'pending'
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = newRef()
    try {
      const res = await env.DB.prepare(
        `INSERT INTO ledger_entries
           (ref, kind, amount_minor, currency, from_type, from_id, from_label, to_type, to_id, to_label,
            method, status, source_type, source_id, reference, course_id, teacher_id, note, created_by,
            occurred_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?21)`,
      )
        .bind(
          ref,
          input.kind,
          input.amountMinor,
          input.currency ?? 'EGP',
          input.from.type,
          input.from.id == null ? null : String(input.from.id),
          clip(input.from.label, 160),
          input.to.type,
          input.to.id == null ? null : String(input.to.id),
          clip(input.to.label, 160),
          input.method ?? 'manual',
          status,
          sourceType,
          sourceId,
          clip(input.reference, 120) || null,
          input.courseId ?? null,
          input.teacherId ?? null,
          clip(input.note, 1000) || null,
          input.createdBy ?? 'system',
          input.occurredAt ?? now,
          now,
        )
        .run()
      const id = Number(res.meta.last_row_id)
      await env.DB.prepare(
        'INSERT INTO ledger_events (entry_id, from_status, to_status, actor_id, note, created_at) VALUES (?1, NULL, ?2, ?3, ?4, ?5)',
      )
        .bind(id, status, input.createdBy ?? 'system', 'created', now)
        .run()
      return { id, ref, created: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // A concurrent call for the same source won the race: return its entry.
      if (sourceType && sourceId && /UNIQUE/i.test(msg)) {
        const existing = await env.DB.prepare(
          'SELECT id, ref FROM ledger_entries WHERE source_type = ?1 AND source_id = ?2 AND kind = ?3',
        )
          .bind(sourceType, sourceId, input.kind)
          .first<{ id: number; ref: string }>()
        if (existing) return { ...existing, created: false }
      }
      if (!/UNIQUE/i.test(msg)) throw err
      // ref collision (astronomically unlikely): try a new ref.
    }
  }
  throw new Error('Could not record the ledger entry.')
}

/**
 * Change an entry's status (by id or by its source). Only valid transitions
 * are allowed; every change is written to ledger_events.
 */
export async function setLedgerStatus(
  env: Env,
  target: { id: number } | { source: { type: string; id: string | number }; kind: LedgerKind },
  status: LedgerStatus,
  actorId: string,
  note?: string | null,
): Promise<{ ok: true; from: LedgerStatus } | { ok: false; error: string }> {
  if (!LEDGER_STATUSES.includes(status)) return { ok: false, error: 'Unknown status.' }
  const row =
    'id' in target
      ? await env.DB.prepare('SELECT id, status FROM ledger_entries WHERE id = ?1')
          .bind(target.id)
          .first<{ id: number; status: LedgerStatus }>()
      : await env.DB.prepare(
          'SELECT id, status FROM ledger_entries WHERE source_type = ?1 AND source_id = ?2 AND kind = ?3',
        )
          .bind(target.source.type, String(target.source.id), target.kind)
          .first<{ id: number; status: LedgerStatus }>()
  if (!row) return { ok: false, error: 'Ledger entry not found.' }
  if (row.status === status) return { ok: true, from: row.status }
  if (!TRANSITIONS[row.status].includes(status))
    return { ok: false, error: `A ${row.status} entry cannot become ${status}.` }
  const now = Date.now()
  // Guard on the old status so two concurrent changes cannot both apply.
  const res = await env.DB.prepare('UPDATE ledger_entries SET status = ?1, updated_at = ?2 WHERE id = ?3 AND status = ?4')
    .bind(status, now, row.id, row.status)
    .run()
  if (!res.meta.changes) return { ok: false, error: 'The entry changed meanwhile. Reload and try again.' }
  await env.DB.prepare(
    'INSERT INTO ledger_events (entry_id, from_status, to_status, actor_id, note, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
  )
    .bind(row.id, row.status, status, actorId, clip(note, 1000) || null, now)
    .run()
  return { ok: true, from: row.status }
}

/** Best-effort wrapper for hooks inside existing flows: never breaks the caller. */
export async function recordLedgerSafe(env: Env, input: LedgerInput): Promise<LedgerRecord | null> {
  try {
    return await recordLedger(env, input)
  } catch (err) {
    console.error('Ledger write failed:', err)
    return null
  }
}
