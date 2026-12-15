/**
 * Live/Connecting/Reconnecting/Offline pill. Provider-neutral: accepts our
 * own states ('live' | 'connecting' | 'reconnecting' | 'offline') and, for
 * the LiveKit stage, the string values of livekit-client's ConnectionState
 * ('connected' | 'connecting' | 'reconnecting' | 'signalReconnecting' |
 * 'disconnected') — so this component never imports the LiveKit SDK.
 */
export type BadgeState = 'live' | 'connecting' | 'reconnecting' | 'offline'

const LABELS: Record<string, { text: string; dot: string; textColor: string }> = {
  live: { text: 'Live', dot: 'bg-emerald-400', textColor: 'text-emerald-300' },
  connected: { text: 'Live', dot: 'bg-emerald-400', textColor: 'text-emerald-300' },
  connecting: { text: 'Connecting', dot: 'bg-amber-400 animate-pulse', textColor: 'text-amber-300' },
  reconnecting: { text: 'Reconnecting', dot: 'bg-amber-400 animate-pulse', textColor: 'text-amber-300' },
  signalReconnecting: { text: 'Reconnecting', dot: 'bg-amber-400 animate-pulse', textColor: 'text-amber-300' },
  disconnected: { text: 'Offline', dot: 'bg-red-400', textColor: 'text-red-300' },
  offline: { text: 'Offline', dot: 'bg-red-400', textColor: 'text-red-300' },
}

export default function ConnectionBadge({ state }: { state: BadgeState | string }) {
  const meta = LABELS[state] ?? LABELS.offline
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold">
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      <span className={meta.textColor}>{meta.text}</span>
    </span>
  )
}
