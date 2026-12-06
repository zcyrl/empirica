/**
 * Client-side mirrors of the payment rules in functions/api/_payments.js.
 * Keep the validation and split rules in sync with the server.
 */

export const DAY_MS = 86_400_000
export const MAX_INSTAPAY_LINK_LENGTH = 500
export const INSTAPAY_ALLOWED_HOSTS = ['ipn.eg', 'instapay.eg'] as const
export const INSTALLMENT_INTERVALS = [14, 30, 60] as const

export function isValidInstapayLink(value: string): { ok: boolean; error?: string } {
  const raw = value.trim()
  if (!raw) return { ok: false, error: 'Paste your InstaPay payment link.' }
  if (raw.length > MAX_INSTAPAY_LINK_LENGTH)
    return { ok: false, error: `The link must be ${MAX_INSTAPAY_LINK_LENGTH} characters or fewer.` }
  if (/[\u0000-\u001f\u007f\s]/.test(raw))
    return { ok: false, error: 'The link contains invalid characters.' }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: 'That is not a valid URL.' }
  }
  if (url.protocol !== 'https:')
    return { ok: false, error: 'The InstaPay link must start with https://.' }
  if (url.username || url.password)
    return { ok: false, error: 'The link must not contain a username or password.' }
  if (url.port) return { ok: false, error: 'The link must not use a custom port.' }
  const hostname = url.hostname.toLowerCase()
  const allowed = INSTAPAY_ALLOWED_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  )
  if (!allowed)
    return {
      ok: false,
      error: `The link host must be ${INSTAPAY_ALLOWED_HOSTS.join(' or ')} (or a subdomain).`,
    }
  return { ok: true }
}

/** Mirrors validateSenderNumber() in functions/api/_payments.js. */
export function validateSenderNumber(value: string): {
  ok: boolean
  error?: string
  value?: string
} {
  const raw = value.trim()
  if (!raw) return { ok: false, error: 'Enter the phone number you transferred from.' }
  if (raw.length > 32)
    return { ok: false, error: 'Enter a valid phone number (8–15 digits, optionally starting with +).' }
  const compact = raw.replace(/[\s().-]/g, '')
  if (!/^\+?\d+$/.test(compact))
    return { ok: false, error: 'Enter a valid phone number (8–15 digits, optionally starting with +).' }
  const hasPlus = compact.startsWith('+')
  const digits = hasPlus ? compact.slice(1) : compact
  if (digits.length < 8 || digits.length > 15)
    return { ok: false, error: 'Enter a valid phone number (8–15 digits, optionally starting with +).' }
  return { ok: true, value: hasPlus ? `+${digits}` : digits }
}

/** Mirrors splitInstallments() in functions/api/_payments.js. Returns piastres. */
export function splitEgpAmounts(totalEgp: number, count: number): number[] {
  const totalMinor = Math.round(totalEgp * 100)
  if (totalMinor <= 0 || totalMinor % 100 !== 0) throw new Error('Enter a whole-EGP course price.')
  if (count < 1 || count > 3) throw new Error('Installments must be 1, 2 or 3.')
  const baseMinor = Math.floor(totalMinor / count / 100) * 100
  if (baseMinor < 100) throw new Error('Each installment must be at least 1 EGP.')
  const remainder = totalMinor - baseMinor * count
  const parts = new Array(count).fill(baseMinor) as number[]
  parts[0] += remainder
  return parts
}

export function formatEgpMinor(minor: number | null | undefined): string {
  const value = Number(minor ?? 0) / 100
  if (!Number.isFinite(value)) return 'EGP 0'
  return `EGP ${value.toLocaleString('en-EG', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatEgp(egp: number | null | undefined): string {
  if (egp === null || egp === undefined) return 'Free'
  return formatEgpMinor(Math.round(egp * 100))
}

export function formatCairoDate(ts: number | null | undefined, withTime = false): string {
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleString('en-GB', {
      timeZone: 'Africa/Cairo',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    })
  } catch {
    return new Date(ts).toLocaleDateString()
  }
}

export function formatCairoDateTime(ts: number | null | undefined): string {
  return formatCairoDate(ts, true)
}

export function daysFromNow(ts: number, now = Date.now()): number {
  return Math.ceil((ts - now) / DAY_MS)
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  awaiting_payment: 'Awaiting payment',
  submitted: 'Sent for confirmation',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
  refunded: 'Refunded',
  waived: 'Waived',
}

export function statusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status
}

export function statusTone(status: string): string {
  switch (status) {
    case 'confirmed':
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    case 'submitted':
      return 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300'
    case 'rejected':
      return 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
    case 'waived':
      return 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300'
    case 'refunded':
      return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    default:
      return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  }
}
