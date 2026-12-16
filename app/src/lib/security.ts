import { api } from './api'

export interface SecuritySession {
  key: string
  current: boolean
  label: string
  browser: string
  os: string
  deviceType: string
  place: string | null
  createdAt: number | null
  lastSeenAt: number | null
  trusted: boolean
}

export interface TrustedDevice {
  id: number
  label: string | null
  createdAt: number
  lastUsedAt: number | null
  current: boolean
}

export interface SignInEvent {
  at: number
  label: string
  deviceType: string
  place: string | null
  method: string
  trusted: boolean
  current: boolean
}

export interface SecurityOverview {
  whatsapp: string | null
  /** Only true on the owner's admin browsers (session hidden from the account holder). */
  adminBrowser?: boolean
  policy: { singleDevice: boolean; oneLiveSession: boolean }
  currentDevice: { trusted: boolean; label: string; deviceType: string }
  sessions: SecuritySession[]
  trustedDevices: TrustedDevice[]
  recentSignIns: SignInEvent[]
}

export const getSecurity = () => api<SecurityOverview>('/api/auth/security')

export const saveWhatsapp = (whatsapp: string | null) =>
  api<{ whatsapp: string | null }>('/api/auth/whatsapp', {
    method: 'PUT',
    body: JSON.stringify({ whatsapp }),
  })

export const revokeSession = (key: string) =>
  api<{ ok: boolean }>('/api/auth/sessions/revoke', {
    method: 'POST',
    body: JSON.stringify({ key }),
  })

export const revokeOtherSessions = () =>
  api<{ ok: boolean; revoked: number }>('/api/auth/sessions/revoke-others', { method: 'POST' })

export const trustThisDevice = () => api<{ ok: boolean }>('/api/auth/devices/trust', { method: 'POST' })

export const removeTrustedDevice = (id: number) =>
  api<{ ok: boolean; signedOut: number }>(`/api/auth/devices/${id}`, { method: 'DELETE' })

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function timeAgo(ts: number | null): string {
  if (ts == null) return '—'
  const diff = Math.max(0, Date.now() - ts)
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`
  return formatDate(ts)
}
