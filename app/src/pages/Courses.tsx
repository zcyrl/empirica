import { useEffect, useMemo, useState } from 'react'
import { GraduationCap, Search, Check } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { useToastStore } from '../store/toastStore'
import type { Course } from '../lib/types'
import Splash from '../components/Splash'

const SUBJECTS = ['All', 'Biology', 'Chemistry', 'Physics', 'Maths'] as const

export default function Courses() {
  const push = useToastStore((s) => s.push)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [query, setQuery] = useState('')
  const [subject, setSubject] = useState<(typeof SUBJECTS)[number]>('All')
  const [busyId, setBusyId] = useState<number | null>(null)

  const reload = () => {
    api<Course[]>('/api/courses')
      .then(setCourses)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load courses', 'err'))
  }
  useEffect(reload, [])

  const filtered = useMemo(() => {
    if (!courses) return []
    const q = query.trim().toLowerCase()
    return courses.filter((c) => {
      if (subject !== 'All' && c.subject !== subject) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        c.teacherName.toLowerCase().includes(q) ||
        (c.examSession ?? '').toLowerCase().includes(q)
      )
    })
  }, [courses, query, subject])

  const enroll = async (c: Course) => {
    setBusyId(c.id)
    try {
      await api('/api/courses/enroll', { method: 'POST', body: JSON.stringify({ courseId: c.id }) })
      push(`Enrolled in ${c.name} — find it under Manage Courses.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Enroll failed', 'err')
    } finally {
      setBusyId(null)
    }
  }

  if (!courses) return <Splash />

  const counts: Record<string, number> = { All: courses.length }
  for (const s of SUBJECTS.slice(1)) counts[s] = courses.filter((c) => c.subject === s).length

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Courses</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Browse every teacher's courses, see the price and subscribe.
        </p>
      </header>

      {/* Search */}
      <div className="flex items-center gap-3">
        <div className="border-border bg-surface flex flex-1 items-center gap-2.5 rounded-xl border px-4 py-2.5">
          <Search size={16} className="text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search courses by name, teacher or session…"
            className="font-ui w-full bg-transparent text-[14px] text-text outline-none placeholder:text-muted/60"
          />
        </div>
      </div>

      {/* Subject filter pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-3 pb-1.5">
        {SUBJECTS.map((s) => {
          const selected = subject === s
          return (
            <button
              key={s}
              type="button"
              onClick={() => setSubject(s)}
              className={cn(
                'font-ui inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] transition-all',
                selected
                  ? 'bg-accent text-white font-semibold shadow-sm ring-accent/40 ring-2 dark:text-bg'
                  : 'border-border bg-surface text-muted hover:border-accent/50 hover:text-text border hover:text-text',
              )}
            >
              <span>{s === 'All' ? 'All' : s}</span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] leading-none font-semibold',
                  selected ? 'bg-black/20 text-white dark:text-bg' : 'bg-border/70 text-muted',
                )}
              >
                {counts[s] ?? 0}
              </span>
            </button>
          )
        })}
      </div>

      <p className="font-ui mt-3 text-[12.5px] text-muted">
        Showing <strong className="text-foreground">{filtered.length}</strong> courses
        {subject !== 'All' && ` in ${subject}`}
      </p>

      {/* Cards grid — syllabus-card style */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <Search size={32} className="text-muted/60 mx-auto mb-3" />
          <p className="text-[16px] font-semibold text-foreground">No courses found</p>
          <p className="font-ui mt-1 text-[13px] text-muted">Try another search term or subject filter.</p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => (
            <div
              key={c.id}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-xl border p-4 text-left transition-all',
                c.enrolled
                  ? 'border-emerald-500/40 bg-emerald-500/5 shadow-xs'
                  : 'border-border bg-surface hover:border-accent hover:shadow-md hover:translate-y-[-1px]',
              )}
            >
              {c.bannerUrl && (
                <div className="-mx-4 -mt-4 mb-3 aspect-[16/9] overflow-hidden border-b border-border/50 bg-bg">
                  <img
                    src={c.bannerUrl}
                    alt={`${c.name} banner`}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-accent/10 overflow-hidden shadow-xs">
                      {c.teacherAvatarUrl ? (
                        <img src={c.teacherAvatarUrl} alt={c.teacherName} className="h-full w-full object-cover" />
                      ) : (
                        <GraduationCap size={16} className="text-accent" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-ui text-[12px] font-semibold text-text leading-tight truncate">
                        {c.teacherName}
                      </p>
                      <p className="font-ui text-[10.5px] text-muted truncate">
                        {c.teacherTitle || `${c.subject} · ${c.level}`}
                      </p>
                    </div>
                  </div>
                  {c.enrolled && (
                    <span className="font-ui shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <Check size={11} /> Enrolled
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <h3 className="group-hover:text-accent text-[15px] leading-tight font-semibold transition-colors">
                    {c.name}
                  </h3>
                  <p className="font-ui mt-0.5 text-[11.5px] text-muted">
                    {c.lessonCount} lesson{c.lessonCount === 1 ? '' : 's'} · {c.level}
                  </p>
                  {c.description && (
                    <p className="font-ui mt-1.5 line-clamp-2 text-[12px] leading-snug text-muted">
                      {c.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-start justify-between gap-2 border-t border-border/50 pt-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  {c.examSession && (
                    <span className="border-border bg-bg/80 font-mono rounded-md border px-1.5 py-0.5 text-[10.5px] font-bold text-foreground">
                      {c.examSession}
                    </span>
                  )}
                  {c.subjectCode && (
                    <span className="border-border bg-bg/80 font-mono rounded-md border px-1.5 py-0.5 text-[10.5px] font-bold text-foreground">
                      {c.subjectCode}
                    </span>
                  )}
                  {c.board && (
                    <span className="font-ui border-border bg-surface rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold text-muted">
                      {c.board}
                    </span>
                  )}
                  <span className="font-ui rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">
                    {c.subject}
                  </span>
                  <span className="font-ui rounded-md border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-violet-700 dark:text-violet-300">
                    {c.level}
                  </span>
                </div>
                <span
                  className={cn(
                    'font-ui shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap',
                    c.price === null || c.price === 0
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
                  )}
                >
                  {c.price === null || c.price === 0
                    ? 'Free'
                    : `EGP ${c.price.toLocaleString('en-EG')}`}
                </span>
              </div>

              {!c.enrolled && (
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => enroll(c)}
                  className="bg-accent hover:bg-accent-hover disabled:opacity-60 font-ui mt-3 w-full rounded-lg py-2 text-[12.5px] font-semibold text-white transition-colors dark:text-bg"
                >
                  {busyId === c.id ? 'Enrolling…' : 'Enroll now'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
