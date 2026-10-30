import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { HomeworkItem } from '../lib/types'
import Splash from '../components/Splash'

export default function Homework() {
  const push = useToastStore((s) => s.push)
  const [items, setItems] = useState<HomeworkItem[] | null>(null)

  useEffect(() => {
    api<HomeworkItem[]>('/api/me/homework')
      .then(setItems)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load homework', 'err'))
  }, [push])

  if (!items) return <Splash />

  const fmt = (ts: number | null) =>
    ts ? new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : 'No due date'

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Homework</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">Assigned by your teachers.</p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <p className="text-[16px] font-semibold text-foreground">No homework assigned</p>
          <p className="font-ui mt-1 text-[13px] text-muted">Anything your teachers assign will appear here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((h) => {
            const overdue = h.dueAt !== null && h.dueAt < Date.now()
            return (
              <div key={h.id} className="rounded-card border border-border bg-surface/80 p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-ui bg-accent-soft text-accent rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                    {h.courseName}
                  </span>
                  <span
                    className={
                      'font-ui rounded-md border px-2 py-0.5 text-[11px] font-semibold ' +
                      (overdue
                        ? 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300'
                        : 'border-border text-muted')
                    }
                  >
                    Due {fmt(h.dueAt)}
                  </span>
                </div>
                <h3 className="mt-2 text-[17px] font-semibold">{h.title}</h3>
                {h.description && (
                  <p className="font-ui mt-1.5 text-[13px] leading-relaxed text-muted">{h.description}</p>
                )}
                <p className="font-ui mt-3 text-[11.5px] text-muted/80">Assigned by {h.teacherName}</p>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
