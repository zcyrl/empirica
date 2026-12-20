import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useTabRefresh } from '../../lib/useNow'
import { useToastStore } from '../../store/toastStore'
import {
  formatCairoDate,
  formatCairoDateTime,
  formatEgpMinor,
  statusLabel,
  statusTone,
} from '../../lib/payments'
import type { CoursePaymentAccess } from '../../lib/types'
import Splash from '../../components/Splash'

interface TeacherPaymentItem {
  id: number
  planId: number
  studentId: string
  studentName: string
  studentCode: string | null
  studentEmail: string
  courseId: number
  courseName: string
  installmentNo: number
  installments: number
  amountMinor: number
  amountEgp: string
  dueAt: number
  code: string
  status: string
  submittedAt: number | null
  confirmedAt: number | null
  rejectedAt: number | null
  rejectReason: string | null
  waivedAt: number | null
  waiveReason: string | null
  createdAt: number
  hasProof: boolean
  /** Version of the screenshot this view loaded; a confirm applies to it only. */
  proofAt: number | null
  senderNumber: string | null
}

interface TeacherPaymentList {
  items: TeacherPaymentItem[]
  totals: {
    count: number
    confirmedMinor: number
    submittedMinor: number
    totalMinor: number
    confirmedEgp: string
    submittedEgp: string
    totalEgp: string
  }
  courses: { id: number; name: string }[]
}

interface PlanPayment {
  id: number
  installmentNo: number
  amountMinor: number
  amountEgp: string
  dueAt: number
  code: string
  status: string
  submittedAt: number | null
  confirmedAt: number | null
  rejectedAt: number | null
  rejectReason: string | null
  waivedAt: number | null
  waiveReason: string | null
}

interface TeacherPaymentDetail extends TeacherPaymentItem {
  studentEmail: string
  hasProof: boolean
  access: CoursePaymentAccess & { installmentNo?: number; overdueDays?: number }
  planPayments: PlanPayment[]
  plan: {
    id: number
    totalMinor: number
    totalEgp: string
    installments: number
    intervalDays: number
    enrollmentId: number
  }
}

const STATUS_FILTERS = [
  { value: 'all', label: 'All statuses' },
  { value: 'submitted', label: 'To confirm' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'waived', label: 'Waived' },
  { value: 'awaiting_payment', label: 'Awaiting payment' },
]

export default function TeacherPayments() {
  const push = useToastStore((s) => s.push)
  const [tab, setTab] = useState<'confirm' | 'history'>('confirm')
  const [data, setData] = useState<TeacherPaymentList | null>(null)
  const [courseId, setCourseId] = useState('')
  const [status, setStatus] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [detail, setDetail] = useState<TeacherPaymentDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [proof, setProof] = useState<TeacherPaymentItem | null>(null)
  const [action, setAction] = useState<{ kind: 'reject' | 'waive'; payment: TeacherPaymentItem } | null>(null)
  const [reason, setReason] = useState('')

  const queryString = useMemo(() => {
    const params = new URLSearchParams()
    if (tab === 'confirm') {
      params.set('status', 'submitted')
      params.set('sort', 'oldest')
    } else {
      if (status !== 'all') params.set('status', status)
      if (courseId) params.set('courseId', courseId)
      if (query.trim()) params.set('q', query.trim())
      if (from) params.set('from', String(new Date(`${from}T00:00:00`).getTime()))
      if (to) params.set('to', String(new Date(`${to}T23:59:59`).getTime()))
      params.set('sort', 'newest')
    }
    return params.toString()
  }, [tab, status, courseId, query, from, to])

  const reload = useCallback(() => {
    api<TeacherPaymentList>(`/api/teacher/payments?${queryString}`)
      .then(setData)
      .catch((err) => push(err instanceof Error ? err.message : 'Failed to load payments', 'err'))
  }, [queryString, push])

  useEffect(reload, [reload])
  useTabRefresh(reload)

  const loadDetail = async (id: number) => {
    setDetailLoading(true)
    try {
      setDetail(await api<TeacherPaymentDetail>(`/api/teacher/payments/${id}`))
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to load the payment', 'err')
    } finally {
      setDetailLoading(false)
    }
  }

  const confirmPayment = async (payment: TeacherPaymentItem) => {
    setBusyId(payment.id)
    try {
      await api(`/api/teacher/payments/${payment.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ proofAt: payment.proofAt }),
      })
      push(`Payment confirmed · ${payment.studentName} · ${payment.amountEgp}`)
      reload()
      if (detail?.id === payment.id) void loadDetail(payment.id)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not confirm the payment', 'err')
      // The screenshot may have been replaced: show the current one.
      setProof(null)
      reload()
      if (detail?.id === payment.id) void loadDetail(payment.id)
    } finally {
      setBusyId(null)
    }
  }

  const submitReasonAction = async () => {
    if (!action || !reason.trim()) return
    setBusyId(action.payment.id)
    try {
      await api(`/api/teacher/payments/${action.payment.id}/${action.kind}`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      })
      push(action.kind === 'reject' ? 'Payment rejected and the student was notified.' : 'Installment waived.')
      const id = action.payment.id
      setAction(null)
      setReason('')
      reload()
      if (detail?.id === id) void loadDetail(id)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not update the payment', 'err')
    } finally {
      setBusyId(null)
    }
  }

  if (!data) return <Splash />
  const items = data.items

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Payments</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          InstaPay payments for your own courses. Confirm genuine transfers promptly and keep the
          installment schedule honest.
        </p>
      </header>

      <div className="mb-4 inline-flex rounded-xl border border-border bg-surface p-1">
        {(
          [
            ['confirm', 'To confirm'],
            ['history', 'History'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`font-ui rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
              tab === key ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text'
            }`}
          >
            {label}
            {key === 'confirm' && data.totals.submittedMinor > 0 && (
              <span className="ml-1.5 rounded-full bg-black/15 px-1.5 py-0.5 text-[10px]">
                {items.filter((i) => i.status === 'submitted').length}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'history' && (
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
          <div className="border-border bg-surface flex items-center gap-2 rounded-lg border px-3 py-2 xl:col-span-2">
            <Search size={15} className="text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Student name, user ID or EMP- code…"
              className="font-ui w-full bg-transparent text-[12.5px] outline-none placeholder:text-muted/60"
            />
          </div>
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="border-border bg-surface font-ui rounded-lg border px-3 py-2 text-[12.5px]"
          >
            <option value="">All courses</option>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="border-border bg-surface font-ui rounded-lg border px-3 py-2 text-[12.5px]"
          >
            {STATUS_FILTERS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              aria-label="From date"
              className="border-border bg-surface font-ui w-full rounded-lg border px-2 py-2 text-[12px]"
            />
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              aria-label="To date"
              className="border-border bg-surface font-ui w-full rounded-lg border px-2 py-2 text-[12px]"
            />
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="border-border bg-surface/70 font-ui flex flex-wrap gap-4 rounded-xl border px-4 py-2.5 text-[12px]">
            <span>
              Confirmed <strong className="text-emerald-600 dark:text-emerald-400">{data.totals.confirmedEgp}</strong>
            </span>
            <span>
              Awaiting confirmation{' '}
              <strong className="text-sky-600 dark:text-sky-400">{data.totals.submittedEgp}</strong>
            </span>
            <span>
              Total <strong>{data.totals.totalEgp}</strong> · {data.totals.count} payment(s)
            </span>
          </div>
          <a
            href={`/api/teacher/payments/export?${queryString}`}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[12px] font-semibold hover:border-accent hover:text-accent"
          >
            <Download size={14} /> Export CSV
          </a>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <Wallet size={30} className="text-muted/60 mx-auto mb-3" />
          <p className="text-[16px] font-semibold text-foreground">
            {tab === 'confirm' ? 'Nothing waiting for confirmation' : 'No payments found'}
          </p>
          <p className="font-ui mt-1 text-[13px] text-muted">
            {tab === 'confirm'
              ? 'Student screenshots will appear here, oldest first.'
              : 'Try clearing the filters or searching another student.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="rounded-card border-border bg-surface/80 border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[16px] font-semibold">{item.studentName}</h3>
                    {item.studentCode && (
                      <span className="font-mono text-[10.5px] tracking-wide text-muted">
                        {item.studentCode}
                      </span>
                    )}
                    <span className={`font-ui rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${statusTone(item.status)}`}>
                      {statusLabel(item.status)}
                    </span>
                  </div>
                  <p className="font-ui mt-1 text-[12.5px] text-muted">
                    {item.courseName} · installment {item.installmentNo}/{item.installments} ·{' '}
                    <strong className="text-text">{item.amountEgp}</strong> · code{' '}
                    <span className="font-mono">{item.code}</span>
                  </p>
                  <p className="font-ui mt-1 text-[11.5px] text-muted">
                    Due {formatCairoDate(item.dueAt)}
                    {item.submittedAt ? ` · submitted ${formatCairoDateTime(item.submittedAt)}` : ''}
                    {item.confirmedAt ? ` · confirmed ${formatCairoDateTime(item.confirmedAt)}` : ''}
                    {item.status === 'rejected' && item.rejectReason
                      ? ` · reason: ${item.rejectReason}`
                      : ''}
                    {item.hasProof && item.senderNumber ? ` · sent from ${item.senderNumber}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadDetail(item.id)}
                    className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold hover:border-accent hover:text-accent"
                  >
                    <Eye size={13} /> Plan
                  </button>
                  {item.hasProof && (
                    <button
                      type="button"
                      onClick={() => setProof(item)}
                      className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold hover:border-accent hover:text-accent"
                    >
                      <FileText size={13} /> Screenshot
                    </button>
                  )}
                  {item.status === 'submitted' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void confirmPayment(item)}
                        className="font-ui inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {busyId === item.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReason('')
                          setAction({ kind: 'reject', payment: item })
                        }}
                        className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[12px] font-semibold text-red-700 hover:bg-red-500/15 dark:text-red-300"
                      >
                        <X size={13} /> Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Screenshot modal */}
      {proof && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={() => setProof(null)}>
          <div
            className="bg-surface relative max-h-[92vh] w-full max-w-3xl overflow-auto rounded-2xl border border-border p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold">
                  {proof.studentName} · {proof.courseName}
                </h2>
                <p className="font-ui text-[11.5px] text-muted">
                  Installment {proof.installmentNo}/{proof.installments} · {proof.amountEgp} · code{' '}
                  {proof.code}
                </p>
                <p className="font-ui mt-0.5 text-[11.5px] text-muted">
                  Sent from{' '}
                  <strong className="font-mono text-text">
                    {proof.senderNumber || 'number not provided'}
                  </strong>
                </p>
              </div>
              <button type="button" onClick={() => setProof(null)} aria-label="Close" className="rounded-lg p-1.5 hover:bg-accent-soft">
                <X size={17} />
              </button>
            </div>
            <img
              src={`/api/payments/${proof.id}/proof?v=${proof.proofAt || proof.submittedAt || proof.createdAt}`}
              alt={`InstaPay screenshot from ${proof.studentName}`}
              className="max-h-[75vh] w-full rounded-lg border border-border bg-bg object-contain"
            />
            <p className="font-ui mt-2 flex items-center gap-1.5 text-[11px] text-muted">
              <ShieldCheck size={12} /> Private — only you, the student and Empirica admins can see this.
            </p>
          </div>
        </div>
      )}

      {/* Reason modal (reject / waive) */}
      {action && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div className="rounded-card border-border bg-surface w-full max-w-md border p-6 shadow-2xl">
            <h2 className="text-[19px] font-semibold">
              {action.kind === 'reject' ? 'Reject payment' : 'Waive installment'}
            </h2>
            <p className="font-ui mt-1 text-[12.5px] text-muted">
              {action.kind === 'reject'
                ? `${action.payment.studentName} will be notified with this reason and can upload a new screenshot.`
                : `This marks installment ${action.payment.installmentNo}/${action.payment.installments} as waived for ${action.payment.studentName}.`}
            </p>
            <label className="font-ui mt-4 block text-[11.5px] font-semibold text-muted">
              Reason
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                autoFocus
                placeholder={
                  action.kind === 'reject'
                    ? 'e.g. The transfer amount does not match the installment.'
                    : 'e.g. Scholarship / agreed with the family.'
                }
                className="border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={busyId === action.payment.id || !reason.trim()}
                onClick={() => void submitReasonAction()}
                className={`font-ui flex-1 rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-50 ${
                  action.kind === 'reject' ? 'bg-red-600 hover:bg-red-700' : 'bg-accent hover:bg-accent-hover dark:text-bg'
                }`}
              >
                {busyId === action.payment.id
                  ? 'Saving…'
                  : action.kind === 'reject'
                    ? 'Reject payment'
                    : 'Waive installment'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAction(null)
                  setReason('')
                }}
                className="font-ui rounded-lg border border-border px-4 py-2.5 text-[13px] font-semibold text-muted hover:text-text"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Plan / student modal */}
      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div className="rounded-card border-border bg-surface max-h-[90vh] w-full max-w-2xl overflow-y-auto border p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[19px] font-semibold">{detail?.studentName || 'Loading…'}</h2>
                {detail && (
                  <p className="font-ui mt-1 text-[12.5px] text-muted">
                    {detail.courseName} · {detail.studentCode || 'no user ID'} · {detail.plan.totalEgp}{' '}
                    over {detail.plan.installments} installment{detail.plan.installments === 1 ? '' : 's'}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDetail(null)}
                className="rounded-lg p-1.5 hover:bg-accent-soft"
              >
                <X size={17} />
              </button>
            </div>

            {detailLoading && !detail ? (
              <div className="flex justify-center p-8">
                <Loader2 size={22} className="animate-spin text-accent" />
              </div>
            ) : detail ? (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span
                    className={`font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                      detail.access.allowed
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {detail.access.allowed
                      ? 'Course access open'
                      : detail.access.locked
                        ? `Locked · installment ${detail.access.installmentNo} overdue`
                        : 'Waiting for first confirmation'}
                  </span>
                  <span className="font-ui text-[11.5px] text-muted">
                    Student email: {detail.studentEmail}
                  </span>
                </div>

                <div className="mt-4 space-y-2">
                  {detail.planPayments.map((p) => (
                    <div
                      key={p.id}
                      className="border-border flex flex-wrap items-center gap-2 rounded-lg border bg-bg/40 px-3 py-2"
                    >
                      <span className="font-ui text-[12px] font-semibold">
                        {p.installmentNo}/{detail.plan.installments}
                      </span>
                      <span className="font-ui text-[12px]">{p.amountEgp}</span>
                      <span className="font-ui text-[11.5px] text-muted">
                        due {formatCairoDate(p.dueAt)} · code <span className="font-mono">{p.code}</span>
                      </span>
                      <span className={`font-ui ml-auto rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(p.status)}`}>
                        {statusLabel(p.status)}
                      </span>
                      {!['confirmed', 'waived', 'refunded'].includes(p.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setReason('')
                            setAction({
                              kind: 'waive',
                              payment: {
                                ...detail,
                                id: p.id,
                                installmentNo: p.installmentNo,
                                installments: detail.plan.installments,
                                amountMinor: p.amountMinor,
                                amountEgp: p.amountEgp,
                                dueAt: p.dueAt,
                                code: p.code,
                                status: p.status,
                              },
                            })
                          }}
                          className="font-ui rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-[10.5px] font-bold text-violet-700 hover:bg-violet-500/15 dark:text-violet-300"
                        >
                          Waive
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {detail.hasProof && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetail(null)
                        setProof(detail)
                      }}
                      className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[12px] font-semibold hover:border-accent hover:text-accent"
                    >
                      <FileText size={13} /> View screenshot
                    </button>
                  )}
                  {detail.status === 'submitted' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === detail.id}
                        onClick={() => void confirmPayment(detail)}
                        className="font-ui inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <Check size={13} /> Confirm this installment
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReason('')
                          setAction({ kind: 'reject', payment: detail })
                        }}
                        className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] font-semibold text-red-700 hover:bg-red-500/15 dark:text-red-300"
                      >
                        <X size={13} /> Reject
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      <div className="font-ui mt-6 flex flex-wrap items-center gap-4 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 size={13} className="text-emerald-500" /> Confirming opens the student&apos;s
          access after the first installment.
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock size={13} /> 14-day grace period, then the course locks until payment is confirmed.
        </span>
      </div>
    </div>
  )
}
