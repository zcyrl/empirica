import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import StatCard from '../../components/StatCard'
import Splash from '../../components/Splash'
import TherapyLogo from '../../components/TherapyLogo'

interface TherapistMe {
  id: number
  name: string
  title: string | null
}

interface TherapistRequest {
  id: number
  status: 'pending' | 'confirmed' | 'payment_review' | 'paid' | 'completed' | 'declined' | 'cancelled'
  startsAt: number | null
  endsAt: number | null
}

export default function TherapyOverview() {
  const push = useToastStore((s) => s.push)
  const [me, setMe] = useState<TherapistMe | null>(null)
  const [requests, setRequests] = useState<TherapistRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<TherapistMe>('/api/therapy/me')
      .then(setMe)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
    api<TherapistRequest[]>('/api/therapy/requests')
      .then(setRequests)
      .catch(() => setRequests([]))
  }, [push])

  if (error)
    return (
      <div className="rounded-card border-border bg-surface/80 mx-auto max-w-md border p-8 text-center">
        <h1 className="text-[19px] font-semibold">Therapy portal unavailable</h1>
        <p className="font-ui text-muted mt-2 text-[13px]">{error}</p>
      </div>
    )
  if (!me || !requests) return <Splash />

  const now = Date.now()
  const pending = requests.filter((r) => r.status === 'pending').length
  const awaiting = requests.filter(
    (r) => r.status === 'confirmed' || r.status === 'payment_review',
  ).length
  const upcoming = requests.filter(
    (r) => r.status === 'paid' && r.endsAt !== null && r.endsAt > now,
  ).length

  return (
    <div>
      <header className="mb-6">
        <div className="flex items-center gap-3.5">
          <TherapyLogo size={42} />
          <div>
            <h1 className="text-[36px] leading-tight font-semibold">Therapy Portal</h1>
            <p className="font-ui mt-1 text-[13.5px] text-muted">
              Welcome, {me.name} — review requests, confirm dates and prices, and release Meet links
              after payment.
            </p>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="New requests" value={String(pending)} sub="Waiting for your review" />
        <StatCard label="Awaiting payment" value={String(awaiting)} sub="Confirmed or under review" />
        <StatCard label="Upcoming sessions" value={String(upcoming)} sub="Paid and scheduled" />
        <StatCard label="Total requests" value={String(requests.length)} sub="All time" />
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
