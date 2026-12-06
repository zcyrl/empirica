import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, MousePointerClick, Sparkles, X } from 'lucide-react'
import { cn } from '../lib/cn'
import TourPainting, { type PaintingScene } from './TourPaintings'

export interface TourStep {
  id: string
  /** Matches `data-tour="<value>"` in the DOM. Falls back gracefully if absent/hidden. */
  targetId?: string
  /** Optional alternate `data-tour` target on smaller screens (e.g. MobileNav). */
  mobileTargetId?: string
  title: string
  body: string
  painting: PaintingScene
  preferredSide?: 'top' | 'bottom' | 'left' | 'right'
  /** Optional interactive highlight badge (similar to interactive tutorial prompts). */
  interactiveHint?: string
  /** Clicking the spotlighted target advances (true) or executes + finishes. */
  onTargetInteract?: 'advance' | 'finish'
  badge?: string
}

interface Props {
  open: boolean
  steps: TourStep[]
  finalCtaLabel?: string
  onComplete: () => void
  onSkip: () => void
}

interface Rect {
  top: number
  left: number
  width: number
  height: number
}

interface CardPlacement {
  placement: 'bottom' | 'top' | 'right' | 'left' | 'center'
  left: number
  top: number
  width: number
  arrowOffsetX: number
  arrowOffsetY: number
}

const TRANSITION_MS = 420

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function findVisibleTarget(step: TourStep): HTMLElement | null {
  const candidates = [step.targetId, step.mobileTargetId].filter(Boolean) as string[]
  for (const id of candidates) {
    const matches = document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`)
    for (const el of matches) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) return el
    }
  }
  return null
}

function isFixedOrStickyElement(el: HTMLElement): boolean {
  let cur: HTMLElement | null = el
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const pos = window.getComputedStyle(cur).position
    if (pos === 'fixed' || pos === 'sticky') return true
    cur = cur.parentElement
  }
  return false
}

function getScrollParent(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el.parentElement
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur)
    if (/(auto|scroll)/.test(style.overflowY) && cur.scrollHeight > cur.clientHeight + 2) {
      return cur
    }
    cur = cur.parentElement
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

function computeDesiredScrollTop(
  el: HTMLElement,
  scrollParent: HTMLElement | null,
  preferredSide: TourStep['preferredSide'],
  cardHeightEst: number,
): number | null {
  if (!scrollParent || isFixedOrStickyElement(el)) return null
  const r = el.getBoundingClientRect()
  const vh = window.innerHeight
  const pad = 44
  const neededForCard = cardHeightEst + 36

  let deltaY = 0
  if (preferredSide === 'top') {
    const desiredBottom = vh - pad
    const minTop = Math.min(neededForCard, vh - r.height - pad)
    if (r.top < minTop || r.bottom > vh - 16) {
      deltaY = r.bottom - desiredBottom
    }
  } else if (preferredSide === 'bottom') {
    const desiredTop = pad
    const maxBottom = Math.max(vh - neededForCard, r.height + pad)
    if (r.bottom > maxBottom || r.top < 16) {
      deltaY = r.top - desiredTop
    }
  } else {
    if (r.top < pad || r.bottom > vh - pad) {
      deltaY = r.top + r.height / 2 - vh / 2
    }
  }

  if (Math.abs(deltaY) <= 4) return null
  const maxScroll = Math.max(0, scrollParent.scrollHeight - scrollParent.clientHeight)
  return Math.max(0, Math.min(maxScroll, scrollParent.scrollTop + deltaY))
}

function computeSpotlightRect(el: HTMLElement, vw: number, vh: number, yShift = 0): Rect {
  const r = el.getBoundingClientRect()
  const pad = 8
  const rawTop = r.top - yShift - pad
  const rawBottom = r.bottom - yShift + pad
  const top = Math.max(4, rawTop)
  const left = Math.max(4, r.left - pad)
  const right = Math.min(vw - 4, r.right + pad)
  const bottom = Math.min(vh - 4, rawBottom)
  return {
    top,
    left,
    width: Math.max(16, right - left),
    height: Math.max(16, bottom - top),
  }
}

function computeCardLayout(
  targetRect: Rect | null,
  preferredSide: TourStep['preferredSide'],
  cardHeightEst: number,
  vw: number,
  vh: number,
): CardPlacement {
  const cardWidth = Math.min(368, vw - 24)
  const gap = 16

  let placement: CardPlacement['placement'] = 'center'
  let cardLeft = (vw - cardWidth) / 2
  let cardTop = (vh - cardHeightEst) / 2

  if (targetRect) {
    const spaceBelow = vh - (targetRect.top + targetRect.height)
    const spaceAbove = targetRect.top
    const spaceRight = vw - (targetRect.left + targetRect.width)
    const spaceLeft = targetRect.left

    const canRight = spaceRight >= cardWidth + gap + 12
    const canBottom = spaceBelow >= cardHeightEst + gap + 12
    const canTop = spaceAbove >= cardHeightEst + gap + 12
    const canLeft = spaceLeft >= cardWidth + gap + 12

    if (preferredSide === 'right' && canRight) placement = 'right'
    else if (preferredSide === 'bottom' && canBottom) placement = 'bottom'
    else if (preferredSide === 'top' && canTop) placement = 'top'
    else if (preferredSide === 'left' && canLeft) placement = 'left'
    else if (canBottom) placement = 'bottom'
    else if (canRight) placement = 'right'
    else if (canTop) placement = 'top'
    else if (canLeft) placement = 'left'
    else placement = spaceBelow >= spaceAbove ? 'bottom' : 'top'

    const targetCenterX = targetRect.left + targetRect.width / 2
    const targetCenterY = targetRect.top + targetRect.height / 2

    if (placement === 'right') {
      cardLeft = targetRect.left + targetRect.width + gap
      cardTop = targetCenterY - cardHeightEst / 2
    } else if (placement === 'left') {
      cardLeft = targetRect.left - cardWidth - gap
      cardTop = targetCenterY - cardHeightEst / 2
    } else if (placement === 'bottom') {
      cardLeft = targetCenterX - cardWidth / 2
      cardTop = targetRect.top + targetRect.height + gap
    } else if (placement === 'top') {
      cardLeft = targetCenterX - cardWidth / 2
      cardTop = targetRect.top - cardHeightEst - gap
    }

    cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, cardLeft))
    cardTop = Math.max(12, Math.min(vh - cardHeightEst - 12, cardTop))
  }

  const arrowOffsetX = targetRect
    ? Math.max(24, Math.min(cardWidth - 24, targetRect.left + targetRect.width / 2 - cardLeft))
    : cardWidth / 2
  const arrowOffsetY = targetRect
    ? Math.max(28, Math.min(cardHeightEst - 28, targetRect.top + targetRect.height / 2 - cardTop))
    : cardHeightEst / 2

  return {
    placement,
    left: cardLeft,
    top: cardTop,
    width: cardWidth,
    arrowOffsetX,
    arrowOffsetY,
  }
}

/**
 * Interactive floating spotlight tour with gallery-styled step paintings
 * and synchronized 60fps smooth-scroll + spotlight morph animation.
 */
export default function OnboardingTour({
  open,
  steps,
  finalCtaLabel = 'Get started',
  onComplete,
  onSkip,
}: Props) {
  const [idx, setIdx] = useState(0)
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null)
  const [hasTarget, setHasTarget] = useState(true)
  const [placement, setPlacement] = useState<CardPlacement['placement']>('bottom')

  const spotRef = useRef<HTMLDivElement>(null)
  const shieldTopRef = useRef<HTMLDivElement>(null)
  const shieldBottomRef = useRef<HTMLDivElement>(null)
  const shieldLeftRef = useRef<HTMLDivElement>(null)
  const shieldRightRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const arrowRef = useRef<HTMLDivElement>(null)

  const currentSpotRef = useRef<Rect | null>(null)
  const currentCardRef = useRef<{ left: number; top: number; width: number } | null>(null)
  const animRafRef = useRef<number | null>(null)
  const isAnimatingRef = useRef(false)
  const prevOpenRef = useRef(false)

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setIdx(0)
      currentSpotRef.current = null
      currentCardRef.current = null
    }
    prevOpenRef.current = open
  }, [open])

  const step = steps[idx]

  const applyFrameToDom = useCallback(
    (spot: Rect | null, card: CardPlacement, activePlacement: CardPlacement['placement']) => {
      if (spot && spotRef.current) {
        const s = spotRef.current.style
        s.top = `${spot.top}px`
        s.left = `${spot.left}px`
        s.width = `${spot.width}px`
        s.height = `${spot.height}px`

        if (shieldTopRef.current) {
          shieldTopRef.current.style.height = `${Math.max(0, spot.top)}px`
        }
        if (shieldBottomRef.current) {
          shieldBottomRef.current.style.top = `${spot.top + spot.height}px`
        }
        if (shieldLeftRef.current) {
          shieldLeftRef.current.style.top = `${spot.top}px`
          shieldLeftRef.current.style.height = `${spot.height}px`
          shieldLeftRef.current.style.width = `${Math.max(0, spot.left)}px`
        }
        if (shieldRightRef.current) {
          shieldRightRef.current.style.top = `${spot.top}px`
          shieldRightRef.current.style.height = `${spot.height}px`
          shieldRightRef.current.style.left = `${spot.left + spot.width}px`
        }
      }

      if (cardRef.current) {
        const cs = cardRef.current.style
        cs.width = `${card.width}px`
        cs.left = `${card.left}px`
        cs.top = `${card.top}px`
      }

      if (arrowRef.current) {
        const as = arrowRef.current.style
        if (activePlacement === 'bottom' || activePlacement === 'top') {
          as.left = `${card.arrowOffsetX}px`
          as.top = ''
        } else if (activePlacement === 'left' || activePlacement === 'right') {
          as.top = `${card.arrowOffsetY}px`
          as.left = ''
        }
      }
    },
    [],
  )

  const syncStaticPosition = useCallback(() => {
    if (!open || !step || isAnimatingRef.current) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    const el = findVisibleTarget(step)
    const cardH = cardRef.current?.offsetHeight || 350
    if (!el) {
      setHasTarget(false)
      const centered = computeCardLayout(null, step.preferredSide, cardH, vw, vh)
      currentCardRef.current = { left: centered.left, top: centered.top, width: centered.width }
      applyFrameToDom(null, centered, 'center')
      return
    }
    const spot = computeSpotlightRect(el, vw, vh, 0)
    const card = computeCardLayout(spot, step.preferredSide, cardH, vw, vh)
    currentSpotRef.current = spot
    currentCardRef.current = { left: card.left, top: card.top, width: card.width }
    setPlacement((prev) => (prev === card.placement ? prev : card.placement))
    applyFrameToDom(spot, card, card.placement)
  }, [open, step, applyFrameToDom])

  // Run smooth 60fps transition whenever step changes or tour opens
  useLayoutEffect(() => {
    if (!open || !step) return

    if (animRafRef.current !== null) {
      window.cancelAnimationFrame(animRafRef.current)
      animRafRef.current = null
    }

    const startTransition = (el: HTMLElement | null) => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      const cardH = cardRef.current?.offsetHeight || 350

      setTargetEl(el)
      if (!el) {
        setHasTarget(false)
        setPlacement('center')
        const centered = computeCardLayout(null, step.preferredSide, cardH, vw, vh)
        currentCardRef.current = { left: centered.left, top: centered.top, width: centered.width }
        applyFrameToDom(null, centered, 'center')
        return
      }

      setHasTarget(true)
      const scrollParent = getScrollParent(el)
      const startScrollTop = scrollParent?.scrollTop ?? 0
      const desiredScrollTop = computeDesiredScrollTop(el, scrollParent, step.preferredSide, cardH)
      const endScrollTop = desiredScrollTop ?? startScrollTop
      const totalScrollDelta = endScrollTop - startScrollTop

      const finalSpot = computeSpotlightRect(el, vw, vh, totalScrollDelta)
      const finalCard = computeCardLayout(finalSpot, step.preferredSide, cardH, vw, vh)
      setPlacement(finalCard.placement)

      // Initial zoom-in state if opening on first step
      const fromSpot: Rect = currentSpotRef.current ?? {
        top: Math.max(4, finalSpot.top - 24),
        left: Math.max(4, finalSpot.left - 24),
        width: Math.min(vw - 8, finalSpot.width + 48),
        height: Math.min(vh - 8, finalSpot.height + 48),
      }
      const fromCard = currentCardRef.current ?? {
        left: finalCard.left,
        top: Math.min(vh - cardH - 12, finalCard.top + 16),
        width: finalCard.width,
      }

      isAnimatingRef.current = true
      const startTime = performance.now()

      const tick = (now: number) => {
        const rawProgress = Math.min(1, Math.max(0, (now - startTime) / TRANSITION_MS))
        const eased = easeOutCubic(rawProgress)

        if (scrollParent && Math.abs(totalScrollDelta) > 1) {
          scrollParent.scrollTop = startScrollTop + totalScrollDelta * eased
        }

        const curVw = window.innerWidth
        const curVh = window.innerHeight
        const curCardH = cardRef.current?.offsetHeight || cardH
        const remainingScroll =
          scrollParent && Math.abs(totalScrollDelta) > 1
            ? endScrollTop - scrollParent.scrollTop
            : 0

        const liveDestSpot = computeSpotlightRect(el, curVw, curVh, remainingScroll)
        const liveDestCard = computeCardLayout(
          liveDestSpot,
          step.preferredSide,
          curCardH,
          curVw,
          curVh,
        )

        const interpSpot: Rect = {
          top: lerp(fromSpot.top, liveDestSpot.top, eased),
          left: lerp(fromSpot.left, liveDestSpot.left, eased),
          width: lerp(fromSpot.width, liveDestSpot.width, eased),
          height: lerp(fromSpot.height, liveDestSpot.height, eased),
        }

        const interpCardLeft = lerp(fromCard.left, liveDestCard.left, eased)
        const interpCardTop = lerp(fromCard.top, liveDestCard.top, eased)
        const interpSpotCenterX = interpSpot.left + interpSpot.width / 2
        const interpSpotCenterY = interpSpot.top + interpSpot.height / 2

        const interpCard: CardPlacement = {
          placement: liveDestCard.placement,
          left: interpCardLeft,
          top: interpCardTop,
          width: liveDestCard.width,
          arrowOffsetX: Math.max(
            24,
            Math.min(liveDestCard.width - 24, interpSpotCenterX - interpCardLeft),
          ),
          arrowOffsetY: Math.max(
            28,
            Math.min(curCardH - 28, interpSpotCenterY - interpCardTop),
          ),
        }

        currentSpotRef.current = interpSpot
        currentCardRef.current = {
          left: interpCard.left,
          top: interpCard.top,
          width: interpCard.width,
        }
        applyFrameToDom(interpSpot, interpCard, liveDestCard.placement)

        if (rawProgress < 1) {
          animRafRef.current = window.requestAnimationFrame(tick)
        } else {
          isAnimatingRef.current = false
          animRafRef.current = null
          setPlacement(liveDestCard.placement)
          syncStaticPosition()
        }
      }

      // Paint initial frame immediately so there is never an unpositioned flash
      applyFrameToDom(
        fromSpot,
        {
          ...finalCard,
          left: fromCard.left,
          top: fromCard.top,
        },
        finalCard.placement,
      )
      animRafRef.current = window.requestAnimationFrame(tick)
    }

    const initialEl = findVisibleTarget(step)
    if (initialEl) {
      startTransition(initialEl)
    } else {
      let attempts = 0
      const poll = () => {
        attempts += 1
        const found = findVisibleTarget(step)
        if (found || attempts >= 15) {
          startTransition(found)
        } else {
          animRafRef.current = window.requestAnimationFrame(poll)
        }
      }
      animRafRef.current = window.requestAnimationFrame(poll)
    }

    return () => {
      isAnimatingRef.current = false
      if (animRafRef.current !== null) {
        window.cancelAnimationFrame(animRafRef.current)
        animRafRef.current = null
      }
    }
  }, [open, idx, step, applyFrameToDom, syncStaticPosition])

  // Keep spotlight glued to target during manual scroll, window resize, or layout shifts
  useEffect(() => {
    if (!open) return
    let rafId: number | null = null
    const onUpdate = () => {
      if (isAnimatingRef.current || rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        syncStaticPosition()
      })
    }

    window.addEventListener('scroll', onUpdate, true)
    window.addEventListener('resize', onUpdate, { passive: true })

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onUpdate)
      ro.observe(document.body)
      const mainEl = document.querySelector('main')
      if (mainEl && mainEl.firstElementChild) {
        ro.observe(mainEl.firstElementChild)
      }
      if (targetEl) ro.observe(targetEl)
    }

    return () => {
      window.removeEventListener('scroll', onUpdate, true)
      window.removeEventListener('resize', onUpdate)
      if (ro) ro.disconnect()
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [open, targetEl, syncStaticPosition])

  const next = useCallback(() => {
    if (idx + 1 >= steps.length) onComplete()
    else setIdx((n) => n + 1)
  }, [idx, steps.length, onComplete])

  const back = useCallback(() => {
    setIdx((n) => Math.max(0, n - 1))
  }, [])

  // Keyboard navigation + Escape.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onSkip()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        next()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onSkip, next, back])

  // Attach optional click listener to interactive highlighted elements.
  useEffect(() => {
    if (!open || !targetEl || !step?.onTargetInteract) return
    const mode = step.onTargetInteract
    const onInteract = () => {
      setTimeout(() => {
        if (mode === 'finish') onComplete()
        else next()
      }, 90)
    }
    targetEl.addEventListener('click', onInteract)
    return () => targetEl.removeEventListener('click', onInteract)
  }, [open, targetEl, step, next, onComplete])

  if (!open || !step) return null

  const isLast = idx + 1 >= steps.length

  return (
    <div
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-label={`Guided tutorial step ${idx + 1} of ${steps.length}`}
    >
      {/* Unified single-element spotlight cutout driven at 60fps */}
      {hasTarget ? (
        <>
          <div
            ref={shieldTopRef}
            className="fixed top-0 right-0 left-0 bg-transparent"
            onClick={onSkip}
          />
          <div
            ref={shieldBottomRef}
            className="fixed right-0 bottom-0 left-0 bg-transparent"
            onClick={onSkip}
          />
          <div
            ref={shieldLeftRef}
            className="fixed left-0 bg-transparent"
            onClick={onSkip}
          />
          <div
            ref={shieldRightRef}
            className="fixed right-0 bg-transparent"
            onClick={onSkip}
          />
          <div
            ref={spotRef}
            className="pointer-events-none fixed rounded-xl border-2 border-accent will-change-[top,left,width,height]"
            style={{
              boxShadow:
                '0 0 0 9999px rgba(8, 6, 4, 0.68), 0 0 0 4px rgba(212, 162, 122, 0.22), 0 0 32px rgba(212, 162, 122, 0.32)',
            }}
          />
        </>
      ) : (
        <div
          className="bg-black/68 fixed inset-0 backdrop-blur-[2px]"
          onClick={onSkip}
        />
      )}

      {/* Floating Guide Card driven at 60fps */}
      <div
        ref={cardRef}
        className="border-border bg-surface text-text fixed z-[95] rounded-2xl border p-4 shadow-2xl will-change-[top,left]"
      >
        {/* Directional pointer diamond toward the highlighted target */}
        {hasTarget && placement !== 'center' && (
          <div
            ref={arrowRef}
            className={cn(
              'border-border bg-surface absolute h-3.5 w-3.5 rotate-45',
              placement === 'bottom' && '-top-[7px] -translate-x-1/2 border-t border-l',
              placement === 'top' && '-bottom-[7px] -translate-x-1/2 border-r border-b',
              placement === 'right' && '-left-[7px] -translate-y-1/2 border-b border-l',
              placement === 'left' && '-right-[7px] -translate-y-1/2 border-t border-r',
            )}
          />
        )}

        {/* Top row: step progress dashes + close button */}
        <div className="mb-3 flex items-center gap-3">
          <div className="flex flex-1 items-center gap-1.5" aria-hidden="true">
            {steps.map((s, i) => (
              <span
                key={s.id}
                className={cn(
                  'h-1 flex-1 rounded-full transition-colors duration-300',
                  i <= idx ? 'bg-accent' : 'bg-border',
                )}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Close tutorial"
            className="text-muted hover:text-text rounded-md p-1 transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        {/* Step body with subtle crossfade on step change */}
        <div key={step.id} className="animate-fade-up">
          <div className="relative mb-3">
            <TourPainting scene={step.painting} className="h-[92px] w-full" />
            <span className="border-border/80 bg-surface/90 text-muted font-ui absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] uppercase shadow-xs backdrop-blur-xs">
              <Sparkles size={10} className="text-accent" />
              {step.badge || `Guide · ${idx + 1} / ${steps.length}`}
            </span>
          </div>

          <h3 className="font-serif text-[20px] leading-snug font-semibold text-text">
            {step.title}
          </h3>
          <p className="font-ui mt-1.5 text-[13px] leading-relaxed text-muted">{step.body}</p>

          {step.interactiveHint && (
            <div className="border-accent/30 bg-accent-soft/80 text-accent font-ui mt-3 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold">
              <MousePointerClick size={14} className="shrink-0" />
              <span>{step.interactiveHint}</span>
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div className="mt-4 flex items-center justify-between gap-2">
          {idx === 0 ? (
            <button
              type="button"
              onClick={onSkip}
              className="font-ui text-muted hover:text-text rounded-lg px-2 py-1.5 text-[12.5px] font-semibold transition-colors"
            >
              Skip tour
            </button>
          ) : (
            <button
              type="button"
              onClick={back}
              className="border-border bg-bg/80 font-ui text-text hover:border-accent/60 inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors"
            >
              <ArrowLeft size={13} /> Back
            </button>
          )}

          <div className="flex items-center gap-2">
            {idx > 0 && (
              <button
                type="button"
                onClick={onSkip}
                className="font-ui text-muted hover:text-text rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors"
              >
                Skip
              </button>
            )}
            <button
              type="button"
              onClick={next}
              className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[12.5px] font-semibold text-white shadow-xs transition-colors dark:text-bg"
            >
              {isLast ? finalCtaLabel : 'Next'}
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
