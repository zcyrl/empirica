import { useEffect, useRef } from 'react'
import { FileText, Grid3x3, NotebookText, Presentation, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { Tab, TabKind } from './model'

const ICONS: Record<TabKind, typeof Presentation> = {
  whiteboard: Presentation,
  notes: NotebookText,
  paper: FileText,
  graph: Grid3x3,
}

interface Props {
  tabs: Tab[]
  current: string | null
  /** The teacher's active tab (shown to students as a marker). */
  teacherTab: string | null
  canClose: boolean
  onSelect: (id: string) => void
  onClose?: (id: string) => void
}

export default function BoardTabs({ tabs, current, teacherTab, canClose, onSelect, onClose }: Props) {
  const stripRef = useRef<HTMLDivElement>(null)

  // Keep the selected tab scrolled into view.
  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [current, tabs.length])

  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label="Open board tabs"
      // Faded ends (mask gradient) so overflowing tabs melt into the header
      // instead of being sliced by a straight clip edge.
      style={{
        maskImage: 'linear-gradient(to right, transparent 0, black 28px, black calc(100% - 28px), transparent 100%)',
        WebkitMaskImage:
          'linear-gradient(to right, transparent 0, black 28px, black calc(100% - 28px), transparent 100%)',
      }}
      className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1 [scrollbar-width:none]"
      onWheel={(e) => {
        if (stripRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) stripRef.current.scrollLeft += e.deltaY
      }}
    >
      {tabs.map((t, i) => {
        const Icon = ICONS[t.kind]
        const selected = t.id === current
        return (
          <div
            key={t.id}
            role="tab"
            aria-selected={selected}
            tabIndex={0}
            onClick={() => onSelect(t.id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(t.id)}
            onAuxClick={(e) => {
              if (e.button === 1 && canClose && onClose) onClose(t.id)
            }}
            title={`${t.title}${i < 9 ? ` (Alt+${i + 1})` : ''}`}
            className={cn(
              'group font-ui relative flex h-9 max-w-[220px] min-w-[110px] shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3 text-[12.5px] font-semibold transition-colors',
              selected
                ? 'border-accent/50 bg-accent/15 text-text'
                : 'text-muted hover:bg-surface-2 hover:text-text border-transparent',
            )}
          >
            <Icon size={15} className={cn('shrink-0', selected ? 'text-accent' : '')} />
            <span className="truncate">{t.title || 'Untitled'}</span>
            {teacherTab === t.id && !canClose && (
              <span
                className="ml-auto h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                title="Your teacher is on this tab"
                aria-label="Teacher is here"
              />
            )}
            {canClose && onClose && (
              <button
                type="button"
                aria-label={`Close ${t.title}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(t.id)
                }}
                className={cn(
                  'hover:bg-surface-2 -mr-1.5 ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-opacity',
                  selected ? 'opacity-80' : 'opacity-0 group-hover:opacity-70',
                )}
              >
                <X size={13} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
