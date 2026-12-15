import { cn } from '../lib/cn'

export interface CourseLite {
  id: number
  name: string
  subject?: string | null
  subjectCode?: string | null
  level?: string | null
  status?: string | null
  approvalNote?: string | null
}

export const courseStatusLabel = (status?: string | null) => {
  if (status === 'pending') return 'Pending verification'
  if (status === 'rejected') return 'Rejected'
  return 'Approved'
}

export function CourseStatusBadge({
  status,
  note,
  className,
}: {
  status?: string | null
  note?: string | null
  className?: string
}) {
  const s = status || 'approved'
  return (
    <span
      title={note || undefined}
      className={cn(
        'font-ui inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap',
        s === 'approved'
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : s === 'pending'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300',
        className,
      )}
    >
      {courseStatusLabel(s)}
    </span>
  )
}

/**
 * Shared course selector used to filter live sessions, homework, students and
 * history by one course instead of mixing every course together.
 */
export default function CourseFilterSelect({
  courses,
  value,
  onChange,
  allowAll = true,
  label = 'Course',
  allLabel = 'All courses',
  id,
  className,
}: {
  courses: CourseLite[]
  value: number | null
  onChange: (id: number | null) => void
  allowAll?: boolean
  label?: string
  allLabel?: string
  id?: string
  className?: string
}) {
  const selected = courses.find((c) => c.id === value)
  return (
    <label className={cn('font-ui block text-[11.5px] font-semibold text-muted', className)}>
      {label}
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[12.5px] outline-none focus:border-accent"
      >
        {allowAll && <option value="">{allLabel}</option>}
        {value !== null && !selected && <option value={value}>Selected course</option>}
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.subjectCode ? ` (${c.subjectCode})` : ''}
            {c.status && c.status !== 'approved' ? ` — ${courseStatusLabel(c.status)}` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}
