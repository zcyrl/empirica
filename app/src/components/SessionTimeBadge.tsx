import { Clock } from 'lucide-react'
import { cn } from '../lib/cn'

export function formatTimeLeft(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

interface SessionTimeBadgeProps {
  startsAt: number
  endsAt: number
  now: number
  className?: string
}

/** Green while the scheduled lesson is running, amber with a countdown before it. */
export default function SessionTimeBadge({ startsAt, endsAt, now, className }: SessionTimeBadgeProps) {
  if (now >= startsAt && now < endsAt) {
    return (
      <span
        className={cn(
          'font-ui inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-emerald-700 dark:text-emerald-300',
          className,
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Lesson time is now
      </span>
    )
  }

  if (now < startsAt) {
    return (
      <span
        className={cn(
          'font-ui inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-amber-700 dark:text-amber-300',
          className,
        )}
      >
        <Clock size={11} />
        Starts in {formatTimeLeft(startsAt - now)}
      </span>
    )
  }

  return (
    <span
      className={cn(
        'font-ui inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-muted',
        className,
      )}
    >
      Session ended
    </span>
  )
}
