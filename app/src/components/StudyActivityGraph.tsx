import { useMemo, useState } from 'react'
import { BookOpen, ClipboardCheck, Flame, Radio, Trophy } from 'lucide-react'
import { cn } from '../lib/cn'
import type { StudyActivityDay } from '../lib/types'

type ActivityMode = 'all' | 'lessons' | 'homework' | 'sessions'

interface Props {
  streakDays: number
  longestStreak?: number
  activityDays?: StudyActivityDay[]
  activityTotals?: {
    total: number
    lessons: number
    homework: number
    sessions: number
  }
}

interface DayCell {
  iso: string
  dateObj: Date
  count: number
  lessons: number
  homework: number
  sessions: number
  isFuture: boolean
  isToday: boolean
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function levelForCount(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count === 2) return 2
  if (count <= 4) return 3
  return 4
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'border-border/60 bg-bg/85 dark:bg-surface-2/75',
  1: 'border-emerald-500/35 bg-emerald-500/25',
  2: 'border-emerald-500/55 bg-emerald-500/50',
  3: 'border-emerald-500/75 bg-emerald-500/75',
  4: 'border-emerald-400 bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.35)]',
}

function formatCellTooltip(cell: DayCell): string {
  const dateLabel = cell.dateObj.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  if (cell.count <= 0) {
    return `No study activity on ${dateLabel}`
  }
  const parts: string[] = []
  if (cell.lessons > 0) parts.push(`${cell.lessons} lesson${cell.lessons === 1 ? '' : 's'}`)
  if (cell.homework > 0) parts.push(`${cell.homework} homework${cell.homework === 1 ? '' : 's'}`)
  if (cell.sessions > 0) parts.push(`${cell.sessions} session${cell.sessions === 1 ? '' : 's'}`)
  const totalWord = cell.count === 1 ? '1 study activity' : `${cell.count} study activities`
  return `${totalWord} on ${dateLabel} (${parts.join(' · ')})`
}

export default function StudyActivityGraph({
  streakDays,
  longestStreak,
  activityDays = [],
  activityTotals,
}: Props) {
  const [mode, setMode] = useState<ActivityMode>('all')
  const [selectedCell, setSelectedCell] = useState<DayCell | null>(null)

  const byDate = useMemo(() => {
    const map = new Map<string, StudyActivityDay>()
    for (const d of activityDays) {
      map.set(d.date, d)
    }
    return map
  }, [activityDays])

  const { weeks, monthLabels, computedTotals } = useMemo(() => {
    const now = new Date()
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const todayIso = todayUtc.toISOString().slice(0, 10)

    // Align end of grid to Saturday of the current week (52 full weeks = 364 days)
    const dayOfWeek = todayUtc.getUTCDay() // 0 = Sun .. 6 = Sat
    const endSaturday = new Date(todayUtc.getTime() + (6 - dayOfWeek) * 86_400_000)
    const numWeeks = 52
    const startSunday = new Date(endSaturday.getTime() - (numWeeks * 7 - 1) * 86_400_000)

    const cols: DayCell[][] = []
    const months: Array<{ colIndex: number; label: string }> = []
    let lastMonth = -1

    let totalLessons = 0
    let totalHomework = 0
    let totalSessions = 0

    for (let w = 0; w < numWeeks; w++) {
      const col: DayCell[] = []
      for (let d = 0; d < 7; d++) {
        const cur = new Date(startSunday.getTime() + (w * 7 + d) * 86_400_000)
        const iso = cur.toISOString().slice(0, 10)
        const isFuture = cur.getTime() > todayUtc.getTime()
        const rec = byDate.get(iso)
        const lessons = rec?.lessons ?? 0
        const homework = rec?.homework ?? 0
        const sessions = rec?.sessions ?? 0
        const count =
          mode === 'lessons'
            ? lessons
            : mode === 'homework'
              ? homework
              : mode === 'sessions'
                ? sessions
                : lessons + homework + sessions

        if (!isFuture) {
          totalLessons += lessons
          totalHomework += homework
          totalSessions += sessions
        }

        if (d === 0) {
          const m = cur.getUTCMonth()
          if (m !== lastMonth) {
            if (months.length === 0 || w - months[months.length - 1].colIndex >= 3) {
              months.push({ colIndex: w, label: MONTH_SHORT[m] })
            }
            lastMonth = m
          }
        }

        col.push({
          iso,
          dateObj: cur,
          count,
          lessons,
          homework,
          sessions,
          isFuture,
          isToday: iso === todayIso,
        })
      }
      cols.push(col)
    }

    return {
      weeks: cols,
      monthLabels: months,
      computedTotals: {
        total: activityTotals?.total ?? totalLessons + totalHomework + totalSessions,
        lessons: activityTotals?.lessons ?? totalLessons,
        homework: activityTotals?.homework ?? totalHomework,
        sessions: activityTotals?.sessions ?? totalSessions,
      },
    }
  }, [byDate, mode, activityTotals])

  const bestStreak = Math.max(longestStreak ?? 0, streakDays)

  return (
    <div className="rounded-card border-border bg-surface/80 border p-5">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-ui text-[11px] font-bold tracking-[0.08em] text-muted uppercase">
              Daily Study Commitments
            </p>
            <span className="border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 font-ui inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold">
              <Flame size={12} className="shrink-0" />
              {streakDays} day{streakDays === 1 ? '' : 's'} streak
            </span>
            <span className="border-border bg-bg/70 text-muted font-ui inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
              <Trophy size={11} className="text-accent shrink-0" />
              Best: {bestStreak}d
            </span>
          </div>
          <p className="mt-1 text-[15px] font-semibold text-foreground">
            {computedTotals.total} study {computedTotals.total === 1 ? 'commitment' : 'commitments'} in the last year
          </p>
          <p className="font-ui text-muted mt-0.5 text-[12px]">
            Every finished lesson, completed homework, and live or board session lights up a square.
          </p>
        </div>

        {/* Category Filter Tabs */}
        <div className="border-border bg-bg/70 flex flex-wrap items-center gap-1 rounded-xl border p-1">
          {(
            [
              { id: 'all', label: 'All', count: computedTotals.total, icon: null },
              { id: 'lessons', label: 'Lessons', count: computedTotals.lessons, icon: BookOpen },
              { id: 'homework', label: 'Homeworks', count: computedTotals.homework, icon: ClipboardCheck },
              { id: 'sessions', label: 'Sessions', count: computedTotals.sessions, icon: Radio },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon
            const active = mode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={cn(
                  'font-ui inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                  active
                    ? 'bg-accent text-white dark:text-bg'
                    : 'text-muted hover:text-text',
                )}
              >
                {Icon && <Icon size={12} />}
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.2 text-[10px] tabular-nums',
                    active ? 'bg-black/15 text-current' : 'bg-surface text-muted',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* GitHub-style 52-week x 7-day Commitment Squares Grid */}
      <div className="mt-4 overflow-x-auto pb-1">
        <div className="inline-block min-w-full">
          {/* Month headers */}
          <div className="relative mb-1.5 ml-8 flex h-4 text-[10.5px] font-medium text-muted">
            {monthLabels.map((m) => (
              <span
                key={`${m.label}-${m.colIndex}`}
                className=" font-ui absolute"
                style={{ left: `${m.colIndex * 15}px` }}
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex items-start gap-2">
            {/* Day-of-week labels (Sun..Sat, showing Mon / Wed / Fri like GitHub) */}
            <div className="font-ui text-muted grid w-6 shrink-0 grid-rows-7 gap-[3px] text-[10px] leading-[12px]">
              <span className="h-[12px]" />
              <span className="h-[12px]">Mon</span>
              <span className="h-[12px]" />
              <span className="h-[12px]">Wed</span>
              <span className="h-[12px]" />
              <span className="h-[12px]">Fri</span>
              <span className="h-[12px]" />
            </div>

            {/* Weeks columns */}
            <div className="flex gap-[3px]">
              {weeks.map((col, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                  {col.map((cell) => {
                    if (cell.isFuture) {
                      return (
                        <span
                          key={cell.iso}
                          className="h-[12px] w-[12px] rounded-[3px] border border-transparent bg-transparent"
                        />
                      )
                    }
                    const lvl = levelForCount(cell.count)
                    const tip = formatCellTooltip(cell)
                    const isSelected = selectedCell?.iso === cell.iso
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        title={tip}
                        aria-label={tip}
                        onMouseEnter={() => setSelectedCell(cell)}
                        onFocus={() => setSelectedCell(cell)}
                        onClick={() => setSelectedCell(cell)}
                        className={cn(
                          'h-[12px] w-[12px] cursor-pointer rounded-[3px] border transition-transform hover:scale-125 focus:outline-none',
                          LEVEL_CLASSES[lvl],
                          cell.isToday && 'ring-accent/70 ring-1',
                          isSelected && 'ring-accent ring-2',
                        )}
                      />
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer: Active square inspection & Less -> More legend */}
      <div className="font-ui border-border/60 mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11.5px] text-muted">
        <div className="min-h-[18px]">
          {selectedCell ? (
            <span className="text-text font-medium">{formatCellTooltip(selectedCell)}</span>
          ) : (
            <span>
              Hover or tap any square to inspect that day&apos;s lessons, homeworks, and sessions.
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={cn('inline-block h-[11px] w-[11px] rounded-[2.5px] border', LEVEL_CLASSES[lvl])}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  )
}
