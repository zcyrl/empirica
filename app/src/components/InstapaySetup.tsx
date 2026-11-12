import { FormEvent, useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CheckCircle2, Loader2, X } from 'lucide-react'
import { api } from '../lib/api'
import { isValidInstapayLink } from '../lib/payments'
import { useAuthStore, isTeacher } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import InstaPayLogo from './InstaPayLogo'

export interface InstapayState {
  configured: boolean
  masked: string | null
  updatedAt: number | null
}

const DISMISS_KEY = 'empirica:instapay-later'

export function InstapayLinkForm({
  onSaved,
  onCancel,
  submitLabel = 'Save InstaPay link',
}: {
  onSaved?: (state: InstapayState) => void
  onCancel?: () => void
  submitLabel?: string
}) {
  const push = useToastStore((s) => s.push)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const check = isValidInstapayLink(link)
    if (!check.ok) {
      setError(check.error || 'Enter a valid InstaPay link.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const state = await api<InstapayState & { ok: boolean }>('/api/teacher/instapay', {
        method: 'PUT',
        body: JSON.stringify({ link: link.trim() }),
      })
      push('InstaPay link saved — your paid courses can now accept students.')
      setLink('')
      window.dispatchEvent(new Event('instapay-updated'))
      onSaved?.(state)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the link.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="font-ui block text-[11.5px] font-semibold text-muted">
        InstaPay payment link
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://ipn.eg/S/…"
          autoComplete="off"
          spellCheck={false}
          className="border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
        />
      </label>
      {error && <p className="font-ui text-[12px] font-medium text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          className="bg-accent hover:bg-accent-hover font-ui inline-flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
        >
          {busy && <Loader2 size={14} className="animate-spin" />}
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="font-ui rounded-lg border border-border px-3 py-2.5 text-[13px] font-semibold text-muted hover:text-text disabled:opacity-60"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

export function InstapaySetupModal({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved?: (state: InstapayState) => void
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="instapay-setup-title"
        className="rounded-card border-border bg-surface relative w-full max-w-md border p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-lg p-1.5 text-muted hover:bg-accent-soft hover:text-text"
        >
          <X size={16} />
        </button>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-bg">
            <InstaPayLogo height={22} />
          </div>
          <div>
            <h2 id="instapay-setup-title" className="text-[20px] font-semibold">
              Set up InstaPay
            </h2>
            <p className="font-ui text-[12px] text-muted">One link, paid courses enabled.</p>
          </div>
        </div>
        <p className="font-ui mt-4 text-[13px] leading-relaxed text-muted">
          Students pay you directly through InstaPay. Your link is stored encrypted and never shown
          to anyone — not even to you after saving. Students only see a masked version.
        </p>
        <InstapayLinkForm onSaved={onSaved} />
        <button
          type="button"
          onClick={onClose}
          className="font-ui mt-3 w-full rounded-lg py-2 text-[12.5px] font-semibold text-muted hover:text-text"
        >
          Later — I will add it from Room &amp; Plan
        </button>
        <p className="font-ui mt-2 text-center text-[10.5px] text-muted/80">
          Paid courses cannot be published or sold until a link is saved.
        </p>
      </div>
    </div>
  )
}

/**
 * Shown once per teacher area visit when the teacher has no InstaPay link.
 * "Later" is remembered for the browser session; banners stay visible.
 */
export default function TeacherInstapayGate() {
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const [state, setState] = useState<InstapayState | null>(null)
  const [open, setOpen] = useState(false)
  const inTeacherArea = location.pathname.startsWith('/teacher')

  useEffect(() => {
    if (!inTeacherArea || !isTeacher(user)) return
    let cancelled = false
    api<InstapayState>('/api/teacher/instapay')
      .then((next) => {
        if (cancelled) return
        setState(next)
        if (!next.configured && sessionStorage.getItem(DISMISS_KEY) !== '1') setOpen(true)
      })
      .catch(() => {
        /* no teacher room / transient error: no modal */
      })
    return () => {
      cancelled = true
    }
  }, [inTeacherArea, user])

  useEffect(() => {
    const refresh = () => {
      if (!inTeacherArea || !isTeacher(user)) return
      api<InstapayState>('/api/teacher/instapay')
        .then((next) => {
          setState(next)
          if (next.configured) setOpen(false)
        })
        .catch(() => {})
    }
    window.addEventListener('instapay-updated', refresh)
    return () => window.removeEventListener('instapay-updated', refresh)
  }, [inTeacherArea, user])

  if (!open) return null
  return (
    <InstapaySetupModal
      onClose={() => {
        sessionStorage.setItem(DISMISS_KEY, '1')
        setOpen(false)
      }}
      onSaved={(next) => {
        sessionStorage.removeItem(DISMISS_KEY)
        setState(next)
        setOpen(false)
      }}
    />
  )
}

export function InstapayBanner({ onSetup }: { onSetup?: () => void }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/15">
        <CheckCircle2 size={16} className="text-amber-600 dark:text-amber-400" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-amber-800 dark:text-amber-200">
          Add your InstaPay link to sell paid courses
        </p>
        <p className="font-ui text-[12px] text-amber-700/80 dark:text-amber-200/80">
          Without it, students cannot checkout and paid courses stay unpublished.
        </p>
      </div>
      {onSetup && (
        <button
          type="button"
          onClick={onSetup}
          className="font-ui rounded-lg bg-amber-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-amber-700"
        >
          Set up now
        </button>
      )}
    </div>
  )
}
