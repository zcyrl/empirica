import type { ReactNode } from 'react'
import {
  Clock,
  Hand,
  Maximize,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  RefreshCw,
  Tablet,
  Users,
  Video,
  VideoOff,
  VolumeX,
  X,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import type { LiveAttendee, WaitingStudent } from '../../lib/liveApi'

/**
 * Shared teacher-room chrome (toolbar + attendees drawer) used by both the
 * LiveKit stage and the Cloudflare Realtime stage. Everything here is
 * presentational: the stage owns media and passes callbacks in.
 */

export function TeacherToolbar({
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
  showIpadShare = true,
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
  /** Hide the RTMP/iPad bridge button (Cloudflare Realtime stage). */
  showIpadShare?: boolean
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
      {showIpadShare && (
        <ControlButton
          label="iPad / RTMP screen share"
          icon={<Tablet size={18} />}
          onClick={onIpadShare}
        />
      )}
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

export function AttendeesDrawer({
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
            Hidden participants are visible only to you. This list comes from the server — other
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

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'S'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

