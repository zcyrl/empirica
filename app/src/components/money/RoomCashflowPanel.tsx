import { memo, useCallback, useEffect, useState } from 'react'
import {
  Activity,
  Cloud,
  Database,
  Eye,
  HardDrive,
  Mail,
  Radio,
  Receipt,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import { formatBytes } from '../../lib/homework'
import { useToastStore } from '../../store/toastStore'
import InstaPayScreenshotsModal from './InstaPayScreenshotsModal'
import { money, moneyApi } from './format'

interface TelemetryTeacher {
  id: number
  name: string
  email: string | null
  roomStatus: string
  unlimited: boolean
  planKey: string | null
  planLabel: string
  conferenceMode?: 'empirica' | 'external'
  studentTier: string
  studentTierLabel: string
  maxStudents: number | null
  maxOnlineSessions?: number | null
  maxVideoQuality: '720p' | '1080p'
  planPriceEgp: number
  worstCaseCostEgp: number
  enrolledStudents: number
  courses: number
  lessons: number
  storageGb: number
  liveSessions: number
  externalSessions?: number
  boardSessions: number
  liveMins: number
  liveGb: number
  /** Live classes on Cloudflare Realtime (`live_rt_ping`), when present. */
  liveRtMins?: number
  liveRtGb?: number
  boardMins: number
  boardGb: number
  downscaleEvents: number
  limitBlocks: number
  subRevenueMinor: number
  pendingSubMinor: number
  studentGmvMinor: number
  proofTotal?: number
  proofPending?: number
  proofDone?: number
  meteredCostUsd: number
  meteredCostEgp: number
  netCashflowEgp: number
  marginPct: number | null
  liveNow: boolean
  liveRooms: { name: string; numParticipants: number }[]
  planExpiresAt: number | null
}

interface TelemetryResponse {
  config: {
    livekitPlan: 'build' | 'ship'
    workersPaid: boolean
    usdToEgp: number
  }
  liveNow: {
    configured: boolean
    activeRooms: number
    activeParticipants: number
    activeTeachers: number
  }
  totals: {
    subRevenueMinor: number
    pendingSubMinor: number
    studentGmvMinor: number
    proofTotal?: number
    proofPending?: number
    proofDone?: number
    meteredCostUsd: number
    meteredCostEgp: number
    paidRateNetProfitEgp: number
    paidRateMarginPct: number | null
    actualOutOfPocketUsd: number
    actualOutOfPocketEgp: number
    actualNetProfitEgp: number
    actualMarginPct: number | null
    enrolledStudents: number
    storageGb: number
    liveMins: number
    liveRtMins?: number
    liveRtGb?: number
    boardMins: number
    downscaleEvents: number
    limitBlocks: number
  }
  freeVsPaid: {
    policyNote: string
    monthStart: number
    livekit: {
      plan: 'build' | 'ship'
      label: string
      note: string
      usedMins: number
      includedMins: number
      minsPct: number
      usedGb: number
      includedGb: number
      gbPct: number
      withinIncludedPool: boolean
      monthlyBaseUsd: number
      actualMonthlyBillUsd: number
      paidRateEquivalentUsd: number
      hardCapped: boolean
    }
    r2: {
      label: string
      usedGb: number
      freeGb: number
      pct: number
      withinFreeLimit: boolean
      actualBillUsd: number
      paidRateEquivalentUsd: number
    }
    fileStorage?: {
      label: string
      note: string
      boardBytes: number
      noteBytes: number
      homeworkBytes: number
      usedBytes: number
      freeBytes: number
    }
    database?: { label: string; note: string; usedBytes: number; freeBytes: number }
    /** Missing on servers deployed before board voice moved to Cloudflare. */
    cloudflareRealtime?: {
      label: string
      note: string
      usedGb: number
      freeGb: number
      pct: number
      withinFreeLimit: boolean
      actualBillUsd: number
      paidRateEquivalentUsd: number
    }
    cloudflareDo: {
      label: string
      estimatedRequests: number
      freeRequests: number
      pct: number
      workersPaid: boolean
      actualBillUsd: number
    }
    resend: {
      label: string
      usedEmails: number
      freeEmails: number
      pct: number
      withinFreeLimit: boolean
    }
  }
  teachers: TelemetryTeacher[]
}

const storagePct = (s: { usedBytes: number; freeBytes: number }) =>
  Math.min(100, Math.round((s.usedBytes / s.freeBytes) * 1000) / 10)

const egpFmt = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })
const fmtEgp = (val: number) => `EGP ${egpFmt.format(val)}`

function PoolMeter({
  icon,
  title,
  subtitle,
  pct,
  footerLeft,
  footerRight,
  tone = 'normal',
}: {
  icon: React.ReactNode
  title: string
  subtitle: string
  pct: number
  footerLeft: string
  footerRight: string
  tone?: 'normal' | 'warn' | 'good'
}) {
  const barColor =
    pct >= 90 || tone === 'warn'
      ? 'bg-amber-500'
      : tone === 'good'
        ? 'bg-emerald-500'
        : 'bg-accent'
  return (
    <div className="border-border bg-bg/70 rounded-xl border p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-ui inline-flex items-center gap-1.5 text-[12px] font-semibold">
          {icon} {title}
        </span>
        <span className="font-mono text-[11px] font-semibold text-muted">{pct}%</span>
      </div>
      <p className="font-ui text-muted mt-0.5 text-[11px]">{subtitle}</p>
      <div className="bg-surface-2 mt-2 h-1.5 w-full overflow-hidden rounded-full">
        <div
          className={cn('h-full rounded-full transition-all', barColor)}
          style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
        />
      </div>
      <div className="font-ui text-muted mt-2 flex items-center justify-between text-[11px]">
        <span>{footerLeft}</span>
        <span className="font-semibold text-text">{footerRight}</span>
      </div>
    </div>
  )
}

const RoomCashflowPanel = memo(function RoomCashflowPanel({
  reloadSignal,
  onError,
}: {
  reloadSignal: number
  onError: (e: unknown) => void
}) {
  const push = useToastStore((s) => s.push)
  const [data, setData] = useState<TelemetryResponse | null>(null)
  const [savingCfg, setSavingCfg] = useState(false)
  const [filter, setFilter] = useState('')
  const [proofModalOpen, setProofModalOpen] = useState(false)
  const [proofTeacher, setProofTeacher] = useState<{ id: number; name: string } | null>(null)
  const closeProofModal = useCallback(() => setProofModalOpen(false), [])

  const load = useCallback(() => {
    moneyApi<TelemetryResponse>('/telemetry')
      .then(setData)
      .catch(onError)
  }, [onError])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, 15_000)
    return () => window.clearInterval(timer)
  }, [load, reloadSignal])

  const updateBillingConfig = async (
    nextPlan: 'build' | 'ship',
    nextWorkersPaid: boolean,
  ) => {
    setSavingCfg(true)
    try {
      await moneyApi('/billing-config', {
        method: 'POST',
        body: JSON.stringify({
          livekitPlan: nextPlan,
          workersPaid: nextWorkersPaid,
          usdToEgp: data?.config.usdToEgp ?? 53.45,
        }),
      })
      push(
        `Cloud billing model updated: LiveKit ${nextPlan.toUpperCase()}, Workers ${nextWorkersPaid ? 'Paid ($5/mo)' : 'Free tier'}.`,
      )
      load()
    } catch (e) {
      onError(e)
    } finally {
      setSavingCfg(false)
    }
  }

  if (!data) {
    return (
      <section className="rounded-card border-border bg-surface/80 border p-5">
        <div className="bg-surface-2 h-28 animate-pulse rounded-xl" />
      </section>
    )
  }

  const { totals, freeVsPaid, liveNow, config } = data
  const q = filter.trim().toLowerCase()
  const filteredTeachers = data.teachers.filter(
    (t) =>
      !q ||
      t.name.toLowerCase().includes(q) ||
      (t.email || '').toLowerCase().includes(q) ||
      t.planLabel.toLowerCase().includes(q) ||
      t.studentTierLabel.toLowerCase().includes(q),
  )

  return (
    <section className="rounded-card border-border bg-surface/80 space-y-5 border p-5">
      {/* Header & Live Active Rooms Status */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[20px] font-semibold">
              Live Teacher Cashflow &amp; Cloud Usage Audit
            </h2>
            <span
              className={cn(
                'font-ui inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
                liveNow.activeRooms > 0
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-border bg-bg text-muted',
              )}
            >
              <Radio
                size={12}
                className={liveNow.activeRooms > 0 ? 'animate-pulse text-emerald-500' : ''}
              />
              {liveNow.activeRooms > 0
                ? `${liveNow.activeRooms} Live Room${liveNow.activeRooms === 1 ? '' : 's'} · ${liveNow.activeParticipants} Participant${liveNow.activeParticipants === 1 ? '' : 's'}`
                : liveNow.configured
                  ? '0 Live Rooms Active (Polled every 15s)'
                  : 'LiveKit keys not configured locally'}
            </span>
          </div>
          <p className="font-ui text-muted mt-1 max-w-4xl text-[12.5px]">
            {freeVsPaid.policyNote}
          </p>
        </div>

        {/* Billing Tier Switches */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="border-border bg-bg flex items-center rounded-lg border p-0.5 text-[11.5px] font-semibold">
            <button
              type="button"
              disabled={savingCfg}
              onClick={() => void updateBillingConfig('build', config.workersPaid)}
              className={cn(
                'font-ui rounded-md px-2.5 py-1 transition-colors',
                config.livekitPlan === 'build'
                  ? 'bg-accent text-white dark:text-bg'
                  : 'text-muted hover:text-text',
              )}
            >
              LiveKit Build (Free)
            </button>
            <button
              type="button"
              disabled={savingCfg}
              onClick={() => void updateBillingConfig('ship', config.workersPaid)}
              className={cn(
                'font-ui rounded-md px-2.5 py-1 transition-colors',
                config.livekitPlan === 'ship'
                  ? 'bg-accent text-white dark:text-bg'
                  : 'text-muted hover:text-text',
              )}
            >
              LiveKit Ship ($50/mo)
            </button>
          </div>
          <button
            type="button"
            disabled={savingCfg}
            onClick={() => void updateBillingConfig(config.livekitPlan, !config.workersPaid)}
            className={cn(
              'font-ui rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors',
              config.workersPaid
                ? 'border-accent/50 bg-accent/10 text-accent'
                : 'border-border bg-bg text-muted hover:text-text',
            )}
          >
            Workers/DO: {config.workersPaid ? 'Paid ($5/mo)' : 'Free Tier'}
          </button>
          <button
            type="button"
            onClick={() => {
              setProofTeacher(null)
              setProofModalOpen(true)
            }}
            className="border-accent/40 bg-accent-soft text-accent hover:bg-accent/15 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>InstaPay Screenshots</span>
            {(totals.proofPending ?? 0) > 0 ? (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                {totals.proofPending} pending
              </span>
            ) : (totals.proofTotal ?? 0) > 0 ? (
              <span className="bg-surface/80 text-muted rounded-full px-1.5 py-0.2 text-[10px] font-semibold">
                {totals.proofTotal}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* 4 Cashflow Verification KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border-border bg-bg/70 rounded-xl border p-3.5">
          <p className="font-ui text-muted text-[11px] font-semibold uppercase tracking-wider">
            Room Subscription Rev
          </p>
          <p className="mt-1 text-[21px] font-semibold tabular-nums">
            {money(totals.subRevenueMinor)}
          </p>
          <p className="font-ui text-muted mt-1 text-[11px]">
            Pending: {money(totals.pendingSubMinor)} · Student GMV: {money(totals.studentGmvMinor)}
          </p>
        </div>

        <div className="border-border bg-bg/70 rounded-xl border p-3.5">
          <p className="font-ui text-muted text-[11px] font-semibold uppercase tracking-wider">
            Paid-Rate Cost &amp; Net
          </p>
          <p
            className={cn(
              'mt-1 text-[21px] font-semibold tabular-nums',
              totals.paidRateNetProfitEgp >= 0
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-red-600 dark:text-red-400',
            )}
          >
            {fmtEgp(totals.paidRateNetProfitEgp)}
          </p>
          <p className="font-ui text-muted mt-1 text-[11px]">
            Cost: {fmtEgp(totals.meteredCostEgp)} (${totals.meteredCostUsd.toFixed(2)}){' '}
            {totals.paidRateMarginPct !== null ? `· ${totals.paidRateMarginPct}% margin` : ''}
          </p>
        </div>

        <div className="border-border bg-bg/70 rounded-xl border p-3.5">
          <p className="font-ui text-muted text-[11px] font-semibold uppercase tracking-wider">
            Actual Cloud Bill (Mo)
          </p>
          <p className="mt-1 text-[21px] font-semibold tabular-nums">
            {fmtEgp(totals.actualOutOfPocketEgp)}
          </p>
          <p className="font-ui text-muted mt-1 text-[11px]">
            ${totals.actualOutOfPocketUsd.toFixed(2)} out-of-pocket · Actual net{' '}
            {fmtEgp(totals.actualNetProfitEgp)}
            {totals.actualMarginPct !== null ? ` (${totals.actualMarginPct}%)` : ''}
          </p>
        </div>

        <div className="border-border bg-bg/70 rounded-xl border p-3.5">
          <p className="font-ui text-muted text-[11px] font-semibold uppercase tracking-wider">
            Quota &amp; 720p Validation
          </p>
          <p className="mt-1 text-[21px] font-semibold tabular-nums">
            {totals.enrolledStudents} students
          </p>
          <p className="font-ui text-muted mt-1 text-[11px]">
            {totals.liveMins}m live · {(totals.liveRtMins ?? 0) > 0 ? `${totals.liveRtMins}m RT live · ` : ''}
            {totals.boardMins}m board · {totals.downscaleEvents} downscales ·{' '}
            {totals.limitBlocks} cap blocks
          </p>
        </div>
      </div>

      {/* Free Limits vs Paid Limits Quota Breakdown */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-ui text-muted text-[11.5px] font-bold tracking-wider uppercase">
            Monthly Free Limits vs Paid Cloud Pools (Rate: {config.usdToEgp} EGP / USD)
          </h3>
          <span className="font-ui text-muted text-[11px]">
            Paid-rate pricing keeps margin ≥15% even after free limits are exhausted
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <PoolMeter
            icon={<Activity size={13} className="text-accent" />}
            title={freeVsPaid.livekit.label}
            subtitle={freeVsPaid.livekit.note}
            pct={Math.max(freeVsPaid.livekit.minsPct, freeVsPaid.livekit.gbPct)}
            footerLeft={`${freeVsPaid.livekit.usedMins}/${freeVsPaid.livekit.includedMins.toLocaleString()}m · ${freeVsPaid.livekit.usedGb}/${freeVsPaid.livekit.includedGb}GB`}
            footerRight={
              freeVsPaid.livekit.withinIncludedPool
                ? `$${freeVsPaid.livekit.actualMonthlyBillUsd} bill ($${freeVsPaid.livekit.paidRateEquivalentUsd} val)`
                : `$${freeVsPaid.livekit.actualMonthlyBillUsd} (over pool)`
            }
            tone={freeVsPaid.livekit.withinIncludedPool ? 'good' : 'warn'}
          />
          <PoolMeter
            icon={<Cloud size={13} className="text-sky-500" />}
            title={freeVsPaid.r2.label}
            subtitle="10 GB/mo free R2 storage; $0.015/GB thereafter, zero egress"
            pct={freeVsPaid.r2.pct}
            footerLeft={`${freeVsPaid.r2.usedGb} / ${freeVsPaid.r2.freeGb} GB used`}
            footerRight={
              freeVsPaid.r2.withinFreeLimit
                ? `$0 bill ($${freeVsPaid.r2.paidRateEquivalentUsd} paid eq.)`
                : `$${freeVsPaid.r2.actualBillUsd} bill`
            }
            tone={freeVsPaid.r2.withinFreeLimit ? 'good' : 'warn'}
          />
          {freeVsPaid.fileStorage && (
            <PoolMeter
              icon={<HardDrive size={13} className="text-emerald-500" />}
              title={freeVsPaid.fileStorage.label}
              subtitle={freeVsPaid.fileStorage.note}
              pct={storagePct(freeVsPaid.fileStorage)}
              footerLeft={`${formatBytes(freeVsPaid.fileStorage.usedBytes)} / ${formatBytes(freeVsPaid.fileStorage.freeBytes)}`}
              footerRight={`Homework ${formatBytes(freeVsPaid.fileStorage.homeworkBytes)}`}
              tone={storagePct(freeVsPaid.fileStorage) < 80 ? 'good' : 'warn'}
            />
          )}
          {freeVsPaid.database && (
            <PoolMeter
              icon={<HardDrive size={13} className="text-emerald-500" />}
              title={freeVsPaid.database.label}
              subtitle={freeVsPaid.database.note}
              pct={storagePct(freeVsPaid.database)}
              footerLeft={`${formatBytes(freeVsPaid.database.usedBytes)} / ${formatBytes(freeVsPaid.database.freeBytes)}`}
              footerRight={storagePct(freeVsPaid.database) < 80 ? 'Plenty of room' : 'Nearly full'}
              tone={storagePct(freeVsPaid.database) < 80 ? 'good' : 'warn'}
            />
          )}
          {freeVsPaid.cloudflareRealtime && (
            <PoolMeter
              icon={<Database size={13} className="text-sky-500" />}
              title={freeVsPaid.cloudflareRealtime.label}
              subtitle={freeVsPaid.cloudflareRealtime.note}
              pct={freeVsPaid.cloudflareRealtime.pct}
              footerLeft={`${freeVsPaid.cloudflareRealtime.usedGb} / ${freeVsPaid.cloudflareRealtime.freeGb.toLocaleString()} GB egress`}
              footerRight={
                freeVsPaid.cloudflareRealtime.withinFreeLimit
                  ? `$0 bill ($${freeVsPaid.cloudflareRealtime.paidRateEquivalentUsd} paid eq.)`
                  : `$${freeVsPaid.cloudflareRealtime.actualBillUsd} bill`
              }
              tone={freeVsPaid.cloudflareRealtime.withinFreeLimit ? 'good' : 'warn'}
            />
          )}
          <PoolMeter
            icon={<Database size={13} className="text-violet-500" />}
            title={freeVsPaid.cloudflareDo.label}
            subtitle="Board DO requests + 400k GB-s free monthly allowance"
            pct={freeVsPaid.cloudflareDo.pct}
            footerLeft={`${freeVsPaid.cloudflareDo.estimatedRequests.toLocaleString()} / ${freeVsPaid.cloudflareDo.freeRequests.toLocaleString()} reqs`}
            footerRight={`$${freeVsPaid.cloudflareDo.actualBillUsd}/mo`}
            tone={freeVsPaid.cloudflareDo.pct < 80 ? 'good' : 'warn'}
          />
          <PoolMeter
            icon={<Mail size={13} className="text-amber-500" />}
            title={freeVsPaid.resend.label}
            subtitle="Subscription confirmation emails (3,000/mo free tier)"
            pct={freeVsPaid.resend.pct}
            footerLeft={`${freeVsPaid.resend.usedEmails} / ${freeVsPaid.resend.freeEmails.toLocaleString()} emails`}
            footerRight={freeVsPaid.resend.withinFreeLimit ? 'Inside free tier' : 'Overage'}
            tone={freeVsPaid.resend.withinFreeLimit ? 'good' : 'warn'}
          />
        </div>
      </div>

      {/* Per-Teacher Live Cashflow Breakdown */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-ui text-muted text-[11.5px] font-bold tracking-wider uppercase">
            Per-Teacher Live Cashflow ({filteredTeachers.length})
          </h3>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter teacher, plan, or student tier…"
            className="border-border bg-bg font-ui w-64 rounded-lg border px-2.5 py-1.5 text-[12px] outline-none focus:border-accent"
          />
        </div>
        <div className="border-border overflow-x-auto rounded-xl border">
          <table className="font-ui w-full border-collapse text-left text-[12px]">
            <thead className="bg-surface-2/60 text-muted border-border border-b text-[11px] uppercase">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Teacher</th>
                <th className="px-3 py-2.5 font-semibold">Plan · Student Gap</th>
                <th className="px-3 py-2.5 font-semibold">Students</th>
                <th className="px-3 py-2.5 font-semibold">Live · Board · R2</th>
                <th className="px-3 py-2.5 font-semibold">Quality / Cap</th>
                <th className="px-3 py-2.5 text-right font-semibold">Sub Rev</th>
                <th className="px-3 py-2.5 text-right font-semibold">Paid-Rate Cost</th>
                <th className="px-3 py-2.5 text-right font-semibold">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-border/60 divide-y">
              {filteredTeachers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-muted px-3 py-6 text-center">
                    No teachers match that filter.
                  </td>
                </tr>
              ) : (
                filteredTeachers.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-2/40 transition-colors">
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <span
                          className={cn(
                            'h-2 w-2 rounded-full',
                            row.liveNow ? 'animate-pulse bg-emerald-500' : 'bg-muted/30',
                          )}
                          title={row.liveNow ? 'LiveKit classroom active now' : 'Offline'}
                        />
                        <span>{row.name}</span>
                      </div>
                      <p className="text-muted text-[11px]">{row.email || '—'}</p>
                      {row.liveRooms.length > 0 && (
                        <p className="mt-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Live: {row.liveRooms.map((r) => `${r.numParticipants} online`).join(', ')}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span className="font-semibold">{row.planLabel}</span>
                      <p className="text-muted text-[11px]">
                        {row.conferenceMode === 'external' ? 'External (Meet/Zoom)' : 'Empirica Live'} ·{' '}
                        {row.studentTierLabel}
                        {row.unlimited ? ' · Unlimited' : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums">
                      <span className="font-semibold">{row.enrolledStudents}</span>
                      <span className="text-muted">
                        {' / '}
                        {row.maxStudents === null ? '∞' : row.maxStudents}
                      </span>
                      <p className="text-muted text-[11px]">
                        {row.courses} courses · {row.lessons} lessons
                      </p>
                    </td>
                    <td className="px-3 py-2.5 align-top tabular-nums">
                      {row.conferenceMode === 'external' ? (
                        <div>
                          External video{' '}
                          <span className="text-muted">
                            ({row.externalSessions ?? row.liveSessions} Meet/Zoom · ∞)
                          </span>
                        </div>
                      ) : (
                        <div>
                          {row.liveMins}m · {row.liveGb} GB{' '}
                          <span className="text-muted">({row.liveSessions} live)</span>
                          {(row.liveRtMins ?? 0) > 0 && (
                            <span className="text-muted"> · {row.liveRtMins}m RT · {row.liveRtGb} GB</span>
                          )}
                        </div>
                      )}
                      <div className="text-muted text-[11px]">
                        {row.boardMins}m board ({row.boardSessions}) · {row.storageGb} GB R2
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span className="border-border bg-bg rounded-full border px-2 py-0.5 text-[10.5px] font-semibold">
                        {row.conferenceMode === 'external' ? `${row.maxVideoQuality} R2` : row.maxVideoQuality}
                      </span>
                      {(row.downscaleEvents > 0 || row.limitBlocks > 0) && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-amber-700 dark:text-amber-300">
                          <ShieldAlert size={11} /> {row.downscaleEvents} scaled · {row.limitBlocks}{' '}
                          blocked
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">
                      <div className="inline-flex items-center justify-end gap-1.5 font-semibold whitespace-nowrap">
                        {((row.proofTotal ?? 0) > 0 ||
                          row.subRevenueMinor > 0 ||
                          row.pendingSubMinor > 0 ||
                          row.studentGmvMinor > 0) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setProofTeacher({ id: row.id, name: row.name })
                              setProofModalOpen(true)
                            }}
                            title={
                              (row.proofPending ?? 0) > 0
                                ? `View InstaPay screenshots (${row.proofPending} pending)`
                                : `View InstaPay screenshots${(row.proofTotal ?? 0) > 0 ? ` (${row.proofTotal})` : ''}`
                            }
                            aria-label={`View InstaPay screenshots for ${row.name}`}
                            className={cn(
                              'inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors',
                              (row.proofPending ?? 0) > 0
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300'
                                : 'border-border bg-surface text-muted hover:border-accent/50 hover:text-accent',
                            )}
                          >
                            <Eye className="h-3 w-3" />
                          </button>
                        )}
                        <span>{money(row.subRevenueMinor)}</span>
                      </div>
                      {row.pendingSubMinor > 0 && (
                        <div className="text-[10.5px] text-amber-600 dark:text-amber-300">
                          +{money(row.pendingSubMinor)} pending
                        </div>
                      )}
                      {row.studentGmvMinor > 0 && (
                        <div className="text-muted text-[10.5px]">
                          GMV {money(row.studentGmvMinor)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">
                      <div>{fmtEgp(row.meteredCostEgp)}</div>
                      <div className="text-muted text-[10.5px]">
                        ${row.meteredCostUsd.toFixed(3)} · worst {fmtEgp(row.worstCaseCostEgp)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right align-top tabular-nums">
                      <div
                        className={cn(
                          'inline-flex items-center gap-1 font-semibold',
                          row.netCashflowEgp >= 0
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-red-600 dark:text-red-400',
                        )}
                      >
                        <TrendingUp size={12} />
                        {fmtEgp(row.netCashflowEgp)}
                      </div>
                      <div className="text-muted text-[10.5px]">
                        {row.marginPct !== null ? `${row.marginPct}% margin` : 'Free / Trial'}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <InstaPayScreenshotsModal
        open={proofModalOpen}
        onClose={closeProofModal}
        onLocked={onError}
        onMutated={load}
        initialTeacher={proofTeacher}
      />
    </section>
  )
})

export default RoomCashflowPanel
