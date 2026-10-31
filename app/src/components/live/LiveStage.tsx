import type { ReactNode } from 'react'
import { MonitorPlay, Video } from 'lucide-react'
import { VideoTrack, type TrackReference } from '@livekit/components-react'
import { cn } from '../../lib/cn'

interface LiveStageProps {
  trackRef?: TrackReference | null
  title: string
  hint: string
  fit?: 'cover' | 'contain'
  /** Override for ingress tracks whose LiveKit source may be camera. */
  screen?: boolean
  mirrored?: boolean
  className?: string
  children?: ReactNode
}

/** Shared theater stage: one large teacher track, never a participant grid. */
export default function LiveStage({
  trackRef,
  title,
  hint,
  fit = 'cover',
  screen,
  mirrored = false,
  className,
  children,
}: LiveStageProps) {
  const source = trackRef?.source
  const isScreen = screen ?? source === 'screen_share'

  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-2xl border border-white/10 bg-[#0c0a09] shadow-2xl',
        className,
      )}
    >
      {trackRef ? (
        <VideoTrack
          trackRef={trackRef}
          className={cn(
            'h-full w-full',
            fit === 'contain' ? 'object-contain' : 'object-cover',
            mirrored && !isScreen ? '-scale-x-100' : '',
          )}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_35%,#2b211b_0%,#0c0a09_70%)] p-6 text-center">
          <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/60">
            {isScreen ? <MonitorPlay size={28} /> : <Video size={28} />}
          </span>
          <p className="font-ui text-[15px] font-semibold text-white/90">{title}</p>
          <p className="font-ui mt-1 max-w-xs text-[12.5px] leading-relaxed text-white/45">{hint}</p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/55 to-transparent" />
      {trackRef && (
        <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white/85 backdrop-blur">
          {isScreen ? <MonitorPlay size={12} /> : <Video size={12} />}
          {isScreen ? 'Screen share' : 'Camera'}
        </span>
      )}
      {children}
    </div>
  )
}
