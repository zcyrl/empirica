import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import CourseCreateForm from '../../components/CourseCreateForm'
import InstaPayLogo from '../../components/InstaPayLogo'
import {
  InstapayBanner,
  InstapaySetupModal,
  type InstapayState,
} from '../../components/InstapaySetup'
import { formatCairoDateTime } from '../../lib/payments'
import { cn } from '../../lib/cn'
import {
  Check,
  Crown,
  Rocket,
  Sparkles,
  Plus,
  Infinity as InfinityIcon,
  ShieldCheck,
  Pencil,
} from 'lucide-react'

interface Plan {
  key: 'free' | 'monthly' | 'yearly'
  label: string
  priceEgp: number
  days: number
  maxCourses: number
  maxLessons: number
  maxOnlineSessions: number
  tagline: string
  perks: string[]
}
interface RoomState {
  room: { id: number; name: string; status: string }
  instapay: InstapayState
  authorized: boolean
  unlimited: boolean
  plan: Plan & {
    startedAt: number | null
    expiresAt: number | null
    active: boolean
    maxCourses: number | null
    maxLessons: number | null
    maxOnlineSessions: number | null
    usage: { courses: number; lessons: number; students: number; sessions: number }
  }
}

const ICONS = { free: Rocket, monthly: Sparkles, yearly: Crown } as const

export default function TeacherRoom() {
  const push = useToastStore((s) => s.push)
  const [state, setState] = useState<RoomState | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [showCourse, setShowCourse] = useState(false)
  const [instapayOpen, setInstapayOpen] = useState(false)

  const reload = () => {
    api<RoomState>('/api/teacher/room')
      .then(setState)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load room', 'err'))
  }
  useEffect(() => {
    reload()
    api<Plan[]>('/api/plans')
      .then(setPlans)
      .catch(() => setPlans([]))
  }, [push])

  const choose = async (plan: string) => {
    setBusy(plan)
    try {
      const res = await api<{ ok: boolean; plan: string; pending?: boolean }>(
        '/api/teacher/room/plan',
        { method: 'POST', body: JSON.stringify({ plan }) },
      )
      push(
        res.pending
          ? 'Plan requested — the admin will confirm payment and activate your room.'
          : 'Free trial started — your room is live.',
      )
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not select plan', 'err')
    } finally {
      setBusy(null)
    }
  }

  if (!state) return <Splash />

  const active = state.authorized

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Your Room</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          {state.room.name} · a private space only you and your students can see.
        </p>
      </header>

      {!state.instapay.configured && <InstapayBanner onSetup={() => setInstapayOpen(true)} />}

      {active && state.unlimited && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/5 px-4 py-2.5">
          <InfinityIcon size={15} className="text-accent" />
          <p className="font-ui text-[12.5px] font-medium text-accent">
            Unlimited plan — an administrator removed the limits on your room.
          </p>
        </div>
      )}

      {!active ? (
        <>
          <div className="rounded-card mb-5 border border-accent/40 bg-accent/5 p-5">
            <h2 className="text-[18px] font-semibold">Choose your room plan</h2>
            <p className="font-ui mt-1 text-[13px] text-muted">
              Your application was approved. Pick a plan to unlock course creation and lesson hosting.
              Paid plans are confirmed by the admin until card payments go live.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {plans.map((p) => {
              const Icon = ICONS[p.key]
              const highlight = p.key === 'monthly'
              return (
                <div
                  key={p.key}
                  className={cn(
                    'rounded-card relative flex flex-col border bg-surface/80 p-6',
                    highlight ? 'border-accent shadow-lg lg:-mt-2 lg:mb-2' : 'border-border',
                  )}
                >
                  {highlight && (
                    <span className="bg-accent absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-0.5 text-[10.5px] font-bold tracking-wide text-white uppercase dark:text-bg">
                      Most popular
                    </span>
                  )}
                  <div className="bg-accent/10 text-accent flex h-10 w-10 items-center justify-center rounded-xl">
                    <Icon size={19} />
                  </div>
                  <h3 className="mt-3 text-[20px] font-semibold">{p.label}</h3>
                  <p className="font-ui mt-0.5 text-[12.5px] text-muted">{p.tagline}</p>
                  <p className="mt-4 text-[30px] leading-none font-semibold">
                    {p.priceEgp === 0 ? 'Free' : `EGP ${p.priceEgp.toLocaleString('en-EG')}`}
                    {p.priceEgp > 0 && (
                      <span className="font-ui text-muted ml-1 text-[13px] font-normal">
                        /{p.key === 'monthly' ? 'month' : 'year'}
                      </span>
                    )}
                  </p>
                  <p className="font-ui text-muted mt-1 text-[12px]">
                    {p.days}-day access · {p.maxCourses} course{p.maxCourses > 1 ? 's' : ''} ·{' '}
                    {p.maxLessons} lessons · {p.maxOnlineSessions} live sessions
                  </p>
                  <ul className="font-ui mt-4 flex-1 space-y-2 text-[13px]">
                    {p.perks.map((perk) => (
                      <li key={perk} className="flex items-start gap-2">
                        <Check size={14} className="text-accent mt-0.5 shrink-0" />
                        <span>{perk}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => choose(p.key)}
                    className={cn(
                      'font-ui mt-5 w-full rounded-lg py-2.5 text-[13.5px] font-semibold transition-colors disabled:opacity-60',
                      highlight
                        ? 'bg-accent hover:bg-accent-hover text-white dark:text-bg'
                        : 'border border-border hover:border-accent hover:text-accent',
                    )}
                  >
                    {busy === p.key
                      ? 'Sending…'
                      : p.priceEgp === 0
                        ? 'Start free trial'
                        : `Request ${p.label}`}
                  </button>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-card border border-border bg-surface/80 p-6 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-ui text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">Current plan</p>
                <h2 className="mt-1 text-[24px] font-semibold">{state.plan!.label}</h2>
              </div>
              <span
                className={cn(
                  'font-ui rounded-full border px-3 py-1 text-[11.5px] font-bold',
                  state.plan!.active
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
                )}
              >
                {state.plan!.active ? 'Active' : 'Expired'}
              </span>
            </div>
            <p className="font-ui mt-2 text-[12.5px] text-muted">
              Started {state.plan!.startedAt ? new Date(state.plan!.startedAt).toLocaleDateString() : '—'} ·{' '}
              {state.plan!.expiresAt ? `renews/ends ${new Date(state.plan!.expiresAt).toLocaleDateString()}` : 'no expiry'}
            </p>

            <div className="mt-5 space-y-4">
              {(
                [
                  ['Courses', state.plan.usage.courses, state.plan.maxCourses],
                  ['Videos', state.plan.usage.lessons, state.plan.maxLessons],
                  ['Live sessions', state.plan.usage.sessions, state.plan.maxOnlineSessions],
                  ['Students', state.plan.usage.students, null],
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

          <div className="rounded-card border border-border bg-surface/80 p-6">
            <h3 className="text-[16px] font-semibold">Add a course</h3>
            <p className="font-ui mt-1 text-[12.5px] text-muted">
              Courses live inside your room — no other teacher can see or edit them.
            </p>
            <button
              type="button"
              onClick={() => setShowCourse((v) => !v)}
              className="bg-accent hover:bg-accent-hover font-ui mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white dark:text-bg"
            >
              <Plus size={15} /> {showCourse ? 'Close' : 'New course'}
            </button>
            {showCourse && (
              <CourseCreateForm
                onCreated={() => {
                  setShowCourse(false)
                  reload()
                }}
              />
            )}
          </div>
        </div>

        <div className="rounded-card border border-border bg-surface/80 mt-5 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-bg">
                <InstaPayLogo height={22} />
              </div>
              <div className="min-w-0">
                <h3 className="text-[16px] font-semibold">InstaPay</h3>
                <p className="font-ui mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted">
                  Students pay you directly through InstaPay. Your link is stored encrypted and never
                  shown to anyone — not even to you in full after saving.
                </p>
                {state.instapay.configured ? (
                  <div className="mt-3 rounded-lg border border-border bg-bg/60 px-3 py-2">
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
    </div>
  )
}

