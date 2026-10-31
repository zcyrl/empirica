import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import StatCard from '../../components/StatCard'
import Splash from '../../components/Splash'

interface TherapistMe {
  id: number
  name: string
  title: string | null
}
interface SessionRow {
  id: number
  startsAt: number
  endsAt: number
  booked: boolean
  clientAlias: string | null
  meetUri: string | null
}

export default function TherapyOverview() {
  const push = useToastStore((s) => s.push)
  const [me, setMe] = useState<TherapistMe | null>(null)
  const [sessions, setSessions] = useState<SessionRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<TherapistMe>('/api/therapy/me')
      .then(setMe)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
    api<SessionRow[]>('/api/therapy/sessions')
      .then(setSessions)
      .catch(() => setSessions([]))
  }, [push])

  if (error)
    return (
      <div className="rounded-card border-border bg-surface/80 mx-auto max-w-md border p-8 text-center">
        <h1 className="text-[19px] font-semibold">Therapy portal unavailable</h1>
        <p className="font-ui text-muted mt-2 text-[13px]">{error}</p>
      </div>
    )
  if (!me || !sessions) return <Splash />

  const now = Date.now()
  const upcoming = sessions.filter((s) => s.endsAt > now && s.booked).length
  const open = sessions.filter((s) => s.endsAt > now && !s.booked).length

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-[36px] leading-tight font-semibold">Therapy Portal</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Welcome, {me.name} — manage your availability and private sessions.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Upcoming booked" value={String(upcoming)} sub="Confirmed sessions" />
        <StatCard label="Open slots" value={String(open)} sub="Available for booking" />
        <StatCard label="Total sessions" value={String(sessions.length)} sub="All time" />
      </div>

      <div className="rounded-card mt-8 border border-amber-500/40 bg-amber-500/10 p-5">
        <h2 className="text-[17px] font-semibold">Safety reminder</h2>
        <p className="font-ui mt-1 text-[13px] leading-relaxed text-muted">
          Every client sees a persistent "Not for emergencies" banner. Sessions are private — you
          only ever see client aliases, never their email or real name.
        </p>
      </div>
    </div>
  )
}
