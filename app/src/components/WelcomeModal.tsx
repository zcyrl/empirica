import { useEffect, type ReactNode } from 'react'
import { ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react'
import TourPainting, { type PaintingScene } from './TourPaintings'

export interface WelcomeModalProps {
  scene: PaintingScene
  icon: ReactNode
  badge: string
  secondaryBadge?: string
  title?: string
  description: ReactNode
  highlights?: string[]
  dismissLabel?: string
  ctaLabel: string
  onExplore: () => void
  onClose: () => void
}

/**
 * Gallery-styled one-time "Welcome to Empirica" modal with top-right X exit button,
 * raised emblem crest, optional highlight chips, and an explore action CTA.
 */
export default function WelcomeModal({
  scene,
  icon,
  badge,
  secondaryBadge,
  title = 'Welcome to Empirica',
  description,
  highlights = [],
  dismissLabel = 'Dismiss',
  ctaLabel,
  onExplore,
  onClose,
}: WelcomeModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-empirica-title"
    >
      <div className="animate-fade-up border-border bg-surface text-text relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close welcome window"
          className="border-border/80 bg-surface/90 text-muted hover:text-text absolute top-6 right-6 z-20 rounded-full border p-1.5 shadow-sm backdrop-blur-xs transition-colors"
        >
          <X size={15} />
        </button>

        <div className="px-4 pt-4">
          <TourPainting scene={scene} className="h-[144px] w-full" />
          <div className="bg-surface border-border ring-surface relative z-10 -mt-9 ml-2 inline-flex h-[74px] w-[74px] items-center justify-center rounded-2xl border shadow-xl ring-4">
            {icon}
          </div>
        </div>

        <div className="px-6 pt-3 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="border-accent/35 bg-accent-soft text-accent font-ui inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-[0.06em] uppercase">
              <Sparkles size={11} />
              {badge}
            </span>
            {secondaryBadge && (
              <span className="border-border bg-bg font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                {secondaryBadge}
              </span>
            )}
          </div>

          <h2
            id="welcome-empirica-title"
            className="font-serif mt-3 text-[28px] leading-tight font-semibold"
          >
            {title}
          </h2>

          <p className="font-ui mt-2 text-[13.5px] leading-relaxed text-muted">{description}</p>

          {highlights.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {highlights.map((item) => (
                <div
                  key={item}
                  className="border-border/70 bg-bg/65 font-ui flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium"
                >
                  <CheckCircle2 size={14} className="text-accent shrink-0" />
                  <span className="truncate">{item}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="font-ui text-muted hover:text-text rounded-lg px-2 py-2 text-[12.5px] font-semibold transition-colors"
            >
              {dismissLabel}
            </button>

            <button
              type="button"
              onClick={onExplore}
              className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13.5px] font-semibold text-white shadow-sm transition-colors dark:text-bg"
            >
              <span>{ctaLabel}</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
