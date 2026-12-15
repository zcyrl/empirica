import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import CourseCreateForm from '../../components/CourseCreateForm'
import InstaPayLogo from '../../components/InstaPayLogo'
import PlanIcon, { type PlanTier } from '../../components/PlanIcon'
import OnboardingTour, { type TourStep } from '../../components/OnboardingTour'
import TeacherWelcomeCard from '../../components/teacher/TeacherWelcomeCard'
import RoomPlanCards, {
  type ConferenceMode,
  type RoomPaymentSummary,
  type RoomPlanOption,
  type StudentTierKey,
  type StudentTierOption,
} from '../../components/teacher/RoomPlanCards'
import {
  InstapayBanner,
  InstapaySetupModal,
  type InstapayState,
} from '../../components/InstapaySetup'
import { formatCairoDate, formatCairoDateTime, statusLabel, statusTone } from '../../lib/payments'
import { cn } from '../../lib/cn'
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Compass,
  Info,
  Infinity as InfinityIcon,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Video,
} from 'lucide-react'

interface RoomState {
  room: { id: number; name: string; status: string }
  instapay: InstapayState
  externalMeeting?: { configured: boolean; provider: string | null; url: string | null }
  conferenceMode?: ConferenceMode
  authorized: boolean
  unlimited: boolean
  trialUsed?: boolean
  welcomePending?: boolean
  studentTier?: StudentTierKey
  plan: RoomPlanOption & {
    key: PlanTier | null
    startedAt: number | null
    expiresAt: number | null
    active: boolean
    maxStudents: number | null
    maxCourses: number | null
    maxLessons: number | null
    maxOnlineSessions: number | null
    maxBoardSessions: number | null
    usage: {
      courses: number
      lessons: number
      students: number
      sessions: number
      boardSessions: number
      storageBytes?: number
      storageGb?: number
    }
  }
}

type PlanMatrixSide = Record<
  StudentTierKey,
  StudentTierOption & {
    plans: Record<
      PlanTier,
      RoomPlanOption & {
        savings?: {
          equivalentMonths: number
          monthlyEquivalentEgp: number
          savedEgp: number
          savingsPct: number
          effectiveMonthlyEgp: number
        }
      }
    >
  }
>

interface PlansMatrixResponse {
  conferenceModes?: ConferenceMode[]
  studentTiers: StudentTierOption[]
  matrix: PlanMatrixSide
  matrices?: Record<ConferenceMode, PlanMatrixSide>
  igcseSessionLabel?: string
  igcseSessionEndsAt?: number
}

const PLAN_KEYS: PlanTier[] = ['free', 'monthly', 'quarterly', 'yearly']

/** Bump suffix when resetting the one-time Teacher Welcome popup across all rooms. */
const teacherWelcomeKey = (roomId: number, startedAt: number) =>
  `empirica.teacherWelcomeSeen.v4.${roomId}.${startedAt}`

export default function TeacherRoom() {
  const push = useToastStore((s) => s.push)
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const [state, setState] = useState<RoomState | null>(null)
  const [fallbackPlans, setFallbackPlans] = useState<RoomPlanOption[]>([])
  const [matrixData, setMatrixData] = useState<PlansMatrixResponse | null>(null)
  const [conferenceMode, setConferenceMode] = useState<ConferenceMode>('empirica')
  const [showModeInfo, setShowModeInfo] = useState(false)
  const [selectedTier, setSelectedTier] = useState<StudentTierKey>('s15')
  const [payments, setPayments] = useState<RoomPaymentSummary[]>([])
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const markedWelcomeKeyRef = useRef<string | null>(null)
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [showCourse, setShowCourse] = useState(false)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [instapayOpen, setInstapayOpen] = useState(false)
  const [extUrlInput, setExtUrlInput] = useState('')
  const [extSaving, setExtSaving] = useState(false)

  const reload = useCallback(() => {
    api<RoomState>('/api/teacher/room')
      .then((res) => {
        setState(res)
        if (res.studentTier && ['s15', 's60', 's200', 's500'].includes(res.studentTier)) {
          setSelectedTier(res.studentTier)
        }
        if (res.conferenceMode === 'empirica' || res.conferenceMode === 'external') {
          setConferenceMode(res.conferenceMode)
        }
        setExtUrlInput(res.externalMeeting?.url || '')
        useAuthStore
          .getState()
          .setTeacherPlan(res.authorized && res.plan?.key ? res.plan.key : null)
        if (res.authorized && res.plan?.key && res.welcomePending) {
          const seenKey = res.plan.startedAt
            ? teacherWelcomeKey(res.room.id, res.plan.startedAt)
            : null
          const alreadyLocal =
            typeof window !== 'undefined' && seenKey ? Boolean(localStorage.getItem(seenKey)) : false
          if (!alreadyLocal && markedWelcomeKeyRef.current !== seenKey) {
            setWelcomeOpen(true)
          }
        }
      })
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load room', 'err'))
    api<RoomPaymentSummary[]>('/api/teacher/room/payments')
      .then(setPayments)
      .catch(() => setPayments([]))
  }, [push])

  useEffect(() => {
    reload()
    api<PlansMatrixResponse>('/api/plans/matrix')
      .then(setMatrixData)
      .catch(() => {
        api<RoomPlanOption[]>('/api/plans')
          .then(setFallbackPlans)
          .catch(() => setFallbackPlans([]))
      })
  }, [reload])

  const activeMatrix = matrixData?.matrices?.[conferenceMode] || matrixData?.matrix
  const plans: RoomPlanOption[] = activeMatrix?.[selectedTier]
    ? PLAN_KEYS.map((k) => {
        const entry = activeMatrix[selectedTier].plans[k]
        return {
          ...entry,
          conferenceMode,
          savedEgp: entry.savings?.savedEgp ?? entry.savedEgp ?? 0,
          savingsPct: entry.savings?.savingsPct ?? entry.savingsPct ?? 0,
          monthlyEquivalentEgp: entry.savings?.monthlyEquivalentEgp ?? entry.monthlyEquivalentEgp ?? 0,
          equivalentMonths: entry.savings?.equivalentMonths ?? entry.equivalentMonths ?? 0,
          effectiveMonthlyEgp: entry.savings?.effectiveMonthlyEgp ?? entry.effectiveMonthlyEgp ?? entry.priceEgp,
          ...(entry.billingType === 'igcse_session' && matrixData?.igcseSessionLabel
            ? {
                igcseSessionLabel: matrixData.igcseSessionLabel,
                igcseSessionEndsAt: matrixData.igcseSessionEndsAt,
              }
            : {}),
        }
      })
    : fallbackPlans

  const choose = async (plan: PlanTier) => {
    setBusyPlan(plan)
    try {
      const res = await api<{
        ok: boolean
        plan: string
        pending?: boolean
        paymentId?: number
      }>('/api/teacher/room/plan', {
        method: 'POST',
        body: JSON.stringify({ plan, studentTier: selectedTier, conferenceMode }),
      })
      if (res.pending && res.paymentId) {
        push('Checkout created — complete your InstaPay transfer to activate.')
        navigate(`/teacher/room/pay/${res.paymentId}`)
        return
      }
      push('Free trial started — your room is live for 7 days.')
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not select plan', 'err')
    } finally {
      setBusyPlan(null)
    }
  }

  const saveExternalLink = async (clear = false) => {
    setExtSaving(true)
    try {
      const payload = clear ? { meetUrl: null } : { meetUrl: extUrlInput.trim() }
      const res = await api<{ ok: boolean; configured: boolean; provider: string | null; url: string | null }>(
        '/api/teacher/room/external-link',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      )
      setExtUrlInput(res.url || '')
      push(clear ? 'External room link removed.' : `Saved ${res.provider === 'zoom' ? 'Zoom' : 'Google Meet'} link.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Invalid Zoom or Google Meet URL', 'err')
    } finally {
      setExtSaving(false)
    }
  }

  const markWelcomeSeen = useCallback(() => {
    if (!state?.plan.startedAt) return
    const key = teacherWelcomeKey(state.room.id, state.plan.startedAt)
    if (markedWelcomeKeyRef.current === key) return
    markedWelcomeKeyRef.current = key
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(key, '1')
      } catch {
        // ignore storage quota errors
      }
    }
    api('/api/teacher/room/welcome-seen', { method: 'POST', body: '{}' }).catch(() => {})
    setState((prev) => (prev ? { ...prev, welcomePending: false } : prev))
  }, [state])

  const teacherTourSteps = useMemo<TourStep[]>(() => {
    const p = state?.plan
    const isExt = state?.conferenceMode === 'external'
    const planName = p?.label || 'Teacher Room'
    const studentsCap = p?.maxStudents !== null && p?.maxStudents !== undefined ? `${p.maxStudents} students` : 'unlimited students'
    const coursesCap = p?.maxCourses !== null && p?.maxCourses !== undefined ? `${p.maxCourses} courses` : 'unlimited courses'
    const lessonsCap =
      p?.maxLessons !== null && p?.maxLessons !== undefined
        ? `${p.maxLessons} recorded lessons (${p.maxStorageGb} GB R2)`
        : 'unlimited lessons'
    const boardCap =
      p?.maxBoardSessions !== null && p?.maxBoardSessions !== undefined
        ? `${p.maxBoardSessions} board sessions`
        : 'unlimited board sessions'

    return [
      {
        id: 'room-plan',
        targetId: 'room-plan-summary',
        title: `Your ${planName} studio at a glance`,
        body: `Track live usage across ${studentsCap}, ${coursesCap}, ${lessonsCap}, and ${boardCap}. You can also renew early anytime without losing remaining days.`,
        painting: 'atelier',
        preferredSide: 'bottom',
        badge: 'Step 1 · Plan & Quotas',
      },
      {
        id: 'add-course',
        targetId: 'room-add-course',
        title: 'Try it: launch a course',
        body: 'Create courses inside your private room with full syllabus structure, encrypted HLS video lessons, and flexible student installments.',
        painting: 'scriptorium',
        preferredSide: 'left',
        interactiveHint: 'Tap + New course or click Next',
        onTargetInteract: 'advance',
        badge: 'Step 2 · Courses',
      },
      {
        id: 'instapay-setup',
        targetId: 'room-instapay',
        title: 'Receive student tuition directly',
        body: 'Save your encrypted InstaPay link here so students can enroll and pay you directly — complete with proof review and automatic installment reminders.',
        painting: 'treasury',
        preferredSide: 'top',
        badge: 'Step 3 · Direct Billing',
      },
      {
        id: 'live-and-board',
        targetId: 'nav-teacher-live',
        mobileTargetId: 'mobile-teacher-live',
        title: isExt ? 'Meet / Zoom & Interactive Board' : 'LiveKit Classes & Interactive Board',
        body: isExt
          ? 'Connect your Google Meet or Zoom link to host unlimited embedded live sessions, and launch Cloudflare Interactive Board classes with shareable links.'
          : 'Run HD LiveKit classes and real-time Interactive Board sessions directly inside Empirica, with 15-minute host idle guard and detailed history.',
        painting: 'conservatory',
        preferredSide: 'right',
        badge: 'Step 4 · Live Classroom',
      },
      {
        id: 'lessons-and-flow',
        targetId: 'nav-teacher-lessons',
        mobileTargetId: 'mobile-teacher-lessons',
        title: 'Everything lives on the left',
        body: 'Upload watermarked video lessons in Upload Lessons, assign work in Assign Homework, verify student transfers in Payments, and inspect full session logs in History.',
        painting: 'compass',
        preferredSide: 'right',
        badge: 'Step 5 · Teaching Workflow',
      },
    ]
  }, [state])

  if (!state) return <Splash />

  const active = state.authorized
  const pendingOrSubmitted = payments.filter((p) =>
    ['awaiting_payment', 'submitted', 'rejected'].includes(p.status),
  )

  const conferenceTabs = (centered = false) => (
    <div className={cn('space-y-3', centered && 'flex flex-col items-center')}>
      <div className={cn('flex flex-wrap items-center gap-2', centered && 'justify-center')}>
        <div
          role="tablist"
          aria-label="Conference mode plans"
          className="border-border bg-bg/80 inline-flex rounded-full border p-1 shadow-xs"
        >
          {(
            [
              ['empirica', 'Empirica Conference'],
              ['external', 'External Conference'],
            ] as [ConferenceMode, string][]
          ).map(([key, label]) => {
            const activeTab = conferenceMode === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab}
                onClick={() => setConferenceMode(key)}
                className={cn(
                  'font-ui rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-all',
                  activeTab
                    ? 'bg-surface text-text border-border border shadow-xs'
                    : 'text-muted hover:text-text',
                )}
              >
                {label}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowModeInfo((v) => !v)}
          aria-expanded={showModeInfo}
          aria-label="Explain Empirica vs External Conference"
          title="What is the difference between Empirica Conference and External Conference?"
          className={cn(
            'font-ui inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors',
            showModeInfo
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-border bg-bg/80 text-muted hover:border-accent/60 hover:text-text',
          )}
        >
          <Info size={14} />
          <span>How they differ</span>
        </button>
      </div>

      {showModeInfo && (
        <div className="rounded-card border-accent/30 bg-surface/95 font-ui w-full max-w-3xl border p-4 text-left text-[12.5px] leading-relaxed shadow-sm">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="border-border/70 bg-bg/60 rounded-xl border p-3">
              <p className="font-semibold text-text">Empirica Conference (All-in-One LiveKit)</p>
              <p className="mt-1 text-muted">
                Hosts live HD video sessions inside Empirica (720p or 1080p) with waiting room,
                quality validation, Interactive Board sessions, and R2 lesson recordings. Plans
                include a monthly/session LiveKit live-class allowance.
              </p>
            </div>
            <div className="border-border/70 bg-bg/60 rounded-xl border p-3">
              <p className="font-semibold text-text">External Conference (Google Meet / Zoom)</p>
              <p className="mt-1 text-muted">
                Opens your Google Meet or Zoom room from an Empirica launch page (in a new
                tab/app) with{' '}
                <strong className="text-text">unlimited live video classes</strong> and lower plan
                prices (LiveKit live video fees drop to $0). Interactive{' '}
                <strong className="text-text">Board sessions</strong> and{' '}
                <strong className="text-text">R2 recorded video storage/reads</strong> still use
                Empirica cloud resources, which is why the student tier selector still applies.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div className="space-y-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Your Room</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            {state.room.name} · a private space only you and your students can see.
          </p>
        </div>
        {active && state.plan.key && (
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="border-border bg-surface/80 font-ui text-muted hover:border-accent/60 hover:text-text inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors"
          >
            <Compass size={14} className="text-accent" />
            Take a tour
          </button>
        )}
      </header>

      {!state.instapay.configured && <InstapayBanner onSetup={() => setInstapayOpen(true)} />}

      {active && state.unlimited && (
        <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/5 px-4 py-2.5">
          <InfinityIcon size={15} className="text-accent" />
          <p className="font-ui text-[12.5px] font-medium text-accent">
            Unlimited plan — an administrator removed the limits on your room.
          </p>
        </div>
      )}

      {/* Pending / submitted / rejected room plan payment banner */}
      {pendingOrSubmitted.length > 0 && (
        <div className="space-y-2.5">
          {pendingOrSubmitted.map((pay) => (
            <div
              key={pay.id}
              className="rounded-card border-accent/40 bg-surface/90 flex flex-wrap items-center justify-between gap-3 border p-4 shadow-sm"
            >
              <div className="flex items-center gap-3">
                <Clock size={18} className="text-accent shrink-0" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-serif text-[16px] font-semibold">
                      Subscription payment · {pay.amountLabel}
                    </p>
                    <code className="bg-bg border-border font-mono rounded border px-1.5 py-0.5 text-[11.5px] font-bold">
                      {pay.code}
                    </code>
                    <span
                      className={cn(
                        'font-ui rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold',
                        statusTone(pay.status),
                      )}
                    >
                      {statusLabel(pay.status)}
                    </span>
                  </div>
                  <p className="font-ui mt-0.5 text-[12px] text-muted">
                    {pay.status === 'submitted'
                      ? 'Your screenshot is waiting for admin confirmation. Any current active access remains uninterrupted.'
                      : pay.status === 'rejected'
                        ? 'Your transfer screenshot needs re-upload.'
                        : 'Finish sending via InstaPay and upload your transfer screenshot to activate.'}
                  </p>
                </div>
              </div>
              <Link
                to={`/teacher/room/pay/${pay.id}`}
                className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white dark:text-bg"
              >
                {pay.status === 'submitted' ? 'View status' : 'Complete payment'}
                <ArrowRight size={13} />
              </Link>
            </div>
          ))}
        </div>
      )}

      {!active ? (
        <section className="space-y-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-serif text-[32px] leading-tight font-semibold">
              Room Plans &amp; Pricing
            </h2>
            <p className="font-ui mt-2 text-[13.5px] leading-relaxed text-muted">
              Choose the Teacher Room plan that matches your teaching schedule. Start with a 7-day
              Free Trial — any remaining trial days are carried straight onto your paid plan when you
              upgrade.
            </p>
          </div>

          {conferenceTabs(true)}

          <RoomPlanCards
            plans={plans}
            currentPlanKey={state.plan.key}
            currentExpiresAt={state.plan.expiresAt}
            currentActive={state.plan.active}
            trialUsed={Boolean(state.trialUsed)}
            busyPlan={busyPlan}
            openPayments={pendingOrSubmitted}
            onSelect={choose}
            conferenceMode={conferenceMode}
            studentTiers={matrixData?.studentTiers}
            selectedStudentTier={selectedTier}
            onChangeStudentTier={setSelectedTier}
            enrolledStudents={state.plan.usage.students}
          />
        </section>
      ) : (
        <>
          <div
            data-tour="room-plan-summary"
            className="rounded-card border-border bg-surface/80 border p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {state.plan.key && <PlanIcon tier={state.plan.key} size={40} />}
                <div>
                  <p className="font-ui text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">
                    Current plan
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <h2 className="text-[24px] font-semibold">{state.plan.label}</h2>
                    <span className="border-border bg-bg font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                      {state.conferenceMode === 'external'
                        ? 'External Conference (Meet / Zoom)'
                        : 'Empirica Conference'}
                    </span>
                    <span className="border-border bg-bg font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                      {state.plan.maxVideoQuality === '1080p' ? '1080p Full HD' : '720p HD cap'}
                      {state.conferenceMode === 'external' ? ' (R2)' : ''}
                    </span>
                    {state.plan.studentTierLabel && (
                      <span className="border-border bg-bg font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                        {state.plan.studentTierLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span
                className={cn(
                  'font-ui rounded-full border px-3 py-1 text-[11.5px] font-bold',
                  state.plan.active
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
                )}
              >
                {state.plan.active ? 'Active' : 'Expired'}
              </span>
            </div>
            <p className="font-ui mt-2 text-[12.5px] text-muted">
              Started {state.plan.startedAt ? formatCairoDate(state.plan.startedAt) : '—'} ·{' '}
              {state.plan.expiresAt
                ? `active until ${formatCairoDate(state.plan.expiresAt)}`
                : 'no expiry'}
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['Enrolled students', state.plan.usage.students, state.plan.maxStudents],
                  ['Courses', state.plan.usage.courses, state.plan.maxCourses],
                  ['Recorded lessons (R2)', state.plan.usage.lessons, state.plan.maxLessons],
                  [
                    state.conferenceMode === 'external'
                      ? 'External live classes (Meet / Zoom)'
                      : 'Live classes (LiveKit)',
                    state.plan.usage.sessions,
                    state.conferenceMode === 'external' ? null : state.plan.maxOnlineSessions,
                  ],
                  [
                    'Board sessions (Cloudflare DO)',
                    state.plan.usage.boardSessions ?? 0,
                    state.plan.maxBoardSessions,
                  ],
                ] as [string, number, number | null][]
              ).map(([label, used, max]) => (
                <div key={label}>
                  <div className="font-ui flex items-center justify-between text-[12.5px]">
                    <span className="font-semibold">{label}</span>
                    <span className="text-muted">
                      {used}
                      {max !== null ? ` / ${max}` : ' · unlimited'}
                    </span>
                  </div>
                  {max !== null && (
                    <div className="border-border bg-bg mt-1.5 h-1.5 overflow-hidden rounded-full border">
                      <div
                        className={cn('h-full rounded-full', used >= max ? 'bg-red-500' : 'bg-accent')}
                        style={{ width: `${Math.min(100, Math.round((used / Math.max(1, max)) * 100))}%` }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Full-width course creation base directly under the current subscription */}
          <div
            data-tour="room-add-course"
            className="rounded-card border-border bg-surface/80 border p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold">Add a course</h3>
                <p className="font-ui mt-1 max-w-2xl text-[12.5px] text-muted">
                  Courses live inside your room — no other teacher can see or edit them. New courses are sent to the
                  admin for verification before they appear in the public catalogue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCourse((v) => !v)}
                className="bg-accent hover:bg-accent-hover font-ui inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white dark:text-bg cursor-pointer"
              >
                <Plus size={15} /> {showCourse ? 'Close' : 'New course'}
              </button>
            </div>
            {showCourse && (
              <div className="mt-4">
                <CourseCreateForm
                  onCreated={() => {
                    setShowCourse(false)
                    reload()
                  }}
                />
              </div>
            )}
          </div>

          {/* Upgrade / renew prices stay collapsed until requested */}
          <section className="space-y-0">
            <button
              type="button"
              onClick={() => setShowUpgrade((v) => !v)}
              aria-expanded={showUpgrade}
              aria-controls="room-upgrade-panel"
              className="rounded-card border-border bg-surface/80 hover:border-accent/50 flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 border p-5 text-left transition-colors"
            >
              <div className="min-w-0">
                <h2 className="font-serif flex items-center gap-2 text-[22px] font-semibold">
                  <RefreshCw size={18} className="text-accent" />
                  Upgrade or Renew Subscription
                </h2>
                <p className="font-ui mt-0.5 text-[12.5px] text-muted">
                  {state.plan.key === 'free'
                    ? 'Upgrade before your Free Trial expires — remaining trial days are added automatically on top of your chosen plan.'
                    : 'Renew early to extend directly from your current expiry date, or switch to a higher tier.'}
                </p>
              </div>
              <span className="border-border bg-bg font-ui text-text inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold">
                {showUpgrade ? 'Hide plans' : 'View plans'}
                <ChevronDown
                  size={15}
                  className={cn('transition-transform duration-300', showUpgrade && 'rotate-180')}
                />
              </span>
            </button>
            <div
              id="room-upgrade-panel"
              className={cn(
                'grid transition-[grid-template-rows,opacity] duration-300 ease-out',
                showUpgrade ? 'grid-rows-[1fr] opacity-100' : 'pointer-events-none grid-rows-[0fr] opacity-0',
              )}
            >
              <div className="overflow-hidden">
                <div className="space-y-4 pt-4">
                  {conferenceTabs(true)}

                  <RoomPlanCards
                    plans={plans}
                    currentPlanKey={state.plan.key}
                    currentExpiresAt={state.plan.expiresAt}
                    currentActive={state.plan.active}
                    trialUsed={Boolean(state.trialUsed)}
                    busyPlan={busyPlan}
                    openPayments={pendingOrSubmitted}
                    onSelect={choose}
                    conferenceMode={conferenceMode}
                    studentTiers={matrixData?.studentTiers}
                    selectedStudentTier={selectedTier}
                    onChangeStudentTier={setSelectedTier}
                    enrolledStudents={state.plan.usage.students}
                  />
                </div>
              </div>
            </div>
          </section>

          {state.conferenceMode === 'external' && (
            <div className="rounded-card border-accent/35 bg-surface/85 border p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="border-border bg-bg flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-accent">
                    <Video size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-semibold">
                        Default External Class Link (Google Meet / Zoom)
                      </h3>
                      {state.externalMeeting?.configured && state.externalMeeting.provider && (
                        <span className="font-ui rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                          {state.externalMeeting.provider === 'zoom' ? 'Zoom' : 'Google Meet'}
                        </span>
                      )}
                    </div>
                    <p className="font-ui mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">
                      Students join your Zoom or Google Meet class from an Empirica launch page
                      (new tab/app) using this room link. You can also override it per scheduled
                      session on the Live Sessions page.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        type="url"
                        value={extUrlInput}
                        onChange={(e) => setExtUrlInput(e.target.value)}
                        placeholder="https://meet.google.com/abc-defg-hij or https://zoom.us/j/1234567890"
                        className="font-ui border-border bg-bg focus:border-accent min-w-[260px] flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none"
                      />
                      <button
                        type="button"
                        disabled={extSaving || !extUrlInput.trim()}
                        onClick={() => saveExternalLink(false)}
                        className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50 dark:text-bg"
                      >
                        {extSaving ? 'Saving…' : state.externalMeeting?.configured ? 'Update link' : 'Save link'}
                      </button>
                      {state.externalMeeting?.configured && (
                        <button
                          type="button"
                          disabled={extSaving}
                          onClick={() => saveExternalLink(true)}
                          className="font-ui border-border rounded-lg border px-3 py-2 text-[12px] font-semibold text-muted hover:text-red-500"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div
            data-tour="room-instapay"
            className="rounded-card border-border bg-surface/80 border p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="border-border bg-bg flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border">
                  <InstaPayLogo height={22} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-semibold">Your Student Payment Link (InstaPay)</h3>
                  <p className="font-ui mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted">
                    Students pay you directly through InstaPay. Your link is stored encrypted and never
                    shown to anyone — not even to you in full after saving.
                  </p>
                  {state.instapay.configured ? (
                    <div className="border-border bg-bg/60 mt-3 rounded-lg border px-3 py-2">
                      <p className="font-ui text-[10.5px] font-bold tracking-[0.1em] text-muted uppercase">
                        Saved payment link
                      </p>
                      <code className="font-mono mt-1 block truncate text-[13px] font-semibold">
                        {state.instapay.masked || '••••••'}
                      </code>
                      <p className="font-ui mt-1 text-[11px] text-muted">
                        {state.instapay.updatedAt
                          ? `Updated ${formatCairoDateTime(state.instapay.updatedAt)}`
                          : 'Saved'}{' '}
                        · masked for safety
                      </p>
                    </div>
                  ) : (
                    <p className="font-ui mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-300">
                      <ShieldCheck size={13} /> Paid courses are disabled until you add a link.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInstapayOpen(true)}
                className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold hover:border-accent hover:text-accent"
              >
                <Pencil size={13} /> {state.instapay.configured ? 'Replace link' : 'Add link'}
              </button>
            </div>
          </div>
        </>
      )}

      {instapayOpen && (
        <InstapaySetupModal
          onClose={() => setInstapayOpen(false)}
          onSaved={() => {
            setInstapayOpen(false)
            reload()
          }}
        />
      )}

      {welcomeOpen && active && state.plan.key && (
        <TeacherWelcomeCard
          teacherName={user?.firstName || user?.displayName || state.room.name}
          planKey={state.plan.key}
          planLabel={state.plan.label}
          conferenceMode={state.conferenceMode === 'external' ? 'external' : 'empirica'}
          studentTierLabel={state.plan.studentTierLabel}
          maxCourses={state.plan.maxCourses}
          maxLessons={state.plan.maxLessons}
          maxStorageGb={state.plan.maxStorageGb}
          maxOnlineSessions={state.plan.maxOnlineSessions}
          maxBoardSessions={state.plan.maxBoardSessions}
          maxVideoQuality={state.plan.maxVideoQuality === '1080p' ? '1080p' : '720p'}
          expiresText={state.plan.expiresAt ? formatCairoDate(state.plan.expiresAt) : null}
          onClose={() => {
            markWelcomeSeen()
            setWelcomeOpen(false)
          }}
          onExploreBenefits={() => {
            markWelcomeSeen()
            setWelcomeOpen(false)
            setTourOpen(true)
          }}
        />
      )}

      <OnboardingTour
        open={tourOpen}
        steps={teacherTourSteps}
        finalCtaLabel="Start teaching"
        onSkip={() => setTourOpen(false)}
        onComplete={() => setTourOpen(false)}
      />
    </div>
  )
}
