import { AlertTriangle, RefreshCw, X } from 'lucide-react'
import type { DeviceIssue } from '../../lib/livekitErrors'

interface DeviceIssueBannerProps {
  issue: DeviceIssue
  onDismiss?: () => void
  onRetry?: () => void
  className?: string
}

export default function DeviceIssueBanner({ issue, onDismiss, onRetry, className }: DeviceIssueBannerProps) {
  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-400/10 p-3.5 text-white backdrop-blur ${className ?? ''}`}
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-400/15 text-red-300">
        <AlertTriangle size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-ui text-[13px] font-semibold text-red-50">{issue.title}</p>
        <p className="font-ui mt-0.5 text-[12.5px] leading-relaxed text-red-100/80">{issue.message}</p>
        <p className="font-ui mt-1 text-[11.5px] leading-relaxed text-white/45">{issue.hint}</p>
        {onRetry && issue.recoverable && (
          <button
            type="button"
            onClick={onRetry}
            className="font-ui mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-red-300/30 px-2.5 py-1.5 text-[11.5px] font-semibold text-red-100 transition-colors hover:bg-red-400/10"
          >
            <RefreshCw size={12} /> Try again
          </button>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss device error"
          className="-mr-1 -mt-1 rounded-md p-1 text-white/35 transition-colors hover:text-white/75"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
