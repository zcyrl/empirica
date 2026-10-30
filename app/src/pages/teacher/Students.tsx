import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'

interface StudentRow {
  id: string
  email: string
  displayName: string | null
  courseName: string
  enrolledAt: number
  lessonsDone: number
}

export default function Students() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<StudentRow[] | null>(null)

  useEffect(() => {
    api<StudentRow[]>('/api/teacher/students')
      .then(setRows)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load students', 'err'))
  }, [push])

  if (!rows) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">My Students</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Everyone enrolled in your courses and how far they have gotten.
        </p>
      </header>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <p className="text-[16px] font-semibold text-foreground">No students enrolled yet</p>
          <p className="font-ui mt-1 text-[13px] text-muted">Students will appear here as they enroll.</p>
        </div>
      ) : (
        <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
          {rows.map((s) => (
            <div key={s.id + s.courseName} className="flex flex-wrap items-center gap-3 p-4">
              <div className="bg-accent text-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
                {(s.displayName || s.email).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{s.displayName || s.email.split('@')[0]}</p>
                <p className="font-ui truncate text-[12px] text-muted">{s.email}</p>
              </div>
              <span className="font-ui rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                {s.courseName}
              </span>
              <span className="font-ui text-[12px] text-muted">{s.lessonsDone} lessons done</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
