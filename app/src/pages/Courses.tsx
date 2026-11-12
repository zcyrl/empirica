import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GraduationCap, Search, Check, Wallet, X } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { useToastStore } from '../store/toastStore'
import type { Course } from '../lib/types'
import { formatEgp, formatEgpMinor } from '../lib/payments'
import InstaPayLogo from '../components/InstaPayLogo'
import Splash from '../components/Splash'

const SUBJECTS = ['All', 'Biology', 'Chemistry', 'Physics', 'Maths'] as const

export default function Courses() {
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [query, setQuery] = useState('')
  const [subject, setSubject] = useState<(typeof SUBJECTS)[number]>('All')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [checkoutCourse, setCheckoutCourse] = useState<Course | null>(null)
  const [choice, setChoice] = useState(1)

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

  const enroll = async (c: Course, installments = 1) => {
    setBusyId(c.id)
    try {
      const result = await api<{ ok: boolean; free?: boolean; paymentId?: number }>(
        '/api/courses/enroll',
        { method: 'POST', body: JSON.stringify({ courseId: c.id, installments }) },
      )
      if (result.paymentId) {
        setCheckoutCourse(null)
        navigate(`/pay/${result.paymentId}`)
        return
      }
      push(`Enrolled in ${c.name} — find it under Manage Courses.`)
      setCheckoutCourse(null)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Enroll failed', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const startEnroll = (c: Course) => {
    if (c.price === null || c.price === 0) {
      void enroll(c, 1)
      return
    }
    setChoice(1)
    setCheckoutCourse(c)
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
                  {c.price !== null && c.price > 0 && c.installments > 1 && c.installmentAmountsMinor.length > 1 && (
                    <p className="font-ui mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-bg/70 px-2 py-1 text-[11px] font-semibold text-text">
                      <Wallet size={12} className="text-accent" />
                      {formatEgp(c.price)} ·{' '}
                      {c.installmentAmountsMinor.every((amount) => amount === c.installmentAmountsMinor[0])
                        ? `or ${c.installments} × ${formatEgpMinor(c.installmentAmountsMinor[0])}`
                        : `or ${c.installments} payments: ${c.installmentAmountsMinor
                            .map((amount) => formatEgpMinor(amount))
                            .join(' + ')}`}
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
                    : formatEgp(c.price)}
                </span>
              </div>

              {!c.enrolled && (
                <button
                  type="button"
                  disabled={busyId === c.id || (c.price !== null && c.price > 0 && c.paymentsReady === false)}
                  onClick={() => startEnroll(c)}
                  className="bg-accent hover:bg-accent-hover disabled:opacity-60 font-ui mt-3 w-full rounded-lg py-2 text-[12.5px] font-semibold text-white transition-colors dark:text-bg"
                >
                  {busyId === c.id
                    ? 'Opening checkout…'
                    : c.price && c.price > 0 && c.paymentsReady === false
                      ? 'Payments not set up yet'
                      : c.price && c.price > 0
                        ? 'Enroll & pay'
                        : 'Enroll now'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {checkoutCourse && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-plan-title"
            className="rounded-card border-border bg-surface relative w-full max-w-md border p-6 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setCheckoutCourse(null)}
              aria-label="Close"
              className="absolute right-3 top-3 rounded-lg p-1.5 text-muted hover:bg-accent-soft hover:text-text"
            >
              <X size={16} />
            </button>
            <h2 id="checkout-plan-title" className="pr-8 text-[20px] font-semibold">
              {checkoutCourse.name}
            </h2>
            <p className="font-ui mt-1 text-[12.5px] text-muted">
              {checkoutCourse.teacherName} · choose how you want to pay
            </p>

            <div className="mt-4 space-y-2">
              <label
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                  choice === 1 ? 'border-accent bg-accent/5' : 'border-border hover:border-accent/50',
                )}
              >
                <input
                  type="radio"
                  name="plan"
                  checked={choice === 1}
                  onChange={() => setChoice(1)}
                  className="mt-1 accent-[var(--color-accent)]"
                />
                <span>
                  <span className="block text-[14px] font-semibold">
                    Pay in full · {formatEgp(checkoutCourse.price)}
                  </span>
                  <span className="font-ui block text-[12px] text-muted">
                    One payment, access after your teacher confirms it.
                  </span>
                </span>
              </label>
              {checkoutCourse.installments > 1 && (
                <label
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                    choice === checkoutCourse.installments
                      ? 'border-accent bg-accent/5'
                      : 'border-border hover:border-accent/50',
                  )}
                >
                  <input
                    type="radio"
                    name="plan"
                    checked={choice === checkoutCourse.installments}
                    onChange={() => setChoice(checkoutCourse.installments)}
                    className="mt-1 accent-[var(--color-accent)]"
                  />
                  <span>
                    <span className="block text-[14px] font-semibold leading-snug break-words">
                      {checkoutCourse.installmentAmountsMinor.every(
                        (amount) => amount === checkoutCourse.installmentAmountsMinor[0],
                      )
                        ? `${checkoutCourse.installments} × ${formatEgpMinor(
                            checkoutCourse.installmentAmountsMinor[0],
                          )}`
                        : `${checkoutCourse.installments} payments: ${checkoutCourse.installmentAmountsMinor
                            .map((amount) => formatEgpMinor(amount))
                            .join(' + ')}`}
                    </span>
                    <span className="font-ui block text-[12px] text-muted">
                      One every {checkoutCourse.installmentIntervalDays} days. A 14-day grace period
                      applies after each due date.
                    </span>
                  </span>
                </label>
              )}
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-bg/60 px-3 py-2">
              <InstaPayLogo height={18} />
              <p className="font-ui text-[11.5px] text-muted">
                You pay the teacher directly through InstaPay and upload a screenshot.
              </p>
            </div>

            <button
              type="button"
              disabled={busyId === checkoutCourse.id}
              onClick={() => void enroll(checkoutCourse, choice)}
              className="bg-accent hover:bg-accent-hover font-ui mt-4 w-full rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
            >
              {busyId === checkoutCourse.id ? 'Creating checkout…' : 'Continue to checkout'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
