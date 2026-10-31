import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { Check, CheckCircle2, Clock, Copy, Video } from 'lucide-react'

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
  startsAt: number | null
  endsAt: number | null
  priceEgp: number | null
  meetUri: string | null
  createdAt: number
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function TherapySessions() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<TherapistRequest[] | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)

  useEffect(() => {
    api<TherapistRequest[]>('/api/therapy/requests')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load sessions', 'err')
        setRows([])
      })
  }, [push])

  const copyMeet = async (id: number, uri: string) => {
    try {
      await navigator.clipboard.writeText(uri)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      push('Could not copy the link — open it and copy from the address bar.', 'err')
    }
  }

  if (!rows) return <Splash />

  const now = Date.now()
  const upcoming = rows
    .filter((r) => r.status === 'paid' && r.endsAt !== null && r.endsAt > now)
    .sort((a, b) => (a.startsAt ?? 0) - (b.startsAt ?? 0))
  const past = rows
    .filter(
      (r) =>
        r.status === 'completed' ||
        (r.status === 'paid' && r.endsAt !== null && r.endsAt <= now),
    )
    .sort((a, b) => (b.startsAt ?? 0) - (a.startsAt ?? 0))

  const Row = ({ r }: { r: TherapistRequest }) => (
    <div className="rounded-card border border-border bg-surface/80 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-ui text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
            {r.clientAlias} · private alias
          </p>
          <p className="mt-1 text-[14px] font-semibold">
            {r.startsAt && r.endsAt ? `${fmt(r.startsAt)} → ${fmt(r.endsAt)}` : 'Date not set'}
          </p>
          {r.priceEgp !== null && (
            <p className="font-ui mt-1 text-[12px] text-muted">
              EGP {r.priceEgp.toLocaleString('en-EG')}
            </p>
          )}
        </div>
        <span className="font-ui rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
          {r.status === 'completed' ? 'Completed' : 'Paid'}
        </span>
      </div>
      {r.meetUri && (
        <div className="border-border/60 mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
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
      )}
    </div>
  )

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Upcoming Sessions</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Paid sessions with a released Google Meet link. Client identities stay private.
        </p>
      </header>

      <section className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <Clock size={16} className="text-accent" />
          <h2 className="text-[19px] font-semibold">Upcoming</h2>
          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
            {upcoming.length}
          </span>
        </div>
        {upcoming.length === 0 ? (
          <p className="font-ui rounded-card border border-border bg-surface/80 p-5 text-[13px] text-muted">
            No upcoming paid sessions. Confirm a request and payment first.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {upcoming.map((r) => <Row key={r.id} r={r} />)}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center gap-2">
          <CheckCircle2 size={16} className="text-muted" />
          <h2 className="text-[19px] font-semibold">Past</h2>
          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
            {past.length}
          </span>
        </div>
        {past.length === 0 ? (
          <p className="font-ui rounded-card border border-border bg-surface/80 p-5 text-[13px] text-muted">
            No past sessions yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {past.slice(0, 20).map((r) => <Row key={r.id} r={r} />)}
          </div>
        )}
      </section>
    </div>
  )
}
