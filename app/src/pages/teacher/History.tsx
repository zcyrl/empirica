import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import { formatCairoDateTime } from '../../lib/payments'
import Splash from '../../components/Splash'
import CourseFilterSelect from '../../components/CourseFilterSelect'
import type { Course } from '../../lib/types'
import { Clock, PenLine, Radio, Video, BookOpen } from 'lucide-react'

interface ActivityRow {
  id: string
  type: string
  title: string
  detail: string | null
  date: number
  startsAt?: number
  endsAt?: number | null
  durationMin?: number | null
  status?: 'live' | 'completed' | 'auto_ended' | 'missed' | 'scheduled'
  kind?: 'live' | 'board'
  provider?: 'empirica_live' | 'google_meet' | 'zoom' | 'board'
  endedReason?: string | null
  courseId?: number | null
  courseName?: string | null
}

function fmtDuration(mins: number | null | undefined): string | null {
  if (mins === null || mins === undefined || !Number.isFinite(mins)) return null
  if (mins <= 0) return '< 1m'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h > 0 && m > 0) return `${h}h ${m}m`
  if (h > 0) return `${h}h`
  return `${m}m`
}

function fmtTimeOnly(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts))
  } catch {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
}

function typeLabel(r: ActivityRow): { label: string; tone: string } {
  if (r.type === 'board' || r.kind === 'board' || r.provider === 'board') {
    return {
      label: 'Board session',
      tone: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    }
  }
  if (r.provider === 'zoom') {
    return { label: 'Zoom class', tone: 'bg-blue-500/12 text-blue-600 dark:text-blue-300' }
  }
  if (r.provider === 'google_meet') {
    return { label: 'Google Meet', tone: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' }
  }
  if (r.type === 'session' || r.kind === 'live') {
    return { label: 'Live class', tone: 'bg-accent-soft text-accent' }
  }
  if (r.type === 'homework') {
    return { label: 'Homework', tone: 'bg-purple-500/12 text-purple-600 dark:text-purple-300' }
  }
  return { label: r.type, tone: 'bg-accent-soft text-accent' }
}

function statusPill(r: ActivityRow): { label: string; tone: string } | null {
  if (r.status === 'live') {
    return {
      label: 'Live now',
      tone: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300',
    }
  }
  if (r.status === 'auto_ended' || r.endedReason === 'host_absent') {
    return {
      label: 'Auto-ended · host away 15m',
      tone: 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300',
    }
  }
  if (r.status === 'completed') {
    return {
      label: 'Completed',
      tone: 'border-border bg-bg text-muted',
    }
  }
  if (r.status === 'missed') {
    return {
      label: 'Missed',
      tone: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300',
    }
  }
  return null
}

export default function TeacherHistory() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<ActivityRow[] | null>(null)
  const [courses, setCourses] = useState<Course[]>([])
  const [courseFilter, setCourseFilter] = useState<number | null>(null)
  const [filter, setFilter] = useState<'all' | 'sessions' | 'materials'>('all')

  useEffect(() => {
    api<Course[]>('/api/teacher/my-courses')
      .then(setCourses)
      .catch(() => setCourses([]))
    api<ActivityRow[]>('/api/teacher/history')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load history', 'err')
        setRows([])
      })
  }, [push])

  if (!rows) return <Splash />

  const filtered = rows.filter((r) => {
    if (courseFilter && r.courseId !== courseFilter) return false
    if (filter === 'sessions') return r.type === 'session' || r.type === 'board' || !!r.kind
    if (filter === 'materials') return r.type === 'lesson' || r.type === 'homework'
    return true
  })

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">History</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            Completed live sessions, interactive boards, exact timestamps, duration &amp; course activity.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <CourseFilterSelect
            courses={courses}
            value={courseFilter}
            onChange={setCourseFilter}
            label="Filter by course"
            className="w-[200px]"
          />
          <div className="border-border bg-bg inline-flex rounded-full border p-1">
          {(
            [
              ['all', 'All activity'],
              ['sessions', 'Sessions'],
              ['materials', 'Lessons & HW'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                'font-ui rounded-full px-3.5 py-1 text-[12px] font-semibold transition-colors',
                filter === key ? 'bg-surface text-text shadow-xs' : 'text-muted hover:text-text',
              )}
            >
              {label}
            </button>
          ))}
          </div>
        </div>
      </header>

      <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
        {filtered.length === 0 ? (
          <p className="font-ui p-6 text-[13px] text-muted">
            Nothing here yet — start a live or board session, upload a lesson, or assign homework to
            build your log.
          </p>
        ) : (
          filtered.map((r) => {
            const badge = typeLabel(r)
            const status = statusPill(r)
            const dur = fmtDuration(r.durationMin)
            const isSession = r.type === 'session' || r.type === 'board' || !!r.kind
            const Icon =
              r.kind === 'board' || r.type === 'board'
                ? PenLine
                : isSession
                  ? Video
                  : BookOpen
            const startTs = r.startsAt ?? r.date
            const timeRange =
              r.endsAt && r.endsAt > startTs
                ? `${formatCairoDateTime(startTs)} → ${fmtTimeOnly(r.endsAt)}`
                : formatCairoDateTime(startTs)

            return (
              <div key={r.id} className="flex items-start gap-3 p-4">
                <span className="border-border bg-bg flex mt-0.5 h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-accent">
                  {r.status === 'live' ? <Radio size={15} className="text-emerald-500 animate-pulse" /> : <Icon size={15} />}
                </span>

                <div className="min-w-0 flex-1">
                  {/* line 1: title row */}
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-[14.5px] font-semibold" title={r.title}>{r.title}</p>
                    {/* time: right side on sm+ only */}
                    <span className="font-ui hidden shrink-0 whitespace-nowrap text-right text-[12px] text-muted sm:inline">{timeRange}</span>
                  </div>
                  {/* line 2: meta chips, wrap freely, every chip bounded */}
                  <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        'font-ui shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase',
                        badge.tone,
                      )}
                    >
                      {badge.label}
                    </span>
                    {r.courseName && (
                      <span
                        className="font-ui inline-block max-w-full truncate rounded-md bg-accent/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent sm:max-w-[260px]"
                        title={r.courseName}
                      >
                        {r.courseName}
                      </span>
                    )}
                    {status && (
                      <span
                        className={cn(
                          'font-ui whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold',
                          status.tone,
                        )}
                      >
                        {status.label}
                      </span>
                    )}
                    {dur && (
                      <span className="font-ui border-border bg-bg inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold text-text">
                        <Clock size={10} className="text-accent" />
                        {dur}
                      </span>
                    )}
                  </div>
                  {r.detail && (
                    <p className="font-ui mt-1 break-words text-[12px] text-muted">{r.detail}</p>
                  )}
                  {/* time on phones: under everything */}
                  <p className="font-ui mt-1 text-[12px] text-muted sm:hidden">{timeRange}</p>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
