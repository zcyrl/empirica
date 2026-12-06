import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, BookMarked, PlayCircle, Wallet, Lock, Compass } from 'lucide-react'
import StatCard from '../components/StatCard'
import StudyActivityGraph from '../components/StudyActivityGraph'
import { useAuthStore } from '../store/authStore'
import { useOverview } from '../lib/useOverview'
import { api } from '../lib/api'
import { useNow, useTabRefresh } from '../lib/useNow'
import { daysFromNow, formatCairoDate, statusLabel, statusTone } from '../lib/payments'
import type { StudentPaymentPlan } from '../lib/types'
import Splash from '../components/Splash'
import OnboardingTour, { type TourStep } from '../components/OnboardingTour'
import WelcomeModal from '../components/WelcomeModal'
import Logo from '../components/Logo'

/** Bump suffix when resetting the one-time welcome & tour rollout across all accounts. */
const studentTourKey = (userId?: string | null) =>
  userId ? `empirica.studentTourDone.v3.${userId}` : 'empirica.studentTourDone.v3'

export default function Dashboard() {
  const user = useAuthStore((s) => s.user)
  const markStudentTourDone = useAuthStore((s) => s.markStudentTourDone)
  const { data, loading } = useOverview()
  const now = useNow()
  const [plans, setPlans] = useState<StudentPaymentPlan[]>([])
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const autoCheckedTourRef = useRef(false)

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

  useEffect(() => {
    if (autoCheckedTourRef.current || loading || !data || !user) return
    if (user.isAnonymous) return
    autoCheckedTourRef.current = true
    const lsKey = studentTourKey(user.id)
    const localSeen = typeof window !== 'undefined' ? Boolean(localStorage.getItem(lsKey)) : false
    if (user.studentTourDone || localSeen) return
    setWelcomeOpen(true)
  }, [loading, data, user])

  const markStudentTourSeen = useCallback(() => {
    if (!user || user.isAnonymous) return
    const lsKey = studentTourKey(user.id)
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(lsKey, '1')
      } catch {
        // ignore storage errors
      }
    }
    markStudentTourDone()
    api('/api/me/tour-done', { method: 'POST', body: '{}' }).catch(() => {})
  }, [user, markStudentTourDone])

  const finishStudentTour = useCallback(() => {
    setTourOpen(false)
    markStudentTourSeen()
  }, [markStudentTourSeen])

  const studentTourSteps = useMemo<TourStep[]>(
    () => [
      {
        id: 'student-nav',
        targetId: 'nav-student-menu',
        mobileTargetId: 'mobile-student-menu',
        title: 'Everything lives here',
        body: 'Switch between your Courses, Live Sessions, Homework, Study History, and confidential Psychotherapy portal anytime from this menu.',
        painting: 'compass',
        preferredSide: 'right',
        badge: 'Step 1 · Navigation',
      },
      {
        id: 'student-stats',
        targetId: 'dashboard-stats',
        title: 'Track mastery & daily streaks',
        body: 'Watch your finished lessons, enrolled courses, syllabus mastery score, and daily study streak grow with every lesson you complete.',
        painting: 'atelier',
        preferredSide: 'bottom',
        badge: 'Step 2 · Progress',
      },
      {
        id: 'student-browse',
        targetId: 'dashboard-browse-courses',
        title: 'Try it: open Courses',
        body: 'Discover IGCSE courses tailored by your teachers, see included lessons and pricing, and submit your InstaPay transfer when ready.',
        painting: 'library',
        preferredSide: 'bottom',
        interactiveHint: 'Tap Browse courses or press Next',
        onTargetInteract: 'finish',
        badge: 'Step 3 · Enroll',
      },
      {
        id: 'student-continue',
        targetId: 'dashboard-continue',
        title: 'Pick up right where you left off',
        body: 'Your active courses appear right here with completion bars and one-click access to the next lesson.',
        painting: 'scriptorium',
        preferredSide: 'top',
        badge: 'Step 4 · Lessons',
      },
      {
        id: 'student-live',
        targetId: 'nav-live-sessions',
        mobileTargetId: 'mobile-live-sessions',
        title: 'Live classes & Interactive Board',
        body: 'Join scheduled live video classrooms inside Empirica, collaborate on the Interactive Board, and hand in homework before deadlines.',
        painting: 'conservatory',
        preferredSide: 'right',
        badge: 'Step 5 · Live Sessions',
      },
    ],
    [],
  )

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
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="border-border bg-surface/80 font-ui text-muted hover:border-accent/60 hover:text-text inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors"
          >
            <Compass size={14} className="text-accent" />
            Take a tour
          </button>
          <Link
            to="/courses"
            data-tour="dashboard-browse-courses"
            className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-colors dark:text-bg"
          >
            Browse courses
          </Link>
        </div>
      </header>

      {/* Stat cards & GitHub-style daily study commitment squares */}
      <div data-tour="dashboard-stats" className="space-y-5">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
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
        </div>

        <StudyActivityGraph
          streakDays={data.streakDays}
          longestStreak={data.longestStreak}
          activityDays={data.activityDays}
          activityTotals={data.activityTotals}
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
      <div data-tour="dashboard-continue" className="mt-9">
        <h2 className="mb-3 text-[22px] font-semibold">Continue watching</h2>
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
      </div>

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

      {welcomeOpen && (
        <WelcomeModal
          scene="library"
          icon={<Logo size={50} />}
          badge="Student Portal"
          secondaryBadge="IGCSE Learning Space"
          description={
            <>
              Hello{first ? ` ${first}` : ''} — your private study studio is ready. Would you like
              a quick walkthrough to start exploring your courses, live sessions, homework, and
              study progress?
            </>
          }
          highlights={[
            'IGCSE Courses & Video Lessons',
            'LiveKit, Meet & Board Classes',
            'Homework & Daily Streak',
            'Confidential Psychotherapy',
          ]}
          dismissLabel="Not now"
          ctaLabel="Start exploring"
          onClose={() => {
            setWelcomeOpen(false)
            markStudentTourSeen()
          }}
          onExplore={() => {
            markStudentTourSeen()
            setWelcomeOpen(false)
            setTourOpen(true)
          }}
        />
      )}

      <OnboardingTour
        open={tourOpen}
        steps={studentTourSteps}
        finalCtaLabel="Start learning"
        onSkip={finishStudentTour}
        onComplete={finishStudentTour}
      />
    </div>
  )
}
