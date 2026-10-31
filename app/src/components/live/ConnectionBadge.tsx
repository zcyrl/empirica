import { ConnectionState } from 'livekit-client'

const LABELS: Record<ConnectionState, { text: string; dot: string; textColor: string }> = {
  [ConnectionState.Connected]: {
    text: 'Live',
    dot: 'bg-emerald-400',
    textColor: 'text-emerald-300',
  },
  [ConnectionState.Connecting]: {
    text: 'Connecting',
    dot: 'bg-amber-400 animate-pulse',
    textColor: 'text-amber-300',
  },
  [ConnectionState.Reconnecting]: {
    text: 'Reconnecting',
    dot: 'bg-amber-400 animate-pulse',
    textColor: 'text-amber-300',
  },
  [ConnectionState.SignalReconnecting]: {
    text: 'Reconnecting',
    dot: 'bg-amber-400 animate-pulse',
    textColor: 'text-amber-300',
  },
  [ConnectionState.Disconnected]: {
    text: 'Offline',
    dot: 'bg-red-400',
    textColor: 'text-red-300',
  },
}

export default function ConnectionBadge({ state }: { state: ConnectionState }) {
  const meta = LABELS[state] ?? LABELS[ConnectionState.Disconnected]
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold">
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      <span className={meta.textColor}>{meta.text}</span>
    </span>
  )
}
