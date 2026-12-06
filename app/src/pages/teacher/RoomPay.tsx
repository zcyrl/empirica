import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  ImageUp,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { api } from '../../lib/api'
import { processPaymentProofImage } from '../../lib/imageUtils'
import { formatCairoDate, formatCairoDateTime, statusLabel, statusTone, validateSenderNumber } from '../../lib/payments'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import InstaPayLogo from '../../components/InstaPayLogo'
import PlanIcon, { type PlanTier } from '../../components/PlanIcon'

interface RoomPaymentDetail {
  id: number
  teacherId: number
  teacherName: string
  teacherEmail: string
  planKey: PlanTier
  planLabel: string
  planTagline: string
  conferenceMode?: 'empirica' | 'external'
  studentTier?: string
  studentTierLabel?: string
  maxStudents?: number
  maxCourses: number
  maxLessons: number
  maxStorageGb: number
  maxOnlineSessions: number | null
  maxBoardSessions: number
  maxVideoQuality: '720p' | '1080p'
  isRenewal: boolean
  baseDays: number
  bonusTrialDays: number
  targetExpiresAt: number | null
  igcseSessionLabel: string | null
  amountMinor: number
  amountEgp: number
  amountLabel: string
  code: string
  status: string
  submittedAt: number | null
  confirmedAt: number | null
  rejectedAt: number | null
  rejectReason: string | null
  activatedStartedAt: number | null
  activatedExpiresAt: number | null
  welcomeEmailSent: boolean
  hasProof: boolean
  senderNumber: string | null
  canPay: boolean
  livePreview: {
    isRenewal: boolean
    baseDays: number
    bonusTrialDays: number
    totalDays: number
    targetExpiresAt: number
    igcseSessionLabel: string | null
  } | null
}

export default function RoomPay() {
  const { paymentId } = useParams<{ paymentId: string }>()
  const push = useToastStore((s) => s.push)
  const [payment, setPayment] = useState<RoomPaymentDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [senderNumber, setSenderNumber] = useState('')
  const [compressing, setCompressing] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(() => {
    if (!paymentId) return
    setLoading(true)
    api<RoomPaymentDetail>(`/api/teacher/room/payments/${paymentId}`)
      .then((data) => {
        setPayment(data)
        if (data.senderNumber) setSenderNumber((prev) => prev || data.senderNumber || '')
      })
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load payment', 'err'))
      .finally(() => setLoading(false))
  }, [paymentId, push])

  useEffect(load, [load])

  const copyCode = async () => {
    if (!payment) return
    try {
      await navigator.clipboard.writeText(payment.code)
      setCopied(true)
      push('Reference code copied')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      push('Copy failed — please select the code manually', 'err')
    }
  }

  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCompressing(true)
    try {
      const processed = await processPaymentProofImage(file)
      setPreviewUrl(processed.dataUrl)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not prepare screenshot', 'err')
    } finally {
      setCompressing(false)
    }
  }

  const submitProof = async () => {
    if (!payment || !previewUrl) return
    const sender = validateSenderNumber(senderNumber)
    if (!sender.ok || !sender.value) {
      push(sender.error || 'Enter the phone number you transferred from.', 'err')
      return
    }
    setSubmitting(true)
    try {
      await api(`/api/teacher/room/payments/${payment.id}/proof`, {
        method: 'POST',
        body: JSON.stringify({ image: previewUrl, senderNumber: sender.value }),
      })
      push('Screenshot submitted! You will receive a confirmation email once confirmed.')
      setPreviewUrl(null)
      load()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Upload failed', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading && !payment) return <Splash />
  if (!payment) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <Link
          to="/teacher/room"
          className="font-ui inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-text"
        >
          <ArrowLeft size={14} /> Back to Teacher Room
        </Link>
        <div className="rounded-card border-border bg-surface/80 mt-4 border p-6">
          <p className="font-ui text-[14px] text-muted">Subscription checkout could not be found.</p>
        </div>
      </div>
    )
  }

  const effectivePreview = payment.livePreview
  const senderCheck = validateSenderNumber(senderNumber)
  const displayBonusDays =
    payment.status === 'confirmed'
      ? payment.bonusTrialDays
      : (effectivePreview?.bonusTrialDays ?? payment.bonusTrialDays)
  const displayExpiresAt =
    payment.status === 'confirmed'
      ? payment.activatedExpiresAt
      : (effectivePreview?.targetExpiresAt ?? payment.targetExpiresAt)
  const displaySession = effectivePreview?.igcseSessionLabel ?? payment.igcseSessionLabel

  return (
    <div className="mx-auto max-w-2xl pb-12">
      <div className="mb-4 flex items-center justify-between">
        <Link
          to="/teacher/room"
          className="font-ui inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-text"
        >
          <ArrowLeft size={14} /> Back to Teacher Room
        </Link>
        <button
          type="button"
          onClick={load}
          className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[12px] text-muted hover:text-text"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {/* Summary header card */}
      <div className="rounded-card border-border bg-surface/90 border p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <PlanIcon tier={payment.planKey} size={48} />
            <div>
              <p className="font-ui text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
                Teacher Room {payment.isRenewal ? 'Renewal' : 'Subscription'} ·{' '}
                {payment.conferenceMode === 'external' ? 'External Conference' : 'Empirica Conference'}
              </p>
              <h1 className="font-serif mt-0.5 text-[26px] leading-tight font-semibold">
                {payment.planLabel}
              </h1>
              <p className="font-ui mt-0.5 text-[13px] text-muted">
                {payment.studentTierLabel || (payment.maxStudents ? `Up to ${payment.maxStudents} students` : '1–15 Students')} ·{' '}
                {payment.maxCourses} courses · {payment.maxLessons} lessons ({payment.maxStorageGb} GB R2) ·{' '}
                {payment.maxOnlineSessions === null || payment.conferenceMode === 'external'
                  ? 'Unlimited live (Meet/Zoom)'
                  : `${payment.maxOnlineSessions} live`}{' '}
                · {payment.maxBoardSessions} board ·{' '}
                {payment.maxVideoQuality === '1080p' ? '1080p Full HD' : '720p HD cap'}
                {payment.conferenceMode === 'external' ? ' (R2)' : ''}
              </p>
            </div>
          </div>

          <span
            className={cn(
              'font-ui rounded-full border px-3 py-1 text-[11.5px] font-bold',
              statusTone(payment.status),
            )}
          >
            {statusLabel(payment.status)}
          </span>
        </div>

        <div className="border-border/70 bg-bg/70 mt-5 grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-2">
          <div>
            <p className="font-ui text-[11px] font-bold tracking-[0.08em] text-muted uppercase">
              Amount to transfer
            </p>
            <p className="font-serif mt-1 text-[28px] leading-none font-semibold">
              {payment.amountLabel}
            </p>
          </div>
          <div>
            <p className="font-ui text-[11px] font-bold tracking-[0.08em] text-muted uppercase">
              InstaPay note code
            </p>
            <div className="mt-1 flex items-center gap-2">
              <code className="bg-surface border-border font-mono rounded-lg border px-2.5 py-1 text-[14px] font-bold">
                {payment.code}
              </code>
              <button
                type="button"
                onClick={copyCode}
                className="font-ui inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11.5px] font-semibold hover:border-accent hover:text-accent"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        {(displayBonusDays > 0 || displayExpiresAt || displaySession) && (
          <div className="border-accent/25 bg-accent-soft/50 font-ui mt-4 space-y-1 rounded-xl border px-4 py-3 text-[12.5px]">
            {displaySession && (
              <p className="font-semibold text-text">
                Covers {displaySession}
              </p>
            )}
            {displayBonusDays > 0 && (
              <p className="flex items-center gap-1.5 font-semibold text-accent">
                <Sparkles size={13} />
                Includes +{displayBonusDays} unused Free Trial day
                {displayBonusDays === 1 ? '' : 's'} carried forward
              </p>
            )}
            {displayExpiresAt && (
              <p className="text-muted">
                {payment.status === 'confirmed' ? 'Active until' : 'Estimated active until'}{' '}
                <strong className="text-text">{formatCairoDate(displayExpiresAt)}</strong>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Confirmed state */}
      {payment.status === 'confirmed' && (
        <div className="rounded-card mt-5 border border-emerald-500/35 bg-emerald-500/10 p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="font-serif text-[19px] font-semibold text-emerald-900 dark:text-emerald-200">
                Welcome to Empirica!
              </h2>
              <p className="font-ui mt-1 text-[13px] text-emerald-800/90 dark:text-emerald-200/90">
                Your {payment.planLabel} room subscription was confirmed on{' '}
                {payment.confirmedAt ? formatCairoDateTime(payment.confirmedAt) : 'today'}.
                {payment.welcomeEmailSent
                  ? ' A confirmation email has been sent to your inbox.'
                  : ''}
              </p>
              <Link
                to="/teacher/room"
                className="bg-accent hover:bg-accent-hover font-ui mt-3 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white dark:text-bg"
              >
                Open Teacher Room
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Under admin review */}
      {payment.status === 'submitted' && (
        <div className="rounded-card mt-5 border border-amber-500/35 bg-amber-500/10 p-5">
          <div className="flex items-start gap-3">
            <Clock size={20} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="font-serif text-[18px] font-semibold">
                Screenshot received — waiting for admin confirmation
              </h2>
              <p className="font-ui mt-1 text-[13px] text-muted">
                Submitted {payment.submittedAt ? formatCairoDateTime(payment.submittedAt) : ''}. Any
                active Free Trial or current room access stays running while we confirm your
                transfer. As soon as confirmed, you will receive a{' '}
                <strong className="text-text">confirmation</strong> email.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Rejected notice */}
      {payment.status === 'rejected' && (
        <div className="rounded-card mt-5 border border-red-500/35 bg-red-500/10 p-5">
          <div className="flex items-start gap-3">
            <XCircle size={20} className="mt-0.5 shrink-0 text-red-500" />
            <div>
              <h2 className="font-serif text-[18px] font-semibold text-red-700 dark:text-red-300">
                Screenshot needs re-upload
              </h2>
              {payment.rejectReason && (
                <p className="font-ui mt-1 text-[13px] text-red-700/90 dark:text-red-200">
                  Reason: {payment.rejectReason}
                </p>
              )}
              <p className="font-ui mt-1 text-[12.5px] text-muted">
                Upload a clearer InstaPay transfer screenshot below to resubmit for confirmation.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Checkout steps */}
      {(payment.canPay || payment.status === 'submitted') && (
        <div className="mt-5 space-y-4">
          {payment.canPay && (
            <div className="rounded-card border-border bg-surface/90 border p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="border-border bg-bg flex h-11 w-11 items-center justify-center rounded-xl border">
                    <InstaPayLogo height={22} />
                  </div>
                  <div>
                    <h2 className="font-serif text-[18px] font-semibold">
                      Step 1 · Send transfer on InstaPay
                    </h2>
                    <p className="font-ui text-[12.5px] text-muted">
                      Transfer <strong className="text-text">{payment.amountLabel}</strong> with note{' '}
                      <code className="font-mono font-semibold text-text">{payment.code}</code>
                    </p>
                  </div>
                </div>
                <a
                  href={`/api/teacher/room/payments/${payment.id}/instapay`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm dark:text-bg"
                >
                  Open InstaPay <ExternalLink size={14} />
                </a>
              </div>
              <p className="font-ui mt-3 flex items-center gap-1.5 text-[11.5px] text-muted">
                <ExternalLink size={13} className="text-accent shrink-0" />
                You will be redirected to InstaPay to complete the transaction.
              </p>
            </div>
          )}

          <div className="rounded-card border-border bg-surface/90 border p-5">
            <h2 className="font-serif text-[18px] font-semibold">
              {payment.canPay
                ? 'Step 2 · Upload InstaPay receipt screenshot'
                : 'Replace submitted screenshot (if needed)'}
            </h2>
            <p className="font-ui mt-1 text-[12.5px] text-muted">
              Upload a PNG, JPEG or WebP screenshot clearly showing the transfer amount and code{' '}
              <code className="font-mono font-semibold text-text">{payment.code}</code>.
            </p>

            {payment.hasProof && payment.senderNumber && (
              <p className="font-ui mt-2 text-[12px] text-muted">
                Last sent from{' '}
                <strong className="font-mono text-text">{payment.senderNumber}</strong>
              </p>
            )}

            <label className="mt-4 block">
              <span className="font-ui text-[11.5px] font-semibold text-muted">
                Phone number you transferred from
              </span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={32}
                value={senderNumber}
                onChange={(event) => setSenderNumber(event.target.value)}
                placeholder="01X XXXX XXXX"
                className="border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
              <span className="font-ui mt-1 block text-[11px] text-muted">
                The number linked to your InstaPay transfer. Only you and Empirica admins see it.
              </span>
              {senderNumber.trim().length > 0 && !senderCheck.ok && (
                <span className="font-ui mt-1 block text-[11px] text-red-500">
                  {senderCheck.error}
                </span>
              )}
            </label>

            <label className="border-border hover:border-accent bg-bg/60 mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors">
              <ImageUp size={24} className="text-accent mb-2" />
              <span className="font-ui text-[13px] font-semibold">
                {compressing ? 'Optimizing image…' : 'Choose transfer screenshot'}
              </span>
              <span className="font-ui mt-0.5 text-[11.5px] text-muted">
                Compressed safely in your browser before upload
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={pickFile}
                disabled={compressing || submitting}
                className="sr-only"
              />
            </label>

            {previewUrl && (
              <div className="mt-4 space-y-3">
                <img
                  src={previewUrl}
                  alt="InstaPay receipt preview"
                  className="border-border max-h-72 w-full rounded-xl border object-contain bg-black/5"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(null)}
                    className="font-ui rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold text-muted hover:text-text"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={submitting || !senderCheck.ok}
                    onClick={submitProof}
                    className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                  >
                    <Check size={14} />
                    {submitting ? 'Submitting…' : 'Submit for confirmation'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
