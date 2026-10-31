import { FormEvent, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { cn } from '../../lib/cn'
import {
  Check,
  Copy,
  CheckCircle2,
  Clock,
  Inbox,
  Video,
  XCircle,
} from 'lucide-react'

type RequestStatus =
  | 'pending'
  | 'confirmed'
  | 'payment_review'
  | 'paid'
  | 'completed'
  | 'declined'
  | 'cancelled'

interface TherapistRequest {
  id: number
  clientAlias: string
  status: RequestStatus
  reason: string
  goals: string | null
  preferredTimes: string | null
  contactNote: string | null
  startsAt: number | null
  endsAt: number | null
  priceEgp: number | null
  paymentNote: string | null
  paymentReference: string | null
  declineReason: string | null
  paidAt: number | null
  paymentConfirmedAt: number | null
  meetUri: string | null
  createdAt: number
  updatedAt: number
}

interface TherapistMe {
  name: string
  googleMeet: boolean
  meetStorage: boolean
}

interface ConfirmForm {
  date: string
  from: string
  to: string
  price: string
  paymentNote: string
}

const emptyConfirm: ConfirmForm = { date: '', from: '', to: '', price: '', paymentNote: '' }

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const fmtDate = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

const statusMeta: Record<RequestStatus, { label: string; className: string }> = {
  pending: {
    label: 'New request',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  confirmed: {
    label: 'Awaiting payment',
    className: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  payment_review: {
    label: 'Payment to verify',
    className: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
  paid: {
    label: 'Paid',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  completed: {
    label: 'Completed',
    className: 'border-border bg-surface-2 text-muted',
  },
  declined: {
    label: 'Declined',
    className: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-border bg-surface-2 text-muted',
  },
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const meta = statusMeta[status]
  return (
    <span className={cn('font-ui rounded-md border px-2 py-0.5 text-[10.5px] font-bold', meta.className)}>
      {meta.label}
    </span>
  )
}

const fieldClass =
  'border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2.5 text-[13px] outline-none placeholder:text-muted/50 focus:border-accent'

export default function TherapyRequests() {
  const push = useToastStore((s) => s.push)
  const [me, setMe] = useState<TherapistMe | null>(null)
  const [requests, setRequests] = useState<TherapistRequest[] | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirmFor, setConfirmFor] = useState<number | null>(null)
  const [confirmForm, setConfirmForm] = useState<ConfirmForm>(emptyConfirm)
  const [payFor, setPayFor] = useState<number | null>(null)
  const [payMeetUri, setPayMeetUri] = useState('')
  const [declineFor, setDeclineFor] = useState<number | null>(null)
  const [declineReason, setDeclineReason] = useState('')
  const [copiedId, setCopiedId] = useState<number | null>(null)

  const reload = () => {
    api<TherapistRequest[]>('/api/therapy/requests')
      .then(setRequests)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load requests', 'err')
        setRequests([])
      })
    api<TherapistMe>('/api/therapy/me')
      .then(setMe)
      .catch(() => setMe(null))
  }
  useEffect(reload, [push])

  const confirmRequest = async (e: FormEvent, id: number) => {
    e.preventDefault()
    const startsAt = new Date(`${confirmForm.date}T${confirmForm.from}`).getTime()
    const endsAt = new Date(`${confirmForm.date}T${confirmForm.to}`).getTime()
    const priceEgp = Number(confirmForm.price)
    if (!startsAt || !endsAt || endsAt <= startsAt) {
      push('Choose a valid date and time.', 'err')
      return
    }
    if (!Number.isFinite(priceEgp) || priceEgp <= 0) {
      push('Set a session price greater than zero.', 'err')
      return
    }
    setBusyId(id)
    try {
      await api(`/api/therapy/requests/${id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          startsAt,
          endsAt,
          priceEgp,
          paymentNote: confirmForm.paymentNote,
        }),
      })
      push('Request confirmed — the client can now pay.')
      setConfirmFor(null)
      setConfirmForm(emptyConfirm)
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not confirm the request', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const declineRequest = async (id: number) => {
    setBusyId(id)
    try {
      await api(`/api/therapy/requests/${id}/decline`, {
        method: 'POST',
        body: JSON.stringify({ reason: declineReason }),
      })
      push('Request declined.')
      setDeclineFor(null)
      setDeclineReason('')
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not decline the request', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const confirmPayment = async (id: number) => {
    if (!me?.googleMeet && !payMeetUri.trim()) {
      push('Paste a Google Meet link or connect Google Meet first.', 'err')
      return
    }
    setBusyId(id)
    try {
      await api(`/api/therapy/requests/${id}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({ meetUri: payMeetUri.trim() || undefined }),
      })
      push('Payment confirmed — the Google Meet link is ready.')
      setPayFor(null)
      setPayMeetUri('')
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not confirm the payment', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const copyMeet = async (id: number, uri: string) => {
    try {
      await navigator.clipboard.writeText(uri)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      push('Could not copy the link — open it and copy from the address bar.', 'err')
    }
  }

  if (!requests || !me) return <Splash />

  const now = Date.now()
  const pending = requests.filter((r) => r.status === 'pending')
  const awaiting = requests.filter(
    (r) => r.status === 'confirmed' || r.status === 'payment_review',
  )
  const upcoming = requests.filter(
    (r) => r.status === 'paid' && r.endsAt !== null && r.endsAt > now,
  )
  const closed = requests.filter(
    (r) =>
      r.status === 'completed' ||
      r.status === 'declined' ||
      r.status === 'cancelled' ||
      (r.status === 'paid' && r.endsAt !== null && r.endsAt <= now),
  )

  const RequestCard = ({ r }: { r: TherapistRequest }) => {
    const isConfirming = confirmFor === r.id
    const isPaying = payFor === r.id
    const isDeclining = declineFor === r.id
    return (
      <div className="rounded-card border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-ui text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
              {r.clientAlias} · private alias
            </p>
            <p className="font-ui mt-1 text-[12px] text-muted">
              Requested {fmtDate(r.createdAt)}
            </p>
          </div>
          <StatusBadge status={r.status} />
        </div>

        <div className="border-border/60 mt-4 space-y-3 border-t pt-4">
          <div>
            <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
              Why they asked
            </p>
            <p className="mt-1 text-[13px] leading-relaxed">{r.reason}</p>
          </div>
          {r.goals && (
            <div>
              <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                What they want to work on
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{r.goals}</p>
            </div>
          )}
          {r.preferredTimes && (
            <div>
              <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                Preferred times
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{r.preferredTimes}</p>
            </div>
          )}
          {r.contactNote && (
            <div>
              <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                Contact note
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{r.contactNote}</p>
            </div>
          )}

          {r.startsAt && r.endsAt && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                  Session
                </p>
                <p className="mt-1 text-[13px] font-medium">
                  {fmt(r.startsAt)} → {fmt(r.endsAt)}
                </p>
              </div>
              {r.priceEgp !== null && (
                <div>
                  <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                    Price
                  </p>
                  <p className="mt-1 text-[13px] font-semibold">
                    EGP {r.priceEgp.toLocaleString('en-EG')}
                  </p>
                </div>
              )}
            </div>
          )}

          {r.paymentNote && r.status !== 'pending' && (
            <div>
              <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                Payment instructions
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{r.paymentNote}</p>
            </div>
          )}

          {r.status === 'payment_review' && (
            <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 p-3.5">
              <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-violet-700 uppercase dark:text-violet-300">
                <Clock size={13} /> Payment submitted
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                {r.paymentReference
                  ? `Client reference: ${r.paymentReference}`
                  : 'The client marked this as paid without a reference.'}
              </p>
            </div>
          )}

          {r.status === 'paid' && r.meetUri && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5">
              <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                <CheckCircle2 size={13} /> Payment confirmed
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <a
                  href={r.meetUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white dark:text-bg"
                >
                  <Video size={14} /> Join Google Meet
                </a>
                <button
                  type="button"
                  onClick={() => copyMeet(r.id, r.meetUri!)}
                  className="border-border font-ui inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-[12.5px] font-semibold text-muted transition-colors hover:text-text"
                >
                  {copiedId === r.id ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === r.id ? 'Copied' : 'Copy link'}
                </button>
              </div>
            </div>
          )}

          {r.status === 'declined' && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5">
              <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-red-700 uppercase dark:text-red-300">
                <XCircle size={13} /> Declined
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                {r.declineReason || 'No reason was provided.'}
              </p>
            </div>
          )}

          {r.status === 'cancelled' && (
            <p className="font-ui text-[12.5px] text-muted">This request was cancelled.</p>
          )}

          {r.status === 'pending' && !isConfirming && !isDeclining && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmFor(r.id)
                  setConfirmForm(emptyConfirm)
                  setDeclineFor(null)
                }}
                className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2.5 text-[12.5px] font-semibold text-white dark:text-bg"
              >
                Confirm & set price
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeclineFor(r.id)
                  setDeclineReason('')
                  setConfirmFor(null)
                }}
                className="border-border font-ui rounded-lg border px-4 py-2.5 text-[12.5px] font-semibold text-muted transition-colors hover:text-danger"
              >
                Decline
              </button>
            </div>
          )}

          {isConfirming && (
            <form
              onSubmit={(e) => confirmRequest(e, r.id)}
              className="border-border/60 mt-2 space-y-3 border-t pt-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="font-ui block text-[11.5px] font-semibold text-muted">
                  Date
                  <input
                    type="date"
                    required
                    value={confirmForm.date}
                    onChange={(e) => setConfirmForm({ ...confirmForm, date: e.target.value })}
                    className={fieldClass}
                  />
                </label>
                <label className="font-ui block text-[11.5px] font-semibold text-muted">
                  From
                  <input
                    type="time"
                    required
                    value={confirmForm.from}
                    onChange={(e) => setConfirmForm({ ...confirmForm, from: e.target.value })}
                    className={fieldClass}
                  />
                </label>
                <label className="font-ui block text-[11.5px] font-semibold text-muted">
                  To
                  <input
                    type="time"
                    required
                    value={confirmForm.to}
                    onChange={(e) => setConfirmForm({ ...confirmForm, to: e.target.value })}
                    className={fieldClass}
                  />
                </label>
              </div>
              <label className="font-ui block text-[11.5px] font-semibold text-muted">
                Session price (EGP)
                <input
                  type="number"
                  min={1}
                  required
                  value={confirmForm.price}
                  onChange={(e) => setConfirmForm({ ...confirmForm, price: e.target.value })}
                  placeholder="e.g. 600"
                  className={fieldClass}
                />
              </label>
              <label className="font-ui block text-[11.5px] font-semibold text-muted">
                Payment instructions
                <textarea
                  rows={2}
                  value={confirmForm.paymentNote}
                  onChange={(e) => setConfirmForm({ ...confirmForm, paymentNote: e.target.value })}
                  placeholder="InstaPay / bank details, or how the client should pay."
                  className={fieldClass}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  disabled={busyId === r.id}
                  className="bg-accent hover:bg-accent-hover font-ui rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                >
                  {busyId === r.id ? 'Confirming…' : 'Confirm request'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmFor(null)
                    setConfirmForm(emptyConfirm)
                  }}
                  className="border-border font-ui rounded-lg border py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {isDeclining && (
            <div className="border-border/60 mt-2 space-y-3 border-t pt-4">
              <label className="font-ui block text-[11.5px] font-semibold text-muted">
                Reason for declining <span className="font-normal">(optional)</span>
                <textarea
                  rows={2}
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder="Let the client know why, if you are comfortable sharing."
                  className={fieldClass}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => declineRequest(r.id)}
                  className="font-ui rounded-lg bg-red-600 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
                >
                  {busyId === r.id ? 'Declining…' : 'Decline request'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeclineFor(null)
                    setDeclineReason('')
                  }}
                  className="border-border font-ui rounded-lg border py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {(r.status === 'confirmed' || r.status === 'payment_review') && !isPaying && (
            <button
              type="button"
              disabled={!me.meetStorage}
              title={
                me.meetStorage
                  ? 'Confirm the payment and release the Meet link'
                  : 'Configure TOKEN_ENC_KEY before confirming payments'
              }
              onClick={() => {
                setPayFor(r.id)
                setPayMeetUri('')
              }}
              className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2.5 text-[12.5px] font-semibold text-white disabled:opacity-50 dark:text-bg"
            >
              Confirm payment received
            </button>
          )}

          {isPaying && (
            <div className="border-border/60 mt-2 space-y-3 border-t pt-4">
              <label className="font-ui block text-[11.5px] font-semibold text-muted">
                Google Meet link <span className="font-normal">(optional if auto-create is on)</span>
                <input
                  type="url"
                  value={payMeetUri}
                  onChange={(e) => setPayMeetUri(e.target.value)}
                  placeholder="https://meet.google.com/…"
                  className={fieldClass}
                />
              </label>
              <p className="font-ui text-[11.5px] leading-snug text-muted">
                {me.googleMeet
                  ? 'Leave this blank to create a private Google Meet link automatically.'
                  : 'Google Meet is not connected. Paste a Meet link to release to the client.'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyId === r.id || !me.meetStorage}
                  onClick={() => confirmPayment(r.id)}
                  className="bg-accent hover:bg-accent-hover font-ui rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                >
                  {busyId === r.id ? 'Confirming…' : 'Confirm payment'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayFor(null)
                    setPayMeetUri('')
                  }}
                  className="border-border font-ui rounded-lg border py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Requests</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Review therapy requests, confirm a date and price, and release the Meet link after payment.
        </p>
      </header>

      {(!me.googleMeet || !me.meetStorage) && (
        <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="font-ui text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
            {!me.meetStorage
              ? 'Meeting links cannot be stored until TOKEN_ENC_KEY is configured.'
              : 'Google Meet is not connected. You can paste a Meet link when confirming payment.'}
          </p>
        </div>
      )}

      <section className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <Inbox size={16} className="text-accent" />
          <h2 className="text-[19px] font-semibold">New requests</h2>
          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
            {pending.length}
          </span>
        </div>
        {pending.length === 0 ? (
          <p className="font-ui rounded-card border border-border bg-surface/80 p-5 text-[13px] text-muted">
            No new requests right now.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {pending.map((r) => <RequestCard key={r.id} r={r} />)}
          </div>
        )}
      </section>

      <section className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <Clock size={16} className="text-accent" />
          <h2 className="text-[19px] font-semibold">Awaiting payment</h2>
          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
            {awaiting.length}
          </span>
        </div>
        {awaiting.length === 0 ? (
          <p className="font-ui rounded-card border border-border bg-surface/80 p-5 text-[13px] text-muted">
            No sessions waiting for payment.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {awaiting.map((r) => <RequestCard key={r.id} r={r} />)}
          </div>
        )}
      </section>

      <section className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <Video size={16} className="text-accent" />
          <h2 className="text-[19px] font-semibold">Upcoming sessions</h2>
          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
            {upcoming.length}
          </span>
        </div>
        {upcoming.length === 0 ? (
          <p className="font-ui rounded-card border border-border bg-surface/80 p-5 text-[13px] text-muted">
            No upcoming paid sessions.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {upcoming.map((r) => <RequestCard key={r.id} r={r} />)}
          </div>
        )}
      </section>

      {closed.length > 0 && (
        <section>
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 size={16} className="text-muted" />
            <h2 className="text-[19px] font-semibold">Past & closed</h2>
            <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
              {closed.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {closed.map((r) => <RequestCard key={r.id} r={r} />)}
          </div>
        </section>
      )}
    </div>
  )
}
