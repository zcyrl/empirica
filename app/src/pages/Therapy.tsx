import { FormEvent, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import Splash from '../components/Splash'
import TherapyLogo from '../components/TherapyLogo'
import { cn } from '../lib/cn'
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  HeartHandshake,
  ShieldAlert,
  Video,
  XCircle,
} from 'lucide-react'

interface TherapistRow {
  id: number
  name: string
  title: string | null
  bio: string | null
}

type RequestStatus =
  | 'pending'
  | 'confirmed'
  | 'payment_review'
  | 'paid'
  | 'completed'
  | 'declined'
  | 'cancelled'

interface MyRequest {
  id: number
  therapistId: number
  therapistName: string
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
  meetUri: string | null
  meetUnlocksAt: number | null
  createdAt: number
  updatedAt: number
}

interface RequestForm {
  reason: string
  goals: string
  preferredTimes: string
  contactNote: string
}

const emptyForm: RequestForm = { reason: '', goals: '', preferredTimes: '', contactNote: '' }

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
    label: 'Awaiting confirmation',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  confirmed: {
    label: 'Payment required',
    className: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  payment_review: {
    label: 'Payment under review',
    className: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
  paid: {
    label: 'Confirmed & paid',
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

function ClientRequestCard({
  request,
  busy,
  onPay,
  onCancel,
}: {
  request: MyRequest
  busy: boolean
  onPay: (id: number, reference: string) => void
  onCancel: (id: number) => void
}) {
  const [reference, setReference] = useState('')
  const canCancel = request.status === 'pending' || request.status === 'confirmed'

  return (
    <div className="rounded-card border border-border bg-surface/80 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-ui text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
            With {request.therapistName}
          </p>
          <h3 className="mt-1 text-[17px] font-semibold">
            {request.status === 'pending'
              ? 'Waiting for a date and price'
              : request.status === 'confirmed'
                ? 'Your therapist confirmed a session'
                : request.status === 'payment_review'
                  ? 'Payment submitted'
                  : request.status === 'paid'
                    ? 'Session confirmed'
                    : request.status === 'completed'
                      ? 'Session completed'
                      : request.status === 'declined'
                        ? 'Request declined'
                        : 'Request cancelled'}
          </h3>
          <p className="font-ui mt-1 text-[12px] text-muted">
            Requested {fmtDate(request.createdAt)}
          </p>
        </div>
        <StatusBadge status={request.status} />
      </div>

      <div className="border-border/60 mt-4 space-y-3 border-t pt-4">
        <div>
          <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
            Why you asked
          </p>
          <p className="mt-1 text-[13px] leading-relaxed">{request.reason}</p>
        </div>
        {request.goals && (
          <div>
            <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
              What you want to work on
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{request.goals}</p>
          </div>
        )}
        {request.preferredTimes && (
          <div>
            <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
              Preferred times
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{request.preferredTimes}</p>
          </div>
        )}

        {request.startsAt && request.endsAt && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                Session
              </p>
              <p className="mt-1 text-[13px] font-medium">
                {fmt(request.startsAt)} → {fmt(request.endsAt)}
              </p>
            </div>
            {request.priceEgp !== null && (
              <div>
                <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
                  Price
                </p>
                <p className="mt-1 text-[13px] font-semibold">
                  EGP {request.priceEgp.toLocaleString('en-EG')}
                </p>
              </div>
            )}
          </div>
        )}

        {request.status === 'confirmed' && (
          <div className="border-border bg-bg/60 rounded-xl border p-3.5">
            <p className="font-ui text-[11px] font-bold tracking-wide text-muted uppercase">
              Payment
            </p>
            <p className="mt-1 text-[13px] leading-relaxed">
              {request.paymentNote ||
                'Your therapist will send payment instructions. Pay the amount, then confirm it below.'}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Payment reference (optional)"
                className="border-border bg-bg min-w-0 flex-1 rounded-lg border px-3 py-2.5 text-[13px] outline-none placeholder:text-muted/50 focus:border-accent"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => onPay(request.id, reference)}
                className="bg-accent hover:bg-accent-hover font-ui shrink-0 rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
              >
                {busy ? 'Submitting…' : "I've paid"}
              </button>
            </div>
            <p className="font-ui mt-2 text-[11.5px] text-muted">
              Your therapist will confirm the payment and release the Meet link.
            </p>
          </div>
        )}

        {request.status === 'payment_review' && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5">
            <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-300">
              <Clock size={13} /> Waiting for confirmation
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              Your payment is being checked
              {request.paymentReference ? ` (reference: ${request.paymentReference})` : ''}. The
              Meet link will appear here once it is confirmed.
            </p>
          </div>
        )}

        {request.status === 'paid' && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5">
            <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
              <CheckCircle2 size={13} /> Payment confirmed
            </p>
            {request.meetUri ? (
              <a
                href={request.meetUri}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-accent hover:bg-accent-hover font-ui mt-2 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white dark:text-bg"
              >
                <Video size={15} /> Join Google Meet
              </a>
            ) : (
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                Your Google Meet link unlocks{' '}
                {request.meetUnlocksAt ? `on ${fmt(request.meetUnlocksAt)}` : '10 minutes before the session'}.
              </p>
            )}
          </div>
        )}

        {request.status === 'completed' && (
          <div className="border-border bg-bg/60 rounded-xl border p-3.5">
            <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
              <CheckCircle2 size={13} /> Session completed
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              This session has ended. You can request another session whenever you need one.
            </p>
          </div>
        )}

        {request.status === 'declined' && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5">
            <p className="font-ui flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-red-700 uppercase dark:text-red-300">
              <XCircle size={13} /> Request declined
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              {request.declineReason || 'The therapist could not take this request. You can try another therapist.'}
            </p>
          </div>
        )}

        {request.status === 'cancelled' && (
          <p className="font-ui text-[12.5px] text-muted">This request was cancelled.</p>
        )}

        {canCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onCancel(request.id)}
            className="font-ui text-[12px] font-semibold text-muted transition-colors hover:text-danger disabled:opacity-50"
          >
            Cancel request
          </button>
        )}
      </div>
    </div>
  )
}

export default function Therapy() {
  const push = useToastStore((s) => s.push)
  const [therapists, setTherapists] = useState<TherapistRow[] | null>(null)
  const [requests, setRequests] = useState<MyRequest[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [form, setForm] = useState<RequestForm>(emptyForm)
  const [busyId, setBusyId] = useState<number | null>(null)

  const loadRequests = () => {
    api<MyRequest[]>('/api/me/therapy/requests')
      .then(setRequests)
      .catch(() => setRequests([]))
  }

  useEffect(() => {
    api<TherapistRow[]>('/api/therapists').then(setTherapists).catch(() => setTherapists([]))
    loadRequests()
  }, [])

  const submitRequest = async (e: FormEvent, therapistId: number) => {
    e.preventDefault()
    if (!form.reason.trim()) {
      push('Tell the therapist why you want a session.', 'err')
      return
    }
    setBusyId(therapistId)
    try {
      await api('/api/me/therapy/requests', {
        method: 'POST',
        body: JSON.stringify({ therapistId, ...form }),
      })
      push('Request sent — your therapist will confirm a date and price.')
      setOpenId(null)
      setForm(emptyForm)
      loadRequests()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not send the request', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const payRequest = async (id: number, reference: string) => {
    setBusyId(id)
    try {
      await api(`/api/me/therapy/requests/${id}/pay`, {
        method: 'POST',
        body: JSON.stringify({ reference }),
      })
      push('Payment submitted — waiting for your therapist to confirm it.')
      loadRequests()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not submit payment', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const cancelRequest = async (id: number) => {
    if (!window.confirm('Cancel this therapy request?')) return
    setBusyId(id)
    try {
      await api(`/api/me/therapy/requests/${id}/cancel`, { method: 'POST' })
      push('Request cancelled.')
      loadRequests()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not cancel the request', 'err')
    } finally {
      setBusyId(null)
    }
  }

  if (!therapists || !requests) return <Splash />

  const activeStatuses: RequestStatus[] = ['pending', 'confirmed', 'payment_review', 'paid']
  const activeRequestFor = (therapistId: number) =>
    requests.find((r) => r.therapistId === therapistId && activeStatuses.includes(r.status))

  return (
    <div>
      <header className="mb-5">
        <div className="flex items-center gap-3.5">
          <TherapyLogo size={42} />
          <div>
            <h1 className="text-[36px] leading-tight font-semibold">Psychotherapy</h1>
            <p className="font-ui mt-1 text-[13.5px] text-muted">
              Request a private one-to-one session. Your therapist confirms the date and price before
              you pay.
            </p>
          </div>
        </div>
      </header>

      <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
        <ShieldAlert size={18} className="text-warn shrink-0" />
        <p className="font-ui text-[13px] font-medium text-amber-700 dark:text-amber-300">
          This service is not for emergencies. If you are in crisis, contact your local emergency
          number immediately.
        </p>
      </div>

      {requests.length > 0 && (
        <>
          <h2 className="mb-3 text-[22px] font-semibold">Your requests</h2>
          <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {requests.map((r) => (
              <ClientRequestCard
                key={r.id}
                request={r}
                busy={busyId === r.id}
                onPay={payRequest}
                onCancel={cancelRequest}
              />
            ))}
          </div>
        </>
      )}

      <h2 className="mb-3 text-[22px] font-semibold">Our therapists</h2>
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {therapists.map((t) => {
          const active = activeRequestFor(t.id)
          const isOpen = openId === t.id
          return (
            <div
              key={t.id}
              className="rounded-card grid h-full grid-rows-[auto_1fr_auto] self-stretch border border-border bg-surface/80 p-5"
            >
              <div className="flex items-start gap-3">
                <div className="bg-accent/10 text-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <HeartHandshake size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold">{t.name}</h3>
                  {t.title && <p className="font-ui text-[11.5px] text-muted">{t.title}</p>}
                </div>
              </div>
              <div className="font-ui mt-3 text-[12.5px] leading-relaxed text-muted">
                {t.bio && <p>{t.bio}</p>}
              </div>

              <div className="pt-4">
              {active ? (
                <div className="border-border bg-bg/60 rounded-lg border px-3.5 py-3">
                  <p className="font-ui text-[12px] text-muted">
                    You already have an active request with {t.name}. Track it above.
                  </p>
                </div>
              ) : isOpen ? (
                <form
                  onSubmit={(e) => submitRequest(e, t.id)}
                  className="border-border/60 space-y-3 border-t pt-4"
                >
                  <label className="font-ui block text-[11.5px] font-semibold text-muted">
                    Why do you want a session?
                    <textarea
                      required
                      rows={3}
                      value={form.reason}
                      onChange={(e) => setForm({ ...form, reason: e.target.value })}
                      placeholder="What is going on, and what would you like help with?"
                      className={fieldClass}
                    />
                  </label>
                  <label className="font-ui block text-[11.5px] font-semibold text-muted">
                    What would you like to work on? <span className="font-normal">(optional)</span>
                    <input
                      value={form.goals}
                      onChange={(e) => setForm({ ...form, goals: e.target.value })}
                      placeholder="Anxiety, exam stress, sleep, relationships…"
                      className={fieldClass}
                    />
                  </label>
                  <label className="font-ui block text-[11.5px] font-semibold text-muted">
                    Preferred days or times <span className="font-normal">(optional)</span>
                    <input
                      value={form.preferredTimes}
                      onChange={(e) => setForm({ ...form, preferredTimes: e.target.value })}
                      placeholder="Weekday evenings after 7pm"
                      className={fieldClass}
                    />
                  </label>
                  <label className="font-ui block text-[11.5px] font-semibold text-muted">
                    Anything else? <span className="font-normal">(optional)</span>
                    <input
                      value={form.contactNote}
                      onChange={(e) => setForm({ ...form, contactNote: e.target.value })}
                      placeholder="Accessibility needs or a contact note"
                      className={fieldClass}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="submit"
                      disabled={busyId === t.id}
                      className="bg-accent hover:bg-accent-hover font-ui rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                    >
                      {busyId === t.id ? 'Sending…' : 'Send request'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenId(null)
                        setForm(emptyForm)
                      }}
                      className="border-border font-ui rounded-lg border py-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-text"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(t.id)
                    setForm(emptyForm)
                  }}
                  className="bg-accent hover:bg-accent-hover font-ui flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white dark:text-bg"
                >
                  <CalendarPlus size={15} /> Request a session
                </button>
              )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
