import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useAudioPlayback,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  type TrackReference,
} from '@livekit/components-react'
import {
  DisconnectReason,
  RoomEvent,
  Track,
  VideoQuality,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client'
import {
  AlertTriangle,
  AudioLines,
  CheckCircle2,
  Clock,
  Hand,
  Lock,
  Maximize,
  Mic,
  MicOff,
  MonitorPlay,
  PhoneOff,
  Radio,
  RefreshCw,
  ShieldCheck,
  Video,
} from 'lucide-react'
import {
  getJoinStatus,
  getSpeakerToken,
  requestJoin,
  setHandRaised as requestHandRaise,
  type JoinStatusResponse,
  type LiveTokenResponse,
  type SpeakerTokenResponse,
} from '../../lib/livekitApi'
import {
  describeMediaDeviceFailure,
  mediaKindToIssueKind,
  type DeviceIssue,
} from '../../lib/livekitErrors'
import { isTeacherScreenParticipant } from '../../lib/livekitHelpers'
import { useSessionTimer } from '../../lib/useSessionTimer'
import { cn } from '../../lib/cn'
import { useAuthStore } from '../../store/authStore'
import SecurityWatermark from '../SecurityWatermark'
import ConnectionBadge from './ConnectionBadge'
import DeviceIssueBanner from './DeviceIssueBanner'
import LiveStage from './LiveStage'
import { redeemInviteFromUrl } from '../../lib/invite'
import {
  getJoinStatus as getCfJoinStatus,
  requestJoin as requestCfJoin,
  type LiveJoinResponse,
} from '../../lib/liveApi'
import RealtimeStudentRoom from './RealtimeStudentRoom'

export default function StudentLiveRoom() {
  const { roomName = '' } = useParams()
  const [gate, setGate] = useState<JoinStatusResponse | null>(null)
  const [gateError, setGateError] = useState<string | null>(null)
  const [requesting, setRequesting] = useState(false)
  const inviteErrorRef = useRef<string | null>(null)
  const [session, setSession] = useState<LiveTokenResponse | null>(null)
  const [cfGate, setCfGate] = useState<LiveJoinResponse | null>(null)
  const [cfJoined, setCfJoined] = useState(false)
  const [joined, setJoined] = useState(false)
  const [deviceIssue, setDeviceIssue] = useState<DeviceIssue | null>(null)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [leaveReason, setLeaveReason] = useState<number | null>(null)
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  const requestAccess = useCallback(async () => {
    if (!roomName) {
      setGateError('This class link is missing a room name.')
      return
    }
    setRequesting(true)
    setGateError(null)
    try {
      // Opened from an invite link: record the grant first (once). An expired
      // invite only matters if the person has no other access.
      inviteErrorRef.current = (await redeemInviteFromUrl({ kind: 'live', room: roomName })) ?? inviteErrorRef.current
      // Provider-neutral join first (same D1 waiting room); the answer says
      // which media stage this class runs on.
      const jr = await requestCfJoin(roomName).catch(() => null)
      if (jr?.provider === 'cloudflare') {
        setCfGate(jr)
      } else {
        setGate(await requestJoin(roomName))
      }
    } catch (error) {
      setGateError(
        inviteErrorRef.current ?? (error instanceof Error ? error.message : 'Could not ask to join this class.'),
      )
    } finally {
      setRequesting(false)
    }
  }, [roomName])

  useEffect(() => {
    void requestAccess()
  }, [requestAccess])

  // Poll the waiting room while the student is not connected. Once approved
  // and the teacher is present, the server returns a short-lived join token
  // (LiveKit stage) or provider facts (Cloudflare Realtime stage).
  useEffect(() => {
    if (!roomName || joined) return
    let cancelled = false
    const poll = async () => {
      try {
        if (cfGate?.provider === 'cloudflare' || cfJoined) {
          const next = await getCfJoinStatus(roomName)
          if (!cancelled) setCfGate(next)
        } else {
          const next = await getJoinStatus(roomName)
          if (!cancelled) setGate(next)
        }
      } catch {
        /* keep the last known state; the next poll will retry */
      }
    }
    void poll()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void poll()
    }, 3000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [joined, roomName, cfGate?.provider, cfJoined])

  const enterClassroom = () => {
    if (cfGate?.provider === 'cloudflare') {
      if (cfGate.status === 'approved' && cfGate.teacherPresent) {
        setJoined(true)
        setCfJoined(true)
      }
      return
    }
    if (
      !gate ||
      gate.status !== 'approved' ||
      !gate.token ||
      !gate.wsUrl ||
      !gate.identity ||
      !gate.teacherIdentity ||
      !gate.teacherName
    )
      return
    setSession({
      token: gate.token,
      wsUrl: gate.wsUrl,
      roomName: gate.roomName,
      identity: gate.identity,
      role: 'student',
      teacherIdentity: gate.teacherIdentity,
      teacherName: gate.teacherName,
      speakerRoomName: gate.speakerRoomName,
      expiresIn: gate.expiresIn ?? 7200,
    })
    setJoined(true)
  }

  if (leaveReason !== null) {
    const ended = leaveReason === DisconnectReason.ROOM_DELETED
    return (
      <FullScreenCard
        icon={ended ? <PhoneOff size={26} /> : <RefreshCw size={26} />}
        title={ended ? 'Class ended' : 'Connection lost'}
        body={
          ended
            ? 'Your teacher ended this class. You can close this tab now.'
            : 'The classroom connection was interrupted. Rejoin to continue listening.'
        }
        primary={
          ended
            ? { label: 'Back to dashboard', onClick: () => navigate('/dashboard') }
            : { label: 'Rejoin class', onClick: () => window.location.reload() }
        }
        secondary={
          ended ? undefined : { label: 'Back to dashboard', onClick: () => navigate('/dashboard') }
        }
      />
    )
  }

  if (gateError) {
    return (
      <FullScreenCard
        icon={<Lock size={26} />}
        title="Can’t join this class"
        body={gateError}
        primary={{ label: 'Try again', onClick: () => void requestAccess() }}
        secondary={{ label: 'Back to dashboard', onClick: () => navigate('/dashboard') }}
      />
    )
  }

  if (!gate && !cfGate) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0b0908] p-6 text-white">
        <div className="flex flex-col items-center gap-3">
          <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
          <p className="font-ui text-[13px] text-white/55">Checking with your teacher…</p>
        </div>
      </div>
    )
  }

  if (cfJoined && cfGate) {
    return (
      <RealtimeStudentRoom
        roomName={roomName}
        teacherName={cfGate.teacherName || 'your teacher'}
        studentCode={user?.studentCode || user?.alias || 'Empirica'}
      />
    )
  }

  if (!session) {
    const gateView: JoinStatusResponse =
      cfGate?.provider === 'cloudflare'
        ? {
            status: cfGate.status,
            teacherPresent: cfGate.teacherPresent,
            roomName: cfGate.roomName,
            teacherName: cfGate.teacherName,
            requestedAt: cfGate.requestedAt,
            provider: 'cloudflare',
            identity: cfGate.identity,
            teacherIdentity: cfGate.teacherIdentity,
          }
        : gate!
    return (
      <StudentWaitingGate
        gate={gateView}
        requesting={requesting}
        onRequest={() => void requestAccess()}
        onEnter={enterClassroom}
        onBack={() => navigate('/dashboard')}
      />
    )
  }

  return (
    <div className="relative min-h-[100dvh]">
      <LiveKitRoom
        token={session.token}
        serverUrl={session.wsUrl}
        connect
        audio={false}
        video={false}
        options={{
          adaptiveStream: true,
          dynacast: true,
          disconnectOnPageLeave: true,
        }}
        onMediaDeviceFailure={(failure, kind) =>
          setDeviceIssue(describeMediaDeviceFailure(failure, mediaKindToIssueKind(kind)))
        }
        onError={(error) => setConnectionError(error.message)}
        onDisconnected={(reason) => setLeaveReason(reason ?? -1)}
        className="min-h-[100dvh]"
      >
        <RoomAudioRenderer />
        <StudentRoomInner
          session={session}
          deviceIssue={deviceIssue}
          setDeviceIssue={setDeviceIssue}
          connectionError={connectionError}
          studentCode={user?.studentCode || user?.alias || 'Empirica'}
        />
      </LiveKitRoom>
    </div>
  )
}

function StudentWaitingGate({
  gate,
  requesting,
  onRequest,
  onEnter,
  onBack,
}: {
  gate: JoinStatusResponse
  requesting: boolean
  onRequest: () => void
  onEnter: () => void
  onBack: () => void
}) {
  const teacherName = gate.teacherName || 'your teacher'
  const approved = gate.status === 'approved'
  // LiveKit entry needs a token; the Realtime stage enters on approval alone
  // (the socket/media gates re-check approval on the server).
  const canEnter = approved && Boolean(gate.token || gate.provider === 'cloudflare') && gate.teacherPresent
  const canRequest = gate.status === 'none' || gate.status === 'expired' || gate.status === 'declined'

  const title =
    gate.status === 'pending'
      ? `Waiting for ${teacherName}`
      : approved
        ? canEnter
          ? 'You’re approved'
          : 'Waiting for the teacher'
        : gate.status === 'declined'
          ? 'Request declined'
          : gate.status === 'expired'
            ? 'Request expired'
            : 'Ask to join this class'

  const body =
    gate.status === 'pending'
      ? 'Your request has been sent. The teacher must accept you before you can enter the classroom.'
      : approved
        ? canEnter
          ? 'Your teacher accepted you. Enter the classroom when you’re ready.'
          : `${teacherName} accepted you, but hasn’t joined the classroom yet. This page will update automatically when they do.`
        : gate.status === 'declined'
          ? `${teacherName} declined this request. You can ask again if you think this was a mistake.`
          : gate.status === 'expired'
            ? 'Your request expired before the teacher could respond. Ask to join again.'
            : 'Send a request to your teacher. You’ll wait here until they accept you.'

  const icon =
    gate.status === 'pending' ? (
      <Clock size={24} />
    ) : approved ? (
      <CheckCircle2 size={24} />
    ) : gate.status === 'declined' ? (
      <Lock size={24} />
    ) : (
      <Radio size={24} />
    )

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#0b0908] p-5 text-white">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-[#8a6242]/20 blur-3xl" />
      <div className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl backdrop-blur">
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#8a6242]/20 text-[#e3b98f]">
            {icon}
          </span>
          <p className="font-ui mt-4 text-[11px] font-bold tracking-[0.12em] text-white/35 uppercase">
            Live class
          </p>
          <h1 className="mt-1 text-[23px] leading-tight font-semibold">{title}</h1>
          <p className="font-ui mt-2 text-[12.5px] leading-relaxed text-white/45">{body}</p>
        </div>

        <div
          className={cn(
            'font-ui mt-5 flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-[11.5px] font-semibold',
            gate.teacherPresent
              ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'
              : 'border-amber-400/25 bg-amber-400/10 text-amber-100',
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              gate.teacherPresent ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse',
            )}
          />
          {gate.teacherPresent ? 'Teacher is in the classroom' : 'Teacher hasn’t joined yet'}
        </div>

        {gate.status === 'pending' && (
          <div className="font-ui mt-4 flex items-center justify-center gap-2 text-[11.5px] text-white/40">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border border-white/20 border-t-white/70" />
            Waiting for teacher approval…
          </div>
        )}

        {approved && (
          <button
            type="button"
            onClick={onEnter}
            disabled={!canEnter}
            className="font-ui mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#d4a27a] py-3 text-[13.5px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f] disabled:cursor-wait disabled:opacity-50"
          >
            <Video size={16} /> {canEnter ? 'Enter classroom' : 'Waiting for teacher to join…'}
          </button>
        )}

        {canRequest && (
          <button
            type="button"
            onClick={onRequest}
            disabled={requesting}
            className="font-ui mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#d4a27a] py-3 text-[13.5px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f] disabled:opacity-60"
          >
            <Radio size={16} /> {requesting ? 'Sending request…' : 'Ask to join'}
          </button>
        )}

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-white/10 bg-black/20 p-3.5">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-300" />
          <p className="font-ui text-[11px] leading-relaxed text-white/40">
            Your teacher can see your name. Other students cannot see you, your name, or how many
            people are in the class.
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="font-ui mt-3 w-full text-center text-[11.5px] text-white/35 transition-colors hover:text-white/60"
        >
          Back to dashboard
        </button>
      </div>
    </div>
  )
}

function StudentRoomInner({
  session,
  deviceIssue,
  setDeviceIssue,
  connectionError,
  studentCode,
}: {
  session: LiveTokenResponse
  deviceIssue: DeviceIssue | null
  setDeviceIssue: (issue: DeviceIssue | null) => void
  connectionError: string | null
  studentCode: string
}) {
  const room = useRoomContext()
  const connectionState = useConnectionState()
  const { localParticipant } = useLocalParticipant()
  const remoteParticipants = useRemoteParticipants({
    updateOnlyOn: [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected],
  })
  const teacherPresent = remoteParticipants.some(
    (participant) => participant.identity === session.teacherIdentity,
  )
  // The teacher may record the class on their device; students are always told.
  const readRecording = () => {
    try {
      return (JSON.parse(room.metadata || '{}') as { recording?: boolean }).recording === true
    } catch {
      return false
    }
  }
  const [recording, setRecording] = useState(readRecording)
  useEffect(() => {
    const sync = () => setRecording(readRecording())
    sync()
    room.on(RoomEvent.RoomMetadataChanged, sync)
    room.on(RoomEvent.Connected, sync)
    return () => {
      room.off(RoomEvent.RoomMetadataChanged, sync)
      room.off(RoomEvent.Connected, sync)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room])
  const { canPlayAudio, startAudio } = useAudioPlayback()
  const tracks = useTracks([Track.Source.ScreenShare, Track.Source.Camera], {
    room,
    onlySubscribed: true,
  })
  const stageRef = useRef<HTMLDivElement>(null)

  const [startedAt] = useState(() => Date.now())
  const elapsed = useSessionTimer(startedAt)
  const [handRaised, setHandRaised] = useState(false)
  const [handBusy, setHandBusy] = useState(false)
  const [handError, setHandError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [invited, setInvited] = useState(false)
  const [micAllowedByMetadata, setMicAllowedByMetadata] = useState(false)
  const [speaker, setSpeaker] = useState<SpeakerTokenResponse | null>(null)
  const [speakerWanted, setSpeakerWanted] = useState(false)
  const [speakerMicOn, setSpeakerMicOn] = useState(false)
  const [speakerBusy, setSpeakerBusy] = useState(false)
  const [speakerAttempt, setSpeakerAttempt] = useState(0)

  const teacherTracks = tracks.filter(
    (track) => track.participant.identity === session.teacherIdentity,
  )
  // The iPad fallback arrives as a separate RTMP ingress participant.
  const ingressTrack = tracks.find(
    (track) =>
      track.participant.identity !== session.teacherIdentity &&
      isTeacherScreenParticipant(track.participant),
  )
  const screenTrack =
    teacherTracks.find((track) => track.source === Track.Source.ScreenShare) ?? ingressTrack
  const cameraTrack = teacherTracks.find((track) => track.source === Track.Source.Camera)
  const stageTrack: TrackReference | null = screenTrack ?? cameraTrack ?? null

  // The main room never grants publish rights. Approval is carried in the
  // hidden participant's server-updated metadata and a private control packet.
  useEffect(() => {
    const readMetadata = (metadata: string | undefined, participant: Participant) => {
      if (participant.identity !== localParticipant.identity) return
      try {
        const parsed = JSON.parse(metadata || localParticipant.metadata || '{}') as {
          micAllowed?: boolean
        }
        setMicAllowedByMetadata(parsed.micAllowed === true)
      } catch {
        setMicAllowedByMetadata(false)
      }
    }
    readMetadata(localParticipant.metadata ?? '', localParticipant)
    room.on(RoomEvent.ParticipantMetadataChanged, readMetadata)
    return () => {
      room.off(RoomEvent.ParticipantMetadataChanged, readMetadata)
    }
  }, [localParticipant, room])

  // Enforce plan subscriber quality ceiling on the LiveKit receiver so students
  // on 720p-capped rooms never pull a 1080p simulcast layer.
  useEffect(() => {
    const is1080 = session.maxVideoQuality === '1080p'
    const applySubCap = (pub: RemoteTrackPublication) => {
      if (pub.kind !== Track.Kind.Video) return
      try {
        pub.setVideoQuality(is1080 ? VideoQuality.HIGH : VideoQuality.MEDIUM)
        pub.setVideoDimensions(is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 })
      } catch {
        // Ignore if publication has not finished binding yet.
      }
    }
    const onSubscribed = (_track: RemoteTrack, pub: RemoteTrackPublication) => {
      applySubCap(pub)
    }
    room.remoteParticipants.forEach((rp) => {
      rp.trackPublications.forEach((pub) => applySubCap(pub))
    })
    room.on(RoomEvent.TrackSubscribed, onSubscribed)
    return () => {
      room.off(RoomEvent.TrackSubscribed, onSubscribed)
    }
  }, [room, session.maxVideoQuality])

  const canSpeak = micAllowedByMetadata || invited

  // Revoking the grant must tear down the side-room microphone immediately.
  useEffect(() => {
    if (!canSpeak) {
      setSpeakerWanted(false)
      setSpeaker(null)
      setSpeakerMicOn(false)
    }
    if (canSpeak && handRaised) setHandRaised(false)
  }, [canSpeak, handRaised])

  useDataChannel('empirica-control', (message) => {
    try {
      const payload = JSON.parse(new TextDecoder().decode(message.payload)) as {
        type?: string
        allowed?: boolean
      }
      if (payload.type === 'recording') setRecording((payload as { on?: boolean }).on === true)
      if (payload.type === 'mic-permission') {
        setInvited(payload.allowed === true)
        if (!payload.allowed) {
          setSpeakerWanted(false)
          setSpeaker(null)
          setSpeakerMicOn(false)
        }
      }
      if (payload.type === 'mic-revoked') {
        setInvited(false)
        setHandRaised(false)
        setSpeakerWanted(false)
        setSpeaker(null)
        setSpeakerMicOn(false)
        setNotice('Your teacher muted you. Raise your hand if you need to speak again.')
      }
    } catch {
      /* ignore malformed control packets */
    }
  })

  const toggleHand = async () => {
    setHandBusy(true)
    setHandError(null)
    try {
      const response = await requestHandRaise(session.roomName, !handRaised)
      setHandRaised(response.handRaised)
      setNotice(
        response.handRaised
          ? 'Your hand is raised. Your teacher can now invite you to speak.'
          : 'Your hand was lowered.',
      )
    } catch (error) {
      setHandError(error instanceof Error ? error.message : 'Could not update your hand.')
    } finally {
      setHandBusy(false)
    }
  }

  /** Join the private one-speaker side room. The click is the mic permission gesture. */
  const startSpeaking = async () => {
    setSpeakerBusy(true)
    setHandError(null)
    setDeviceIssue(null)
    setSpeakerWanted(false)
    setSpeaker(null)
    setSpeakerMicOn(false)
    try {
      const token = await getSpeakerToken(session.roomName)
      setSpeaker(token)
      setSpeakerWanted(true)
      setSpeakerAttempt((value) => value + 1)
    } catch (error) {
      setHandError(error instanceof Error ? error.message : 'Could not start your microphone.')
    } finally {
      setSpeakerBusy(false)
    }
  }

  const toggleMic = () => {
    setDeviceIssue(null)
    if (!canSpeak) return
    if (speakerWanted) {
      setSpeakerWanted(false)
      setSpeaker(null)
      setSpeakerMicOn(false)
      return
    }
    void startSpeaking()
  }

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
          <p className="font-ui truncate text-[12.5px] font-semibold">{session.teacherName}</p>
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
          <ConnectionBadge state={connectionState} />
          <button
            type="button"
            onClick={() => void toggleStudentFullscreen(stageRef.current)}
            aria-label="Toggle fullscreen"
            title="Toggle fullscreen"
            className="rounded-lg border border-white/10 p-2 text-white/55 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Maximize size={14} />
          </button>
        </div>
      </header>

      {!teacherPresent && (
        <div className="font-ui flex shrink-0 items-center justify-center gap-2 border-b border-amber-400/15 bg-amber-400/10 px-3 py-2 text-[11.5px] font-semibold text-amber-100">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
          Your teacher has left the classroom. Waiting for them to return…
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col p-2.5 sm:p-4" ref={stageRef}>
        {/* Inside the fullscreen stage, so the traceability mark survives fullscreen. */}
        <SecurityWatermark code={studentCode} context="LIVE" />
        {(deviceIssue || connectionError || handError) && (
          <div className="mb-2.5 space-y-2">
            {connectionError && (
              <div className="font-ui flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-400/10 px-3 py-2.5 text-[12px] text-red-100">
                <AlertTriangle size={14} /> Connection issue: {connectionError}
              </div>
            )}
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
          <LiveStage
            trackRef={stageTrack}
            title={stageTrack ? 'Connecting video…' : `${session.teacherName} is audio-only`}
            hint={
              stageTrack
                ? ''
                : 'You can still hear your teacher. Video or screen share will appear here automatically.'
            }
            fit={screenTrack ? 'contain' : 'cover'}
            screen={Boolean(screenTrack)}
            className="h-full min-h-[240px]"
          >
            {screenTrack && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10.5px] font-semibold text-white/80 backdrop-blur">
                <MonitorPlay size={11} /> Teacher’s screen
              </span>
            )}
          </LiveStage>

          {!stageTrack && (
            <div className="absolute inset-0 flex items-end justify-center pb-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3.5 py-2 text-[10.5px] text-white/55 backdrop-blur">
                <AudioLines size={13} className="text-emerald-300" />
                Audio connected — listening to {session.teacherName}
              </div>
            </div>
          )}

          {!canPlayAudio && (
            <div className="absolute inset-x-0 top-4 flex justify-center">
              <button
                type="button"
                onClick={() => void startAudio()}
                className="font-ui inline-flex items-center gap-2 rounded-full border border-[#d4a27a]/40 bg-[#d4a27a] px-4 py-2 text-[12px] font-bold text-[#1b120c] shadow-xl transition-transform hover:scale-[1.02]"
              >
                <AudioLines size={14} /> Tap to hear your teacher
              </button>
            </div>
          )}

          {canSpeak && !speakerWanted && (
            <div className="absolute inset-x-3 bottom-3 mx-auto max-w-sm rounded-2xl border border-emerald-400/25 bg-[#101a12]/95 p-3.5 shadow-2xl backdrop-blur sm:inset-x-auto sm:right-4">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300">
                  <Mic size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-ui text-[12.5px] font-semibold text-emerald-100">
                    Your teacher invited you to speak
                  </p>
                  <p className="font-ui mt-0.5 text-[10.5px] leading-relaxed text-emerald-100/55">
                    Unmute when you’re ready. Your voice is shared privately with your teacher; other
                    students cannot hear or see you.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startSpeaking()}
                    disabled={speakerBusy}
                    className="font-ui mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-bold text-emerald-950 transition-colors hover:bg-emerald-300 disabled:opacity-60"
                  >
                    <Mic size={12} /> {speakerBusy ? 'Connecting…' : 'Unmute to speak'}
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
              disabled={speakerBusy}
              aria-pressed={speakerMicOn}
              className={cn(
                'font-ui inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[12px] font-bold transition-all disabled:opacity-60',
                speakerMicOn
                  ? 'border-emerald-400/40 bg-emerald-400 text-emerald-950'
                  : 'border-white/15 bg-white/10 text-white hover:bg-white/15',
              )}
            >
              {speakerMicOn ? <Mic size={16} /> : <MicOff size={16} />}
              {speakerBusy
                ? 'Connecting…'
                : speakerWanted
                  ? speakerMicOn
                    ? 'Mic on — mute'
                    : 'Connecting mic…'
                  : 'Unmute'}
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
            {canSpeak
              ? 'Mic approved'
              : handBusy
                ? 'Please wait…'
                : handRaised
                  ? 'Hand raised — lower'
                  : 'Raise hand'}
          </button>
        </div>
      </main>

      {/* Private side room: publishes ONLY the approved student's mic. It is
          never rendered; the student's view stays teacher-only. */}
      {speakerWanted && speaker && (
        <LiveKitRoom
          key={`${speaker.roomName}-${speakerAttempt}`}
          token={speaker.token}
          serverUrl={speaker.wsUrl}
          connect
          audio
          video={false}
          options={{
            adaptiveStream: false,
            dynacast: false,
            publishDefaults: { dtx: true, red: true },
            audioCaptureDefaults: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          }}
          onMediaDeviceFailure={(failure, kind) => {
            setDeviceIssue(describeMediaDeviceFailure(failure, mediaKindToIssueKind(kind)))
            setSpeakerWanted(false)
            setSpeaker(null)
            setSpeakerMicOn(false)
          }}
          onError={(error) => {
            setHandError(error.message)
            setSpeakerWanted(false)
            setSpeaker(null)
            setSpeakerMicOn(false)
          }}
          onDisconnected={() => {
            setSpeakerWanted(false)
            setSpeaker(null)
            setSpeakerMicOn(false)
          }}
          className="hidden"
        >
          <SpeakerMicObserver onState={setSpeakerMicOn} />
        </LiveKitRoom>
      )}
    </div>
  )
}

function SpeakerMicObserver({ onState }: { onState: (on: boolean) => void }) {
  const { isMicrophoneEnabled } = useLocalParticipant()

  useEffect(() => {
    onState(isMicrophoneEnabled)
  }, [isMicrophoneEnabled, onState])

  return null
}

async function toggleStudentFullscreen(element: HTMLElement | null) {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await (element ?? document.documentElement).requestFullscreen()
  } catch {
    /* fullscreen is a nice-to-have; never break the class for it */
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


