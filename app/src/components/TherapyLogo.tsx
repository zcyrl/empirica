import { HeartHandshake } from 'lucide-react'
import { cn } from '../lib/cn'

/**
 * Clean icon emblem for Empirica Psychotherapy & Therapy Portal surfaces.
 */
export default function TherapyLogo({
  size = 40,
  className = '',
}: {
  size?: number
  className?: string
}) {
  if (size < 28) {
    return (
      <HeartHandshake
        size={size}
        strokeWidth={2}
        className={cn('shrink-0 text-teal-400', className)}
        aria-hidden="true"
      />
    )
  }

  const iconSize = Math.round(size * 0.54)
  return (
    <span
      style={{ width: size, height: size }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl border border-teal-500/35 bg-teal-500/12 text-teal-400',
        className,
      )}
      aria-hidden="true"
    >
      <HeartHandshake size={iconSize} strokeWidth={1.9} />
    </span>
  )
}
