import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useAudioPlayback,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useRoomContext,
  useTracks,
  type TrackReference,
} from '@livekit/components-react'
import { DisconnectReason, Track } from 'livekit-client'
import {
  AlertTriangle,
  AudioLines,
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
  getLiveToken,
  getSpeakerToken,
  setHandRaised as requestHandRaise,
  type LiveTokenResponse,
  type SpeakerTokenResponse,
} from '../../lib/livekitApi'
import {
  describeMediaDeviceFailure,
  mediaKindToIssueKind,
  type DeviceIssue,
} from '../../lib/livekitErrors'
import { useSessionTimer } from '../../lib/useSessionTimer'
import { cn } from '../../lib/cn'
import ConnectionBadge from './ConnectionBadge'
import DeviceIssueBanner from './DeviceIssueBanner'
import LiveStage from './LiveStage'

export default function StudentLiveRoom() {
  const { roomName = '' } = useParams()
  const [session, setSession] = useState<LiveTokenResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [joined, setJoined] = useState(false)
  const [deviceIssue, setDeviceIssue] = useState<DeviceIssue | null>(null)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [leaveReason, setLeaveReason] = useState<number | null>(null)
  const navigate = useNavigate()

  const loadToken = useCallback(async () => {
    setLoadError(null)
    if (!roomName) {
      setLoadError('This class link is missing a room name.')
      return
    }
    try {
      setSession(await getLiveToken({ roomName, role: 'student' }))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not join this class.')
    }
  }, [roomName])

  useEffect(() => {
    void loadToken()
  }, [loadToken])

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

  if (loadError) {
    return (
      <FullScreenCard
        icon={<Lock size={26} />}
        title="Can’t join this class"
        body={loadError}
        primary={{ label: 'Try again', onClick: () => void loadToken() }}
        secondary={{ label: 'Back to dashboard', onClick: () => navigate('/dashboard') }}
      />
    )
  }

  if (!session) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#0b0908] p-6 text-white">
        <div className="flex flex-col items-center gap-3">
          <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
          <p className="font-ui text-[13px] text-white/55">Joining the classroom…</p>
        </div>
      </div>
    )
  }

  if (!joined) {
    return <StudentPrejoin session={session} onJoin={() => setJoined(true)} onBack={() => navigate('/dashboard')} />
  }

  return (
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
      onDisconnected={(reason) => setLeaveReason((reason as DisconnectReason | undefined) ?? -1)}
      className="min-h-[100dvh]"
    >
      <RoomAudioRenderer />
      <StudentRoomInner
        session={session}
        deviceIssue={deviceIssue}
        setDeviceIssue={setDeviceIssue}
        connectionError={connectionError}
      />
    </LiveKitRoom>
  )
}

function StudentPrejoin({
  session,
  onJoin,
  onBack,
}: {
  session: LiveTokenResponse
  onJoin: () => void
  onBack: () => void
}) {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#0b0908] p-5 text-white">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-[#8a6242]/20 blur-3xl" />
      <div className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl backdrop-blur">
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#8a6242]/20 text-[#e3b98f]">
            <Video size={24} />
          </span>
          <p className="font-ui mt-4 text-[11px] font-bold tracking-[0.12em] text-white/35 uppercase">
            Live class
          </p>
          <h1 className="mt-1 text-[24px] font-semibold">{session.teacherName}</h1>
          <p className="font-ui mt-1 text-[12px] text-white/40">You’re joining as a student</p>
        </div>

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" />
          <p className="font-ui text-[11.5px] leading-relaxed text-emerald-100/70">
            Your teacher can see your name. Other students cannot see you, your name, or how many people are
            in the class.
          </p>
        </div>

        <div className="mt-3 space-y-1.5 rounded-xl border border-white/10 bg-black/20 p-3.5">
          <p className="font-ui text-[10.5px] text-white/30">Room</p>
          <p className="font-mono text-[10.5px] break-all text-white/60">{session.roomName}</p>
        </div>

        <button
          type="button"
          onClick={onJoin}
          className="font-ui mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#d4a27a] py-3 text-[13.5px] font-bold text-[#1b120c] transition-colors hover:bg-[#e3b98f]"
        >
          <Radio size={16} /> Join class
        </button>
        <p className="font-ui mt-3 text-center text-[10.5px] leading-relaxed text-white/30">
          You join muted with your camera off. Raise your hand if your teacher invites you to speak.
        </p>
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
}: {
  session: LiveTokenResponse
  deviceIssue: DeviceIssue | null
  setDeviceIssue: (issue: DeviceIssue | null) => void
  connectionError: string | null
}) {
  const room = useRoomContext()
  const connectionState = useConnectionState()
  const permissions = useLocalParticipantPermissions()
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
  const [speaker, setSpeaker] = useState<SpeakerTokenResponse | null>(null)
  const [speakerWanted, setSpeakerWanted] = useState(false)
  const [speakerMicOn, setSpeakerMicOn] = useState(false)
  const [speakerBusy, setSpeakerBusy] = useState(false)
  const [speakerAttempt, setSpeakerAttempt] = useState(0)

  const teacherTracks = tracks.filter(
    (track) => track.participant.identity === session.teacherIdentity,
  )
  const screenTrack = teacherTracks.find((track) => track.source === Track.Source.ScreenShare)
  const cameraTrack = teacherTracks.find((track) => track.source === Track.Source.Camera)
  const stageTrack: TrackReference | null = screenTrack ?? cameraTrack ?? null

  const micAllowedByServer =
    !!permissions?.canPublish &&
    (permissions.canPublishSources.length === 0 ||
      permissions.canPublishSources.some((source) => Number(source) === 2))
  const canSpeak = micAllowedByServer || invited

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
        <span className="flex h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
        <div className="min-w-0">
          <p className="font-ui truncate text-[12.5px] font-semibold">{session.teacherName}</p>
          <p className="font-ui truncate text-[10.5px] text-white/35">Live class</p>
        </div>
        <div className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
        <span className="font-mono hidden text-[12px] tabular-nums text-white/55 sm:inline">{elapsed}</span>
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

      <main className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-4" ref={stageRef}>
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


