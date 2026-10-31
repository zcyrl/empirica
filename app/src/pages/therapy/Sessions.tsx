import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { Video } from 'lucide-react'

interface SessionRow {
  id: number
  startsAt: number
  endsAt: number
  booked: boolean
  clientAlias: string | null
  meetUri: string | null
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
  const [rows, setRows] = useState<SessionRow[] | null>(null)

  useEffect(() => {
    api<SessionRow[]>('/api/therapy/sessions')
      .then(setRows)
      .catch((e) => { push(e instanceof Error ? e.message : 'Failed to load sessions', 'err'); setRows([]) })
  }, [push])

  if (!rows) return <Splash />

  const now = Date.now()
  const upcoming = rows.filter((r) => r.booked && r.endsAt > now).sort((a, b) => a.startsAt - b.startsAt)
  const past = rows.filter((r) => r.booked && r.endsAt <= now)

  const Row = ({ s }: { s: SessionRow }) => {
    // Therapist sees their own link any time; the client only gets it T-10min
    const joinable = Date.now() >= s.startsAt - 10 * 60 * 1000 && Date.now() <= s.endsAt
    return (
      <div className="border-border/60 flex flex-wrap items-center gap-3 border-b p-4 last:border-b-0">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">
            {s.clientAlias} <span className="text-muted font-normal">· private alias</span>
          </p>
          <p className="font-ui text-[12px] text-muted">
            {fmt(s.startsAt)} → {fmt(s.endsAt)}
          </p>
        </div>
        {s.meetUri ? (
          joinable ? (
            <a
              href={s.meetUri}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white dark:text-bg"
            >
              <Video size={14} /> Join
            </a>
          ) : (
            <span className="font-ui text-[12px] text-muted">Link saved · unlocks T-10min</span>
          )
        ) : (
          <span className="font-ui text-[12px] text-muted">No Meet link yet</span>
        )}
      </div>
    )
  }

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Sessions</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Booked and past sessions. Clients are shown as aliases — identities stay private.
        </p>
      </header>

      <div className="rounded-card border border-border bg-surface/80 mb-6">
        <h2 className="border-border/60 border-b px-5 py-3.5 text-[16px] font-semibold">Upcoming</h2>
        {upcoming.length === 0 ? (
          <p className="font-ui p-5 text-[13px] text-muted">No upcoming booked sessions.</p>
        ) : (
          upcoming.map((s) => <Row key={s.id} s={s} />)
        )}
      </div>

      <div className="rounded-card border border-border bg-surface/80">
        <h2 className="border-border/60 border-b px-5 py-3.5 text-[16px] font-semibold">Past</h2>
        {past.length === 0 ? (
          <p className="font-ui p-5 text-[13px] text-muted">No past sessions yet.</p>
        ) : (
          past.slice(0, 20).map((s) => <Row key={s.id} s={s} />)
        )}
      </div>
    </div>
  )
}
