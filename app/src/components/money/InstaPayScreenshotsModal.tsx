import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import { LockedError, dateTime, money, moneyApi } from './format'

export interface InstaPayProofItem {
  uid: string
  kind: 'room_plan' | 'course_payment'
  paymentId: number
  teacherId: number
  teacherName: string
  payerLabel: string
  payeeLabel: string
  title: string
  code: string
  amountMinor: number
  status: string
  bucket: 'pending' | 'done'
  hasProof: boolean
  senderNumber: string | null
  proofUrl: string | null
  ledgerRef: string | null
  rejectReason: string | null
  createdAt: number
  submittedAt: number | null
  completedAt: number | null
}

type BucketFilter = 'all' | 'pending' | 'done'
type KindFilter = 'all' | 'room_plan' | 'course_payment'

interface Props {
  open: boolean
  onClose: () => void
  onLocked?: (err?: unknown) => void
  onMutated?: () => void
  initialTeacher?: { id: number; name: string } | null
  initialBucket?: BucketFilter
}

function statusPill(status: string, bucket: 'pending' | 'done') {
  switch (status) {
    case 'confirmed':
      return { label: 'Confirmed', cls: 'border-success/40 bg-success/15 text-success' }
    case 'rejected':
      return { label: 'Rejected', cls: 'border-danger/40 bg-danger/15 text-danger' }
    case 'submitted':
      return { label: 'Submitted · Pending review', cls: 'border-warn/40 bg-warn/15 text-warn' }
    case 'awaiting_payment':
    case 'pending':
      return { label: 'Awaiting transfer', cls: 'border-border bg-surface-2 text-muted' }
    default:
      return {
        label: status.replace(/_/g, ' '),
        cls: bucket === 'pending'
          ? 'border-warn/40 bg-warn/15 text-warn'
          : 'border-border bg-surface-2 text-muted',
      }
  }
}

export default function InstaPayScreenshotsModal({
  open,
  onClose,
  onLocked,
  onMutated,
  initialTeacher = null,
  initialBucket = 'all',
}: Props) {
  const pushToast = useToastStore((s) => s.push)
  const [items, setItems] = useState<InstaPayProofItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bucket, setBucket] = useState<BucketFilter>(initialBucket)
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [teacherFilter, setTeacherFilter] = useState<{ id: number; name: string } | null>(initialTeacher)
  const [query, setQuery] = useState('')
  const [zoomed, setZoomed] = useState<InstaPayProofItem | null>(null)
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({})
  const [busyUid, setBusyUid] = useState<string | null>(null)
  const [rejectingUid, setRejectingUid] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})

  const onCloseRef = useRef(onClose)
  const onLockedRef = useRef(onLocked)
  useEffect(() => {
    onCloseRef.current = onClose
    onLockedRef.current = onLocked
  }, [onClose, onLocked])

  const initialTeacherId = initialTeacher?.id ?? null
  const initialTeacherName = initialTeacher?.name ?? ''

  useEffect(() => {
    if (!open) return
    setTeacherFilter(
      initialTeacherId !== null ? { id: initialTeacherId, name: initialTeacherName } : null,
    )
    setBucket(initialBucket)
    setKindFilter('all')
    setQuery('')
    setZoomed(null)
    setRejectingUid(null)
  }, [open, initialTeacherId, initialTeacherName, initialBucket])

  const activeTeacherId = teacherFilter?.id ?? null

  const load = useCallback(async () => {
    if (!open) return
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ status: 'all' })
      if (activeTeacherId !== null) qs.set('teacherId', String(activeTeacherId))
      const data = await moneyApi<InstaPayProofItem[]>(`/instapay-proofs?${qs.toString()}`)
      setItems(Array.isArray(data) ? data : [])
      setBrokenImages({})
    } catch (err) {
      if (err instanceof LockedError) {
        onLockedRef.current?.(err)
        onCloseRef.current()
        return
      }
      setError(err instanceof Error ? err.message : 'Failed to load InstaPay screenshots')
    } finally {
      setLoading(false)
    }
  }, [open, activeTeacherId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (zoomed) {
        setZoomed(null)
      } else {
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, zoomed])

  const counts = useMemo(() => {
    const byKind = kindFilter === 'all' ? items : items.filter((i) => i.kind === kindFilter)
    return {
      all: byKind.length,
      pending: byKind.filter((i) => i.bucket === 'pending').length,
      done: byKind.filter((i) => i.bucket === 'done').length,
      withScreenshots: byKind.filter((i) => i.hasProof).length,
    }
  }, [items, kindFilter])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items.filter((item) => {
      if (bucket !== 'all' && item.bucket !== bucket) return false
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false
      if (!needle) return true
      const hay = [
        item.teacherName,
        item.payerLabel,
        item.payeeLabel,
        item.title,
        item.code,
        item.ledgerRef ?? '',
        item.status,
        item.senderNumber ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(needle)
    })
  }, [items, bucket, kindFilter, query])

  async function confirmRoomPayment(item: InstaPayProofItem) {
    setBusyUid(item.uid)
    try {
      await api(`/api/admin/room-payments/${item.paymentId}/confirm`, {
        method: 'POST',
        body: '{}',
      })
      pushToast(`Confirmed ${item.code} for ${item.teacherName}`)
      await load()
      onMutated?.()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not confirm transfer', 'err')
    } finally {
      setBusyUid(null)
    }
  }

  async function rejectRoomPayment(item: InstaPayProofItem) {
    setBusyUid(item.uid)
    try {
      await api(`/api/admin/room-payments/${item.paymentId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: (reasons[item.uid] ?? '').trim() || undefined }),
      })
      pushToast(`Rejected ${item.code}`)
      setRejectingUid(null)
      await load()
      onMutated?.()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not reject transfer', 'err')
    } finally {
      setBusyUid(null)
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="InstaPay Requests and Screenshots"
    >
      <div
        className="border-border bg-surface text-text flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-border bg-surface-2/60 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Receipt className="text-accent h-4.5 w-4.5 shrink-0" />
              <h2 className="font-serif text-lg font-semibold">
                InstaPay Requests &amp; Screenshots
              </h2>
              {teacherFilter && (
                <span className="border-accent/30 bg-accent-soft text-accent inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium">
                  Teacher: {teacherFilter.name}
                  <button
                    type="button"
                    onClick={() => setTeacherFilter(null)}
                    className="hover:text-text cursor-pointer rounded-full p-0.5"
                    title="Show all teachers"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>
            <p className="font-ui text-muted mt-0.5 text-xs">
              Review all pending and completed InstaPay transfer screenshots across room plans and course tuition.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="border-border bg-surface hover:bg-surface-2 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              className="border-border bg-surface hover:bg-surface-2 cursor-pointer rounded-xl border p-1.5"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="border-border flex flex-wrap items-center justify-between gap-2.5 border-b px-5 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'pending', label: 'Pending', count: counts.pending },
                { id: 'done', label: 'Done', count: counts.done },
              ] as const
            ).map((tab) => {
              const active = bucket === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBucket(tab.id)}
                  className={cn(
                    'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-accent bg-accent text-bg'
                      : 'border-border bg-surface hover:bg-surface-2 text-muted hover:text-text',
                  )}
                >
                  {tab.label} ({tab.count})
                </button>
              )
            })}

            <span className="bg-border mx-1 hidden h-4 w-px sm:inline-block" />

            {(
              [
                { id: 'all', label: 'All types' },
                { id: 'room_plan', label: 'Room plans' },
                { id: 'course_payment', label: 'Course tuition' },
              ] as const
            ).map((kf) => (
              <button
                key={kf.id}
                type="button"
                onClick={() => setKindFilter(kf.id)}
                className={cn(
                  'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                  kindFilter === kf.id
                    ? 'border-accent/50 bg-accent-soft text-accent'
                    : 'border-border bg-surface hover:bg-surface-2 text-muted hover:text-text',
                )}
              >
                {kf.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search teacher, code, student..."
              className="border-border bg-surface-2 text-text placeholder:text-muted w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs focus:outline-none"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading && items.length === 0 ? (
            <div className="text-muted flex items-center justify-center gap-2 py-16 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading InstaPay requests and screenshots...
            </div>
          ) : error ? (
            <div className="border-danger/40 bg-danger/10 text-danger rounded-xl border p-4 text-sm">
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <div className="border-border bg-surface-2/40 text-muted rounded-xl border p-10 text-center text-sm">
              No InstaPay requests match the selected filter.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filtered.map((item) => {
                const pill = statusPill(item.status, item.bucket)
                const imgBroken = Boolean(brokenImages[item.uid])
                const isPendingRoomReview = item.kind === 'room_plan' && item.status === 'submitted'
                const isBusy = busyUid === item.uid

                return (
                  <div
                    key={item.uid}
                    className="border-border bg-surface-2/35 flex flex-col justify-between gap-3 rounded-xl border p-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                                pill.cls,
                              )}
                            >
                              {item.bucket === 'pending' ? (
                                <Clock className="h-3 w-3" />
                              ) : item.status === 'rejected' ? (
                                <XCircle className="h-3 w-3" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              {pill.label}
                            </span>
                            <span className="border-border bg-surface text-muted rounded-full border px-2 py-0.5 text-[11px]">
                              {item.kind === 'room_plan' ? 'Room plan' : 'Course tuition'}
                            </span>
                          </div>
                          <h3 className="mt-1.5 truncate text-sm font-semibold">{item.title}</h3>
                        </div>

                        <div className="text-right tabular-nums">
                          <div className="text-sm font-bold">{money(item.amountMinor)}</div>
                          <div className="font-mono text-muted text-[11px]">{item.code}</div>
                        </div>
                      </div>

                      <div className="border-border/70 bg-surface/60 grid grid-cols-2 gap-2 rounded-lg border px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="text-muted text-[10px] uppercase tracking-wider">From</div>
                          <div className="truncate font-medium">{item.payerLabel}</div>
                          <div className="text-muted truncate font-mono text-[11px]">
                            {item.senderNumber || 'number not provided'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-muted text-[10px] uppercase tracking-wider">To</div>
                          <div className="truncate font-medium">{item.payeeLabel}</div>
                        </div>
                        <div>
                          <div className="text-muted text-[10px] uppercase tracking-wider">
                            {item.submittedAt ? 'Submitted' : 'Created'}
                          </div>
                          <div>{dateTime(item.submittedAt ?? item.createdAt)}</div>
                        </div>
                        <div>
                          <div className="text-muted text-[10px] uppercase tracking-wider">
                            {item.completedAt ? 'Completed' : 'Ledger Ref'}
                          </div>
                          <div className="truncate font-mono text-[11px]">
                            {item.completedAt ? dateTime(item.completedAt) : item.ledgerRef ?? 'Pending'}
                          </div>
                        </div>
                      </div>

                      {item.rejectReason && (
                        <div className="border-danger/30 bg-danger/10 text-danger rounded-lg border px-3 py-1.5 text-xs">
                          Rejection reason: {item.rejectReason}
                        </div>
                      )}

                      {/* Screenshot box */}
                      {item.hasProof && item.proofUrl && !imgBroken ? (
                        <div className="border-border bg-bg/70 group relative overflow-hidden rounded-xl border">
                          <button
                            type="button"
                            onClick={() => setZoomed(item)}
                            className="block w-full cursor-zoom-in text-left"
                          >
                            <img
                              src={item.proofUrl}
                              alt={`InstaPay transfer screenshot ${item.code}`}
                              loading="lazy"
                              onError={() => setBrokenImages((prev) => ({ ...prev, [item.uid]: true }))}
                              className="max-h-56 w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
                            />
                            <span className="border-border/80 bg-surface/90 text-text absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium shadow-sm">
                              <ZoomIn className="h-3 w-3" />
                              Inspect
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="border-border/80 bg-bg/40 text-muted flex items-center justify-center gap-2 rounded-xl border border-dashed py-6 text-xs">
                          <ImageIcon className="h-4 w-4 opacity-70" />
                          {item.hasProof
                            ? 'Screenshot failed to preview'
                            : 'No screenshot attached yet (awaiting user upload)'}
                        </div>
                      )}
                    </div>

                    {/* Footer actions */}
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {item.hasProof && item.proofUrl ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setZoomed(item)}
                              className="border-border bg-surface hover:bg-surface-2 inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                            >
                              <ZoomIn className="h-3.5 w-3.5" />
                              Full size
                            </button>
                            <a
                              href={item.proofUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-muted hover:text-text inline-flex items-center gap-1 text-xs"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open tab
                            </a>
                          </div>
                        ) : (
                          <span className="text-muted text-[11px]">
                            Teacher: <strong className="text-text font-medium">{item.teacherName}</strong>
                          </span>
                        )}

                        {isPendingRoomReview && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void confirmRoomPayment(item)}
                              className="bg-success text-bg inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                            >
                              {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setRejectingUid((prev) => (prev === item.uid ? null : item.uid))
                              }
                              className="border-danger/40 bg-danger/10 text-danger hover:bg-danger/20 inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        )}
                      </div>

                      {isPendingRoomReview && rejectingUid === item.uid && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={reasons[item.uid] ?? ''}
                            onChange={(e) =>
                              setReasons((prev) => ({ ...prev, [item.uid]: e.target.value }))
                            }
                            placeholder="Optional rejection reason..."
                            className="border-border bg-surface text-text placeholder:text-muted flex-1 rounded-lg border px-2.5 py-1 text-xs focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void rejectRoomPayment(item)}
                            className="bg-danger text-bg cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium disabled:opacity-50"
                          >
                            Confirm reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Summary footer */}
        <div className="border-border bg-surface-2/40 text-muted flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2.5 text-xs">
          <span>
            Showing <strong className="text-text">{filtered.length}</strong> of{' '}
            <strong className="text-text">{items.length}</strong> InstaPay requests (
            <strong className="text-text">{counts.withScreenshots}</strong> with screenshots)
          </span>
          <span>Click any screenshot thumbnail for full resolution</span>
        </div>
      </div>

      {/* Fullscreen Lightbox */}
      {zoomed && zoomed.proofUrl && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 p-4"
          onClick={(e) => {
            e.stopPropagation()
            setZoomed(null)
          }}
        >
          <div
            className="mb-3 flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/60 px-4 py-2.5 text-xs text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{zoomed.title}</span>
              <span className="font-mono text-white/70">{zoomed.code}</span>
              <span className="font-semibold tabular-nums">{money(zoomed.amountMinor)}</span>
              <span className="text-white/70">
                {zoomed.payerLabel} → {zoomed.payeeLabel}
              </span>
              {zoomed.senderNumber && (
                <span className="font-mono text-white/70">from {zoomed.senderNumber}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <a
                href={zoomed.proofUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 px-2.5 py-1 hover:bg-white/10"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open original
              </a>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/20 px-2.5 py-1 hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            </div>
          </div>
          <img
            src={zoomed.proofUrl}
            alt={`Full InstaPay screenshot ${zoomed.code}`}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-xl border border-white/15 object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  )
}
