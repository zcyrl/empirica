/**
 * Right-edge semicircle launcher (teacher only).
 *
 * Collapsed: a green half-disc tab on the right edge. Expanded: a semicircle
 * of four wedges — Whiteboard, Notes, Past papers, Graph paper.
 */
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, FileText, Grid3x3, NotebookText, Presentation } from 'lucide-react'
import { cn } from '../../lib/cn'

export type LaunchKind = 'whiteboard' | 'notes' | 'paper' | 'graph'

const ITEMS: { id: LaunchKind; label: string; hint: string; Icon: typeof Presentation }[] = [
  { id: 'whiteboard', label: 'Whiteboard', hint: 'A clean white board', Icon: Presentation },
  { id: 'notes', label: 'Notes', hint: 'PDF, images or text from your device', Icon: NotebookText },
  { id: 'paper', label: 'Past papers', hint: 'PDF only', Icon: FileText },
  { id: 'graph', label: 'Graph paper', hint: 'Squared grid for graphs and diagrams', Icon: Grid3x3 },
]

const R = 178 // outer radius
const R_IN = 62 // inner (close) disc
const GAP_DEG = 1.2

const rad = (d: number) => (d * Math.PI) / 180
const pt = (r: number, deg: number) => [R + r * Math.cos(rad(deg)), R + r * Math.sin(rad(deg))]

/** Wedge k spans from -90° (up) going anticlockwise through 180° (left) to 90° (down). */
function wedge(k: number) {
  const a0 = -90 - 45 * k - GAP_DEG / 2
  const a1 = -90 - 45 * (k + 1) + GAP_DEG / 2
  const [x0, y0] = pt(R, a0)
  const [x1, y1] = pt(R, a1)
  const [x2, y2] = pt(R_IN + 4, a1)
  const [x3, y3] = pt(R_IN + 4, a0)
  return `M${x0},${y0} A${R},${R} 0 0 0 ${x1},${y1} L${x2},${y2} A${R_IN + 4},${R_IN + 4} 0 0 1 ${x3},${y3} Z`
}

export default function RadialMenu({ onPick, busy }: { onPick: (k: LaunchKind) => void; busy?: boolean }) {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<LaunchKind | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])

  const hovered = ITEMS.find((i) => i.id === hover)

  return (
    <div ref={ref} className="pointer-events-none absolute top-1/2 right-0 z-30 -translate-y-1/2">
      {/* Collapsed tab */}
      <button
        type="button"
        aria-label="Open board launcher"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cn(
          'pointer-events-auto absolute top-1/2 right-0 flex h-[76px] w-[38px] -translate-y-1/2 items-center justify-center rounded-l-full bg-emerald-600 pl-1 text-white shadow-lg shadow-emerald-900/30 transition-all duration-200 hover:w-[44px] hover:bg-emerald-500',
          open && 'pointer-events-none translate-x-full opacity-0',
        )}
      >
        <ChevronLeft size={20} strokeWidth={2.6} />
      </button>

      {/* Expanded semicircle */}
      <div
        className={cn(
          'absolute top-1/2 right-0 origin-right -translate-y-1/2 transition-all duration-200 ease-out',
          open ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-50 opacity-0',
        )}
        style={{ width: R, height: R * 2 }}
        role="menu"
        aria-hidden={!open}
      >
        <svg
          width={R * 2}
          height={R * 2}
          viewBox={`0 0 ${R * 2} ${R * 2}`}
          className="absolute top-0 left-0 overflow-visible drop-shadow-xl"
        >
          {ITEMS.map((item, k) => (
            <path
              key={item.id}
              d={wedge(k)}
              className={cn(
                'cursor-pointer stroke-[var(--color-border)] transition-colors',
                hover === item.id ? 'fill-[var(--color-surface-2)]' : 'fill-[var(--color-surface)]',
              )}
              strokeWidth={1}
              onPointerEnter={() => setHover(item.id)}
              onPointerLeave={() => setHover(null)}
              onClick={() => {
                if (busy) return
                setOpen(false)
                onPick(item.id)
              }}
            />
          ))}
        </svg>

        {ITEMS.map((item, k) => {
          const mid = -90 - 45 * k - 22.5
          const [x, y] = pt((R + R_IN) / 2 + 4, mid)
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              disabled={busy}
              onPointerEnter={() => setHover(item.id)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(item.id)}
              onBlur={() => setHover(null)}
              onClick={() => {
                setOpen(false)
                onPick(item.id)
              }}
              className={cn(
                'font-ui absolute flex w-[84px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center text-[11.5px] leading-tight font-semibold transition-colors disabled:opacity-50',
                hover === item.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-text',
              )}
              style={{ left: x, top: y }}
              data-testid={`launch-${item.id}`}
            >
              <item.Icon size={22} strokeWidth={1.8} />
              {item.label}
            </button>
          )
        })}

        {/* Inner disc closes the menu */}
        <button
          type="button"
          aria-label="Close board launcher"
          tabIndex={open ? 0 : -1}
          onClick={() => setOpen(false)}
          className="absolute top-1/2 flex -translate-y-1/2 items-center justify-start rounded-l-full bg-emerald-600 pl-4 text-white shadow-lg transition-colors hover:bg-emerald-500"
          style={{ left: R - R_IN, width: R_IN, height: R_IN * 2 }}
        >
          <ChevronRight size={22} strokeWidth={2.6} />
        </button>

        {hovered && (
          <div
            className="border-border bg-surface font-ui pointer-events-none absolute right-[calc(100%+10px)] top-1/2 w-max max-w-[220px] -translate-y-1/2 rounded-xl border px-3 py-2 shadow-xl"
            role="tooltip"
          >
            <p className="text-[13px] font-semibold">{hovered.label}</p>
            <p className="text-muted text-[11.5px]">{hovered.hint}</p>
          </div>
        )}
      </div>
    </div>
  )
}
