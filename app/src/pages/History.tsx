import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { HistoryRow } from '../lib/types'
import Splash from '../components/Splash'

export default function History() {
  const [rows, setRows] = useState<HistoryRow[] | null>(null)

  useEffect(() => {
    api<HistoryRow[]>('/api/me/history')
      .then(setRows)
      .catch(() => setRows([]))
  }, [])

  if (!rows) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">History</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">Every lesson you have finished.</p>
      </header>

      <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
        {rows.length === 0 ? (
          <p className="font-ui p-6 text-[13.5px] text-muted">Nothing here yet — finish a lesson to start your log.</p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="font-ui bg-accent-soft text-accent rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                Lesson
              </span>
              <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{r.title}</p>
              <p className="font-ui text-[12px] text-muted">{r.courseName}</p>
              <span className="font-ui text-[11.5px] text-muted">
                {new Date(r.completedAt).toLocaleDateString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
