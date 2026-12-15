import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Check,
  Copy,
  MicOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  Share2,
  Video,
  X,
} from 'lucide-react'
import {
  acceptWaitingStudent,
  declineWaitingStudent,
  endLiveClass,
  leaveLiveRoomBeacon,
  listAttendees,
  liveSocketUrl,
  sendLiveUsagePing,
  setLiveRecording,
  setStudentMic,
  studentClassLinkFallback,
  type AttendeesResponse,
  type LiveAttendee,
  type LiveConfigResponse,
  type WaitingStudent,
} from '../../lib/liveApi'
import { describeDeviceError, type DeviceIssue } from '../../lib/mediaErrors'
import {
  RealtimeReceiver,
  canUseDisplayMedia,
  mediaCall,
  openMediaSession,
  publishMediaTrack,
  scaleFor,
  unpushMedia,
  type MediaCall,
  type MediaPurpose,
} from '../../lib/rtc/realtimeClient'
import { useSessionTimer } from '../../lib/useSessionTimer'
import { useToastStore } from '../../store/toastStore'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import RecordButton from '../RecordButton'
import ConnectionBadge, { type BadgeState } from './ConnectionBadge'
import DeviceIssueBanner from './DeviceIssueBanner'
import { AttendeesDrawer, TeacherToolbar } from './TeacherChrome'
import { shareSessionLink } from '../../lib/share'

type JoinMode = 'av' | 'muted'
type SendPurpose = Exclude<MediaPurpose, 'recv'>

interface SendLink {
  sid: string
  pc: RTCPeerConnection
  track: MediaStreamTrack
}

/**
 * Teacher room on Cloudflare Realtime (the `livekit` flag casts the other
 * stage). Same shell as the LiveKit room; media is published per purpose
 * (mic/cam/screen/screen-audio) and the single approved speaker's mic is
 * pulled through the receiver. There is no speaker side room and no iPad
 * RTMP bridge: iPad screen share is the native Share-screen button.
 */
export default function RealtimeTeacherRoom({
  config,
  joinMode,
}: {
  config: LiveConfigResponse
  joinMode: JoinMode
}) {
  const navigate = useNavigate()
  const push = useToastStore((s) => s.push)
  const [startedAt] = useState(() => Date.now())
  const elapsed = useSessionTimer(startedAt)

  const [socketOpen, setSocketOpen] = useState(false)
  const [receiverState, setReceiverState] = useState<BadgeState>('connecting')
  const [ended, setEnded] = useState(false)
  const [micOn, setMicOn] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [screenOn, setScreenOn] = useState(false)
  const [busyPurpose, setBusyPurpose] = useState<SendPurpose | null>(null)
  const [previewTick, setPreviewTick] = useState(0)
  const [recvTick, setRecvTick] = useState(0)
  const [deviceIssue, setDeviceIssue] = useState<DeviceIssue | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [endOpen, setEndOpen] = useState(false)
  const [ending, setEnding] = useState(false)
  const [endError, setEndError] = useState<string | null>(null)
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  const [attData, setAttData] = useState<AttendeesResponse | null>(null)
  const [attLoading, setAttLoading] = useState(true)
  const [attError, setAttError] = useState<string | null>(null)
  const [busyIdentity, setBusyIdentity] = useState<string | null>(null)

  const callRef = useRef<MediaCall | null>(null)
  if (!callRef.current) callRef.current = mediaCall('/api/live/media')
  const call = callRef.current
  const receiverRef = useRef<RealtimeReceiver | null>(null)
  if (!receiverRef.current)
    receiverRef.current = new RealtimeReceiver(call, {
      onChange: () => setRecvTick((t) => t + 1),
      onState: (s) => setReceiverState(s),
    })
  const receiver = receiverRef.current
  const sendLinks = useRef(new Map<SendPurpose, SendLink>())
  const epochRef = useRef(0)
  const wsRef = useRef<WebSocket | null>(null)
  const stageVideoRef = useRef<HTMLVideoElement | null>(null)
  const pipVideoRef = useRef<HTMLVideoElement | null>(null)
  const attendeesCountRef = useRef(0)
  const raisedRef = useRef<Set<string>>(new Set())
  const waitingRef = useRef<Set<string>>(new Set())
  const initializedRef = useRef(false)
  const startedAvRef = useRef(false)
  void recvTick

  const capHeight = config.maxHeight ?? (config.maxVideoQuality === '1080p' ? 1080 : 720)
  const capBitrate = config.maxBitrateBps ?? (capHeight <= 720 ? 900_000 : 1_600_000)

  /* ───────────── attendees (socket pushes + HTTP backstop) ───────────── */

  const refreshAttendees = useCallback(
    async (silent = false) => {
      if (!silent) setAttLoading(true)
      try {
        const response = await listAttendees()
        attendeesCountRef.current = response.attendees.length
        const raised = new Set(response.attendees.filter((a) => a.handRaised).map((a) => a.identity))
        const waiting = new Set((response.waiting ?? []).map((s) => s.identity))
        if (initializedRef.current) {
          for (const a of response.attendees)
            if (a.handRaised && !raisedRef.current.has(a.identity)) push(`${a.name} raised their hand`)
          for (const s of response.waiting ?? [])
            if (!waitingRef.current.has(s.identity)) push(`${s.name} is waiting to join the class`)
        }
        raisedRef.current = raised
        waitingRef.current = waiting
        initializedRef.current = true
        setAttData(response)
        setAttError(null)
      } catch (err) {
        if (!silent) setAttError(err instanceof Error ? err.message : 'Could not load attendees.')
      } finally {
        if (!silent) setAttLoading(false)
      }
    },
    [push],
  )

  useEffect(() => {
    void refreshAttendees()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAttendees(true)
    }, 15_000)
    return () => window.clearInterval(interval)
  }, [refreshAttendees])

  /* ───────────── socket ───────────── */

  useEffect(() => {
    let alive = true
    let retry = 1_000
    let retryTimer: number | null = null
    let keepalive: number | null = null
    const connect = () => {
      if (!alive) return
      let ws: WebSocket
      try {
        ws = new WebSocket(liveSocketUrl())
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
        void refreshAttendees(true)
        keepalive = window.setInterval(() => {
          try {
            ws.send('{"t":"ka"}')
          } catch {
            /* closing */
          }
        }, 25_000)
      }
      ws.onmessage = (ev) => {
        let msg: { t?: string }
        try {
          msg = JSON.parse(String(ev.data)) as { t?: string }
        } catch {
          return
        }
        if (msg.t === 'attendees' || msg.t === 'hand') void refreshAttendees(true)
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
  }, [receiver, refreshAttendees])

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
    }
  }, [receiver])

  /* ───────────── publishing ───────────── */

  const stopLink = useCallback(
    (purpose: SendPurpose, tellServer: boolean) => {
      const link = sendLinks.current.get(purpose)
      if (!link) return
      sendLinks.current.delete(purpose)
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
      if (tellServer) unpushMedia(call, link.sid)
      setPreviewTick((t) => t + 1)
    },
    [call],
  )

  const stopAllLinks = useCallback(() => {
    for (const p of ['mic', 'cam', 'screen', 'screenaudio'] as SendPurpose[]) stopLink(p, true)
    setMicOn(false)
    setCamOn(false)
    setScreenOn(false)
  }, [stopLink])

  useEffect(() => {
    const onHide = () => leaveLiveRoomBeacon()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      epochRef.current += 1
      stopAllLinks()
      receiver.stop()
      leaveLiveRoomBeacon()
    }
  }, [receiver, stopAllLinks])

  const publish = useCallback(
    async (purpose: SendPurpose, track: MediaStreamTrack, encoding: { maxBitrate: number; maxFramerate?: number; scaleResolutionDownBy?: number }) => {
      const epoch = epochRef.current
      const { sid, pc } = await openMediaSession(call, purpose)
      const link: SendLink = { sid, pc, track }
      sendLinks.current.set(purpose, link)
      try {
        await publishMediaTrack(call, sid, pc, track, encoding)
      } catch (e) {
        stopLink(purpose, true)
        throw e
      }
      if (epochRef.current !== epoch) {
        stopLink(purpose, true)
        throw new Error('revoked')
      }
      setPreviewTick((t) => t + 1)
      return link
    },
    [call, stopLink],
  )

  const startMic = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-media')
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: false,
    })
    const track = stream.getAudioTracks()[0]
    const link = await publish('mic', track, { maxBitrate: 32_000 })
    link.track.onended = () => {
      if (sendLinks.current.get('mic') === link) {
        stopLink('mic', true)
        setMicOn(false)
      }
    }
    setMicOn(true)
  }, [publish, stopLink])

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-media')
    const capWidth = Math.round((capHeight * 16) / 9)
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: capWidth, max: capWidth },
        height: { ideal: capHeight, max: capHeight },
        frameRate: { ideal: 30, max: 30 },
      },
    })
    const track = stream.getVideoTracks()[0]
    try {
      track.contentHint = 'motion'
    } catch {
      /* not supported */
    }
    const link = await publish('cam', track, {
      maxBitrate: capBitrate,
      maxFramerate: 30,
      scaleResolutionDownBy: scaleFor(track, capHeight),
    })
    link.track.onended = () => {
      if (sendLinks.current.get('cam') === link) {
        stopLink('cam', true)
        setCamOn(false)
      }
    }
    setCamOn(true)
  }, [capBitrate, capHeight, publish, stopLink])

  const stopScreen = useCallback(() => {
    stopLink('screen', true)
    stopLink('screenaudio', true)
    setScreenOn(false)
  }, [stopLink])

  const startScreen = useCallback(async () => {
    if (!canUseDisplayMedia()) {
      setNotice('Screen share is not supported in this browser. On an iPad it needs Safari on iPadOS 27 or later.')
      return
    }
    const isCancel = (e: unknown) =>
      e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: true,
      })
    } catch (e) {
      if (isCancel(e)) {
        setNotice('Screen share was canceled. Choose a screen, window, or tab to broadcast.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } } })
      } catch (e2) {
        if (isCancel(e2)) {
          setNotice('Screen share was canceled. Choose a screen, window, or tab to broadcast.')
          return
        }
        throw e2
      }
    }
    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) {
      for (const t of stream.getTracks()) t.stop()
      throw new Error('no-video-track')
    }
    let link: SendLink
    try {
      link = await publish('screen', videoTrack, {
        maxBitrate: capBitrate,
        maxFramerate: 15,
        scaleResolutionDownBy: scaleFor(videoTrack, capHeight),
      })
    } catch (e) {
      for (const t of stream.getTracks()) t.stop()
      throw e
    }
    link.track.onended = () => {
      if (sendLinks.current.get('screen') === link) stopScreen()
    }
    const audioTrack = stream.getAudioTracks()[0]
    if (audioTrack) {
      try {
        await publish('screenaudio', audioTrack, { maxBitrate: 128_000 })
      } catch {
        /* screen video alone is still useful */
        audioTrack.stop()
      }
    }
    setScreenOn(true)
    setNotice(null)
  }, [capBitrate, capHeight, publish, stopScreen])

  const runToggle = useCallback(
    async (purpose: SendPurpose, start: () => Promise<void>, stop: () => void, kind: DeviceIssue['kind']) => {
      if (busyPurpose) return
      setBusyPurpose(purpose)
      setDeviceIssue(null)
      try {
        if (sendLinks.current.has(purpose)) stop()
        else await start()
      } catch (e) {
        if (e instanceof Error && e.message !== 'revoked') setDeviceIssue(describeDeviceError(e, kind))
        if (purpose === 'mic') setMicOn(sendLinks.current.has('mic'))
        else if (purpose === 'cam') setCamOn(sendLinks.current.has('cam'))
        else if (purpose === 'screen') setScreenOn(sendLinks.current.has('screen'))
      } finally {
        setBusyPurpose(null)
      }
    },
    [busyPurpose],
  )

  const toggleMic = useCallback(
    () =>
      void runToggle('mic', startMic, () => {
        stopLink('mic', true)
        setMicOn(false)
      }, 'microphone'),
    [runToggle, startMic, stopLink],
  )
  const toggleCamera = useCallback(
    () =>
      void runToggle('cam', startCamera, () => {
        stopLink('cam', true)
        setCamOn(false)
      }, 'camera'),
    [runToggle, startCamera, stopLink],
  )
  const toggleScreen = useCallback(() => {
    if (screenOn) {
      stopScreen()
      return
    }
    void runToggle('screen', startScreen, stopScreen, 'screen')
  }, [runToggle, screenOn, startScreen, stopScreen])

  // "Start camera & microphone" join mode: begin publishing on mount.
  useEffect(() => {
    if (joinMode !== 'av' || startedAvRef.current) return
    startedAvRef.current = true
    void (async () => {
      try {
        await startMic()
      } catch (e) {
        setDeviceIssue(describeDeviceError(e, 'microphone'))
      }
      try {
        await startCamera()
      } catch (e) {
        setDeviceIssue(describeDeviceError(e, 'camera'))
      }
    })()
  }, [joinMode, startCamera, startMic])

  /* ───────────── local preview ───────────── */

  useEffect(() => {
    const stage = stageVideoRef.current
    if (stage) {
      const screenTrack = sendLinks.current.get('screen')?.track
      const camTrack = sendLinks.current.get('cam')?.track
      const track = screenTrack && screenTrack.readyState === 'live' ? screenTrack : camTrack?.readyState === 'live' ? camTrack : null
      stage.srcObject = track ? new MediaStream([track]) : null
    }
    const pip = pipVideoRef.current
    if (pip) {
      const camTrack = sendLinks.current.get('cam')?.track
      pip.srcObject = screenOn && camTrack?.readyState === 'live' ? new MediaStream([camTrack]) : null
    }
  }, [previewTick, screenOn, camOn])

  /* ───────────── usage metering ───────────── */

  useEffect(() => {
    const ping = () => {
      const participants = Math.max(1, attendeesCountRef.current + 1)
      const videoActive = sendLinks.current.has('cam') || sendLinks.current.has('screen')
      const bytesPerSecPerParticipant = videoActive ? Math.round(capBitrate / 8) : 6_000
      void sendLiveUsagePing({
        roomName: config.roomName,
        durationSec: 30,
        participants,
        bytesEstimated: bytesPerSecPerParticipant * 30 * participants,
        quality: config.maxVideoQuality ?? `${capHeight}p`,
      }).catch(() => {})
    }
    const id = window.setInterval(ping, 30_000)
    return () => window.clearInterval(id)
  }, [capBitrate, capHeight, config.maxVideoQuality, config.roomName])

  /* ───────────── invite link ───────────── */

  useEffect(() => {
    api<{ inviteUrl: string }>('/api/teacher/invites/live')
      .then((r) => setInviteUrl(r.inviteUrl))
      .catch(() => setInviteUrl(null))
  }, [])
  const copyInvite = async () => {
    const link = inviteUrl ?? studentClassLinkFallback(config.roomName)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setNotice(`Could not copy automatically. Invite link: ${link}`)
    }
  }
  const resetInvite = async () => {
    if (!window.confirm('Reset the invite link? Every invite link you shared stops working and guests lose access.')) return
    try {
      const r = await api<{ inviteUrl: string }>('/api/teacher/invites/live/reset', { method: 'POST' })
      setInviteUrl(r.inviteUrl)
      push('Invite link reset. Copy the new one with Invite.')
    } catch (error) {
      push(error instanceof Error ? error.message : 'Could not reset the invite link.', 'err')
    }
  }

  /* ───────────── drawer actions ───────────── */

  const runAction = useCallback(
    async (identity: string, action: () => Promise<unknown>, successMessage: string) => {
      setBusyIdentity(identity)
      try {
        await action()
        push(successMessage)
        await refreshAttendees(true)
      } catch (err) {
        push(err instanceof Error ? err.message : 'Action failed', 'err')
      } finally {
        setBusyIdentity(null)
      }
    },
    [push, refreshAttendees],
  )
  const grantMic = (a: LiveAttendee) =>
    void runAction(a.identity, () => setStudentMic(a.identity, true), `Microphone access granted to ${a.name}.`)
  const revokeMic = (a: LiveAttendee) =>
    void runAction(a.identity, () => setStudentMic(a.identity, false), `Microphone access revoked from ${a.name}.`)
  const muteAttendee = (a: LiveAttendee) =>
    void runAction(a.identity, () => setStudentMic(a.identity, false), `${a.name} was muted.`)
  const acceptWaiting = (s: WaitingStudent) =>
    void runAction(s.identity, () => acceptWaitingStudent(s.identity), `${s.name} was admitted to the class.`)
  const declineWaiting = (s: WaitingStudent) =>
    void runAction(s.identity, () => declineWaitingStudent(s.identity), `${s.name}'s request was declined.`)

  const endClass = async () => {
    setEnding(true)
    setEndError(null)
    try {
      await endLiveClass()
      push('Class ended. All students were disconnected.')
      navigate('/teacher/room')
    } catch (error) {
      setEndError(error instanceof Error ? error.message : 'Could not end the class.')
    } finally {
      setEnding(false)
    }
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
            This live class has ended. You can start a new one whenever you are ready.
          </p>
          <button
            type="button"
            onClick={() => navigate('/teacher/room')}
            className="font-ui mt-5 w-full rounded-xl bg-[#d4a27a] py-2.5 text-[13px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f]"
          >
            Back to Teacher Room
          </button>
        </div>
      </div>
    )
  }

  const badge: BadgeState = !socketOpen ? 'reconnecting' : receiverState === 'live' ? 'live' : receiverState
  const attendeeCount = attData?.attendees.length ?? 0
  const waitingCount = attData?.waiting.length ?? 0
  const handCount = attData?.attendees.filter((a) => a.handRaised).length ?? 0
  const showStageVideo = camOn || screenOn

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0b0908] text-white">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-3 sm:px-5">
        <span className="hidden h-2 w-2 shrink-0 rounded-full bg-emerald-400 sm:block" />
        <div className="min-w-0">
          <p className="font-ui truncate text-[12.5px] font-semibold">Live classroom</p>
          <p className="font-ui truncate text-[10.5px] text-white/35">{config.teacherName}</p>
        </div>
        <div className="mx-2 hidden h-5 w-px bg-white/10 sm:block" />
        <div className="hidden items-center gap-2 sm:flex">
          <span className="font-mono text-[12px] tabular-nums text-white/65">{elapsed}</span>
          <ConnectionBadge state={badge} />
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const qs = config.sessionId ? `?s=${config.sessionId}` : ''
              void shareSessionLink({
                path: `/share/live/${config.teacherId}${qs}`,
                title: `Live Class with ${config.teacherName} · Empirica`,
                text: `Join ${config.teacherName}'s live classroom on Empirica:`,
              })
            }}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11.5px] font-medium text-white/75 transition-colors hover:bg-white/5"
            title="Share session link (WhatsApp preview banner)"
          >
            <Share2 size={13} />
            <span className="hidden sm:inline">Share</span>
          </button>
          <button
            type="button"
            onClick={() => void copyInvite()}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11.5px] font-medium text-white/70 transition-colors hover:bg-white/5"
            title="Copy invite link — any signed-in student can ask to join; you accept them (valid 48 h)"
          >
            {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Invite'}</span>
          </button>
          <RecordButton
            dark
            title={config.teacherName ? `${config.teacherName} live class` : 'Live class'}
            micTracks={() => {
              const t = sendLinks.current.get('mic')?.track
              return t && t.readyState === 'live' ? [t] : []
            }}
            onRecordingChange={(on) => setLiveRecording(on).then(() => true, () => false)}
          />
          {inviteUrl && (
            <button
              type="button"
              onClick={() => void resetInvite()}
              className="font-ui hidden rounded-lg px-2 py-1.5 text-[11px] font-medium text-white/45 transition-colors hover:bg-white/5 hover:text-white/80 md:inline-flex"
              title="Reset invite link — every invite link you shared stops working"
            >
              Reset link
            </button>
          )}
          <button
            type="button"
            onClick={() => setEndOpen(true)}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-red-200 transition-colors hover:bg-red-400/15"
          >
            <PhoneOff size={13} />
            <span className="hidden sm:inline">End class</span>
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col p-2.5 sm:p-4">
          {(deviceIssue || receiver.needsUnlock) && (
            <div className="mb-2.5 space-y-2">
              {receiver.needsUnlock && attData?.attendees.some((a) => a.micEnabled) && (
                <div className="font-ui flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-2.5 text-[12px] text-emerald-100">
                  <span>Your browser blocked student audio. Unlock it to hear a granted student.</span>
                  <button
                    type="button"
                    onClick={() => void receiver.unlock()}
                    className="font-ui shrink-0 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-emerald-950 transition-colors hover:bg-emerald-300"
                  >
                    Tap to hear
                  </button>
                </div>
              )}
              {deviceIssue && (
                <DeviceIssueBanner
                  issue={deviceIssue}
                  onDismiss={() => setDeviceIssue(null)}
                  onRetry={() => {
                    setDeviceIssue(null)
                    if (deviceIssue.kind === 'microphone') void toggleMic()
                    else if (deviceIssue.kind === 'screen') void toggleScreen()
                    else void toggleCamera()
                  }}
                />
              )}
            </div>
          )}

          {notice && (
            <div className="font-ui mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2.5 text-[12px] text-amber-100">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
                <X size={14} />
              </button>
            </div>
          )}

          <div className="relative min-h-0 flex-1">
            <div className="relative isolate h-full min-h-[240px] overflow-hidden rounded-2xl border border-white/10 bg-[#0c0a09] shadow-2xl">
              <video
                ref={stageVideoRef}
                autoPlay
                muted
                playsInline
                className={cn('absolute inset-0 h-full w-full', screenOn ? 'object-contain' : 'object-cover', !showStageVideo && 'hidden')}
              />
              {!showStageVideo && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#2b211b_0%,#0c0a09_70%)] p-6 text-center">
                  <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/60">
                    <Video size={28} />
                  </span>
                  <p className="font-ui text-[15px] font-semibold text-white/90">You are not on camera</p>
                  <p className="font-ui mt-1 max-w-xs text-[12.5px] leading-relaxed text-white/45">
                    Turn on your camera or share your screen from the toolbar below. Students only see this stage.
                  </p>
                </div>
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/55 to-transparent" />
              {(screenOn || camOn) && (
                <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white/85 backdrop-blur">
                  {screenOn ? 'Screen share' : 'Camera'}
                </span>
              )}
              {screenOn && camOn && (
                <div className="absolute right-3 bottom-3 w-28 overflow-hidden rounded-xl border border-white/20 bg-black shadow-xl sm:w-40">
                  <video ref={pipVideoRef} autoPlay muted playsInline className="aspect-video h-full w-full object-cover" />
                </div>
              )}
            </div>

            <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
              {!micOn && (
                <span className="font-ui inline-flex items-center gap-1.5 rounded-full border border-red-400/25 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-red-200 backdrop-blur">
                  <MicOff size={11} /> Mic off
                </span>
              )}
              {screenOn && (
                <span className="font-ui inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-white/80 backdrop-blur">
                  <MonitorUp size={11} /> Screen live
                </span>
              )}
            </div>
          </div>

          <TeacherToolbar
            micOn={micOn}
            cameraOn={camOn}
            screenOn={screenOn}
            attendeeCount={attendeeCount}
            waitingCount={waitingCount}
            handCount={handCount}
            onMic={() => void toggleMic()}
            onCamera={() => void toggleCamera()}
            onScreen={() => void toggleScreen()}
            onIpadShare={() => setNotice('On this stage, iPad screen share is the Share screen button — no broadcaster app is needed.')}
            showIpadShare={false}
            onAttendees={() => setDrawerOpen((v) => !v)}
            onFullscreen={() => void toggleFullscreen()}
          />
        </main>

        <AttendeesDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          attendees={attData?.attendees ?? []}
          waiting={attData?.waiting ?? []}
          loading={attLoading}
          error={attError}
          busyIdentity={busyIdentity}
          onRefresh={() => void refreshAttendees()}
          onGrant={grantMic}
          onRevoke={revokeMic}
          onMute={muteAttendee}
          onAcceptWaiting={acceptWaiting}
          onDeclineWaiting={declineWaiting}
        />
      </div>

      {endOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#17120f] p-5 shadow-2xl">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-400/10 text-red-300">
              <PhoneOff size={18} />
            </span>
            <h2 className="mt-3 text-[18px] font-semibold text-white">End the class?</h2>
            <p className="font-ui mt-1 text-[12.5px] leading-relaxed text-white/50">
              Every student will be disconnected immediately. The room can be started again later.
            </p>
            {endError && (
              <p className="font-ui mt-3 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2 text-[12px] text-red-200">
                {endError}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setEndOpen(false)}
                disabled={ending}
                className="font-ui flex-1 rounded-xl border border-white/15 py-2.5 text-[12.5px] font-semibold text-white/75 transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                Keep teaching
              </button>
              <button
                type="button"
                onClick={() => void endClass()}
                disabled={ending}
                className="font-ui flex-1 rounded-xl bg-red-400 py-2.5 text-[12.5px] font-bold text-red-950 transition-colors hover:bg-red-300 disabled:opacity-60"
              >
                {ending ? 'Ending…' : 'End class'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    /* browsers can reject fullscreen; the rest of the classroom still works */
  }
}
