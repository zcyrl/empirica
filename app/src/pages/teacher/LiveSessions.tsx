import { FormEvent, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { CalendarPlus, Video, Trash2, Lock } from 'lucide-react'

interface SessionRow {
  id: number
  title: string
  startsAt: number
  endsAt: number
  createdAt: number
}
interface RoomInfo {
  authorized: boolean
  unlimited: boolean
  plan: { label: string; maxOnlineSessions: number | null; usage: { sessions: number } }
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function TeacherLiveSessions() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ title: '', date: '', from: '', to: '', meetUrl: '' })

  const reload = () => {
    api<SessionRow[]>('/api/teacher/sessions')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load sessions', 'err')
        setRows([])
      })
    api<RoomInfo>('/api/teacher/room').then(setRoom).catch(() => {})
  }
  useEffect(reload, [push])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const startsAt = new Date(`${form.date}T${form.from}`).getTime()
    const endsAt = new Date(`${form.date}T${form.to}`).getTime()
    setBusy(true)
    try {
      await api('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: form.title, startsAt, endsAt, meetUrl: form.meetUrl || undefined }),
      })
      push('Live session scheduled.')
      setForm({ title: '', date: '', from: '', to: '', meetUrl: '' })
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to schedule session', 'err')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: number) => {
    try {
      await api(`/api/teacher/sessions/${id}`, { method: 'DELETE' })
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to delete', 'err')
    }
  }

  if (!rows || !room) return <Splash />
  const max = room.plan.maxOnlineSessions
  const used = room.plan.usage.sessions
  const atLimit = !room.unlimited && max !== null && used >= max

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Live Sessions</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Schedule online sessions for your students. {used}
          {max === null ? ' · unlimited' : ` / ${max}`} used on your {room.plan.label} plan.
        </p>
      </header>

      {!room.authorized && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <Lock size={15} className="text-amber-600 dark:text-amber-400" />
          <p className="font-ui text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
            Your room is unauthorized — choose a plan in Room &amp; Plan before starting live sessions.
          </p>
        </div>
      )}
      {atLimit && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3">
          <Lock size={15} className="text-red-500" />
          <p className="font-ui text-[12.5px] font-medium text-red-600 dark:text-red-400">
            You reached your plan&apos;s {max} live sessions. Upgrade or contact the admin for a limit increase.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={submit}
          className="rounded-card border-border bg-surface/80 h-fit border p-6"
        >
          <h2 className="text-[18px] font-semibold">Schedule a session</h2>
          <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
            Title
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Past-paper clinic — Paper 4"
              className="border-border bg-bg font-ui mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
            />
          </label>
          <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
            Date
            <input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
            />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="font-ui block text-[12px] font-semibold text-muted">
              From
              <input
                type="time"
                required
                value={form.from}
                onChange={(e) => setForm({ ...form, from: e.target.value })}
                className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
            <label className="font-ui block text-[12px] font-semibold text-muted">
              To
              <input
                type="time"
                required
                value={form.to}
                onChange={(e) => setForm({ ...form, to: e.target.value })}
                className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
          </div>
          <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
            Meeting link (optional, encrypted at rest)
            <input
              type="url"
              value={form.meetUrl}
              onChange={(e) => setForm({ ...form, meetUrl: e.target.value })}
              placeholder="https://meet.google.com/…"
              className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !room.authorized || atLimit}
            className="bg-accent hover:bg-accent-hover font-ui mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            <CalendarPlus size={15} /> {busy ? 'Scheduling…' : 'Schedule session'}
          </button>
        </form>

        <div className="rounded-card border-border bg-surface/80 border p-6">
          <h2 className="text-[18px] font-semibold">Your sessions</h2>
          <div className="divide-border/60 mt-3 divide-y">
            {rows.length === 0 ? (
              <p className="font-ui p-3 text-[13px] text-muted">No live sessions yet.</p>
            ) : (
              rows.map((s) => (
                <div key={s.id} className="flex items-center gap-3 py-3">
                  <Video size={15} className="text-accent shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">{s.title}</p>
                    <p className="font-ui text-[11.5px] text-muted">
                      {fmt(s.startsAt)} → {fmt(s.endsAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(s.id)}
                    title="Delete session"
                    className="text-muted hover:text-danger p-1.5"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
