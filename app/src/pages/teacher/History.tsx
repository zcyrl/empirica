import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import Splash from '../../components/Splash'

interface ActivityRow {
  id: string
  type: string
  title: string
  detail: string | null
  date: number
}

export default function TeacherHistory() {
  const [rows, setRows] = useState<ActivityRow[] | null>(null)

  useEffect(() => {
    api<ActivityRow[]>('/api/teacher/history')
      .then(setRows)
      .catch(() => setRows([]))
  }, [])

  if (!rows) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">History</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">Your recent teaching activity.</p>
      </header>

      <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
        {rows.length === 0 ? (
          <p className="font-ui p-6 text-[13.5px] text-muted">Nothing here yet — upload a lesson, assign homework, or schedule a session to start your log.</p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="font-ui bg-accent-soft text-accent rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                {r.type}
              </span>
              <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{r.title}</p>
              {r.detail && <p className="font-ui text-[12px] text-muted">{r.detail}</p>}
              <span className="font-ui text-[11.5px] text-muted">
                {new Date(r.date).toLocaleDateString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
