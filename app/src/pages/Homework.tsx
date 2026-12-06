import { useEffect, useState } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { HomeworkItem } from '../lib/types'
import Splash from '../components/Splash'

export default function Homework() {
  const push = useToastStore((s) => s.push)
  const [items, setItems] = useState<HomeworkItem[] | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  useEffect(() => {
    api<HomeworkItem[]>('/api/me/homework')
      .then(setItems)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load homework', 'err'))
  }, [push])

  const toggleHomework = async (h: HomeworkItem) => {
    const nextDone = !h.completed
    setBusyId(h.id)
    try {
      const res = await api<{ ok: boolean; completed: boolean; completedAt: number | null }>(
        `/api/me/homework/${h.id}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({ done: nextDone }),
        },
      )
      setItems((prev) =>
        prev
          ? prev.map((item) =>
              item.id === h.id
                ? { ...item, completed: res.completed, completedAt: res.completedAt }
                : item,
            )
          : prev,
      )
      if (res.completed) {
        push('Homework completed — study activity & streak updated!')
      }
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not update homework', 'err')
    } finally {
      setBusyId(null)
    }
  }

  if (!items) return <Splash />

  const fmt = (ts: number | null) =>
    ts ? new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : 'No due date'

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Homework</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Assigned by your teachers. Mark assignments done to log them on your dashboard study graph.
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <p className="text-[16px] font-semibold text-foreground">No homework assigned</p>
          <p className="font-ui mt-1 text-[13px] text-muted">Anything your teachers assign will appear here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((h) => {
            const done = Boolean(h.completed)
            const overdue = !done && h.dueAt !== null && h.dueAt < Date.now()
            return (
              <div
                key={h.id}
                className={
                  'rounded-card border bg-surface/80 p-5 transition-colors ' +
                  (done ? 'border-emerald-500/35' : 'border-border')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-ui bg-accent-soft text-accent rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                    {h.courseName}
                  </span>
                  <span
                    className={
                      'font-ui rounded-md border px-2 py-0.5 text-[11px] font-semibold ' +
                      (done
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : overdue
                          ? 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300'
                          : 'border-border text-muted')
                    }
                  >
                    {done ? 'Completed' : `Due ${fmt(h.dueAt)}`}
                  </span>
                </div>
                <h3 className="mt-2 text-[17px] font-semibold">{h.title}</h3>
                {h.description && (
                  <p className="font-ui mt-1.5 text-[13px] leading-relaxed text-muted">{h.description}</p>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <p className="font-ui text-[11.5px] text-muted/80">Assigned by {h.teacherName}</p>
                  <button
                    type="button"
                    disabled={busyId === h.id}
                    onClick={() => void toggleHomework(h)}
                    className={
                      'font-ui inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-50 ' +
                      (done
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                        : 'border-border bg-bg/70 text-text hover:border-accent hover:text-accent')
                    }
                  >
                    {done ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                    {done ? 'Completed' : 'Mark as done'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
