import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useAudioPlayback,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useRoomContext,
  useTracks,
  VideoTrack,
} from '@livekit/components-react'
import { RoomEvent, Track, type LocalTrackPublication } from 'livekit-client'
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Crown,
  Hand,
  Maximize,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  Share2,
  ShieldCheck,
  Tablet,
  Users,
  Video,
  VideoOff,
  VolumeX,
  X,
} from 'lucide-react'
import {
  createScreenIngress,
  endLiveClass,
  getLiveToken,
  leaveLiveRoomBeacon,
  sendLiveUsagePing,
  acceptWaitingStudent,
  declineWaitingStudent,
  listAttendees,
  muteStudent,
  setStudentMicPermission,
  stopScreenIngress,
  studentClassLink,
  type LiveAttendee,
  type LiveTokenResponse,
  type ScreenIngress,
  type WaitingStudent,
} from '../../lib/livekitApi'
import {
  describeDeviceError,
  describeMediaDeviceFailure,
  mediaKindToIssueKind,
  type DeviceIssue,
} from '../../lib/livekitErrors'
import { canUseNativeScreenShare, isTeacherScreenParticipant } from '../../lib/livekitHelpers'
import { useSessionTimer } from '../../lib/useSessionTimer'
import { useToastStore } from '../../store/toastStore'
import { api } from '../../lib/api'
import RecordButton from '../RecordButton'
import { cn } from '../../lib/cn'
import ConnectionBadge from './ConnectionBadge'
import DeviceIssueBanner from './DeviceIssueBanner'
import LiveStage from './LiveStage'
import { shareSessionLink } from '../../lib/share'

type JoinMode = 'av' | 'muted'

export default function TeacherLiveRoom() {
  const [session, setSession] = useState<LiveTokenResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [joinMode, setJoinMode] = useState<JoinMode | null>(null)
  const [deviceIssue, setDeviceIssue] = useState<DeviceIssue | null>(null)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [speakerAudio, setSpeakerAudio] = useState<{
    canPlay: boolean
    start: () => Promise<void>
  } | null>(null)
  const [leaveReason, setLeaveReason] = useState<number | null>(null)
  const navigate = useNavigate()

  const loadToken = useCallback(async () => {
    setLoadError(null)
    try {
      setSession(await getLiveToken({ role: 'teacher' }))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not start the classroom.')
    }
  }, [])

  useEffect(() => {
    void loadToken()
  }, [loadToken])

  if (leaveReason !== null) {
    return (
      <FullScreenCard
        icon={<PhoneOff size={26} />}
        title="Class disconnected"
        body="You have left the classroom. Rejoining creates a fresh connection; students already in the room will see you return."
        primary={{ label: 'Rejoin class', onClick: () => window.location.reload() }}
        secondary={{ label: 'Back to Teacher Room', onClick: () => navigate('/teacher/room') }}
      />
    )
  }

  if (loadError) {
    return (
      <FullScreenCard
        icon={<AlertTriangle size={26} />}
        title="Live classroom unavailable"
        body={loadError}
        primary={{ label: 'Try again', onClick: () => void loadToken() }}
        secondary={{ label: 'Back to Teacher Room', onClick: () => navigate('/teacher/room') }}
      />
    )
  }

  if (!session) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0b0908] p-6 text-white">
        <div className="flex flex-col items-center gap-3">
          <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
          <p className="font-ui text-[13px] text-white/55">Preparing your classroom…</p>
        </div>
      </div>
    )
  }

  if (!joinMode) {
    return <TeacherPrejoin session={session} onJoin={setJoinMode} onBack={() => navigate('/teacher/room')} />
  }

  return (
    <>
      <LiveKitRoom
        token={session.token}
        serverUrl={session.wsUrl}
        connect
        audio={joinMode === 'av'}
        video={joinMode === 'av'}
        options={{
          adaptiveStream: true,
          dynacast: true,
          disconnectOnPageLeave: true,
          publishDefaults: {
            simulcast: true,
            videoCodec: 'vp8',
            dtx: true,
            red: true,
            videoEncoding: {
              maxBitrate:
                session.maxBitrateBps ?? (session.maxVideoQuality === '1080p' ? 1_600_000 : 900_000),
              maxFramerate: 30,
            },
            screenShareEncoding: {
              maxBitrate:
                session.maxBitrateBps ?? (session.maxVideoQuality === '1080p' ? 1_600_000 : 900_000),
              maxFramerate: 15,
            },
          },
          videoCaptureDefaults: {
            resolution:
              session.maxVideoQuality === '1080p'
                ? { width: 1920, height: 1080, frameRate: 30 }
                : { width: 1280, height: 720, frameRate: 30 },
          },
          audioCaptureDefaults: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }}
        onMediaDeviceFailure={(failure, kind) =>
          setDeviceIssue(describeMediaDeviceFailure(failure, mediaKindToIssueKind(kind)))
        }
        onError={(error) => setConnectionError(error.message)}
        onDisconnected={(reason) => setLeaveReason(reason ?? null)}
        className="min-h-[100dvh]"
      >
        <RoomAudioRenderer />
        <TeacherRoomInner
          session={session}
          deviceIssue={deviceIssue}
          setDeviceIssue={setDeviceIssue}
          connectionError={connectionError}
          speakerAudio={speakerAudio}
        />
      </LiveKitRoom>

      {/* Hidden second connection: hears only the single approved speaker. */}
      {session.speakerToken && (
        <TeacherSpeakerListener
          token={session.speakerToken}
          wsUrl={session.wsUrl}
          onAudioState={setSpeakerAudio}
        />
      )}
    </>
  )
}

function TeacherSpeakerListener({
  token,
  wsUrl,
  onAudioState,
}: {
  token: string
  wsUrl: string
  onAudioState: (state: { canPlay: boolean; start: () => Promise<void> }) => void
}) {
  const warned = useRef(false)

  return (
    <LiveKitRoom
      token={token}
      serverUrl={wsUrl}
      connect
      audio={false}
      video={false}
      options={{ adaptiveStream: true, dynacast: true }}
      onError={() => {
        if (warned.current) return
        warned.current = true
        useToastStore
          .getState()
          .push('Speaker audio connection failed. Student audio may be unavailable.', 'err')
      }}
      className="hidden"
    >
      <RoomAudioRenderer />
      <SpeakerAudioBridge onAudioState={onAudioState} />
    </LiveKitRoom>
  )
}

/** Surfaces the autoplay-unlock state for the hidden side-room listener. */
function SpeakerAudioBridge({
  onAudioState,
}: {
  onAudioState: (state: { canPlay: boolean; start: () => Promise<void> }) => void
}) {
  const { canPlayAudio, startAudio } = useAudioPlayback()
  const startRef = useRef(startAudio)
  startRef.current = startAudio

  useEffect(() => {
    onAudioState({ canPlay: canPlayAudio, start: () => startRef.current() })
  }, [canPlayAudio, onAudioState])

  return null
}

function TeacherPrejoin({
  session,
  onJoin,
  onBack,
}: {
  session: LiveTokenResponse
  onJoin: (mode: JoinMode) => void
  onBack: () => void
}) {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#0b0908] p-5 text-white">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-[#8a6242]/20 blur-3xl" />
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#8a6242]/25 text-[#e3b98f]">
            <Crown size={20} />
          </span>
          <div className="min-w-0">
            <p className="font-ui text-[11px] font-bold tracking-[0.12em] text-white/40 uppercase">Teacher studio</p>
            <h1 className="truncate text-[22px] font-semibold">{session.teacherName}</h1>
          </div>
        </div>

        <div className="mt-5 space-y-2 rounded-xl border border-white/10 bg-black/20 p-3.5">
          <Row label="Room" value={session.roomName} mono />
          <Row label="Privacy" value="Students are hidden from each other" />
          <Row label="Your access" value="Host · camera, mic, screen share" />
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" />
          <p className="font-ui text-[12px] leading-relaxed text-emerald-100/75">
            Student identities are never exposed to other students. Their presence is only visible in your
            Attendees drawer, through the server.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onJoin('av')}
          className="font-ui mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#d4a27a] py-3 text-[13.5px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f]"
        >
          <Video size={16} /> Start camera &amp; microphone
        </button>
        <button
          type="button"
          onClick={() => onJoin('muted')}
          className="font-ui mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-3 text-[13px] font-semibold text-white/80 transition-colors hover:bg-white/5"
        >
          <MicOff size={15} /> Join muted
        </button>
        <button
          type="button"
          onClick={onBack}
          className="font-ui mt-3 w-full text-center text-[11.5px] text-white/35 transition-colors hover:text-white/60"
        >
          Back to Teacher Room
        </button>
      </div>
    </div>
  )
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="font-ui text-[11px] text-white/35">{label}</span>
      <span className={cn('font-ui text-right text-[11.5px] text-white/75', mono && 'font-mono text-[10.5px]')}>
        {value}
      </span>
    </div>
  )
}

function TeacherRoomInner({
  session,
  deviceIssue,
  setDeviceIssue,
  connectionError,
  speakerAudio,
}: {
  session: LiveTokenResponse
  deviceIssue: DeviceIssue | null
  setDeviceIssue: (issue: DeviceIssue | null) => void
  connectionError: string | null
  speakerAudio: { canPlay: boolean; start: () => Promise<void> } | null
}) {
  const room = useRoomContext()
  const connectionState = useConnectionState()
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant()
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare], { room })
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()

  const [startedAt] = useState(() => Date.now())
  const elapsed = useSessionTimer(startedAt)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [endOpen, setEndOpen] = useState(false)
  const [ending, setEnding] = useState(false)
  const [endError, setEndError] = useState<string | null>(null)
  const [ipadShareOpen, setIpadShareOpen] = useState(false)
  const [ingress, setIngress] = useState<ScreenIngress | null>(null)
  const [ingressLoading, setIngressLoading] = useState(false)
  const [ingressError, setIngressError] = useState<string | null>(null)
  const [copiedIngressField, setCopiedIngressField] = useState<'url' | 'key' | null>(null)

  const localTracks = tracks.filter((track) => track.participant.isLocal)
  const screenTrack = isScreenShareEnabled
    ? localTracks.find((track) => track.source === Track.Source.ScreenShare)
    : undefined
  const ingressTrack = tracks.find(
    (track) => !track.participant.isLocal && isTeacherScreenParticipant(track.participant),
  )
  const cameraTrack = isCameraEnabled
    ? localTracks.find((track) => track.source === Track.Source.Camera)
    : undefined
  const stageTrack = screenTrack ?? ingressTrack ?? cameraTrack ?? null
  const isScreenLive = Boolean(screenTrack || ingressTrack)

  const attendees = useTeacherAttendees()

  useEffect(() => {
    const onDeviceError = (error: Error) => {
      setDeviceIssue(describeDeviceError(error, 'camera'))
    }
    room.on(RoomEvent.MediaDevicesError, onDeviceError)
    return () => {
      room.off(RoomEvent.MediaDevicesError, onDeviceError)
    }
  }, [room, setDeviceIssue])

  // Real runtime 720p/1080p cap enforcement: validate captured dimensions and
  // auto-downscale any camera or screen-share stream exceeding the plan limit.
  useEffect(() => {
    const capHeight = session.maxHeight ?? (session.maxVideoQuality === '1080p' ? 1080 : 720)
    const capWidth = Math.round((capHeight * 16) / 9)
    const capBitrateBps = session.maxBitrateBps ?? (capHeight <= 720 ? 900_000 : 1_600_000)

    const enforceTrackCap = async (pub: LocalTrackPublication) => {
      if (pub.kind !== Track.Kind.Video || !pub.track) return
      const mediaTrack = pub.track.mediaStreamTrack
      if (!mediaTrack) return
      const settings = mediaTrack.getSettings()
      const rawHeight = Number(settings.height || 0)
      const isScreen = pub.source === Track.Source.ScreenShare

      if (rawHeight > capHeight) {
        try {
          await mediaTrack.applyConstraints({
            width: { max: capWidth },
            height: { max: capHeight },
            frameRate: { max: isScreen ? 15 : 30 },
          })
        } catch {
          // Some display-capture implementations reject applyConstraints; WebRTC
          // sender scaling below still forces the encoded stream down cleanly.
        }
        const sender = pub.track.sender
        if (sender && typeof sender.getParameters === 'function') {
          try {
            const params = sender.getParameters()
            if (Array.isArray(params.encodings) && params.encodings.length > 0) {
              const scaleDown = Math.max(1, rawHeight / capHeight)
              params.encodings = params.encodings.map((enc) => ({
                ...enc,
                scaleResolutionDownBy: Math.max(enc.scaleResolutionDownBy ?? 1, scaleDown),
                maxBitrate: Math.min(enc.maxBitrate ?? capBitrateBps, capBitrateBps),
              }))
              await sender.setParameters(params)
            }
          } catch {
            // Browser rejected dynamic parameter mutation.
          }
        }
        setNotice(
          `${isScreen ? 'Screen share' : 'Camera'} (${rawHeight}p) automatically downscaled to ${capHeight}p per your plan limit.`,
        )
        void sendLiveUsagePing({
          roomName: session.roomName,
          durationSec: 0,
          participants: Math.max(1, room.remoteParticipants.size + 1),
          quality: `${capHeight}p`,
          downscaledFromHeight: rawHeight,
          sourceLabel: isScreen ? 'screen' : 'camera',
        }).catch(() => {})
        return
      }

      const sender = pub.track.sender
      if (sender && typeof sender.getParameters === 'function') {
        try {
          const params = sender.getParameters()
          if (Array.isArray(params.encodings) && params.encodings.length > 0) {
            params.encodings = params.encodings.map((enc) => ({
              ...enc,
              maxBitrate: Math.min(enc.maxBitrate ?? capBitrateBps, capBitrateBps),
            }))
            await sender.setParameters(params)
          }
        } catch {
          // Ignore sender update refusal on codecs/browsers that lock encodings.
        }
      }
    }

    const onLocalPublished = (pub: LocalTrackPublication) => {
      void enforceTrackCap(pub)
    }
    room.localParticipant.trackPublications.forEach((pub) => {
      void enforceTrackCap(pub)
    })
    room.on(RoomEvent.LocalTrackPublished, onLocalPublished)
    return () => {
      room.off(RoomEvent.LocalTrackPublished, onLocalPublished)
    }
  }, [room, session.maxBitrateBps, session.maxHeight, session.maxVideoQuality, session.roomName, setNotice])

  // Report live classroom usage every 30s so Admin Cashflow reflects real minutes & egress.
  useEffect(() => {
    const capHeight = session.maxHeight ?? (session.maxVideoQuality === '1080p' ? 1080 : 720)
    const capBitrateBps = session.maxBitrateBps ?? (capHeight <= 720 ? 900_000 : 1_600_000)
    const ping = () => {
      const participants = Math.max(1, room.remoteParticipants.size + 1)
      let videoActive = false
      room.localParticipant.trackPublications.forEach((pub) => {
        if (pub.kind === Track.Kind.Video && !pub.isMuted) videoActive = true
      })
      const bytesPerSecPerParticipant = videoActive ? Math.round(capBitrateBps / 8) : 6_000
      const bytesEstimated = bytesPerSecPerParticipant * 30 * participants
      void sendLiveUsagePing({
        roomName: session.roomName,
        durationSec: 30,
        participants,
        bytesEstimated,
        quality: session.maxVideoQuality ?? `${capHeight}p`,
      }).catch(() => {})
    }
    const id = window.setInterval(ping, 30_000)
    return () => window.clearInterval(id)
  }, [room, session.maxBitrateBps, session.maxHeight, session.maxVideoQuality, session.roomName])

  // Record host departure when leaving without pressing End so the 15-min absence timer runs.
  useEffect(() => {
    const onHide = () => leaveLiveRoomBeacon()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      leaveLiveRoomBeacon()
    }
  }, [])

  const toggleMic = async () => {
    setDeviceIssue(null)
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)
    } catch (error) {
      setDeviceIssue(describeDeviceError(error, 'microphone'))
    }
  }

  const toggleCamera = async () => {
    setDeviceIssue(null)
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled)
    } catch (error) {
      setDeviceIssue(describeDeviceError(error, 'camera'))
    }
  }

  const openIpadShare = async () => {
    setIpadShareOpen(true)
    setIngressError(null)
    if (ingress) return
    setIngressLoading(true)
    try {
      setIngress(await createScreenIngress())
    } catch (error) {
      setIngressError(
        error instanceof Error
          ? error.message
          : 'Could not create the iPad screen-share bridge. Is Ingress enabled on your LiveKit project?',
      )
    } finally {
      setIngressLoading(false)
    }
  }

  const stopIpadShare = async () => {
    setIngressLoading(true)
    setIngressError(null)
    try {
      await stopScreenIngress()
      setIngress(null)
      setIpadShareOpen(false)
      setNotice('iPad screen share stopped.')
    } catch (error) {
      setIngressError(error instanceof Error ? error.message : 'Could not stop the iPad screen share.')
    } finally {
      setIngressLoading(false)
    }
  }

  const toggleScreen = async () => {
    setDeviceIssue(null)
    setNotice(null)
    if (!canUseNativeScreenShare()) {
      void openIpadShare()
      return
    }
    const capHeight = session.maxHeight ?? (session.maxVideoQuality === '1080p' ? 1080 : 720)
    const capWidth = Math.round((capHeight * 16) / 9)
    const capBitrate = session.maxBitrateBps ?? (capHeight <= 720 ? 900_000 : 1_600_000)
    try {
      await localParticipant.setScreenShareEnabled(
        !isScreenShareEnabled,
        { audio: true, resolution: { width: capWidth, height: capHeight, frameRate: 15 } },
        { simulcast: false, screenShareEncoding: { maxBitrate: capBitrate, maxFramerate: 15 } },
      )
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      if (name === 'NotAllowedError' || name === 'AbortError') {
        setNotice('Screen share was canceled. Choose a screen, window, or tab to broadcast.')
        return
      }
      if (name === 'NotSupportedError' || name === 'DeviceUnsupportedError') {
        void openIpadShare()
        return
      }
      setDeviceIssue(describeDeviceError(error, 'screen'))
    }
  }

  const copyIngressValue = async (field: 'url' | 'key') => {
    if (!ingress) return
    const value = field === 'url' ? ingress.url : ingress.streamKey
    try {
      await navigator.clipboard.writeText(value)
      setCopiedIngressField(field)
      window.setTimeout(() => setCopiedIngressField(null), 1800)
    } catch {
      setIngressError('Could not copy. Select the text manually and copy it.')
    }
  }

  // Invite link: any signed-in student account can ask to join (you accept
  // them). Signed by the server, valid 48 h, killed by "Reset invite link".
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  useEffect(() => {
    api<{ inviteUrl: string }>('/api/teacher/invites/live')
      .then((r) => setInviteUrl(r.inviteUrl))
      .catch(() => setInviteUrl(null))
  }, [])
  const copyInvite = async () => {
    const link = inviteUrl ?? studentClassLink(session.roomName)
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

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0b0908] text-white">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-3 sm:px-5">
        <span className="hidden h-2 w-2 shrink-0 rounded-full bg-emerald-400 sm:block" />
        <div className="min-w-0">
          <p className="font-ui truncate text-[12.5px] font-semibold">Live classroom</p>
          <p className="font-ui truncate text-[10.5px] text-white/35">{session.teacherName}</p>
        </div>

        <div className="mx-2 hidden h-5 w-px bg-white/10 sm:block" />
        <div className="hidden items-center gap-2 sm:flex">
          <span className="font-mono text-[12px] tabular-nums text-white/65">{elapsed}</span>
          <ConnectionBadge state={connectionState} />
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const tid =
                session.teacherId ||
                Number(session.roomName.match(/^empirica-room-(\d+)$/)?.[1] || 0)
              const qs = session.sessionId ? `?s=${session.sessionId}` : ''
              void shareSessionLink({
                path: tid > 0 ? `/share/live/${tid}${qs}` : `/app/live/student/${encodeURIComponent(session.roomName)}`,
                title: `Live Class with ${session.teacherName} · Empirica`,
                text: `Join ${session.teacherName}'s live classroom on Empirica:`,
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
            onClick={copyInvite}
            className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11.5px] font-medium text-white/70 transition-colors hover:bg-white/5"
            title="Copy invite link — any signed-in student can ask to join; you accept them (valid 48 h)"
          >
            {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Invite'}</span>
          </button>
          <RecordButton
            dark
            title={session.teacherName ? `${session.teacherName} live class` : 'Live class'}
            micTracks={() => {
              const out: MediaStreamTrack[] = []
              for (const pub of localParticipant.audioTrackPublications.values()) {
                const t = pub.track?.mediaStreamTrack
                if (t && t.readyState === 'live') out.push(t)
              }
              return out
            }}
            onRecordingChange={(on) =>
              api('/api/livekit/recording', { method: 'POST', body: JSON.stringify({ on }) }).then(
                () => true,
                () => false,
              )
            }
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
          {(deviceIssue || connectionError) && (
            <div className="mb-2.5 space-y-2">
              {connectionError && (
                <div className="font-ui flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-400/10 px-3 py-2.5 text-[12px] text-red-100">
                  <AlertTriangle size={14} /> Connection issue: {connectionError}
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

          {speakerAudio &&
            !speakerAudio.canPlay &&
            attendees.data?.attendees.some((attendee) => attendee.micEnabled) && (
            <div className="font-ui mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-2.5 text-[12px] text-emerald-100">
              <span>Your browser blocked student audio. Unlock it to hear a granted student.</span>
              <button
                type="button"
                onClick={() => void speakerAudio.start()}
                className="font-ui shrink-0 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-emerald-950 transition-colors hover:bg-emerald-300"
              >
                Tap to hear
              </button>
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
            <LiveStage
              trackRef={stageTrack}
              title={isCameraEnabled ? 'Camera starting…' : 'You are not on camera'}
              hint="Turn on your camera or share your screen from the toolbar below. Students only see this stage."
              fit={isScreenLive ? 'contain' : 'cover'}
              screen={isScreenLive}
              className="h-full min-h-[240px]"
            >
              {isScreenLive && cameraTrack && (
                <div className="absolute right-3 bottom-3 w-28 overflow-hidden rounded-xl border border-white/20 bg-black shadow-xl sm:w-40">
                  <VideoTrack trackRef={cameraTrack} className="aspect-video h-full w-full object-cover" />
                </div>
              )}
            </LiveStage>

            <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
              {!isMicrophoneEnabled && (
                <span className="font-ui inline-flex items-center gap-1.5 rounded-full border border-red-400/25 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-red-200 backdrop-blur">
                  <MicOff size={11} /> Mic off
                </span>
              )}
              {isScreenLive && (
                <span className="font-ui inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-white/80 backdrop-blur">
                  <MonitorUp size={11} /> {ingressTrack ? 'iPad screen live' : 'Screen live'}
                </span>
              )}
            </div>
          </div>

          <TeacherToolbar
            micOn={isMicrophoneEnabled}
            cameraOn={isCameraEnabled}
            screenOn={isScreenLive}
            attendeeCount={attendees.data?.attendees.length ?? 0}
            waitingCount={attendees.waitingCount}
            handCount={attendees.handCount}
            onMic={() => void toggleMic()}
            onCamera={() => void toggleCamera()}
            onScreen={() => (ingressTrack ? void stopIpadShare() : void toggleScreen())}
            onIpadShare={() => void openIpadShare()}
            onAttendees={() => setDrawerOpen((value) => !value)}
            onFullscreen={() => void toggleFullscreen()}
          />
        </main>

        <AttendeesDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          attendees={attendees.data?.attendees ?? []}
          waiting={attendees.data?.waiting ?? []}
          loading={attendees.loading}
          error={attendees.error}
          busyIdentity={attendees.busyIdentity}
          onRefresh={() => void attendees.refresh()}
          onGrant={(attendee) => void attendees.grantMic(attendee)}
          onRevoke={(attendee) => void attendees.revokeMic(attendee)}
          onMute={(attendee) => void attendees.mute(attendee)}
          onAcceptWaiting={(student) => void attendees.acceptWaiting(student)}
          onDeclineWaiting={(student) => void attendees.declineWaiting(student)}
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

      {ipadShareOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#17120f] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#d4a27a]/15 text-[#e3b98f]">
                <MonitorUp size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[18px] font-semibold text-white">Share your iPad screen</h2>
                <p className="font-ui mt-1 text-[11.5px] leading-relaxed text-white/45">
                  Safari on iPadOS does not provide browser screen capture. Use an RTMP broadcaster
                  with ReplayKit screen capture and send it into this classroom.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIpadShareOpen(false)}
                aria-label="Close iPad screen share"
                className="rounded-lg p-1.5 text-white/35 transition-colors hover:bg-white/5 hover:text-white/70"
              >
                <X size={15} />
              </button>
            </div>

            {ingressError && (
              <div className="font-ui mt-4 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-400/10 p-3 text-[11.5px] leading-relaxed text-red-100">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>{ingressError}</span>
              </div>
            )}

            {ingressLoading && !ingress ? (
              <div className="flex flex-col items-center gap-2 py-10">
                <span className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-white/70" />
                <p className="font-ui text-[11.5px] text-white/40">Creating RTMP details…</p>
              </div>
            ) : ingress ? (
              <>
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="font-ui mb-1 text-[10px] font-bold tracking-[0.08em] text-white/35 uppercase">
                      RTMP server URL
                    </p>
                    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/25 p-2.5">
                      <code className="min-w-0 flex-1 break-all font-mono text-[10.5px] text-white/70">
                        {ingress.url}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyIngressValue('url')}
                        aria-label="Copy RTMP URL"
                        className="shrink-0 rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/5 hover:text-white/80"
                      >
                        {copiedIngressField === 'url' ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="font-ui mb-1 text-[10px] font-bold tracking-[0.08em] text-white/35 uppercase">
                      Stream key
                    </p>
                    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/25 p-2.5">
                      <code className="min-w-0 flex-1 break-all font-mono text-[10.5px] text-white/70">
                        {ingress.streamKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyIngressValue('key')}
                        aria-label="Copy stream key"
                        className="shrink-0 rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/5 hover:text-white/80"
                      >
                        {copiedIngressField === 'key' ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  className={cn(
                    'font-ui mt-3 flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[11px] font-semibold',
                    ingressTrack
                      ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'
                      : 'border-amber-400/25 bg-amber-400/10 text-amber-100',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      ingressTrack ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse',
                    )}
                  />
                  {ingressTrack ? 'Screen feed is live' : 'Waiting for the broadcaster to start'}
                </div>

                <ol className="font-ui mt-4 list-decimal space-y-1.5 pl-4 text-[11.5px] leading-relaxed text-white/55">
                  <li>Install Larix Broadcaster (or another RTMP app with ReplayKit screen capture) on the iPad.</li>
                  <li>Create an RTMP connection using the URL and stream key above.</li>
                  <li>Start the broadcast from Control Center, then return to this classroom tab.</li>
                  <li>Keep this tab open. The screen appears on the teacher stage automatically.</li>
                </ol>
                <p className="font-ui mt-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[10.5px] leading-relaxed text-white/35">
                  The stream key is a secret. Do not share it. For a browser-only screen share without
                  installing an app, use a desktop or laptop.
                </p>

                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void stopIpadShare()}
                    disabled={ingressLoading}
                    className="font-ui flex-1 rounded-xl border border-red-400/25 bg-red-400/10 py-2.5 text-[12px] font-semibold text-red-200 transition-colors hover:bg-red-400/15 disabled:opacity-50"
                  >
                    {ingressLoading ? 'Stopping…' : 'Stop iPad share'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIpadShareOpen(false)}
                    className="font-ui flex-1 rounded-xl border border-white/15 py-2.5 text-[12px] font-semibold text-white/70 transition-colors hover:bg-white/5"
                  >
                    Close
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}

function TeacherToolbar({
  micOn,
  cameraOn,
  screenOn,
  attendeeCount,
  waitingCount,
  handCount,
  onMic,
  onCamera,
  onScreen,
  onIpadShare,
  onAttendees,
  onFullscreen,
}: {
  micOn: boolean
  cameraOn: boolean
  screenOn: boolean
  attendeeCount: number
  waitingCount: number
  handCount: number
  onMic: () => void
  onCamera: () => void
  onScreen: () => void
  onIpadShare: () => void
  onAttendees: () => void
  onFullscreen: () => void
}) {
  return (
    <div className="mt-3 flex shrink-0 items-center justify-center gap-1.5 sm:gap-2">
      <ControlButton
        label={micOn ? 'Mute microphone' : 'Unmute microphone'}
        active={micOn}
        danger={!micOn}
        icon={micOn ? <Mic size={18} /> : <MicOff size={18} />}
        onClick={onMic}
      />
      <ControlButton
        label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
        active={cameraOn}
        danger={!cameraOn}
        icon={cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
        onClick={onCamera}
      />
      <ControlButton
        label={screenOn ? 'Stop screen share' : 'Share screen'}
        active={screenOn}
        icon={screenOn ? <MonitorOff size={18} /> : <MonitorUp size={18} />}
        onClick={onScreen}
        accent
      />
      <ControlButton
        label="iPad / RTMP screen share"
        icon={<Tablet size={18} />}
        onClick={onIpadShare}
      />
      <span className="mx-1 h-7 w-px bg-white/10" />
      <ControlButton
        label="Show attendees"
        icon={<Users size={18} />}
        badge={attendeeCount + waitingCount > 0 ? attendeeCount + waitingCount : undefined}
        pulse={handCount > 0 || waitingCount > 0}
        onClick={onAttendees}
      />
      <ControlButton label="Fullscreen" icon={<Maximize size={18} />} onClick={onFullscreen} />
    </div>
  )
}

function ControlButton({
  label,
  icon,
  active,
  danger,
  accent,
  badge,
  pulse,
  onClick,
}: {
  label: string
  icon: ReactNode
  active?: boolean
  danger?: boolean
  accent?: boolean
  badge?: number
  pulse?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        'relative flex h-11 w-11 items-center justify-center rounded-full border transition-all sm:h-12 sm:w-12',
        accent
          ? active
            ? 'border-[#d4a27a]/60 bg-[#d4a27a] text-[#1b120c]'
            : 'border-[#d4a27a]/25 bg-[#d4a27a]/10 text-[#e3b98f] hover:bg-[#d4a27a]/20'
          : active
            ? 'border-white/15 bg-white/10 text-white hover:bg-white/15'
            : danger
              ? 'border-red-400/20 bg-red-400/10 text-red-300 hover:bg-red-400/15'
              : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white',
      )}
    >
      {icon}
      {badge !== undefined && (
        <span
          className={cn(
            'absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold',
            pulse ? 'bg-amber-400 text-amber-950' : 'bg-[#d4a27a] text-[#1b120c]',
          )}
        >
          {badge}
        </span>
      )}
    </button>
  )
}

function AttendeesDrawer({
  open,
  onClose,
  attendees,
  waiting,
  loading,
  error,
  busyIdentity,
  onRefresh,
  onGrant,
  onRevoke,
  onMute,
  onAcceptWaiting,
  onDeclineWaiting,
}: {
  open: boolean
  onClose: () => void
  attendees: LiveAttendee[]
  waiting: WaitingStudent[]
  loading: boolean
  error: string | null
  busyIdentity: string | null
  onRefresh: () => void
  onGrant: (attendee: LiveAttendee) => void
  onRevoke: (attendee: LiveAttendee) => void
  onMute: (attendee: LiveAttendee) => void
  onAcceptWaiting: (student: WaitingStudent) => void
  onDeclineWaiting: (student: WaitingStudent) => void
}) {
  if (!open) return null

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[2px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Attendees"
        className="fixed inset-y-0 right-0 z-40 flex w-[88vw] max-w-sm flex-col border-l border-white/10 bg-[#14100d] shadow-2xl lg:static lg:z-0 lg:w-[360px] lg:max-w-none lg:shadow-none"
      >
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 px-4">
          <Users size={16} className="text-white/45" />
          <h2 className="font-ui text-[13px] font-semibold text-white">Attendees</h2>
          <span className="font-ui rounded-full bg-white/10 px-2 py-0.5 text-[10.5px] font-bold text-white/65">
            {attendees.length}
          </span>
          {waiting.length > 0 && (
            <span className="font-ui rounded-full bg-amber-400/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-200">
              {waiting.length} waiting
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh attendees"
            className="ml-auto rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/5 hover:text-white/75"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendees"
            className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/5 hover:text-white/75"
          >
            <X size={15} />
          </button>
        </div>

        <div className="border-b border-white/5 px-4 py-3">
          <p className="font-ui text-[10.5px] leading-relaxed text-white/35">
            Hidden participants are visible only to you. This list comes from LiveKit’s server API — other
            students cannot see it.
          </p>
        </div>

        {error && (
          <div className="border-b border-red-400/15 bg-red-400/5 px-4 py-2.5">
            <p className="font-ui text-[11.5px] text-red-200">{error}</p>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {waiting.length > 0 && (
            <div className="mb-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] p-2.5">
              <div className="mb-2 flex items-center gap-1.5 px-0.5">
                <Clock size={12} className="text-amber-300" />
                <p className="font-ui text-[10.5px] font-bold tracking-[0.08em] text-amber-200 uppercase">
                  Waiting room
                </p>
              </div>
              <ul className="space-y-1.5">
                {waiting.map((student) => (
                  <li
                    key={student.identity}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2"
                  >
                    <span className="font-ui flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-white/70">
                      {initials(student.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-ui truncate text-[11.5px] font-semibold text-white/85">
                        {student.name}
                      </p>
                      <p className="font-ui text-[9.5px] text-white/35">
                        asked {new Date(student.requestedAt).toLocaleTimeString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyIdentity === student.identity}
                      onClick={() => onAcceptWaiting(student)}
                      className="font-ui rounded-md bg-emerald-400 px-2 py-1 text-[9.5px] font-bold text-emerald-950 transition-colors hover:bg-emerald-300 disabled:opacity-50"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={busyIdentity === student.identity}
                      onClick={() => onDeclineWaiting(student)}
                      className="font-ui rounded-md border border-white/15 px-2 py-1 text-[9.5px] font-semibold text-white/55 transition-colors hover:bg-white/5 disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {attendees.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/30">
                <Users size={20} />
              </span>
              <p className="font-ui text-[12.5px] font-semibold text-white/65">No students yet</p>
              <p className="font-ui mt-1 text-[11.5px] leading-relaxed text-white/35">
                Share the invite link. Students appear here as soon as they join, even though they are hidden
                from one another.
              </p>

            </div>
          ) : (
            <ul className="space-y-1">
              {attendees.map((attendee) => (
                <AttendeeRow
                  key={attendee.identity}
                  attendee={attendee}
                  busy={busyIdentity === attendee.identity}
                  onGrant={() => onGrant(attendee)}
                  onRevoke={() => onRevoke(attendee)}
                  onMute={() => onMute(attendee)}
                />
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  )
}

function AttendeeRow({
  attendee,
  busy,
  onGrant,
  onRevoke,
  onMute,
}: {
  attendee: LiveAttendee
  busy: boolean
  onGrant: () => void
  onRevoke: () => void
  onMute: () => void
}) {
  const statusMeta =
    attendee.status === 'live'
      ? { label: 'Live', dot: 'bg-emerald-400', text: 'text-emerald-300' }
      : attendee.status === 'joining'
        ? { label: 'Joining', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' }
        : { label: 'Reconnecting', dot: 'bg-red-400', text: 'text-red-300' }

  return (
    <li
      className={cn(
        'rounded-xl border p-2.5 transition-colors',
        attendee.handRaised
          ? 'border-amber-400/25 bg-amber-400/[0.06]'
          : 'border-transparent hover:border-white/10 hover:bg-white/[0.03]',
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="font-ui flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold text-white/70">
          {initials(attendee.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="font-ui truncate text-[12.5px] font-semibold text-white/85">{attendee.name}</p>
            {attendee.handRaised && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                <Hand size={9} /> Hand
              </span>
            )}
          </div>
          <p className="font-ui mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-white/35">
            <span className="inline-flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dot)} />
              <span className={statusMeta.text}>{statusMeta.label}</span>
            </span>
            {attendee.joinedAt && <span>joined {new Date(attendee.joinedAt).toLocaleTimeString()}</span>}
            <span className="font-mono text-[9px] text-white/20">{attendee.identity.slice(0, 10)}…</span>
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span
              className={cn(
                'font-ui rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold',
                attendee.micEnabled
                  ? 'bg-emerald-400/10 text-emerald-300'
                  : 'bg-white/5 text-white/35',
              )}
            >
              {attendee.micEnabled ? 'Mic on' : 'Mic muted'}
            </span>
            <span
              className={cn(
                'font-ui rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold',
                attendee.cameraEnabled ? 'bg-sky-400/10 text-sky-300' : 'bg-white/5 text-white/35',
              )}
            >
              {attendee.cameraEnabled ? 'Camera on' : 'Camera off'}
            </span>
            {attendee.micAllowed && (
              <span className="font-ui rounded-md bg-[#d4a27a]/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#e3b98f]">
                Can speak
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="mt-2 flex gap-1.5">
        {attendee.micAllowed ? (
          <button
            type="button"
            disabled={busy}
            onClick={onRevoke}
            className="font-ui inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 py-1.5 text-[10.5px] font-semibold text-white/65 transition-colors hover:bg-white/5 disabled:opacity-40"
          >
            <MicOff size={11} /> Revoke mic
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onGrant}
            className="font-ui inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-400/5 py-1.5 text-[10.5px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-400/10 disabled:opacity-40"
          >
            <Mic size={11} /> Allow mic
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onMute}
          className="font-ui inline-flex items-center justify-center gap-1 rounded-lg border border-red-400/20 px-2.5 py-1.5 text-[10.5px] font-semibold text-red-200 transition-colors hover:bg-red-400/10 disabled:opacity-40"
          title="Mute this student"
        >
          <VolumeX size={11} /> Mute
        </button>
      </div>
    </li>
  )
}

function useTeacherAttendees() {
  const push = useToastStore((s) => s.push)
  const [data, setData] = useState<{
    roomName: string
    attendees: LiveAttendee[]
    waiting: WaitingStudent[]
    serverTime: number
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyIdentity, setBusyIdentity] = useState<string | null>(null)
  const raisedRef = useRef<Set<string>>(new Set())
  const waitingRef = useRef<Set<string>>(new Set())
  const initializedRef = useRef(false)

  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const response = await listAttendees()
        const raised = new Set(
          response.attendees.filter((attendee) => attendee.handRaised).map((attendee) => attendee.identity),
        )
        const waiting = new Set((response.waiting ?? []).map((student) => student.identity))
        if (initializedRef.current) {
          for (const attendee of response.attendees) {
            if (attendee.handRaised && !raisedRef.current.has(attendee.identity)) {
              push(`${attendee.name} raised their hand`)
            }
          }
          for (const student of response.waiting ?? []) {
            if (!waitingRef.current.has(student.identity)) {
              push(`${student.name} is waiting to join the class`)
            }
          }
        }
        raisedRef.current = raised
        waitingRef.current = waiting
        initializedRef.current = true
        setData(response)
        setError(null)
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : 'Could not load attendees.')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [push],
  )

  // Hand-raise data packets trigger an immediate refresh; polling is the
  // fallback and keeps connection state accurate.
  useDataChannel('empirica-control', () => {
    void refresh(true)
  })

  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(true)
    }, 3000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  const runAction = useCallback(
    async (identity: string, action: () => Promise<unknown>, successMessage: string) => {
      setBusyIdentity(identity)
      try {
        await action()
        push(successMessage)
        await refresh(true)
      } catch (err) {
        push(err instanceof Error ? err.message : 'Action failed', 'err')
      } finally {
        setBusyIdentity(null)
      }
    },
    [push, refresh],
  )

  const grantMic = useCallback(
    (attendee: LiveAttendee) =>
      runAction(
        attendee.identity,
        () => setStudentMicPermission(attendee.identity, true),
        `Microphone access granted to ${attendee.name}.`,
      ),
    [runAction],
  )

  const revokeMic = useCallback(
    (attendee: LiveAttendee) =>
      runAction(
        attendee.identity,
        () => setStudentMicPermission(attendee.identity, false),
        `Microphone access revoked from ${attendee.name}.`,
      ),
    [runAction],
  )

  const mute = useCallback(
    (attendee: LiveAttendee) =>
      runAction(
        attendee.identity,
        () => muteStudent(attendee.identity),
        `${attendee.name} was muted.`,
      ),
    [runAction],
  )

  const acceptWaiting = useCallback(
    (student: WaitingStudent) =>
      runAction(
        student.identity,
        () => acceptWaitingStudent(student.identity),
        `${student.name} was admitted to the class.`,
      ),
    [runAction],
  )

  const declineWaiting = useCallback(
    (student: WaitingStudent) =>
      runAction(
        student.identity,
        () => declineWaitingStudent(student.identity),
        `${student.name}'s request was declined.`,
      ),
    [runAction],
  )

  return {
    data,
    loading,
    error,
    busyIdentity,
    refresh,
    grantMic,
    revokeMic,
    mute,
    acceptWaiting,
    declineWaiting,
    handCount: data?.attendees.filter((attendee) => attendee.handRaised).length ?? 0,
    waitingCount: data?.waiting.length ?? 0,
  }
}

function FullScreenCard({
  icon,
  title,
  body,
  primary,
  secondary,
}: {
  icon: ReactNode
  title: string
  body: string
  primary: { label: string; onClick: () => void }
  secondary?: { label: string; onClick: () => void }
}) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#0b0908] p-5 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center shadow-2xl">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-white/55">
          {icon}
        </span>
        <h1 className="mt-4 text-[20px] font-semibold">{title}</h1>
        <p className="font-ui mt-2 text-[12.5px] leading-relaxed text-white/45">{body}</p>
        <button
          type="button"
          onClick={primary.onClick}
          className="font-ui mt-5 w-full rounded-xl bg-[#d4a27a] py-2.5 text-[13px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f]"
        >
          {primary.label}
        </button>
        {secondary && (
          <button
            type="button"
            onClick={secondary.onClick}
            className="font-ui mt-2 w-full rounded-xl border border-white/15 py-2.5 text-[12.5px] font-semibold text-white/70 transition-colors hover:bg-white/5"
          >
            {secondary.label}
          </button>
        )}
      </div>
    </div>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'S'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    /* browsers can reject fullscreen; the rest of the classroom still works */
  }
}
