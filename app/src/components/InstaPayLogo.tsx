import { useState } from 'react'
import { cn } from '../lib/cn'

interface Props {
  className?: string
  height?: number
}

/**
 * The official InstaPay logo is loaded from app/public/img/instapay-logo.svg
 * (or .png). It is never redrawn, recoloured or hotlinked. If the owner has not
 * placed the file yet, a neat text badge is shown instead.
 *
 * Add the official file at: app/public/img/instapay-logo.svg
 */
export default function InstaPayLogo({ className, height = 24 }: Props) {
  const [src, setSrc] = useState('/app/img/instapay-logo.png')
  const [missing, setMissing] = useState(false)

  if (missing) {
    return (
      <span
        className={cn(
          'font-ui inline-flex items-center rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-[11.5px] font-bold tracking-wide text-violet-700 dark:text-violet-300',
          className,
        )}
      >
        InstaPay
      </span>
    )
  }

  return (
    <img
      src={src}
      alt="InstaPay"
      height={height}
      style={{ height }}
      className={cn('w-auto object-contain', className)}
      onError={() => {
        if (src.endsWith('.png')) setSrc('/app/img/instapay-logo.svg')
        else setMissing(true)
      }}
    />
  )
}
