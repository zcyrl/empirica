import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, CreditCard, Eye, Mail, Phone, Search, Sparkles, X } from 'lucide-react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { formatCairoDate, formatCairoDateTime, statusLabel, statusTone } from '../../lib/payments'
import { useToastStore } from '../../store/toastStore'

export interface AdminRoomPaymentRow {
  id: number
  teacherId: number
  teacherName: string
  teacherEmail: string
  planKey: string
  planLabel: string
  conferenceMode?: 'empirica' | 'external'
  studentTier?: string
  studentTierLabel?: string
  maxStudents?: number
  isRenewal: boolean
  baseDays: number
  bonusTrialDays: number
  targetExpiresAt: number | null
  igcseSessionLabel: string | null
  amountLabel: string
  code: string
  status: string
  submittedAt: number | null
  confirmedAt: number | null
  rejectedAt: number | null
  rejectReason: string | null
  activatedExpiresAt: number | null
  welcomeEmailSent: boolean
  hasProof: boolean
  senderNumber: string | null
  createdAt: number
  teacherCurrentPlan: string | null
  teacherCurrentExpiresAt: number | null
}

export default function RoomSubscriptionsPanel() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<AdminRoomPaymentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [reasons, setReasons] = useState<Record<number, string>>({})
  const [proofModalId, setProofModalId] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done'>('all')
  const [query, setQuery] = useState('')

  const reload = useCallback(() => {
    setLoading(true)
    api<AdminRoomPaymentRow[]>('/api/admin/room-payments')
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(reload, [reload])

  const confirm = async (row: AdminRoomPaymentRow) => {
    setBusyId(row.id)
    try {
      const res = await api<{
        ok: boolean
        emailSent: boolean
        emailNote: string | null
        activatedExpiresAt: number
        bonusTrialDays: number
      }>(`/api/admin/room-payments/${row.id}/confirm`, { method: 'POST', body: '{}' })
      push(
        res.emailSent
          ? `Confirmed ${row.planLabel} & sent confirmation email to ${row.teacherEmail}.`
          : `Confirmed ${row.planLabel} (${formatCairoDate(res.activatedExpiresAt)}).${
              res.emailNote ? ` ${res.emailNote}` : ''
            }`,
      )
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Confirmation failed', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const reject = async (row: AdminRoomPaymentRow) => {
    const reason = (reasons[row.id] || '').trim()
    if (!reason) {
      push('Enter a short reason before rejecting.', 'err')
      return
    }
    setBusyId(row.id)
    try {
      await api(`/api/admin/room-payments/${row.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      push('Room payment rejected — teacher can upload another screenshot.')
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Rejection failed', 'err')
    } finally {
      setBusyId(null)
    }
  }

  const submitted = rows.filter((r) => r.status === 'submitted')
  const pendingRows = rows.filter(
    (r) => r.status === 'submitted' || r.status === 'awaiting_payment',
  )
  const doneRows = rows.filter((r) => r.status === 'confirmed' || r.status === 'rejected')

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base =
      statusFilter === 'pending'
        ? pendingRows
        : statusFilter === 'done'
          ? doneRows
          : [...submitted, ...rows.filter((r) => r.status !== 'submitted')]
    if (!q) return base
    return base.filter((r) =>
      [r.teacherName, r.teacherEmail, r.code, r.planLabel, r.amountLabel, r.status, r.senderNumber ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  }, [rows, submitted, pendingRows, doneRows, statusFilter, query])

  const proofRow = proofModalId !== null ? rows.find((r) => r.id === proofModalId) ?? null : null

  if (loading && rows.length === 0) return null

  return (
    <div className="rounded-card border-border bg-surface/80 mb-6 border">
      <div className="border-border/70 flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5">
        <div className="flex items-center gap-2">
          <CreditCard size={16} className="text-accent" />
          <h2 className="text-[16px] font-semibold">
            Teacher Room Subscriptions ({submitted.length} awaiting confirmation)
          </h2>
        </div>
        <span className="font-ui text-[11.5px] text-muted">
          Confirming activates the plan &amp; triggers a Resend confirmation email
        </span>
      </div>

      {rows.length > 0 && (
        <div className="border-border/60 flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All', count: rows.length },
                { id: 'pending', label: 'Pending', count: pendingRows.length },
                { id: 'done', label: 'Done', count: doneRows.length },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  'cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                  statusFilter === tab.id
                    ? 'border-accent bg-accent text-bg'
                    : 'border-border bg-bg/60 text-muted hover:text-text',
                )}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search size={13} className="text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search teacher, code, plan..."
              className="border-border bg-bg/70 text-text placeholder:text-muted w-full rounded-lg border py-1 pr-3 pl-7.5 text-[12px] focus:outline-none"
            />
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="font-ui p-5 text-[13px] text-muted">
          No teacher room subscription transfers yet.
        </p>
      ) : visibleRows.length === 0 ? (
        <p className="font-ui p-5 text-[13px] text-muted">
          No room subscription requests match this filter.
        </p>
      ) : (
        <div className="divide-border/60 divide-y">
          {visibleRows.map((r) => (
            <div key={r.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[15px] font-semibold">{r.teacherName}</p>
                    <code className="bg-bg border-border font-mono rounded border px-1.5 py-0.5 text-[11.5px] font-bold">
                      {r.code}
                    </code>
                    <span className="border-border bg-bg font-ui rounded-full border px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                      {r.conferenceMode === 'external' ? 'External (Meet/Zoom)' : 'Empirica Conf.'}
                    </span>
                    {r.isRenewal && (
                      <span className="border-accent/40 bg-accent/10 text-accent font-ui rounded-full border px-2 py-0.5 text-[10.5px] font-bold">
                        Renewal
                      </span>
                    )}
                  </div>
                  <p className="font-ui mt-0.5 text-[12px] text-muted">
                    {r.teacherEmail} · <strong>{r.planLabel}</strong>
                    {r.studentTierLabel ? ` (${r.studentTierLabel})` : r.maxStudents ? ` (Max ${r.maxStudents} students)` : ''} ·{' '}
                    {r.amountLabel} · {formatCairoDateTime(r.submittedAt || r.createdAt)}
                  </p>
                  <div className="font-ui mt-1.5 flex flex-wrap items-center gap-3 text-[12px] text-muted">
                    {r.senderNumber && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone size={12} /> {r.senderNumber}
                      </span>
                    )}
                    {r.igcseSessionLabel && <span>{r.igcseSessionLabel}</span>}
                    {r.bonusTrialDays > 0 && (
                      <span className="text-accent inline-flex items-center gap-1 font-semibold">
                        <Sparkles size={12} /> +{r.bonusTrialDays}d trial rollover
                      </span>
                    )}
                    {r.activatedExpiresAt ? (
                      <span>Active until {formatCairoDate(r.activatedExpiresAt)}</span>
                    ) : r.targetExpiresAt ? (
                      <span>Target end {formatCairoDate(r.targetExpiresAt)}</span>
                    ) : null}
                    {r.status === 'confirmed' && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <Mail size={12} />
                        {r.welcomeEmailSent ? 'Confirmation email sent' : 'Email logged/sandbox'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {r.hasProof && (
                    <button
                      type="button"
                      onClick={() => setProofModalId(r.id)}
                      className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold hover:border-accent hover:text-accent"
                    >
                      <Eye size={13} /> Screenshot
                    </button>
                  )}
                  <span
                    className={cn(
                      'font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
                      statusTone(r.status),
                    )}
                  >
                    {statusLabel(r.status)}
                  </span>
                </div>
              </div>

              {r.status === 'submitted' && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <input
                    value={reasons[r.id] || ''}
                    onChange={(e) => setReasons({ ...reasons, [r.id]: e.target.value })}
                    placeholder="Rejection reason (only if rejecting)"
                    className="border-border bg-bg font-ui min-w-[210px] flex-1 rounded-lg border px-3 py-2 text-[12.5px] outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => confirm(r)}
                    className="font-ui inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                  >
                    <Check size={14} /> Confirm &amp; Send Confirmation Email
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => reject(r)}
                    className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold text-muted hover:border-red-500/50 hover:text-red-500 disabled:opacity-60"
                  >
                    <X size={14} /> Reject
                  </button>
                </div>
              )}

              {r.rejectReason && r.status === 'rejected' && (
                <p className="font-ui mt-2 text-[12px] text-red-500">
                  Rejected: {r.rejectReason}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {proofModalId !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setProofModalId(null)}
        >
          <div
            className="border-border bg-surface max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl border p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="font-serif text-[17px] font-semibold">
                  InstaPay Transfer Screenshot (#{proofModalId})
                </p>
                <p className="font-ui mt-0.5 text-[12px] text-muted">
                  Sent from{' '}
                  <strong className="font-mono text-text">
                    {proofRow?.senderNumber || 'number not provided'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofModalId(null)}
                className="rounded-lg p-1.5 text-muted hover:text-text"
              >
                <X size={18} />
              </button>
            </div>
            <img
              src={`/api/admin/room-payments/${proofModalId}/proof`}
              alt="InstaPay receipt screenshot"
              className="mx-auto max-h-[72vh] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  )
}
