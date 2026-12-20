import { ChangeEvent, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  Lock,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react'
import { api } from '../lib/api'
import { useTabRefresh } from '../lib/useNow'
import { useToastStore } from '../store/toastStore'
import {
  daysFromNow,
  formatCairoDateTime,
  statusLabel,
  statusTone,
  validateSenderNumber,
} from '../lib/payments'
import { processPaymentProofImage } from '../lib/imageUtils'
import InstaPayLogo from '../components/InstaPayLogo'
import Splash from '../components/Splash'

interface PaymentDetail {
  id: number
  planId: number
  courseId: number
  courseName: string
  teacherId: number
  teacherName: string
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
  updatedAt: number
  viewerRole: 'student' | 'teacher' | 'admin'
  hasProof: boolean
  proofAt: number | null
  senderNumber: string | null
  canPay: boolean
  /** Server-decided: a sent screenshot can be swapped only shortly after sending. */
  canReplaceProof: boolean
  proofReplaceUntil: number | null
  plan: {
    id: number
    totalMinor: number
    totalEgp: string
    installments: number
    intervalDays: number
    enrollmentId: number
  }
}

export default function PayPage() {
  const { paymentId: id } = useParams<{ paymentId: string }>()
  const push = useToastStore((s) => s.push)
  const paymentId = Number(id)
  const [payment, setPayment] = useState<PaymentDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [previewBytes, setPreviewBytes] = useState(0)
  const [senderNumber, setSenderNumber] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const reload = () => {
    if (!paymentId) return
    api<PaymentDetail>(`/api/payments/${paymentId}`)
      .then((data) => {
        setPayment(data)
        if (data.senderNumber) setSenderNumber((prev) => prev || data.senderNumber || '')
        setError(null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load the payment.'))
  }

  useEffect(reload, [paymentId])
  useTabRefresh(reload)

  const copyCode = async () => {
    if (!payment) return
    try {
      await navigator.clipboard.writeText(payment.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      push('Could not copy — select the code and copy it manually.', 'err')
    }
  }

  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setProcessing(true)
    try {
      const processed = await processPaymentProofImage(file)
      setPreview(processed.dataUrl)
      setPreviewBytes(processed.processedSize)
      push('Screenshot ready — review it, then send it to your teacher.')
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not process the screenshot.', 'err')
    } finally {
      setProcessing(false)
      event.target.value = ''
    }
  }

  const submitProof = async () => {
    if (!preview || !payment) return
    const sender = validateSenderNumber(senderNumber)
    if (!sender.ok || !sender.value) {
      push(sender.error || 'Enter the phone number you transferred from.', 'err')
      return
    }
    setUploading(true)
    try {
      await api(`/api/payments/${payment.id}/proof`, {
        method: 'POST',
        body: JSON.stringify({ image: preview, senderNumber: sender.value }),
      })
      setPreview(null)
      setPreviewBytes(0)
      push('Screenshot sent to your teacher for confirmation.')
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not upload the screenshot.', 'err')
    } finally {
      setUploading(false)
    }
  }

  if (error) {
    return (
      <div className="rounded-card border-border bg-surface/80 mx-auto max-w-lg border p-8 text-center">
        <XCircle className="text-danger mx-auto mb-3" size={32} />
        <h1 className="text-[20px] font-semibold">{error}</h1>
        <Link
          to="/manage-courses"
          className="font-ui text-accent mt-4 inline-block text-[13px] font-semibold hover:underline"
        >
          Back to my courses
        </Link>
      </div>
    )
  }
  if (!payment) return <Splash />

  const days = daysFromNow(payment.dueAt)
  const overdue = days < 0
  const settled = ['confirmed', 'waived', 'refunded'].includes(payment.status)
  const readOnly = payment.viewerRole !== 'student'
  const senderCheck = validateSenderNumber(senderNumber)

  return (
    <div className="mx-auto max-w-5xl">
      <Link
        to="/manage-courses"
        className="font-ui text-muted hover:text-accent mb-4 inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
      >
        <ArrowLeft size={14} /> My courses
      </Link>

      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-ui text-[11.5px] font-bold tracking-[0.12em] text-muted uppercase">
            InstaPay checkout · installment {payment.installmentNo} of {payment.installments}
          </p>
          <h1 className="mt-1 text-[32px] leading-tight font-semibold">{payment.courseName}</h1>
          <p className="font-ui mt-1 text-[13px] text-muted">Teacher: {payment.teacherName}</p>
        </div>
        <span
          className={`font-ui rounded-full border px-3 py-1 text-[11.5px] font-bold ${statusTone(payment.status)}`}
        >
          {statusLabel(payment.status)}
        </span>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-card border-border bg-surface/80 border p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-ui text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">
                Amount due
              </p>
              <p className="mt-1 text-[34px] leading-none font-semibold">{payment.amountEgp}</p>
            </div>
            <div className="font-ui text-right text-[12.5px]">
              <p className="flex items-center justify-end gap-1.5 text-muted">
                <Clock size={13} /> Due {formatCairoDateTime(payment.dueAt)}
              </p>
              <p
                className={
                  settled
                    ? 'text-muted'
                    : overdue
                      ? 'mt-1 font-semibold text-red-600 dark:text-red-400'
                      : days <= 3
                        ? 'mt-1 font-semibold text-amber-600 dark:text-amber-400'
                        : 'mt-1 text-muted'
                }
              >
                {settled
                  ? 'Settled'
                  : overdue
                    ? `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`
                    : days === 0
                      ? 'Due today'
                      : `Due in ${days} day${days === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
            <p className="font-ui text-[11.5px] font-semibold tracking-wide text-accent uppercase">
              Your transaction code
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="border-border bg-bg rounded-lg border px-3 py-2 font-mono text-[20px] font-bold tracking-[0.12em]">
                {payment.code}
              </code>
              <button
                type="button"
                onClick={() => void copyCode()}
                className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[12px] font-semibold hover:border-accent hover:text-accent"
              >
                {copied ? <ClipboardCheck size={14} /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="font-ui mt-3 text-[12.5px] leading-relaxed text-muted">
              Paste this code in the <strong className="text-text">Notes</strong> field in InstaPay so
              your teacher can match your payment.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <a
              href={`/api/payments/${payment.id}/instapay`}
              target="_blank"
              rel="noopener noreferrer"
              className={`font-ui inline-flex items-center gap-2.5 rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white transition-colors dark:text-bg ${
                payment.canPay
                  ? 'bg-accent hover:bg-accent-hover'
                  : 'pointer-events-none bg-accent/40'
              }`}
            >
              <InstaPayLogo height={18} />
              {payment.canPay ? 'Pay with InstaPay' : 'InstaPay unavailable'}
            </a>
            <p className="font-ui max-w-xs text-[11.5px] text-muted">
              Opens your teacher&apos;s InstaPay payment page in a new tab.
            </p>
          </div>

          {payment.status === 'submitted' && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2.5">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-sky-600 dark:text-sky-300" />
              <p className="font-ui text-[12.5px] text-sky-800 dark:text-sky-200">
                Sent to your teacher for confirmation
                {payment.submittedAt ? ` · ${formatCairoDateTime(payment.submittedAt)}` : ''}.
                {payment.canReplaceProof && payment.proofReplaceUntil
                  ? ` Uploaded the wrong one? You can replace it until ${formatCairoDateTime(payment.proofReplaceUntil)}.`
                  : ' It is locked while your teacher reviews it. If it is wrong, ask them to reject it so you can upload a new one.'}
              </p>
            </div>
          )}
          {payment.status === 'confirmed' && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <p className="font-ui text-[12.5px] text-emerald-800 dark:text-emerald-200">
                Confirmed{payment.confirmedAt ? ` · ${formatCairoDateTime(payment.confirmedAt)}` : ''}.
                Your course access opens after the first installment is confirmed.
              </p>
            </div>
          )}
          {payment.status === 'rejected' && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2.5">
              <XCircle size={16} className="mt-0.5 shrink-0 text-red-600 dark:text-red-300" />
              <p className="font-ui text-[12.5px] text-red-800 dark:text-red-200">
                Your teacher could not confirm this payment
                {payment.rejectReason ? `: ${payment.rejectReason}` : '.'} Upload a new screenshot
                below.
              </p>
            </div>
          )}
          {payment.status === 'waived' && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2.5">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-violet-600 dark:text-violet-300" />
              <p className="font-ui text-[12.5px] text-violet-800 dark:text-violet-200">
                This installment was waived{payment.waiveReason ? `: ${payment.waiveReason}` : '.'}
              </p>
            </div>
          )}
          {payment.status === 'awaiting_payment' && overdue && (
            <div className="mt-5 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5">
              <Lock size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
              <p className="font-ui text-[12.5px] text-amber-800 dark:text-amber-200">
                This installment is past its due date. Course access stays open for 14 days after
                the due date, then locks until payment is confirmed.
              </p>
            </div>
          )}

          <dl className="font-ui mt-5 grid grid-cols-2 gap-3 text-[12.5px]">
            <div className="rounded-lg border border-border bg-bg/50 px-3 py-2">
              <dt className="text-muted">Plan total</dt>
              <dd className="mt-0.5 font-semibold">{payment.plan.totalEgp}</dd>
            </div>
            <div className="rounded-lg border border-border bg-bg/50 px-3 py-2">
              <dt className="text-muted">Installments</dt>
              <dd className="mt-0.5 font-semibold">
                {payment.installmentNo} of {payment.installments}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-card border-border bg-surface/80 border p-6">
          <h2 className="text-[18px] font-semibold">Upload your screenshot</h2>
          <p className="font-ui mt-1 text-[12.5px] leading-relaxed text-muted">
            After paying in InstaPay, upload the completed-transfer screenshot. PNG, JPEG or WebP
            only. It is private: only you, your teacher and Empirica admins can see it.
          </p>

          {readOnly ? (
            <div className="mt-4 rounded-lg border border-border bg-bg/60 p-3">
              <p className="font-ui text-[12px] text-muted">
                You are viewing this payment as {payment.viewerRole === 'admin' ? 'an admin' : 'the teacher'}.
                Screenshots are available from the teacher payments page.
              </p>
            </div>
          ) : settled || (payment.status === 'submitted' && !payment.canReplaceProof) ? (
            <>
              {payment.hasProof && !settled && (
                <div className="border-border mt-4 overflow-hidden rounded-xl border">
                  <img
                    src={`/api/payments/${payment.id}/proof?v=${payment.proofAt || payment.updatedAt}`}
                    alt="Uploaded InstaPay screenshot"
                    className="max-h-72 w-full object-contain bg-bg"
                  />
                </div>
              )}
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-bg/60 px-3 py-3">
                <CheckCircle2 size={18} className="text-emerald-500" />
                <p className="font-ui text-[12.5px] text-muted">
                  {settled
                    ? 'This installment is settled. Nothing to upload.'
                    : 'Screenshot sent. It is locked while your teacher reviews it.'}
                </p>
              </div>
            </>
          ) : (
            <>
              {payment.hasProof && payment.status === 'submitted' && !preview && (
                <div className="border-border mt-4 overflow-hidden rounded-xl border">
                  <img
                    src={`/api/payments/${payment.id}/proof?v=${payment.proofAt || payment.updatedAt}`}
                    alt="Uploaded InstaPay screenshot"
                    className="max-h-72 w-full object-contain bg-bg"
                  />
                </div>
              )}
              {preview && (
                <div className="border-accent/50 mt-4 overflow-hidden rounded-xl border">
                  <img src={preview} alt="Screenshot preview" className="max-h-72 w-full object-contain bg-bg" />
                  <div className="font-ui flex items-center justify-between border-t border-border px-3 py-2 text-[11.5px] text-muted">
                    <span>{(previewBytes / 1024 / 1024).toFixed(2)} MB after compression</span>
                    <button type="button" onClick={() => setPreview(null)} className="font-semibold text-red-500">
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {payment.hasProof && payment.senderNumber && (
                <p className="font-ui mt-2 text-[12px] text-muted">
                  Sent from{' '}
                  <strong className="font-mono text-text">{payment.senderNumber}</strong>
                </p>
              )}

              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={pickFile}
              />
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
                  The number linked to your InstaPay transfer. Only you, your teacher and Empirica
                  admins see it.
                </span>
                {senderNumber.trim().length > 0 && !senderCheck.ok && (
                  <span className="font-ui mt-1 block text-[11px] text-red-500">
                    {senderCheck.error}
                  </span>
                )}
              </label>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => fileInput.current?.click()}
                  className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold hover:border-accent hover:text-accent disabled:opacity-60"
                >
                  {processing ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                  {processing ? 'Compressing…' : payment.hasProof ? 'Replace screenshot' : 'Choose screenshot'}
                </button>
                <button
                  type="button"
                  disabled={!preview || uploading || !senderCheck.ok}
                  onClick={() => void submitProof()}
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50 dark:text-bg"
                >
                  {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  {uploading ? 'Sending…' : 'Send to teacher'}
                </button>
              </div>
              <p className="font-ui mt-2 text-[11px] text-muted">
                Max 10 MB before compression. We resize to 1600 px and under 1.5 MB before upload.
              </p>
            </>
          )}

          <div className="border-border/70 mt-6 border-t pt-4">
            <p className="font-ui flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" />
              Empirica never sees your InstaPay account details. The screenshot is used only to match
              your payment with your teacher.
            </p>
            <a
              href="/terms/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-ui mt-2 inline-block text-[11.5px] font-semibold text-accent hover:underline"
            >
              Read the payment terms
            </a>
          </div>
        </section>
      </div>
    </div>
  )
}
