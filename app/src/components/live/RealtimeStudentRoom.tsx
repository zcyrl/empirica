import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  AudioLines,
  Hand,
  Maximize,
  Mic,
  MicOff,
  MonitorPlay,
  PhoneOff,
  Video,
} from 'lucide-react'
import { liveSocketUrl, setHandRaised as requestHandRaise } from '../../lib/liveApi'
import { describeDeviceError, type DeviceIssue } from '../../lib/mediaErrors'
import {
  RealtimeReceiver,
  mediaCall,
  openMediaSession,
  publishMediaTrack,
  unpushMedia,
  type MediaCall,
} from '../../lib/rtc/realtimeClient'
import { useSessionTimer } from '../../lib/useSessionTimer'
import { cn } from '../../lib/cn'
import SecurityWatermark from '../SecurityWatermark'
import ConnectionBadge, { type BadgeState } from './ConnectionBadge'
import DeviceIssueBanner from './DeviceIssueBanner'

/**
 * Student room on Cloudflare Realtime (the `livekit` flag casts the other
 * stage). The student only ever receives the teacher's tracks; speaking is
 * a single mic publish on the same connection — no speaker side room.
 */
export default function RealtimeStudentRoom({
  roomName,
  teacherName,
  studentCode,
}: {
  roomName: string
  teacherName: string
  studentCode: string
}) {
  const navigate = useNavigate()
  const [startedAt] = useState(() => Date.now())
  const elapsed = useSessionTimer(startedAt)
  const [socketOpen, setSocketOpen] = useState(false)
  const [receiverState, setReceiverState] = useState<BadgeState>('connecting')
  const [ended, setEnded] = useState(false)
  const [teacherPresent, setTeacherPresent] = useState(false)
  const [recording, setRecording] = useState(false)
  const [canSpeak, setCanSpeak] = useState(false)
  const [micOn, setMicOn] = useState(false)
  const [micBusy, setMicBusy] = useState(false)
  const [handRaised, setHandRaised] = useState(false)
  const [handBusy, setHandBusy] = useState(false)
  const [handError, setHandError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [deviceIssue, setDeviceIssue] = useState<DeviceIssue | null>(null)
  const [recvTick, setRecvTick] = useState(0)
  void recvTick

  const callRef = useRef<MediaCall | null>(null)
  if (!callRef.current) callRef.current = mediaCall('/api/live/media', { roomName })
  const call = callRef.current
  const receiverRef = useRef<RealtimeReceiver | null>(null)
  if (!receiverRef.current)
    receiverRef.current = new RealtimeReceiver(call, {
      onChange: () => setRecvTick((t) => t + 1),
      onState: (s) => setReceiverState(s),
    })
  const receiver = receiverRef.current
  const micLinkRef = useRef<{ sid: string; pc: RTCPeerConnection; track: MediaStreamTrack } | null>(null)
  const epochRef = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const stageVideoRef = useRef<HTMLVideoElement | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

  const stopMicLink = useCallback(() => {
    const link = micLinkRef.current
    if (!link) return
    micLinkRef.current = null
    link.track.onended = null
    try {
      link.track.stop()
    } catch {
      /* stopped */
    }
    try {
      link.pc.close()
    } catch {
      /* closed */
    }
    unpushMedia(call, link.sid)
    setMicOn(false)
  }, [call])

  /* ───────────── socket ───────────── */

  useEffect(() => {
    let alive = true
    let retry = 1_000
    let retryTimer: number | null = null
    let keepalive: number | null = null
    const onMicAllowed = (allowed: boolean) => {
      if (allowed) {
        setCanSpeak(true)
        setHandRaised(false)
        return
      }
      const wasSpeaking = !!micLinkRef.current
      stopMicLink()
      setCanSpeak(false)
      setHandRaised(false)
      if (wasSpeaking) setNotice('Your teacher muted you. Raise your hand if you need to speak again.')
    }
    const connect = () => {
      if (!alive) return
      let ws: WebSocket
      try {
        ws = new WebSocket(liveSocketUrl(roomName))
      } catch {
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(30_000, retry * 2)
        return
      }
      wsRef.current = ws
      ws.onopen = () => {
        retry = 1_000
        setSocketOpen(true)
        receiver.resync()
        keepalive = window.setInterval(() => {
          try {
            ws.send('{"t":"ka"}')
          } catch {
            /* closing */
          }
        }, 25_000)
      }
      ws.onmessage = (ev) => {
        let msg: { t?: string; allowed?: boolean; present?: boolean; on?: boolean }
        try {
          msg = JSON.parse(String(ev.data)) as typeof msg
        } catch {
          return
        }
        if (msg.t === 'teacher') setTeacherPresent(msg.present === true)
        else if (msg.t === 'mic') onMicAllowed(msg.allowed === true)
        else if (msg.t === 'recording') setRecording(msg.on === true)
        else if (msg.t === 'media') receiver.resync()
        else if (msg.t === 'ended') {
          epochRef.current += 1
          setEnded(true)
        }
      }
      ws.onclose = (ev) => {
        setSocketOpen(false)
        if (keepalive !== null) window.clearInterval(keepalive)
        if (!alive) return
        if (ev.code === 4000) {
          epochRef.current += 1
          setEnded(true)
          return
        }
        retryTimer = window.setTimeout(connect, retry)
        retry = Math.min(30_000, retry * 2)
      }
      ws.onerror = () => {
        try {
          ws.close()
        } catch {
          /* closing */
        }
      }
    }
    connect()
    return () => {
      alive = false
      if (retryTimer !== null) window.clearTimeout(retryTimer)
      if (keepalive !== null) window.clearInterval(keepalive)
      try {
        wsRef.current?.close()
      } catch {
        /* closing */
      }
    }
  }, [receiver, roomName, stopMicLink])

  useEffect(() => {
    receiver.start()
    const onVisible = () => {
      if (document.visibilityState === 'visible') receiver.resync()
    }
    const onOnline = () => receiver.resync()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      epochRef.current += 1
      stopMicLink()
      receiver.stop()
    }
  }, [receiver, stopMicLink])

  /* ───────────── stage ───────────── */

  const screenStream = receiver.streamFor('teacher', 'screen')
  const cameraStream = receiver.streamFor('teacher', 'cam')
  const stageStream = screenStream ?? cameraStream
  useEffect(() => {
    const el = stageVideoRef.current
    if (el) el.srcObject = stageStream
  }, [stageStream])

  /* ───────────── hand + mic ───────────── */

  const toggleHand = async () => {
    setHandBusy(true)
    setHandError(null)
    try {
      const response = await requestHandRaise(roomName, !handRaised)
      setHandRaised(response.handRaised)
      setNotice(response.handRaised ? 'Your hand is raised. Your teacher can now invite you to speak.' : 'Your hand was lowered.')
    } catch (error) {
      setHandError(error instanceof Error ? error.message : 'Could not update your hand.')
    } finally {
      setHandBusy(false)
    }
  }

  const startSpeaking = async () => {
    setMicBusy(true)
    setHandError(null)
    setDeviceIssue(null)
    const epoch = epochRef.current
    let track: MediaStreamTrack | null = null
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-media')
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      })
      track = stream.getAudioTracks()[0]
      if (epochRef.current !== epoch) {
        track.stop()
        return
      }
      const { sid, pc } = await openMediaSession(call, 'mic')
      const link = { sid, pc, track }
      micLinkRef.current = link
      await publishMediaTrack(call, sid, pc, track, { maxBitrate: 32_000 })
      if (epochRef.current !== epoch) {
        stopMicLink()
        return
      }
      track.onended = () => {
        if (micLinkRef.current === link) stopMicLink()
      }
      setMicOn(true)
    } catch (error) {
      stopMicLink()
      track?.stop()
      setDeviceIssue(describeDeviceError(error, 'microphone'))
    } finally {
      setMicBusy(false)
    }
  }

  const toggleMic = () => {
    setDeviceIssue(null)
    if (!canSpeak) return
    if (micLinkRef.current) {
      stopMicLink()
      return
    }
    void startSpeaking()
  }

  if (ended) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0b0908] p-5 text-white">
        <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center shadow-2xl">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-white/55">
            <PhoneOff size={24} />
          </span>
          <h1 className="mt-4 text-[20px] font-semibold">Class ended</h1>
          <p className="font-ui mt-2 text-[12.5px] leading-relaxed text-white/45">
            Your teacher ended this class. You can close this tab now.
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="font-ui mt-5 w-full rounded-xl bg-[#d4a27a] py-2.5 text-[13px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f]"
          >
            Back to dashboard
          </button>
        </div>
      </div>
    )
  }

  const badge: BadgeState = !socketOpen ? 'reconnecting' : receiverState

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0b0908] text-white">
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10 px-3 sm:px-5">
        <span
          className={cn(
            'flex h-2 w-2 shrink-0 rounded-full',
            teacherPresent ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse',
          )}
        />
        <div className="min-w-0">
          <p className="font-ui truncate text-[12.5px] font-semibold">{teacherName}</p>
          <p className="font-ui truncate text-[10.5px] text-white/35">
            {teacherPresent ? 'Teacher in class' : 'Waiting for teacher'}
          </p>
        </div>
        <div className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
        <span className="font-mono hidden text-[12px] tabular-nums text-white/55 sm:inline">{elapsed}</span>
        {recording && (
          <span
            role="status"
            title="Your teacher is recording this class on their device"
            className="font-ui inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Recording
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <ConnectionBadge state={badge} />
          <button
            type="button"
            onClick={() => void toggleFullscreen(stageRef.current)}
            aria-label="Toggle fullscreen"
            title="Toggle fullscreen"
            className="rounded-lg border border-white/10 p-2 text-white/55 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Maximize size={14} />
          </button>
        </div>
      </header>

      {!teacherPresent && socketOpen && (
        <div className="font-ui flex shrink-0 items-center justify-center gap-2 border-b border-amber-400/15 bg-amber-400/10 px-3 py-2 text-[11.5px] font-semibold text-amber-100">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
          Your teacher has left the classroom. Waiting for them to return…
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col p-2.5 sm:p-4" ref={stageRef}>
        <SecurityWatermark code={studentCode} context="LIVE" />
        {(deviceIssue || handError) && (
          <div className="mb-2.5 space-y-2">
            {handError && (
              <div className="font-ui flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2.5 text-[12px] text-amber-100">
                <span>{handError}</span>
                <button type="button" onClick={() => setHandError(null)} aria-label="Dismiss">
                  ×
                </button>
              </div>
            )}
            {deviceIssue && (
              <DeviceIssueBanner
                issue={deviceIssue}
                onDismiss={() => setDeviceIssue(null)}
                onRetry={() => {
                  setDeviceIssue(null)
                  if (canSpeak) void startSpeaking()
                }}
              />
            )}
          </div>
        )}

        <div className="relative min-h-0 flex-1">
          <div className="relative isolate h-full min-h-[240px] overflow-hidden rounded-2xl border border-white/10 bg-[#0c0a09] shadow-2xl">
            <video
              ref={stageVideoRef}
              autoPlay
              muted
              playsInline
              className={cn('absolute inset-0 h-full w-full', screenStream ? 'object-contain' : 'object-cover', !stageStream && 'hidden')}
            />
            {!stageStream && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#2b211b_0%,#0c0a09_70%)] p-6 text-center">
                <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/60">
                  <Video size={28} />
                </span>
                <p className="font-ui text-[15px] font-semibold text-white/90">{teacherName} is audio-only</p>
                <p className="font-ui mt-1 max-w-xs text-[12.5px] leading-relaxed text-white/45">
                  You can still hear your teacher. Video or screen share will appear here automatically.
                </p>
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/55 to-transparent" />
            {screenStream && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-white/80 backdrop-blur">
                <MonitorPlay size={11} /> Teacher’s screen
              </span>
            )}
          </div>

          {!stageStream && (
            <div className="absolute inset-0 flex items-end justify-center pb-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3.5 py-2 text-[10.5px] text-white/55 backdrop-blur">
                <AudioLines size={13} className="text-emerald-300" />
                Audio connected — listening to {teacherName}
              </div>
            </div>
          )}

          {receiver.needsUnlock && (
            <div className="absolute inset-x-0 top-4 flex justify-center">
              <button
                type="button"
                onClick={() => void receiver.unlock()}
                className="font-ui inline-flex items-center gap-2 rounded-full border border-[#d4a27a]/40 bg-[#d4a27a] px-4 py-2 text-[12px] font-bold text-[#1b120c] shadow-xl transition-transform hover:scale-[1.02]"
              >
                <AudioLines size={14} /> Tap to hear your teacher
              </button>
            </div>
          )}

          {canSpeak && !micOn && (
            <div className="absolute inset-x-3 bottom-3 mx-auto max-w-sm rounded-2xl border border-emerald-400/25 bg-[#101a12]/95 p-3.5 shadow-2xl backdrop-blur sm:inset-x-auto sm:right-4">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300">
                  <Mic size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-ui text-[12.5px] font-semibold text-emerald-100">Your teacher invited you to speak</p>
                  <p className="font-ui mt-0.5 text-[10.5px] leading-relaxed text-emerald-100/55">
                    Unmute when you’re ready. Your voice is shared privately with your teacher; other students cannot hear or see you.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startSpeaking()}
                    disabled={micBusy}
                    className="font-ui mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-bold text-emerald-950 transition-colors hover:bg-emerald-300 disabled:opacity-60"
                  >
                    <Mic size={12} /> {micBusy ? 'Connecting…' : 'Unmute to speak'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {notice && (
          <div className="font-ui mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11.5px] text-white/60">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              ×
            </button>
          </div>
        )}

        <div className="mt-3 flex shrink-0 items-center justify-center gap-2">
          {canSpeak && (
            <button
              type="button"
              onClick={toggleMic}
              disabled={micBusy}
              aria-pressed={micOn}
              className={cn(
                'font-ui inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[12px] font-bold transition-all disabled:opacity-60',
                micOn
                  ? 'border-emerald-400/40 bg-emerald-400 text-emerald-950'
                  : 'border-white/15 bg-white/10 text-white hover:bg-white/15',
              )}
            >
              {micOn ? <Mic size={16} /> : <MicOff size={16} />}
              {micBusy ? 'Connecting…' : micOn ? 'Mic on — mute' : 'Unmute'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleHand()}
            disabled={handBusy || canSpeak}
            aria-pressed={handRaised}
            className={cn(
              'font-ui inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[12px] font-bold shadow-lg transition-all disabled:opacity-60',
              handRaised
                ? 'border-amber-300/50 bg-amber-300 text-amber-950'
                : 'border-white/15 bg-[#1b1511] text-white hover:bg-[#261e18]',
            )}
          >
            <Hand size={16} />
            {canSpeak ? 'Mic approved' : handBusy ? 'Please wait…' : handRaised ? 'Hand raised — lower' : 'Raise hand'}
          </button>
        </div>
      </main>
    </div>
  )
}

async function toggleFullscreen(element: HTMLElement | null) {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await (element ?? document.documentElement).requestFullscreen()
  } catch {
    /* fullscreen is a nice-to-have; never break the class for it */
  }
}
