import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Loader2,
  MessageCircle,
  Monitor,
  MonitorSmartphone,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '../lib/cn'
import {
  formatDate,
  getSecurity,
  removeTrustedDevice,
  revokeOtherSessions,
  revokeSession,
  saveWhatsapp,
  timeAgo,
  trustThisDevice,
  type SecurityOverview,
  type TrustedDevice,
} from '../lib/security'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'

type TabKey = 'password' | 'contact' | 'devices'

interface Props {
  open: boolean
  initialTab?: TabKey
  onClose: () => void
  onChanged?: () => void
}

const TABS: Array<{ id: TabKey; label: string; subtitle: string; icon: LucideIcon }> = [
  { id: 'password', label: 'Password', subtitle: 'Change your password', icon: KeyRound },
  { id: 'contact', label: 'Contact', subtitle: 'WhatsApp number', icon: MessageCircle },
  { id: 'devices', label: 'Devices', subtitle: 'Where you’re signed in', icon: MonitorSmartphone },
]

function DeviceIcon({ type, size = 16, className }: { type: string; size?: number; className?: string }) {
  const Icon =
    type === 'desktop' ? Monitor : type === 'mobile' ? Smartphone : type === 'tablet' ? Tablet : HelpCircle
  return <Icon size={size} className={className} />
}

function Pill({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'green' | 'amber' | 'accent' }) {
  return (
    <span
      className={cn(
        'font-ui inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
        tone === 'green' && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
        tone === 'amber' && 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
        tone === 'accent' && 'bg-accent/15 text-accent',
        tone === 'muted' && 'bg-surface-2 text-muted',
      )}
    >
      {children}
    </span>
  )
}

const passwordStrength = (pw: string): { score: number; label: string } => {
  if (!pw) return { score: 0, label: '' }
  const checks = [
    pw.length >= 8,
    pw.length >= 12,
    /[a-z]/.test(pw) && /[A-Z]/.test(pw),
    /\d/.test(pw),
    /[^A-Za-z0-9]/.test(pw),
  ]
  const raw = checks.filter(Boolean).length
  const score = Math.max(1, Math.min(4, Math.ceil((raw * 4) / 5)))
  return { score, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][score] }
}

const strengthBar = (score: number) =>
  score === 1 ? 'bg-red-500' : score === 2 ? 'bg-amber-500' : score === 3 ? 'bg-sky-500' : 'bg-emerald-500'

const methodLabel = (method: string) =>
  method === 'password'
    ? 'Password'
    : method === 'magic_link'
      ? 'Email link'
      : method === 'reset'
        ? 'Password reset'
        : method

const inputCls =
  'w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none transition-colors focus:border-accent'

export default function SecurityCenterModal({ open, initialTab, onClose, onChanged }: Props) {
  const push = useToastStore((s) => s.push)
  const panelRef = useRef<HTMLDivElement>(null)

  const [tab, setTab] = useState<TabKey>(initialTab ?? 'password')
  const [overview, setOverview] = useState<SecurityOverview | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const loadSecurity = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setLoadError('')
    try {
      const data = await getSecurity()
      setOverview(data)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load your security settings.')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setTab(initialTab ?? 'password')
    void loadSecurity()
  }, [open, initialTab, loadSecurity])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    panelRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Password tab state
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [passError, setPassError] = useState('')

  // Contact tab state
  const [whatsappInput, setWhatsappInput] = useState('')
  const [contactError, setContactError] = useState('')

  useEffect(() => {
    if (overview) setWhatsappInput(overview.whatsapp ?? '')
  }, [overview])

  const refreshAfterMutation = async () => {
    await loadSecurity(true)
    onChanged?.()
  }

  const handleChangePassword = async () => {
    setPassError('')
    if (newPassword.length < 8) {
      setPassError('New password must be at least 8 characters long.')
      return
    }
    if (newPassword.length > 200) {
      setPassError('New password must be 200 characters or fewer.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPassError('Passwords do not match.')
      return
    }
    if (newPassword === currentPassword) {
      setPassError('Choose a new password that is different from the current one.')
      return
    }
    setBusy('password')
    try {
      await useAuthStore.getState().changePassword(currentPassword, newPassword)
      push('Password updated — other devices were signed out.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setShowPasswords(false)
      await refreshAfterMutation()
    } catch (err) {
      setPassError(err instanceof Error ? err.message : 'Could not update password.')
    } finally {
      setBusy(null)
    }
  }

  const handleSaveWhatsapp = async () => {
    setContactError('')
    setBusy('whatsapp')
    try {
      const res = await saveWhatsapp(whatsappInput.trim() ? whatsappInput : null)
      push(res.whatsapp ? 'WhatsApp number saved.' : 'WhatsApp number removed.')
      await refreshAfterMutation()
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Could not save your WhatsApp number.')
    } finally {
      setBusy(null)
    }
  }

  const handleRemoveWhatsapp = async () => {
    if (!window.confirm('Remove your WhatsApp number? Nobody will be able to see it anymore.')) return
    setContactError('')
    setBusy('whatsapp')
    try {
      await saveWhatsapp(null)
      push('WhatsApp number removed.')
      await refreshAfterMutation()
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Could not remove your WhatsApp number.')
    } finally {
      setBusy(null)
    }
  }

  const handleTrustDevice = async () => {
    setBusy('trust')
    try {
      await trustThisDevice()
      push('This device is now trusted.')
      await refreshAfterMutation()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not trust this device.', 'err')
    } finally {
      setBusy(null)
    }
  }

  const handleRevokeSession = async (key: string, label: string) => {
    if (!window.confirm(`Sign out ${label}? It will need to sign in again.`)) return
    setBusy(`session:${key}`)
    try {
      await revokeSession(key)
      push('Device signed out.')
      await refreshAfterMutation()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not sign that device out.', 'err')
    } finally {
      setBusy(null)
    }
  }

  const handleRevokeOthers = async () => {
    if (!window.confirm('Sign out all other devices? You will stay signed in on this device only.')) return
    setBusy('others')
    try {
      const res = await revokeOtherSessions()
      push(`Signed out ${res.revoked} other device${res.revoked === 1 ? '' : 's'}.`)
      await refreshAfterMutation()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not sign out the other devices.', 'err')
    } finally {
      setBusy(null)
    }
  }

  const handleRemoveDevice = async (device: TrustedDevice) => {
    const label = device.label || 'this device'
    const message = device.current
      ? `Remove trust from ${label}?`
      : `Remove trust from ${label}? It will also be signed out.`
    if (!window.confirm(message)) return
    setBusy(`device:${device.id}`)
    try {
      const res = await removeTrustedDevice(device.id)
      push(
        res.signedOut > 0
          ? `Removed trust and signed out ${res.signedOut} session${res.signedOut === 1 ? '' : 's'}.`
          : 'Removed from trusted devices.',
      )
      await refreshAfterMutation()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not remove that device.', 'err')
    } finally {
      setBusy(null)
    }
  }

  if (!open) return null

  const strength = passwordStrength(newPassword)
  const otherSessions = overview?.sessions.filter((s) => !s.current) ?? []
  const contactChanged = (overview?.whatsapp ?? '') !== whatsappInput.trim()

  return createPortal(
    <div
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 backdrop-blur-sm"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-center-title"
        tabIndex={-1}
        className="w-full max-w-4xl h-[min(760px,92vh)] rounded-2xl border border-border bg-surface shadow-2xl flex flex-col sm:flex-row overflow-hidden outline-none font-ui"
      >
        <nav className="sm:w-60 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 sm:p-4 flex flex-row sm:flex-col gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map(({ id, label, subtitle, icon: Icon }) => {
            const active = tab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 sm:w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer',
                  active
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-transparent text-muted hover:bg-surface-2 hover:text-text',
                )}
              >
                <Icon size={16} className="shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight">{label}</span>
                  <span className="font-ui hidden sm:block text-[11px] leading-tight text-muted">{subtitle}</span>
                </span>
              </button>
            )
          })}
        </nav>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <ShieldCheck size={20} />
              </span>
              <div className="min-w-0">
                <h2 id="security-center-title" className="text-[17px] font-bold leading-tight text-text">
                  Security
                </h2>
                <p className="font-ui text-[12px] text-muted">
                  Manage your password, contact number and signed-in devices
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-text cursor-pointer"
            >
              <X size={18} />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
            {loading && !overview ? (
              <div className="space-y-3" aria-label="Loading security settings">
                <div className="h-20 animate-pulse rounded-xl bg-surface-2" />
                <div className="h-20 animate-pulse rounded-xl bg-surface-2" />
                <div className="h-20 animate-pulse rounded-xl bg-surface-2" />
              </div>
            ) : !overview && loadError ? (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
                <p className="text-[12.5px] text-red-500">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadSecurity()}
                  className="font-ui mt-3 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-surface-2 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : !overview ? null : tab === 'password' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleChangePassword()
                }}
                className="max-w-md space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[14px] font-bold text-text">Change password</h3>
                    <p className="font-ui text-[11.5px] text-muted">Use at least 8 characters.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="font-ui inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11.5px] font-semibold text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
                    aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  >
                    {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
                    {showPasswords ? 'Hide' : 'Show'}
                  </button>
                </div>

                {passError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
                    {passError}
                  </div>
                )}

                <div>
                  <label htmlFor="security-current-password" className="mb-1 block text-[11.5px] font-semibold text-muted">
                    Current password
                  </label>
                  <input
                    id="security-current-password"
                    type={showPasswords ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="security-new-password" className="mb-1 block text-[11.5px] font-semibold text-muted">
                    New password
                  </label>
                  <input
                    id="security-new-password"
                    type={showPasswords ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    className={inputCls}
                  />
                  {newPassword && (
                    <div className="mt-2">
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4].map((segment) => (
                          <span
                            key={segment}
                            className={cn(
                              'h-1.5 flex-1 rounded-full transition-colors',
                              segment <= strength.score ? strengthBar(strength.score) : 'bg-surface-2',
                            )}
                          />
                        ))}
                      </div>
                      <p className="font-ui mt-1 text-[11px] text-muted">{strength.label}</p>
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="security-confirm-password" className="mb-1 block text-[11.5px] font-semibold text-muted">
                    Confirm new password
                  </label>
                  <input
                    id="security-confirm-password"
                    type={showPasswords ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    className={inputCls}
                  />
                </div>

                <p className="rounded-lg border border-border bg-bg/60 px-3 py-2 text-[11.5px] text-muted">
                  Changing your password signs you out on every other device.
                </p>

                <button
                  type="submit"
                  disabled={busy === 'password'}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-semibold text-bg transition-colors hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                >
                  {busy === 'password' && <Loader2 size={14} className="animate-spin" />}
                  Update password
                </button>
              </form>
            ) : tab === 'contact' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSaveWhatsapp()
                }}
                className="max-w-lg space-y-4"
              >
                <div>
                  <h3 className="text-[14px] font-bold text-text">WhatsApp number</h3>
                  <p className="font-ui mt-0.5 text-[11.5px] text-muted">
                    Optional. Lets Empirica{overview.policy.singleDevice ? ' and your teachers' : ''} reach you on WhatsApp.
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-bg/40 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-ui text-[11.5px] font-semibold text-muted">Saved number</span>
                    {overview.whatsapp ? (
                      <>
                        <span className="font-mono text-[13px] font-semibold text-text">{overview.whatsapp}</span>
                        <Pill tone="amber">Unverified</Pill>
                      </>
                    ) : (
                      <span className="text-[12.5px] text-muted">Not added</span>
                    )}
                  </div>
                </div>

                {contactError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
                    {contactError}
                  </div>
                )}

                <div>
                  <label htmlFor="security-whatsapp" className="mb-1 block text-[11.5px] font-semibold text-muted">
                    WhatsApp number
                  </label>
                  <input
                    id="security-whatsapp"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="+20 100 123 4567"
                    value={whatsappInput}
                    onChange={(e) => setWhatsappInput(e.target.value)}
                    className={inputCls}
                  />
                  <p className="font-ui mt-1 text-[11px] text-muted">
                    Include your country code. Egyptian numbers starting with 01 are fine.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy === 'whatsapp' || !contactChanged}
                    className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[12.5px] font-semibold text-bg transition-colors hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {busy === 'whatsapp' && <Loader2 size={13} className="animate-spin" />}
                    Save
                  </button>
                  {overview.whatsapp && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveWhatsapp()}
                      disabled={busy === 'whatsapp'}
                      className="rounded-xl border border-red-500/30 px-3.5 py-2 text-[12.5px] font-semibold text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-60 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <p className="border-t border-border/60 pt-3 text-[11.5px] text-muted">
                  {overview.policy.singleDevice
                    ? "Visible to you, Empirica admins and the teachers of courses you're enrolled in."
                    : 'Visible to you and Empirica admins.'}
                </p>
              </form>
            ) : (
              <div className="space-y-6">
                {overview.adminBrowser && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12px] font-semibold text-amber-700 dark:text-amber-300">
                    Admin browser: this session is hidden from the account holder and logged in the admin audit log.
                  </div>
                )}
                {(overview.policy.singleDevice || overview.policy.oneLiveSession) && (
                  <div className="rounded-xl border border-accent/25 bg-accent-soft/60 px-3.5 py-2.5 text-[12px] text-text">
                    {overview.policy.singleDevice
                      ? 'Student accounts stay signed in on one device at a time. Signing in somewhere else signs this device out.'
                      : 'You can stay signed in on several devices, but only one class or board can run at a time.'}
                  </div>
                )}

                <section>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted">This device</h3>
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-bg/40 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                      <DeviceIcon type={overview.currentDevice.deviceType} size={19} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-text">{overview.currentDevice.label}</p>
                      <p className="font-ui text-[11.5px] text-muted">
                        Sign-ins from devices you haven't trusted send you an alert.
                      </p>
                    </div>
                    {overview.currentDevice.trusted ? (
                      <Pill tone="green">Trusted</Pill>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleTrustDevice()}
                        disabled={busy === 'trust'}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[12px] font-semibold text-bg transition-colors hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                      >
                        {busy === 'trust' && <Loader2 size={13} className="animate-spin" />}
                        Trust this device
                      </button>
                    )}
                  </div>
                </section>

                <section>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[12px] font-bold uppercase tracking-wider text-muted">
                      Active sessions ({overview.sessions.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => void handleRevokeOthers()}
                      disabled={otherSessions.length === 0 || busy === 'others'}
                      className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11.5px] font-semibold text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-40 cursor-pointer"
                    >
                      {busy === 'others' && <Loader2 size={12} className="animate-spin" />}
                      Sign out all other devices
                    </button>
                  </div>
                  <div className="rounded-xl border border-border">
                    {overview.sessions.length === 0 ? (
                      <p className="p-4 text-[12.5px] text-muted">No active sessions.</p>
                    ) : (
                      overview.sessions.map((s) => (
                        <div
                          key={s.key}
                          className="flex flex-wrap items-center gap-3 border-b border-border/50 p-3.5 last:border-0"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                            <DeviceIcon type={s.deviceType} size={17} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-semibold text-text">{s.label}</span>
                              {s.current && <Pill tone="accent">This device</Pill>}
                              {s.trusted && <Pill tone="green">Trusted</Pill>}
                            </div>
                            <p className="font-ui truncate text-[11.5px] text-muted">
                              {s.place ? `${s.place} · ` : ''}
                              {s.createdAt ? `Signed in on ${formatDate(s.createdAt)}` : 'Signed in earlier'}
                            </p>
                            <p className="font-ui text-[11px] text-muted/80">
                              {s.current ? 'Active now' : `Active ${s.lastSeenAt ? timeAgo(s.lastSeenAt) : 'earlier'}`}
                            </p>
                          </div>
                          {!s.current && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeSession(s.key, s.label)}
                              disabled={busy === `session:${s.key}`}
                              className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11.5px] font-semibold text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
                            >
                              {busy === `session:${s.key}` && <Loader2 size={12} className="animate-spin" />}
                              Sign out
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted">Trusted devices</h3>
                  <div className="rounded-xl border border-border">
                    {overview.trustedDevices.length === 0 ? (
                      <p className="p-4 text-[12.5px] text-muted">
                        No trusted devices yet. Sign in on a device you use often and trust it here.
                      </p>
                    ) : (
                      overview.trustedDevices.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-wrap items-center gap-3 border-b border-border/50 p-3.5 last:border-0"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            <ShieldCheck size={17} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-semibold text-text">
                                {d.label || 'Unknown device'}
                              </span>
                              {d.current && <Pill tone="accent">This device</Pill>}
                            </div>
                            <p className="font-ui text-[11.5px] text-muted">Trusted {formatDate(d.createdAt)}</p>
                            <p className="font-ui text-[11px] text-muted/80">
                              Last used {timeAgo(d.lastUsedAt ?? d.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveDevice(d)}
                            disabled={busy === `device:${d.id}`}
                            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11.5px] font-semibold text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
                          >
                            {busy === `device:${d.id}` ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Trash2 size={12} />
                            )}
                            Remove
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-muted">Recent sign-ins</h3>
                  <div className="rounded-xl border border-border">
                    {overview.recentSignIns.length === 0 ? (
                      <p className="p-4 text-[12.5px] text-muted">No sign-ins recorded yet.</p>
                    ) : (
                      overview.recentSignIns.map((event, index) => (
                        <div
                          key={`${event.at}-${index}`}
                          className="flex flex-wrap items-center gap-2.5 border-b border-border/50 px-3.5 py-2.5 last:border-0"
                        >
                          <DeviceIcon type={event.deviceType} size={15} className="shrink-0 text-muted" />
                          <div className="min-w-0 flex-1">
                            <p className="font-ui truncate text-[12px] text-text">
                              <span className="font-semibold">{event.label}</span>
                              {event.place ? ` · ${event.place}` : ''} · {timeAgo(event.at)}
                            </p>
                            <p className="font-ui text-[11px] text-muted">{methodLabel(event.method)}</p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {!event.trusted && <Pill tone="amber">Not trusted</Pill>}
                            {event.current && <Pill tone="accent">This device</Pill>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
