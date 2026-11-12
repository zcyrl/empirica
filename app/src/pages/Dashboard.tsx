import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, BookMarked, PlayCircle, Wallet, Lock } from 'lucide-react'
import StatCard from '../components/StatCard'
import { useAuthStore } from '../store/authStore'
import { useOverview } from '../lib/useOverview'
import { api } from '../lib/api'
import { useNow, useTabRefresh } from '../lib/useNow'
import { daysFromNow, formatCairoDate, statusLabel, statusTone } from '../lib/payments'
import type { StudentPaymentPlan } from '../lib/types'
import Splash from '../components/Splash'

export default function Dashboard() {
  const user = useAuthStore((s) => s.user)
  const { data, loading } = useOverview()
  const now = useNow()
  const [plans, setPlans] = useState<StudentPaymentPlan[]>([])

  const reloadPayments = useCallback(() => {
    if (user?.role !== 'student' || user.isAdmin) {
      setPlans([])
      return
    }
    api<StudentPaymentPlan[]>('/api/me/payments')
      .then((rows) => setPlans(rows || []))
      .catch(() => setPlans([]))
  }, [user])

  useEffect(reloadPayments, [reloadPayments])
  useTabRefresh(reloadPayments)

  if (loading || !data) return <Splash />
  const first = user?.firstName || user?.displayName || user?.email.split('@')[0]

  return (
    <div className="pb-10">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Dashboard</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            Welcome back, {first} — here is where you stand.
          </p>
        </div>
        <Link
          to="/courses"
          className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-colors dark:text-bg"
        >
          Browse courses
        </Link>
      </header>

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Lessons finished"
          value={String(data.lessonsFinished)}
          sub={`${data.lessonsTotal - data.lessonsFinished} left across your courses`}
          icon={<CheckCircle2 size={18} className="text-success" />}
        />
        <StatCard
          label="Courses enrolled"
          value={String(data.coursesEnrolled)}
          sub={data.coursesEnrolled === 0 ? 'Browse courses to enroll' : 'Keep the streak going'}
          icon={<BookMarked size={18} className="text-accent" />}
        />
        <StatCard
          label="Syllabus mastery"
          value={`${data.masteryPct}%`}
          sub="Driven by finished lessons"
        />
        <StatCard
          label="Daily streak"
          value={`🔥 ${data.streakDays} day${data.streakDays === 1 ? '' : 's'}`}
          sub={data.streakDays === 0 ? 'Finish a lesson today to start it' : 'Finish a lesson today to keep it'}
          badge={`Best: ${data.streakDays}d`}
        />
      </div>

      {/* Payments */}
      {plans.length > 0 && (
        <div className="mt-9">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[22px] font-semibold">Payments</h2>
            <Link to="/manage-courses" className="font-ui text-[12.5px] text-accent hover:underline">
              My courses →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {plans.map((plan) => {
              const unpaid = plan.payments.filter(
                (p) => !['confirmed', 'waived', 'refunded'].includes(p.status),
              )
              const next = unpaid[0] ?? null
              const days = next ? daysFromNow(next.dueAt, now) : 0
              return (
                <div key={plan.planId} className="rounded-card border border-border bg-surface/80 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[16px] font-semibold">{plan.courseName}</h3>
                      <p className="font-ui text-[12px] text-muted">
                        {plan.teacherName} · {plan.installments} installment
                        {plan.installments === 1 ? '' : 's'} · {plan.totalEgp}
                      </p>
                    </div>
                    <span
                      className={`font-ui shrink-0 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${
                        plan.access.allowed
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {plan.access.locked ? (
                        <span className="inline-flex items-center gap-1">
                          <Lock size={10} /> Locked
                        </span>
                      ) : plan.access.allowed ? (
                        'Access open'
                      ) : (
                        'Awaiting first confirmation'
                      )}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5">
                    {plan.payments.map((p) => (
                      <div
                        key={p.id}
                        className="font-ui flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-bg/40 px-2.5 py-1.5 text-[11.5px]"
                      >
                        <span className="font-semibold">
                          {p.installmentNo}/{plan.installments}
                        </span>
                        <span>{p.amountEgp}</span>
                        <span className="text-muted">due {formatCairoDate(p.dueAt)}</span>
                        <span className={`ml-auto rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(p.status)}`}>
                          {statusLabel(p.status)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-ui text-[11.5px] text-muted">
                      {next
                        ? next.status === 'submitted'
                          ? 'Waiting for your teacher to confirm.'
                          : days < 0
                            ? `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
                            : days === 0
                              ? 'Due today'
                              : `Next payment due in ${days} day${days === 1 ? '' : 's'}`
                        : 'All installments settled — you are up to date.'}
                    </p>
                    {next && next.status !== 'submitted' && (
                      <Link
                        to={`/pay/${next.id}`}
                        className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white dark:text-bg"
                      >
                        <Wallet size={13} /> Pay now
                      </Link>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Continue watching */}
      <h2 className="mt-9 mb-3 text-[22px] font-semibold">Continue watching</h2>
      {data.continueWatching.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <p className="text-[15px] font-semibold text-foreground">No courses yet</p>
          <p className="font-ui mt-1 text-[13px] text-muted">
            Enroll in a course and your next lesson will be waiting here.
          </p>
          <Link
            to="/courses"
            className="bg-accent hover:bg-accent-hover font-ui mt-4 inline-block rounded-lg px-4 py-2 text-[13px] font-semibold text-white dark:text-bg"
          >
            Browse courses
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {data.continueWatching.map((c) => {
            const pct = c.lessonsTotal > 0 ? Math.round((c.lessonsDone / c.lessonsTotal) * 100) : 0
            return (
              <Link
                key={c.id}
                to={c.nextLesson ? `/lesson/${c.nextLesson.id}` : '/manage-courses'}
                className="rounded-card border border-border block bg-surface/80 p-6 transition-colors hover:border-accent/60"
              >
                <div className="font-ui flex items-center justify-between text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">
                  <span>
                    {c.subject} · {c.level}
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="mt-2 flex items-center gap-2.5">
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-accent/15 overflow-hidden shadow-xs">
                    {c.teacherAvatarUrl ? (
                      <img src={c.teacherAvatarUrl} alt={c.teacherName} className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[12px] font-bold text-accent">{c.teacherName.charAt(0)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[17px] font-semibold leading-tight truncate">{c.name}</h3>
                    <p className="font-ui text-[12px] text-muted truncate">
                      {c.teacherName} · {c.lessonsDone}/{c.lessonsTotal} lessons
                    </p>
                  </div>
                </div>
                <div className="bg-surface-2 mt-3 h-2 overflow-hidden rounded-full">
                  <div
                    className="bg-accent h-full rounded-full transition-all"
                    style={{ width: `${Math.max(2, pct)}%` }}
                  />
                </div>
                <p className="font-ui mt-3 flex items-center gap-1.5 text-[13px] text-muted">
                  <PlayCircle size={15} />
                  {c.nextLesson ? `Next: ${c.nextLesson.title}` : 'All lessons finished — great job!'}
                </p>
              </Link>
            )
          })}
        </div>
      )}

      {/* Recent activity */}
      <div className="mt-10">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[22px] font-semibold">Recent activity</h2>
          <Link to="/history" className="font-ui text-[12.5px] text-accent hover:underline">
            View full history →
          </Link>
        </div>
        <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
          {data.recent.length === 0 ? (
            <p className="font-ui p-5 text-[13px] text-muted">Nothing logged yet — finish your first lesson!</p>
          ) : (
            data.recent.slice(0, 5).map((r) => (
              <div key={r.id} className="flex items-center gap-3 p-5">
                <span className="bg-accent-soft text-accent font-ui rounded-full px-2 py-0.5 text-[10.5px] font-bold tracking-wide uppercase">
                  Lesson
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">{r.title}</p>
                  <p className="font-ui text-[11.5px] text-muted">{r.courseName}</p>
                </div>
                <span className="font-ui shrink-0 text-[11.5px] text-muted">
                  {new Date(r.completedAt).toLocaleDateString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
