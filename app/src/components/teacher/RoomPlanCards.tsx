import { ArrowRight, Check, Sparkles, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { formatCairoDate } from '../../lib/payments'
import PlanIcon, { type PlanTier } from '../PlanIcon'

export type StudentTierKey = 's15' | 's60' | 's200' | 's500'
export type ConferenceMode = 'empirica' | 'external'

export interface StudentTierOption {
  key: StudentTierKey
  label: string
  shortLabel: string
  minStudents: number
  maxStudents: number
  summary: string
}

export interface RoomPlanOption {
  key: PlanTier
  label: string
  badge: string | null
  priceEgp: number
  baseCostUsd: number
  baseCostEgp: number
  profitMarginPct: number
  days: number
  billingType: 'trial' | 'fixed' | 'igcse_session'
  conferenceMode?: ConferenceMode
  studentTier?: string
  studentTierLabel?: string
  maxStudents?: number
  maxCourses: number
  maxLessons: number
  maxStorageGb: number
  maxOnlineSessions: number | null
  maxBoardSessions: number
  maxVideoQuality: '720p' | '1080p'
  maxHeight?: number
  maxSessionMinutes?: number
  allowBoardCamera?: boolean
  tagline: string
  perksHeader: string
  perks: string[]
  igcseSessionLabel?: string
  igcseSessionEndsAt?: number
  equivalentMonths?: number
  monthlyEquivalentEgp?: number
  savedEgp?: number
  savingsPct?: number
  effectiveMonthlyEgp?: number
}

export interface RoomPaymentSummary {
  id: number
  planKey: string
  conferenceMode?: ConferenceMode
  studentTier?: string
  maxStudents?: number
  status: string
  amountLabel: string
  code: string
  bonusTrialDays: number
}

const DAY_MS = 86_400_000

export default function RoomPlanCards({
  plans,
  currentPlanKey,
  currentExpiresAt,
  currentActive,
  trialUsed,
  busyPlan,
  openPayments,
  onSelect,
  conferenceMode = 'empirica',
  studentTiers = [],
  selectedStudentTier = 's15',
  onChangeStudentTier,
  enrolledStudents = 0,
}: {
  plans: RoomPlanOption[]
  currentPlanKey: string | null
  currentExpiresAt: number | null
  currentActive: boolean
  trialUsed: boolean
  busyPlan: string | null
  openPayments: RoomPaymentSummary[]
  onSelect: (planKey: PlanTier) => void
  conferenceMode?: ConferenceMode
  studentTiers?: StudentTierOption[]
  selectedStudentTier?: StudentTierKey
  onChangeStudentTier?: (tier: StudentTierKey) => void
  enrolledStudents?: number
}) {
  const now = Date.now()
  const trialDaysLeft =
    currentActive && currentPlanKey === 'free' && currentExpiresAt && currentExpiresAt > now
      ? Math.max(0, Math.round((currentExpiresAt - now) / DAY_MS))
      : 0

  return (
    <div className="space-y-5">
      {studentTiers.length > 0 && onChangeStudentTier && (
        <div className="rounded-card border-border bg-surface/80 mx-auto max-w-3xl border px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-accent shrink-0" />
              <p className="font-ui text-[12.5px] font-semibold">
                Select your expected student capacity range
              </p>
            </div>
            <p className="font-ui text-[11px] text-muted">
              {conferenceMode === 'external'
                ? 'Meet/Zoom live classes are unlimited · Student range covers Board voice & R2 storage'
                : 'Free Trial covers 1–10 students · Paid plans scale to 500 students'}
            </p>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {studentTiers.map((tier) => {
              const selected = selectedStudentTier === tier.key
              const belowEnrolled = enrolledStudents > tier.maxStudents
              return (
                <button
                  key={tier.key}
                  type="button"
                  onClick={() => onChangeStudentTier(tier.key)}
                  title={tier.summary}
                  className={cn(
                    'font-ui rounded-xl border px-3 py-2 text-left transition-all',
                    selected
                      ? 'border-accent bg-accent text-white shadow-sm dark:text-bg'
                      : 'border-border bg-bg/70 hover:border-accent/50 text-text',
                    belowEnrolled && !selected && 'opacity-70',
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12.5px] font-bold whitespace-nowrap">
                      {tier.shortLabel} students
                    </span>
                  </div>
                  <p
                    className={cn(
                      'mt-0.5 truncate text-[10.5px]',
                      selected ? 'text-white/85 dark:text-bg/85' : 'text-muted',
                    )}
                  >
                    Up to {tier.maxStudents} est.
                  </p>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 sm:gap-y-0 sm:[grid-template-rows:auto_auto_auto_auto_auto_auto_auto_auto_auto_1fr_auto] lg:grid-cols-4">
      {plans.map((p) => {
        const isCurrent = currentActive && currentPlanKey === p.key
        const isFeatured = p.key === 'quarterly'
        const isAnnual = p.key === 'yearly'
        const openPayment = openPayments.find(
          (pay) =>
            pay.planKey === p.key &&
            (!pay.conferenceMode || pay.conferenceMode === conferenceMode) &&
            ['awaiting_payment', 'submitted', 'rejected'].includes(pay.status),
        )

        const disabled =
          busyPlan !== null || (p.key === 'free' && (trialUsed || isCurrent))

        let buttonLabel = `Choose ${p.label}`
        if (busyPlan === p.key) buttonLabel = 'Preparing…'
        else if (p.key === 'free') {
          buttonLabel = isCurrent
            ? 'Active Free Trial'
            : trialUsed
              ? 'Trial already used'
              : 'Start 7-day Free Trial'
        } else if (isCurrent) {
          buttonLabel = `Renew ${p.label}`
        } else if (currentActive && currentPlanKey !== 'free') {
          buttonLabel = `Switch to ${p.label}`
        } else {
          buttonLabel = `Subscribe to ${p.label}`
        }

        const savedEgp = p.savedEgp ?? 0
        const savingsPct = p.savingsPct ?? 0
        const monthlyEqEgp = p.monthlyEquivalentEgp ?? 0

        let billingCaption = ''
        if (p.key === 'free') {
          billingCaption = '7-day full access · one-time'
        } else if (p.billingType === 'igcse_session' && p.igcseSessionEndsAt) {
          billingCaption = `Until ${formatCairoDate(p.igcseSessionEndsAt)}${
            p.effectiveMonthlyEgp ? ` · ~EGP ${p.effectiveMonthlyEgp}/mo` : ''
          }${trialDaysLeft > 0 ? ` (+${trialDaysLeft}d)` : ''}`
        } else if (p.key === 'quarterly') {
          if (trialDaysLeft > 0) {
            billingCaption = `Covers Oct/Nov (Jul 1 – Oct 1) · ${p.days}d + ${trialDaysLeft}d trial`
          } else if (savedEgp > 0 && p.effectiveMonthlyEgp) {
            billingCaption = `Covers Oct/Nov (Jul 1 – Oct 1) · EGP ${p.effectiveMonthlyEgp}/mo`
          } else {
            billingCaption = 'Covers Oct/Nov (Jul 1 – Oct 1) · renewable anytime'
          }
        } else if (trialDaysLeft > 0) {
          billingCaption = `${p.days}d + ${trialDaysLeft}d trial = ${p.days + trialDaysLeft} days`
        } else if (savedEgp > 0 && p.effectiveMonthlyEgp) {
          billingCaption = `${p.days} days · EGP ${p.effectiveMonthlyEgp}/mo`
        } else {
          billingCaption = `For ${p.days} days · renewable anytime`
        }

        return (
          <article
            key={p.key}
            className={cn(
              'group rounded-card relative flex flex-col border bg-surface/95 p-4 xl:p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-xl sm:row-span-11 sm:mb-4 sm:grid sm:[grid-template-rows:subgrid] lg:mb-0',
              isFeatured
                ? 'border-accent ring-accent/20 shadow-md ring-1'
                : isAnnual
                  ? 'border-accent/55 shadow-sm'
                  : 'border-border',
            )}
          >
            {/* Fixed-height header icon + pill row so titles start identically across all 4 cards */}
            <div className="flex h-12 items-start justify-between gap-2">
              <PlanIcon tier={p.key} size={42} />
              {(isCurrent || p.badge) && (
                <span
                  className={cn(
                    'font-ui shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide',
                    isCurrent
                      ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : isFeatured
                        ? 'bg-accent text-white dark:text-bg'
                        : 'border-accent/35 bg-accent/10 text-accent border',
                  )}
                >
                  {isCurrent ? 'Current plan' : p.badge}
                </span>
              )}
            </div>

            {/* Aligned title + 2-line tagline block */}
            <div className="mt-2.5 lg:min-h-[70px]">
              <h3 className="font-serif text-[20px] xl:text-[21px] leading-tight font-semibold tracking-tight whitespace-nowrap">
                {p.label}
              </h3>
              <p className="font-ui mt-1.5 text-[12px] leading-[1.38] text-muted">
                {p.tagline}
              </p>
            </div>

            {/* Shared price rows: amount, billing, capacity and savings badge align across cards */}
            <div className="mt-4 flex flex-nowrap items-baseline gap-1.5 whitespace-nowrap">
              <span className="font-serif text-[21px] xl:text-[23px] leading-none font-semibold tracking-tight whitespace-nowrap">
                {p.priceEgp === 0 ? 'EGP 0' : `EGP ${p.priceEgp.toLocaleString('en-EG')}`}
              </span>
              {p.priceEgp > 0 && (
                <span className="font-ui shrink-0 text-[11px] font-medium whitespace-nowrap text-muted">
                  {p.key === 'monthly'
                    ? '/ mo'
                    : p.key === 'quarterly'
                      ? '/ 3 mos'
                      : '/ session'}
                </span>
              )}
            </div>

            <p className="font-ui mt-1.5 text-[11.5px] leading-snug text-muted">
              {billingCaption}
            </p>

            <p className="font-ui mt-1 text-[11px] font-semibold text-text/80">
              {p.maxStudents ? `Est. up to ${p.maxStudents} students` : 'Est. up to 15 students'}
              {p.studentTierLabel ? ` (${p.studentTierLabel.replace(' Students', '')})` : ''}
            </p>

            {/* Separate shared row so every card's badge starts at the same height */}
            <div className="mt-2 flex min-h-[36px] items-center">
              {savedEgp > 0 ? (
                <p
                  title={
                    monthlyEqEgp > 0
                      ? `Paying 1 Month plan repeatedly costs EGP ${monthlyEqEgp.toLocaleString('en-EG')}`
                      : undefined
                  }
                  className="font-ui w-full rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-1 text-[10.5px] leading-snug font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  Save EGP {savedEgp.toLocaleString('en-EG')} compared to 1 Month plan
                </p>
              ) : p.key !== 'free' && trialDaysLeft > 0 ? (
                <p className="border-accent/30 bg-accent-soft/60 text-accent font-ui inline-flex w-full items-center gap-1 rounded-lg border px-2.5 py-1 text-[10.5px] leading-snug font-semibold">
                  <Sparkles size={10} className="shrink-0" />
                  +{trialDaysLeft}d Free Trial added on top
                </p>
              ) : p.key === 'free' ? (
                <span className="font-ui text-[10.5px] font-medium text-muted/85">
                  No payment required · 1–10 students
                </span>
              ) : (
                <span className="font-ui text-[10.5px] font-medium text-muted/85">
                  Baseline 1 Month rate · {conferenceMode === 'external' ? '720p R2 cap' : '720p HD cap'}
                </span>
              )}
            </div>

            {/* CTA aligned horizontally across every card */}
            <div className="mt-3">
              {openPayment ? (
                <Link
                  to={`/teacher/room/pay/${openPayment.id}`}
                  className={cn(
                    'font-ui flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-colors',
                    openPayment.status === 'submitted'
                      ? 'border border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300'
                      : 'bg-accent hover:bg-accent-hover text-white dark:text-bg',
                  )}
                >
                  {openPayment.status === 'submitted'
                    ? 'Payment under review'
                    : 'Complete payment'}
                  <ArrowRight size={14} className="shrink-0" />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(p.key)}
                  className={cn(
                    'font-ui flex h-10 w-full items-center justify-center whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                    isFeatured || isAnnual
                      ? 'bg-accent hover:bg-accent-hover text-white shadow-sm dark:text-bg'
                      : 'bg-text hover:bg-text/90 text-bg',
                  )}
                >
                  {buttonLabel}
                </button>
              )}
            </div>

            <div className="border-border/70 my-4 border-t" />

            <p className="font-ui mb-2.5 text-[12px] font-semibold text-text/90">
              {p.perksHeader}
            </p>
            <ul className="font-ui flex-1 space-y-2 text-[12.5px] leading-snug text-text/90">
              {p.perks.map((perk) => (
                <li key={perk} className="flex items-start gap-2">
                  <Check size={14} className="text-accent mt-0.5 shrink-0" />
                  <span>{perk}</span>
                </li>
              ))}
            </ul>

            <div className="border-border/60 font-ui mt-4 flex items-center justify-between border-t pt-3 text-[11px] text-muted">
              <span className="font-semibold text-text">
                {p.maxVideoQuality === '1080p'
                  ? conferenceMode === 'external'
                    ? 'Up to 1080p R2'
                    : 'Up to 1080p HD'
                  : conferenceMode === 'external'
                    ? '720p R2 cap'
                    : '720p HD cap'}
              </span>
              <span>
                {p.maxOnlineSessions === null ? 'Unlimited (Meet/Zoom)' : `${p.maxOnlineSessions} live`} ·{' '}
                {p.maxBoardSessions} board
              </span>
            </div>
          </article>
        )
      })}
      </div>
    </div>
  )
}
