import { FormEvent, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { Trash2 } from 'lucide-react'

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

export default function Availability() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [date, setDate] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [meetUri, setMeetUri] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = () => {
    api<SessionRow[]>('/api/therapy/sessions')
      .then(setRows)
      .catch((e) => { push(e instanceof Error ? e.message : 'Failed to load', 'err'); setRows([]) })
  }
  useEffect(reload, [push])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const startsAt = new Date(`${date}T${from}`).getTime()
    const endsAt = new Date(`${date}T${to}`).getTime()
    setBusy(true)
    try {
      await api('/api/therapy/slots', {
        method: 'POST',
        body: JSON.stringify({ startsAt, endsAt, meetUri: meetUri || undefined }),
      })
      push('Slot published — clients can now book it.')
      setDate(''), setFrom(''), setTo(''), setMeetUri('')
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to create slot', 'err')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: number) => {
    try {
      await api(`/api/therapy/slots/${id}`, { method: 'DELETE' })
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to remove', 'err')
    }
  }

  if (!rows) return <Splash />

  const future = rows.filter((r) => r.endsAt > Date.now())

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Availability</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Publish time windows clients can book. Add the private Google Meet link now or later — it
          is stored encrypted and only revealed 10 minutes before each session.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={submit} className="rounded-card border border-border bg-surface/80 h-fit p-6">
          <label className="font-ui block text-[12.5px] font-semibold text-muted">
            Date
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
            />
          </label>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              From
              <input
                type="time"
                required
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
              />
            </label>
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              To
              <input
                type="time"
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
              />
            </label>
          </div>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Private Meet link (optional, encrypted at rest)
            <input
              type="url"
              value={meetUri}
              onChange={(e) => setMeetUri(e.target.value)}
              placeholder="https://meet.google.com/…"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="bg-accent hover:bg-accent-hover font-ui mt-5 w-full rounded-lg py-2.5 text-[14px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            {busy ? 'Publishing…' : 'Publish slot'}
          </button>
        </form>

        <div className="rounded-card border border-border bg-surface/80 p-6">
          <h2 className="text-[18px] font-semibold">Your open & upcoming slots</h2>
          <div className="border-border/60 mt-3 divide-y divide-border/60 border-t">
            {future.length === 0 ? (
              <p className="font-ui p-4 text-[13px] text-muted">No upcoming slots — publish one.</p>
            ) : (
              future.map((s) => (
                <div key={s.id} className="flex items-center gap-3 p-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium">
                      {fmt(s.startsAt)} → {fmt(s.endsAt)}
                    </p>
                    <p className="font-ui text-[11.5px] text-muted">
                      {s.booked ? `Booked by ${s.clientAlias}` : 'Open for booking'}
                      {s.meetUri ? ' · Meet link saved' : ' · no link yet'}
                    </p>
                  </div>
                  {!s.booked && (
                    <button
                      type="button"
                      onClick={() => remove(s.id)}
                      title="Remove slot"
                      className="text-muted hover:text-danger p-1.5"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
