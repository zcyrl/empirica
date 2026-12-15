import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  PhoneOff,
  Share2,
  Video,
} from 'lucide-react'
import { api } from '../lib/api'
import { shareSessionLink } from '../lib/share'
import { cn } from '../lib/cn'
import { useToastStore } from '../store/toastStore'

interface ExternalSessionDetail {
  id: number
  title: string
  startsAt: number
  endsAt: number
  startedAt: number | null
  endedAt: number | null
  endedReason: string | null
  teacherId: number
  teacherName: string
  isHost: boolean
  status: 'upcoming' | 'live' | 'ended'
  provider: 'google_meet' | 'zoom' | 'empirica_live'
  meetUrl: string
  embedUrl: string | null
}

function fmtElapsed(startedAt: number | null, now: number): string {
  if (!startedAt) return '00:00'
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** `https://<host>/j/<id>?pwd=X` → `zoommtg://<host>/join?confno=<id>&pwd=X`, or null. */
function zoomAppUrl(meetUrl: string): string | null {
  try {
    const u = new URL(meetUrl)
    const match = u.pathname.match(/^\/j\/(\d+)/i)
    if (!match) return null
    const pwd = u.searchParams.get('pwd')
    return `zoommtg://${u.host}/join?confno=${match[1]}${pwd ? `&pwd=${encodeURIComponent(pwd)}` : ''}`
  } catch {
    return null
  }
}

export default function ExternalClassRoom() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const navigate = useNavigate()
  const push = useToastStore((s) => s.push)
  const [detail, setDetail] = useState<ExternalSessionDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [ending, setEnding] = useState(false)
  const [shared, setShared] = useState(false)

  const load = useCallback(async () => {
    if (!sessionId) return
    try {
      const res = await api<ExternalSessionDetail>(`/api/sessions/${sessionId}/external`)
      setDetail(res)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load class room.')
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Auto-start if the teacher enters an upcoming external session directly.
  useEffect(() => {
    if (!detail || !detail.isHost || detail.startedAt || detail.endedAt) return
    api(`/api/teacher/sessions/${detail.id}/start`, { method: 'POST' })
      .then(() => void load())
      .catch(() => {})
  }, [detail, load])

  // Poll session status every 15s (waitroom / auto-end detection) and keep host heartbeat alive.
  useEffect(() => {
    if (!detail) return
    const poll = () => {
      if (detail.isHost && detail.status === 'live') {
        api(`/api/teacher/sessions/${detail.id}/heartbeat`, { method: 'POST' })
          .then(() => void load())
          .catch(() => {})
      } else if (detail.status !== 'ended') {
        void load()
      }
    }
    const id = window.setInterval(poll, 15_000)
    return () => window.clearInterval(id)
  }, [detail, load])

  // Notify backend immediately when the teacher leaves without clicking "End class" so 15-min timer starts.
  useEffect(() => {
    if (!detail || !detail.isHost || detail.status !== 'live') return
    const leaveUrl = `/api/teacher/sessions/${detail.id}/leave`
    const sendLeave = () => {
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon(leaveUrl, new Blob(['{}'], { type: 'application/json' }))
        } else {
          void fetch(leaveUrl, { method: 'POST', credentials: 'include', keepalive: true })
        }
      } catch {
        // Best-effort beacon
      }
    }
    window.addEventListener('pagehide', sendLeave)
    return () => {
      window.removeEventListener('pagehide', sendLeave)
      sendLeave()
    }
  }, [detail?.id, detail?.isHost, detail?.status])

  // Empirica cannot see inside Meet/Zoom, so it cannot tell when the meeting itself
  // ends. When the host returns to this tab after time away in the meeting, ask them.
  const hiddenSinceRef = useRef<number | null>(null)
  const [showEndPrompt, setShowEndPrompt] = useState(false)
  useEffect(() => {
    if (!detail?.isHost || detail.status !== 'live') return
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hiddenSinceRef.current === null) hiddenSinceRef.current = Date.now()
      } else if (document.visibilityState === 'visible') {
        const since = hiddenSinceRef.current
        hiddenSinceRef.current = null
        if (since !== null && Date.now() - since >= 60_000) setShowEndPrompt(true)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [detail?.id, detail?.isHost, detail?.status])

  const endClass = async () => {
    if (!detail) return
    setEnding(true)
    try {
      await api(`/api/teacher/sessions/${detail.id}/end`, { method: 'POST' })
      push('Class ended. Returning to Live Sessions.')
      navigate('/teacher/live')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not end class', 'err')
    } finally {
      setEnding(false)
    }
  }

  const share = async () => {
    if (!detail) return
    const ok = await shareSessionLink({
      path: `/share/external/${detail.id}`,
      title: `${detail.title} · Empirica`,
      text: `Join ${detail.teacherName}'s live ${detail.provider === 'zoom' ? 'Zoom' : 'Google Meet'} class on Empirica:`,
    })
    if (ok) {
      setShared(true)
      window.setTimeout(() => setShared(false), 1800)
    }
  }

  const openFallbackWindow = () => {
    if (!detail) return
    window.open(detail.meetUrl, `empirica-ext-${detail.id}`, 'noopener,noreferrer,width=1120,height=740')
  }

  if (error) {
    return (
      <div className="bg-bg text-text flex min-h-[100dvh] items-center justify-center p-6">
        <div className="rounded-card border-border bg-surface max-w-md border p-7 text-center shadow-lg">
          <Video size={28} className="text-accent mx-auto mb-3" />
          <h1 className="font-serif text-[22px] font-semibold">Classroom unavailable</h1>
          <p className="font-ui mt-2 text-[13px] text-muted">{error}</p>
          <Link
            to="/live-sessions"
            className="bg-accent hover:bg-accent-hover font-ui mt-5 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white dark:text-bg"
          >
            <ArrowLeft size={14} /> Back to Live Sessions
          </Link>
        </div>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="bg-bg text-text flex min-h-[100dvh] items-center justify-center">
        <Loader2 size={28} className="text-accent animate-spin" />
      </div>
    )
  }

  const providerLabel = detail.provider === 'zoom' ? 'Zoom' : 'Google Meet'
  const backPath = detail.isHost ? '/teacher/live' : '/live-sessions'

  if (detail.status === 'ended') {
    const autoEnded = detail.endedReason === 'host_absent'
    return (
      <div className="bg-bg text-text flex min-h-[100dvh] items-center justify-center p-6">
        <div className="rounded-card border-border bg-surface max-w-md border p-7 text-center shadow-lg">
          <PhoneOff size={28} className="text-muted mx-auto mb-3" />
          <h1 className="font-serif text-[22px] font-semibold">
            {autoEnded ? 'Session closed automatically' : 'Class has ended'}
          </h1>
          <p className="font-ui mt-2 text-[13px] leading-relaxed text-muted">
            {autoEnded
              ? 'This live session ended automatically because the teacher was away for more than 15 minutes.'
              : `${detail.teacherName} has ended “${detail.title}”.`}
          </p>
          <Link
            to={backPath}
            className="bg-accent hover:bg-accent-hover font-ui mt-5 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white dark:text-bg"
          >
            <ArrowLeft size={14} /> Back to Live Sessions
          </Link>
        </div>
      </div>
    )
  }

  if (!detail.isHost && detail.status === 'upcoming') {
    return (
      <div className="bg-bg text-text flex min-h-[100dvh] items-center justify-center p-6">
        <div className="rounded-card border-border bg-surface max-w-md border p-7 text-center shadow-lg">
          <Clock size={28} className="text-accent mx-auto mb-3 animate-pulse" />
          <p className="font-ui text-[11px] font-bold tracking-[0.1em] text-accent uppercase">
            {providerLabel} inside Empirica
          </p>
          <h1 className="font-serif mt-1 text-[24px] font-semibold">{detail.title}</h1>
          <p className="font-ui mt-2 text-[13px] leading-relaxed text-muted">
            Waiting for {detail.teacherName} to start the session. The join button appears
            here automatically the moment it opens.
          </p>
          <Link
            to={backPath}
            className="font-ui border-border hover:border-accent mt-5 inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-[12.5px] font-semibold"
          >
            <ArrowLeft size={14} /> Back to Live Sessions
          </Link>
        </div>
      </div>
    )
  }

  const zoomAppLink = detail.provider === 'zoom' ? zoomAppUrl(detail.meetUrl) : null

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0b0908] text-white">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to={backPath}
            aria-label="Leave classroom"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-white/75 hover:bg-white/5 hover:text-white"
          >
            <ArrowLeft size={15} />
          </Link>
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-ui truncate text-[13px] font-semibold">{detail.title}</p>
              <span className="font-ui hidden rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white/80 uppercase sm:inline">
                {providerLabel}
              </span>
            </div>
            <p className="font-ui truncate text-[10.5px] text-white/45">
              {detail.teacherName} · {fmtElapsed(detail.startedAt, now)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={share}
            className={cn(
              'font-ui inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-white/10',
              shared ? 'text-emerald-300' : 'text-white/80',
            )}
            title="Share session link (WhatsApp / clipboard)"
          >
            {shared ? <Check size={13} /> : <Share2 size={13} />}
            <span className="hidden sm:inline">{shared ? 'Shared' : 'Share'}</span>
          </button>

          <button
            type="button"
            onClick={openFallbackWindow}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-[11.5px] font-medium text-white/75 hover:bg-white/10"
            title={`If ${providerLabel} asks to launch outside the frame, click to open in a docked window`}
          >
            <ExternalLink size={13} />
            <span className="hidden md:inline">Window view</span>
          </button>

          {detail.isHost && (
            <button
              type="button"
              disabled={ending}
              onClick={endClass}
              className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-400/15 px-2.5 py-1.5 text-[11.5px] font-semibold text-red-200 transition-colors hover:bg-red-400/25 disabled:opacity-60"
            >
              <PhoneOff size={13} />
              <span className="hidden sm:inline">{ending ? 'Ending…' : 'End class'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Meet/Zoom refuse unreliable framing, so this page is a launch hub: the meeting
          opens in its own tab/app and this page keeps polling for the ended state. */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-4 sm:p-6">
        {detail.isHost && showEndPrompt && (
          <div className="w-full max-w-md rounded-xl border border-amber-300/25 bg-amber-300/[0.07] p-5 text-center">
            <p className="font-ui text-[14px] font-semibold">
              Did you end the meeting in {providerLabel}?
            </p>
            <p className="font-ui mt-1 text-[12.5px] leading-relaxed text-white/55">
              Empirica can&apos;t detect when a Meet/Zoom call ends. If the meeting is over, end
              the class here so students see the ended screen.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={ending}
                onClick={endClass}
                className="font-ui inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-red-400/30 bg-red-400/15 px-4 py-2.5 text-[13px] font-semibold text-red-100 transition-colors hover:bg-red-400/25 disabled:opacity-60"
              >
                <PhoneOff size={14} /> {ending ? 'Ending…' : 'End class in Empirica'}
              </button>
              <button
                type="button"
                onClick={() => setShowEndPrompt(false)}
                className="font-ui inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl border border-white/15 px-4 py-2.5 text-[13px] font-semibold text-white/85 transition-colors hover:bg-white/10"
              >
                Keep class going
              </button>
            </div>
          </div>
        )}
        <div className="w-full max-w-md rounded-xl border border-white/10 bg-white/[0.04] p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-white/5">
            <Video size={26} className="text-white/85" />
          </div>
          <p className="font-ui mt-4 text-[11px] font-bold tracking-[0.1em] text-white/50 uppercase">
            {providerLabel} · Live now
          </p>
          <h1 className="font-ui mt-1.5 text-[20px] leading-snug font-semibold">{detail.title}</h1>
          <p className="font-ui mt-1 text-[13px] text-white/55">
            {detail.teacherName} · {fmtElapsed(detail.startedAt, now)}
          </p>

          <button
            type="button"
            onClick={() => window.open(detail.meetUrl, '_blank', 'noopener,noreferrer')}
            className="font-ui mt-6 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-[14px] font-semibold text-[#0b0908] transition-colors hover:bg-white/85"
          >
            <ExternalLink size={16} />
            Open {providerLabel}
          </button>

          {zoomAppLink && (
            <a
              href={zoomAppLink}
              className="font-ui mt-3 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 px-5 py-3 text-[13.5px] font-semibold text-white/85 transition-colors hover:bg-white/10"
            >
              Open in the Zoom app
            </a>
          )}

          <button
            type="button"
            onClick={openFallbackWindow}
            className="font-ui mt-3 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 px-5 py-3 text-[13.5px] font-semibold text-white/85 transition-colors hover:bg-white/10"
          >
            <ExternalLink size={15} />
            Open in a side window
          </button>

          {detail.isHost && (
            <button
              type="button"
              disabled={ending}
              onClick={endClass}
              className="font-ui mt-3 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-red-400/30 bg-red-400/10 px-5 py-3 text-[13.5px] font-semibold text-red-100 transition-colors hover:bg-red-400/20 disabled:opacity-60"
            >
              <PhoneOff size={15} /> {ending ? 'Ending…' : 'I ended the meeting — End class'}
            </button>
          )}

          {detail.provider === 'zoom' && detail.embedUrl && (
            <p className="mt-3">
              <a
                href={detail.embedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-ui cursor-pointer text-[12.5px] font-medium text-white/55 underline underline-offset-2 hover:text-white/85"
              >
                Join in the browser instead
              </a>
            </p>
          )}

          <p className="font-ui mt-5 text-[12.5px] leading-relaxed text-white/45">
            The class opens in a new tab. Keep this page open; it shows when the class ends.
          </p>

          {detail.isHost && (
            <p className="font-ui mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-[12.5px] leading-relaxed text-white/60">
              You are the host — start the meeting in {providerLabel} yourself. Empirica
              can&apos;t tell when the meeting ends, so tap{' '}
              <span className="font-semibold text-white/85">End class</span> here when you are
              done.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
