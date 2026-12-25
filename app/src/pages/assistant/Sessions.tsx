import { FormEvent, useCallback, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatDay } from '../../lib/homework'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { AssistantHeader, NoCourses, useAssistantCourses } from './shared'

interface SessionRow {
  id: number
  title: string
  startsAt: number
  endsAt: number
  startedAt: number | null
  endedAt: number | null
  kind: 'live' | 'board'
  courseId: number
  courseName: string
  teacherName: string
  mine: boolean
}

const EMPTY = { title: '', date: '', from: '', to: '', kind: 'live', meetUrl: '' }
const time = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const inputClass =
  'border-border bg-bg text-text placeholder:text-muted/60 focus:border-accent mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none'
const labelClass = 'font-ui text-muted block text-[12.5px] font-semibold'

function stateOf(s: SessionRow) {
  if (s.endedAt) return 'Ended'
  if (s.startedAt) return 'Live now'
  return s.endsAt < Date.now() ? 'Not held' : 'Scheduled'
}

export default function AssistantSessions() {
  const push = useToastStore((s) => s.push)
  const courses = useAssistantCourses()
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
  const [formCourse, setFormCourse] = useState<number | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }))

  const load = useCallback(() => {
    api<SessionRow[]>('/api/assistant/sessions')
      .then(setRows)
      .catch((e) => {
        setRows((prev) => prev ?? [])
        push(e instanceof Error ? e.message : 'Could not load sessions.', 'err')
      })
  }, [push])
  useEffect(load, [load])

  if (!courses || !rows) return <Splash />
  const selected = formCourse ?? courses[0]?.id ?? null
  const teacher = courses.find((c) => c.id === selected)?.teacherName
  const visible = courseId ? rows.filter((r) => r.courseId === courseId) : rows

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const startsAt = new Date(`${form.date}T${form.from}`).getTime()
    let endsAt = new Date(`${form.date}T${form.to}`).getTime()
    // An end time "before" the start means the class runs past midnight.
    if (endsAt <= startsAt) endsAt += 86_400_000
    setBusy(true)
    try {
      await api('/api/assistant/sessions', {
        method: 'POST',
        body: JSON.stringify({
          courseId: selected,
          title: form.title,
          startsAt,
          endsAt,
          kind: form.kind,
          ...(form.kind === 'live' && form.meetUrl.trim() ? { meetUrl: form.meetUrl.trim() } : {}),
        }),
      })
      push(`Session scheduled. ${teacher ?? 'The teacher'} has been notified.`)
      setForm(EMPTY)
      load()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not schedule the session.', 'err')
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (s: SessionRow) => {
    if (!window.confirm(`Cancel "${s.title}"? Students will no longer see it.`)) return
    setBusy(true)
    try {
      await api(`/api/assistant/sessions/${s.id}`, { method: 'DELETE' })
      push('Session cancelled.')
      load()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not cancel the session.', 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <AssistantHeader
        title="Sessions"
        text="Schedule classes for the teacher. The teacher starts and runs them."
        courses={courses}
        courseId={courseId}
        onCourse={setCourseId}
      />
      {courses.length === 0 ? (
        <NoCourses />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <form id="session-form" onSubmit={submit} className="rounded-card border-border bg-surface/80 space-y-4 border p-5 sm:p-6">
            <label className={labelClass}>
              Course
              <select value={selected ?? ''} onChange={(e) => setFormCourse(Number(e.target.value))} className={inputClass}>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.teacherName}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Session title
              <input required maxLength={160} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Enzymes revision" className={inputClass} />
            </label>
            <label className={labelClass}>
              Type
              <select value={form.kind} onChange={(e) => set({ kind: e.target.value })} className={inputClass}>
                <option value="live">Live class</option>
                <option value="board">Writing board</option>
              </select>
            </label>
            <label className={labelClass}>
              Date
              <input type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} className={inputClass} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className={labelClass}>
                From
                <input type="time" required value={form.from} onChange={(e) => set({ from: e.target.value })} className={inputClass} />
              </label>
              <label className={labelClass}>
                To
                <input type="time" required value={form.to} onChange={(e) => set({ to: e.target.value })} className={inputClass} />
              </label>
            </div>
            {form.kind === 'live' && (
              <label className={labelClass}>
                Google Meet or Zoom link (optional)
                <input type="url" value={form.meetUrl} onChange={(e) => set({ meetUrl: e.target.value })} placeholder="https://meet.google.com/abc-defg-hij" className={inputClass} />
              </label>
            )}
            <button
              type="submit"
              disabled={busy}
              className="bg-accent hover:bg-accent-hover font-ui dark:text-bg min-h-11 w-full cursor-pointer rounded-lg text-[14px] font-semibold text-white disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Schedule session'}
            </button>
          </form>

          <section className="rounded-card border-border bg-surface/80 border px-5 py-2">
            {visible.length === 0 ? (
              <p className="font-ui text-muted py-8 text-center text-[13.5px]">No sessions in the last 30 days or coming up.</p>
            ) : (
              <ul className="divide-border/60 divide-y">
                {visible.map((s) => {
                  const state = stateOf(s)
                  return (
                    <li key={s.id} className="flex items-start justify-between gap-3 py-3.5">
                      <div className="min-w-0">
                        <p className="text-[14.5px] font-semibold break-words">{s.title}</p>
                        <p className="font-ui text-muted mt-0.5 text-[12px]">
                          {s.courseName} · {s.teacherName}
                          {s.mine && ' · scheduled by you'}
                        </p>
                        <p className="font-ui text-muted mt-0.5 text-[12px]">
                          {formatDay(s.startsAt)}, {time(s.startsAt)} – {time(s.endsAt)} · {s.kind === 'board' ? 'Writing board' : 'Live class'}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={cn(
                            'font-ui rounded-md border px-2 py-0.5 text-[11.5px] font-semibold',
                            state === 'Live now'
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-border text-muted',
                          )}
                        >
                          {state}
                        </span>
                        {s.mine && state === 'Scheduled' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void cancel(s)}
                            className="font-ui text-muted min-h-9 cursor-pointer text-[12.5px] font-semibold hover:text-red-500"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
