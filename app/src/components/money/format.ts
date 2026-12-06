/** Shared types and formatting for the admin money dashboard. */

export type PartyType = 'student' | 'teacher' | 'therapist' | 'platform' | 'external'
export type EntryStatus = 'pending' | 'confirmed' | 'rejected' | 'refunded' | 'void'
export type EntryKind =
  | 'course_payment'
  | 'plan_payment'
  | 'therapy_payment'
  | 'refund'
  | 'expense'
  | 'income'
  | 'payout'
  | 'adjustment'

export interface Party {
  type: PartyType
  id: string | null
  label: string
}

export interface Entry {
  id: number
  ref: string
  kind: EntryKind
  amountMinor: number
  currency: string
  from: Party
  to: Party
  method: string
  status: EntryStatus
  source: { type: string; id: string } | null
  hasProof?: boolean
  senderNumber?: string | null
  reference: string | null
  courseId: number | null
  teacherId: number | null
  note: string | null
  createdBy: string | null
  occurredAt: number
  createdAt: number
  updatedAt: number
}

export interface Summary {
  range: { from: number; to: number }
  bucket: 'day' | 'month'
  truncated: boolean
  totals: {
    volume: number
    platformIn: number
    platformOut: number
    platformNet: number
    toTeachers: number
    toTherapists: number
    toStudents: number
    refunds: number
    pending: number
    pendingCount: number
    rejected: number
    rejectedCount: number
    confirmedCount: number
    entries: number
  }
  byKind: Record<string, { amount: number; count: number }>
  byMethod: Record<string, { amount: number; count: number }>
  flows: { from: PartyType; to: PartyType; amount: number; count: number }[]
  series: { key: string; platformIn: number; platformOut: number; teachers: number; therapists: number; other: number }[]
  topTeachers: { id: string; label: string; amount: number; count: number }[]
  topPayers: { id: string; label: string; type: string; amount: number; count: number }[]
  topExpenses: { id: string; label: string; amount: number; count: number }[]
}

const egp = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const egpShort = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 })

/** 123456 piastres → "1,234.56 EGP" */
export const money = (minor: number) => `${egp.format(minor / 100)} EGP`
export const moneyShort = (minor: number) => (Math.abs(minor) >= 100_000_00 ? egpShort.format(minor / 100) : egp.format(minor / 100).replace(/\.00$/, ''))

export const dateTime = (ts: number) =>
  new Date(ts).toLocaleString('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
export const dateOnly = (ts: number) =>
  new Date(ts).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', year: 'numeric' })

export const KIND_LABEL: Record<EntryKind, string> = {
  course_payment: 'Course payment',
  plan_payment: 'Room plan',
  therapy_payment: 'Therapy session',
  refund: 'Refund',
  expense: 'Expense',
  income: 'Other income',
  payout: 'Payout',
  adjustment: 'Adjustment',
}

export const PARTY_LABEL: Record<PartyType, string> = {
  student: 'Students',
  teacher: 'Teachers',
  platform: 'Empirica',
  external: 'Outside / vendors',
  therapist: 'Therapists',
}

export const METHOD_LABEL: Record<string, string> = {
  instapay: 'InstaPay',
  manual: 'Manual',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  wallet: 'Mobile wallet',
  other: 'Other',
}

/** Party colours (validated palette; CSS variables defined in MoneyStyles). */
export const PARTY_VAR: Record<PartyType, string> = {
  teacher: 'var(--m-teacher)',
  platform: 'var(--m-platform)',
  external: 'var(--m-external)',
  therapist: 'var(--m-therapist)',
  student: 'var(--m-student)',
}

export const STATUS_META: Record<EntryStatus, { label: string; tone: string }> = {
  confirmed: { label: 'Confirmed', tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/30' },
  pending: { label: 'Pending', tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/30' },
  rejected: { label: 'Rejected', tone: 'text-red-700 dark:text-red-300 bg-red-500/10 border-red-500/30' },
  refunded: { label: 'Refunded', tone: 'text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/30' },
  void: { label: 'Void', tone: 'text-muted bg-surface-2 border-border line-through' },
}

/** Money API calls: JSON, cookies, and a typed "locked" signal. */
export class LockedError extends Error {}
export async function moneyApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api/admin/money${path}`, {
    credentials: 'include',
    headers: init.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  })
  const data = (await res.json().catch(() => ({}))) as { error?: string; locked?: boolean }
  if (res.status === 423) throw new LockedError(data.error || 'Locked')
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data as T
}
