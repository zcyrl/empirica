import { useEffect, useRef, useState } from 'react'
import {
  Eraser,
  Hand,
  Highlighter,
  Minus,
  PenLine,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  Wand2,
  FilePlus2,
  Maximize,
  Palette,
  Mic,
  MicOff,
  Video,
  VideoOff,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import type { GridKind, Tool } from './model'

export const PEN_COLORS = [
  '#1f2328',
  '#ffffff',
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#d97706',
  '#9333ea',
  '#0d9488',
  '#db2777',
  '#facc15',
]
export const HL_COLORS = ['#facc15', '#4ade80', '#f472b6', '#60a5fa', '#fb923c', '#c084fc', '#2dd4bf', '#f87171']

export const PAGE_COLORS: { c: string; name: string }[] = [
  { c: '#ffffff', name: 'White' },
  { c: '#fbf6e9', name: 'Cream' },
  { c: '#eef0f2', name: 'Grey' },
  { c: '#e8f5ee', name: 'Mint' },
  { c: '#e8f1fb', name: 'Sky' },
  { c: '#1f3a2e', name: 'Chalkboard' },
  { c: '#1c1f24', name: 'Blackboard' },
  { c: '#172338', name: 'Navy' },
]
const GRIDS: { id: GridKind; label: string }[] = [
  { id: 'none', label: 'Plain' },
  { id: 'grid', label: 'Squares' },
  { id: 'lines', label: 'Lines' },
  { id: 'dots', label: 'Dots' },
]
const GRID_SIZES = [
  { n: 15, label: 'S' },
  { n: 25, label: 'M' },
  { n: 40, label: 'L' },
]

export interface PageLook {
  color: string
  grid: GridKind
  size: number
}
export const PEN_SIZES = [2, 4, 7, 12]
export const HL_SIZES = [14, 22, 34]
export const ERASER_SIZES = [8, 18, 40]

interface Props {
  tool: Tool
  setTool: (t: Tool) => void
  color: string
  setColor: (c: string) => void
  size: number
  setSize: (n: number) => void
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onClear: () => void
  onAddPage: (() => void) | null
  /** Page colour/grid of the current blank tab, or null for documents. */
  page: PageLook | null
  onPage: (patch: Partial<PageLook>) => void
  /** Teacher mic/camera as toolbar icons (rendered only when handlers are given). */
  micOn?: boolean
  micBusy?: boolean
  onToggleMic?: () => void
  cameraOn?: boolean
  cameraBusy?: boolean
  cameraLocked?: boolean
  onToggleCamera?: () => void
}

const TOOLS: { id: Tool; label: string; key: string; Icon: typeof Hand }[] = [
  { id: 'hand', label: 'Move (H / hold Space)', key: 'H', Icon: Hand },
  { id: 'pen', label: 'Pen (P)', key: 'P', Icon: PenLine },
  { id: 'hl', label: 'Highlighter (M)', key: 'M', Icon: Highlighter },
  { id: 'eraser', label: 'Eraser (E)', key: 'E', Icon: Eraser },
  { id: 'laser', label: 'Laser pointer (L)', key: 'L', Icon: Wand2 },
]

export default function BoardToolbar(p: Props) {
  const [palette, setPalette] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [pageOpen, setPageOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!palette && !confirmClear && !pageOpen) return
    const close = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setPalette(false)
        setConfirmClear(false)
        setPageOpen(false)
      }
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [palette, confirmClear, pageOpen])


  useEffect(() => {
    if (!p.page) setPageOpen(false)
  }, [p.page])

  const colors = p.tool === 'hl' ? HL_COLORS : PEN_COLORS
  const sizes = p.tool === 'hl' ? HL_SIZES : p.tool === 'eraser' ? ERASER_SIZES : PEN_SIZES
  const showsColor = p.tool === 'pen' || p.tool === 'hl'

  const pick = (t: Tool) => {
    setPageOpen(false)
    setConfirmClear(false)
    if (t === p.tool && (t === 'pen' || t === 'hl' || t === 'eraser')) setPalette((v) => !v)
    else {
      p.setTool(t)
      setPalette(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-x-0 bottom-[calc(14px+env(safe-area-inset-bottom))] z-20 flex justify-center px-3"
    >
      <div className="pointer-events-auto relative z-20">
        {palette && (
          <div
            role="dialog"
            aria-label="Pen options"
            className="border-border bg-surface/95 absolute bottom-[calc(100%+10px)] left-1/2 w-[248px] -translate-x-1/2 rounded-2xl border p-3 shadow-2xl backdrop-blur"
          >
            {showsColor && (
              <>
                <div className={cn('grid gap-2.5 px-1', colors.length > 8 ? 'grid-cols-5' : 'grid-cols-4')}>
                  {colors.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Colour ${c}`}
                      onClick={() => p.setColor(c)}
                      className={cn(
                        'mx-auto h-8 w-8 rounded-full border-2 transition-transform hover:scale-110',
                        p.color === c
                          ? 'border-text ring-accent ring-2 ring-offset-2 ring-offset-transparent'
                          : c === '#ffffff'
                            ? 'border-border'
                            : 'border-transparent',
                      )}
                      style={{ background: c }}
                    />
                  ))}
                </div>
                <label className="font-ui text-muted mt-3 flex cursor-pointer items-center justify-center gap-2 text-[11.5px] font-medium">
                  <span
                    className="h-6 w-6 rounded-full border border-white/30"
                    style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}
                  />
                  Custom colour
                  <input
                    type="color"
                    value={p.color}
                    onChange={(e) => p.setColor(e.target.value)}
                    className="sr-only"
                  />
                </label>
                <div className="bg-border my-3 h-px" />
              </>
            )}
            <div className="flex items-center justify-center gap-2">
              {sizes.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`Size ${n}`}
                  onClick={() => p.setSize(n)}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
                    p.size === n ? 'bg-accent/20' : 'hover:bg-surface-2',
                  )}
                >
                  <span
                    className="rounded-full"
                    style={{
                      width: Math.min(26, 3 + n * (p.tool === 'eraser' ? 0.5 : p.tool === 'hl' ? 0.6 : 1.4)),
                      height: Math.min(26, 3 + n * (p.tool === 'eraser' ? 0.5 : p.tool === 'hl' ? 0.6 : 1.4)),
                      background: p.tool === 'eraser' ? 'transparent' : p.color,
                      border: p.tool === 'eraser' ? '1.5px dashed currentColor' : undefined,
                      opacity: p.tool === 'hl' ? 0.6 : 1,
                    }}
                  />
                </button>
              ))}
            </div>
            <p className="font-ui text-muted mt-2 text-center text-[11px]">
              {p.tool === 'hl'
                ? 'Drag to highlight over notes and papers.'
                : p.tool === 'eraser'
                  ? 'Drag across strokes to erase them.'
                  : 'Write with a pen, mouse or finger.'}
            </p>
          </div>
        )}

        {pageOpen && p.page && (
          <div
            role="dialog"
            aria-label="Board page settings"
            data-testid="page-settings"
            className="border-border bg-surface/95 absolute bottom-[calc(100%+10px)] left-1/2 w-[272px] -translate-x-1/2 rounded-2xl border p-3.5 shadow-2xl backdrop-blur"
          >
            <p className="font-ui text-muted mb-2 text-[11px] font-semibold tracking-wide uppercase">Board colour</p>
            <div className="grid grid-cols-4 gap-2">
              {PAGE_COLORS.map(({ c, name }) => (
                <button
                  key={c}
                  type="button"
                  title={name}
                  aria-label={`Board colour ${name}`}
                  aria-pressed={p.page!.color === c}
                  onClick={() => p.onPage({ color: c })}
                  className={cn(
                    'h-9 rounded-lg border-2 transition-transform hover:scale-105',
                    p.page!.color === c ? 'border-accent ring-accent/40 ring-2' : 'border-border',
                  )}
                  style={{ background: c }}
                />
              ))}
            </div>
            <label className="font-ui text-muted mt-2 flex cursor-pointer items-center gap-2 text-[11.5px] font-medium">
              <span
                className="border-border h-5 w-5 rounded-md border"
                style={{ background: p.page.color }}
              />
              Custom colour
              <input
                type="color"
                value={p.page.color}
                onChange={(e) => p.onPage({ color: e.target.value })}
                className="sr-only"
              />
            </label>
            <div className="bg-border my-3 h-px" />
            <p className="font-ui text-muted mb-2 text-[11px] font-semibold tracking-wide uppercase">Grid</p>
            <div className="grid grid-cols-4 gap-1.5">
              {GRIDS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={p.page!.grid === g.id}
                  onClick={() => p.onPage({ grid: g.id })}
                  className={cn(
                    'font-ui flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-[10.5px] font-semibold transition-colors',
                    p.page!.grid === g.id ? 'border-accent bg-accent/15' : 'border-border hover:bg-surface-2',
                  )}
                >
                  <GridIcon kind={g.id} />
                  {g.label}
                </button>
              ))}
            </div>
            <div className={cn('mt-2.5 flex items-center gap-2', p.page.grid === 'none' && 'pointer-events-none opacity-40')}>
              <span className="font-ui text-muted text-[11.5px] font-medium">Spacing</span>
              <div className="ml-auto flex gap-1">
                {GRID_SIZES.map((g) => (
                  <button
                    key={g.n}
                    type="button"
                    aria-label={`Grid spacing ${g.label}`}
                    aria-pressed={p.page!.size === g.n}
                    onClick={() => p.onPage({ size: g.n })}
                    className={cn(
                      'font-ui h-8 w-9 rounded-lg border text-[12px] font-semibold',
                      p.page!.size === g.n ? 'border-accent bg-accent/15' : 'border-border hover:bg-surface-2',
                    )}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="font-ui text-muted mt-2.5 text-[11px]">Applies to every page of this tab, for everyone.</p>
          </div>
        )}

        {confirmClear && (
          <div className="border-border bg-surface/95 absolute bottom-[calc(100%+10px)] right-0 w-[230px] rounded-2xl border p-3 shadow-2xl backdrop-blur">
            <p className="font-ui text-[12.5px] font-semibold">Clear all writing on this tab?</p>
            <p className="font-ui text-muted mt-0.5 text-[11.5px]">You can undo this.</p>
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="font-ui hover:bg-surface-2 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  p.onClear()
                  setConfirmClear(false)
                }}
                className="font-ui bg-danger rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="border-border bg-surface/95 flex max-w-[calc(100vw-24px)] items-center gap-0.5 overflow-x-auto rounded-2xl border p-1.5 shadow-xl backdrop-blur [scrollbar-width:none]">
          {TOOLS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={p.tool === id}
              onClick={() => pick(id)}
              className={cn(
                'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors',
                p.tool === id ? 'bg-text text-bg' : 'text-text hover:bg-surface-2',
              )}
            >
              <Icon size={19} />
              {(id === 'pen' || id === 'hl') && (
                <span
                  className="ring-surface absolute right-1.5 bottom-1.5 h-2.5 w-2.5 rounded-full ring-2"
                  style={{ background: p.tool === id ? p.color : id === 'pen' ? PEN_COLORS[0] : HL_COLORS[0] }}
                />
              )}
            </button>
          ))}
          <span className="bg-border mx-1 h-6 w-px shrink-0" />
          <IconBtn label="Zoom out (-)" onClick={p.onZoomOut}>
            <Minus size={17} />
          </IconBtn>
          <button
            type="button"
            title="Fit to width (0)"
            onClick={p.onFit}
            className="font-ui text-text hover:bg-surface-2 h-10 min-w-[52px] shrink-0 rounded-xl px-1 text-[12px] font-semibold tabular-nums"
          >
            {p.zoom}%
          </button>
          <IconBtn label="Zoom in (+)" onClick={p.onZoomIn}>
            <Plus size={17} />
          </IconBtn>
          <span className="bg-border mx-1 h-6 w-px shrink-0" />
          <IconBtn label="Undo (Ctrl+Z)" onClick={p.onUndo} disabled={!p.canUndo}>
            <Undo2 size={18} />
          </IconBtn>
          <IconBtn label="Redo (Ctrl+Shift+Z)" onClick={p.onRedo} disabled={!p.canRedo}>
            <Redo2 size={18} />
          </IconBtn>
          {p.onAddPage && (
            <IconBtn label="Add a page" onClick={p.onAddPage}>
              <FilePlus2 size={18} />
            </IconBtn>
          )}
          {p.page && (
            <IconBtn
              label="Board colour and grid"
              onClick={() => {
                setPalette(false)
                setConfirmClear(false)
                setPageOpen((v) => !v)
              }}
            >
              <Palette size={18} />
            </IconBtn>
          )}
          {(p.onToggleMic || p.onToggleCamera) && (
            <div className="hidden items-center gap-0.5 sm:flex">
              <span className="bg-border mx-1 h-6 w-px shrink-0" />
              {p.onToggleMic && (
                <IconBtn
                  label={p.micBusy ? 'Connecting…' : p.micOn ? 'Mute your microphone' : 'Talk to your students'}
                  onClick={p.onToggleMic}
                  disabled={p.micBusy}
                  active={!!p.micOn}
                  testId="teacher-mic"
                >
                  {p.micOn ? <Mic size={18} /> : <MicOff size={18} />}
                </IconBtn>
              )}
              {p.onToggleCamera && (
                <IconBtn
                  label={
                    p.cameraLocked
                      ? 'Board camera requires 3 Months or 1 Year plan'
                      : p.cameraBusy
                        ? 'Connecting…'
                        : p.cameraOn
                          ? 'Turn off your camera'
                          : 'Show yourself to your students'
                  }
                  onClick={p.onToggleCamera}
                  disabled={p.cameraBusy || p.cameraLocked}
                  active={!!p.cameraOn}
                  testId="teacher-camera"
                >
                  {p.cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
                </IconBtn>
              )}
              <span className="bg-border mx-1 h-6 w-px shrink-0" />
            </div>
          )}
          <span className="bg-border mx-1 h-6 w-px shrink-0 sm:hidden" />
          <IconBtn
            label="Clear this tab"
            onClick={() => {
              setPalette(false)
              setPageOpen(false)
              setConfirmClear((v) => !v)
            }}
          >
            <Trash2 size={17} />
          </IconBtn>
        </div>
      </div>
      {(p.onToggleMic || p.onToggleCamera) && (
        <div
          data-testid="teacher-voice-bar"
          className="border-border bg-surface/95 pointer-events-auto absolute right-3 bottom-[calc(100%+8px)] z-10 flex items-center gap-0.5 rounded-2xl border p-1.5 shadow-xl backdrop-blur sm:hidden"
        >
          {p.onToggleMic && (
            <IconBtn
              label={p.micBusy ? 'Connecting…' : p.micOn ? 'Mute your microphone' : 'Talk to your students'}
              onClick={p.onToggleMic}
              disabled={p.micBusy}
              active={!!p.micOn}
              testId="teacher-mic"
            >
              {p.micOn ? <Mic size={18} /> : <MicOff size={18} />}
            </IconBtn>
          )}
          {p.onToggleCamera && (
            <IconBtn
              label={
                p.cameraLocked
                  ? 'Board camera requires 3 Months or 1 Year plan'
                  : p.cameraBusy
                    ? 'Connecting…'
                    : p.cameraOn
                      ? 'Turn off your camera'
                      : 'Show yourself to your students'
              }
              onClick={p.onToggleCamera}
              disabled={p.cameraBusy || p.cameraLocked}
              active={!!p.cameraOn}
              testId="teacher-camera"
            >
              {p.cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
            </IconBtn>
          )}
        </div>
      )}
    </div>
  )
}

function IconBtn({
  label,
  onClick,
  disabled,
  active,
  testId,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  active?: boolean
  testId?: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-35 disabled:hover:bg-transparent',
        active ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'text-text hover:bg-surface-2',
      )}
    >
      {children}
    </button>
  )
}

export function ViewerZoom({ zoom, onIn, onOut, onFit }: { zoom: number; onIn: () => void; onOut: () => void; onFit: () => void }) {
  return (
    <div className="border-border bg-surface/95 pointer-events-auto absolute bottom-[calc(14px+env(safe-area-inset-bottom))] left-3 z-20 flex max-sm:hidden items-center gap-0.5 rounded-xl border p-1 shadow-lg backdrop-blur">
      <IconBtn label="Zoom out" onClick={onOut}>
        <Minus size={16} />
      </IconBtn>
      <button
        type="button"
        onClick={onFit}
        title="Fit to width"
        className="font-ui hover:bg-surface-2 h-10 min-w-[48px] rounded-xl text-[12px] font-semibold tabular-nums"
      >
        {zoom}%
      </button>
      <IconBtn label="Zoom in" onClick={onIn}>
        <Plus size={16} />
      </IconBtn>
      <IconBtn label="Fit to width" onClick={onFit}>
        <Maximize size={15} />
      </IconBtn>
    </div>
  )
}

function GridIcon({ kind }: { kind: GridKind }) {
  const stroke = 'currentColor'
  return (
    <svg width="26" height="18" viewBox="0 0 26 18" aria-hidden className="opacity-80">
      <rect x="0.5" y="0.5" width="25" height="17" rx="2.5" fill="none" stroke={stroke} strokeOpacity="0.5" />
      {kind === 'grid' &&
        [6.5, 13, 19.5].map((x) => <line key={`v${x}`} x1={x} y1="1" x2={x} y2="17" stroke={stroke} strokeOpacity="0.45" />)}
      {kind === 'grid' &&
        [6, 12].map((y) => <line key={`h${y}`} x1="1" y1={y} x2="25" y2={y} stroke={stroke} strokeOpacity="0.45" />)}
      {kind === 'lines' &&
        [6, 10, 14].map((y) => <line key={y} x1="1" y1={y} x2="25" y2={y} stroke={stroke} strokeOpacity="0.45" />)}
      {kind === 'dots' &&
        [6.5, 13, 19.5].flatMap((x) => [6, 12].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill={stroke} />))}
    </svg>
  )
}
