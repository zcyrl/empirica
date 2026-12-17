/**
 * Bottom-right camera group for the board.
 *
 * - 1–2 active cameras: live video tiles, grouped in one compact panel.
 * - 3+ active cameras: collapsed into a stack of profile pictures.
 * - Pressing the group opens a floating, vertically scrollable window with
 *   every active camera in a 6×6 grid (36 visible, scroll for more).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Video, X } from 'lucide-react'
import type { BoardMediaClient } from './media'

export interface CameraTile {
  owner: string
  label: string
  avatarUrl?: string | null
}

interface ShownTile extends CameraTile {
  el: HTMLVideoElement
}

const GRID_COLS = 6
const FACE_STACK_MAX = 4

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export default function CameraDock({
  voice,
  tiles,
  title = 'Class cameras',
}: {
  voice: BoardMediaClient
  tiles: CameraTile[]
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const shown = tiles.flatMap((tile) => {
    const el = voice.getVideo(tile.owner)
    return el ? [{ ...tile, el }] : []
  })

  useEffect(() => {
    if (open && shown.length === 0) setOpen(false)
  }, [open, shown.length])

  if (!shown.length) return null
  const collapsed = shown.length > 2

  return (
    <>
      {!open &&
        (collapsed ? (
          <button
            type="button"
            data-testid="camera-dock"
            data-mode="avatars"
            aria-label={`Open ${shown.length} cameras`}
            aria-haspopup="dialog"
            title={`${shown.length} cameras on — open all`}
            onClick={() => setOpen(true)}
            className="font-ui border-border bg-surface/95 hover:border-accent pointer-events-auto absolute right-3 bottom-[calc(136px+env(safe-area-inset-bottom))] sm:bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 flex max-w-[calc(100vw-24px)] cursor-pointer items-center gap-2 rounded-full border p-1.5 pr-3 shadow-xl backdrop-blur transition-colors"
          >
            <span className="flex -space-x-2.5">
              {shown.slice(0, FACE_STACK_MAX).map((tile) => (
                <span
                  key={tile.owner}
                  className="ring-surface bg-accent/15 relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2"
                >
                  <PersonFace tile={tile} />
                </span>
              ))}
            </span>
            <span className="text-text inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums">
              <Video size={13} className="text-accent" />
              {shown.length}
            </span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="camera-dock"
            data-mode="videos"
            aria-label={`Open ${shown.length} camera${shown.length === 1 ? '' : 's'}`}
            aria-haspopup="dialog"
            title="Open all cameras"
            onClick={() => setOpen(true)}
            className="border-border bg-surface/95 hover:border-accent pointer-events-auto absolute right-3 bottom-[calc(136px+env(safe-area-inset-bottom))] sm:bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 flex max-w-[calc(100vw-24px)] cursor-pointer items-center gap-1.5 rounded-2xl border p-1.5 text-left shadow-xl backdrop-blur transition-colors"
          >
            {shown.map((tile) => (
              <span
                key={tile.owner}
                className="border-border bg-black relative block h-[74px] w-[116px] shrink-0 overflow-hidden rounded-xl border sm:h-[86px] sm:w-[136px]"
              >
                <AttachedVideo el={tile.el} />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-0.5 text-[10.5px] font-semibold text-white">
                  {tile.label}
                </span>
              </span>
            ))}
            <span className="bg-surface/90 text-muted pointer-events-none absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full shadow-sm">
              <Maximize2 size={11} />
            </span>
          </button>
        ))}

      {open && createPortal(<CameraWindow tiles={shown} title={title} onClose={close} />, document.body)}
    </>
  )
}

function CameraWindow({
  tiles,
  title,
  onClose,
}: {
  tiles: ShownTile[]
  title: string
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    closeRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="camera-window"
        className="border-border bg-surface flex max-h-[min(88dvh,900px)] w-[min(96vw,1120px)] flex-col overflow-hidden rounded-2xl border shadow-2xl"
      >
        <div className="border-border flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Video size={16} className="text-accent shrink-0" />
            <h2 className="text-text truncate text-[14.5px] font-semibold">{title}</h2>
            <span className="font-ui bg-surface-2 text-muted rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums">
              {tiles.length}
            </span>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close cameras"
            onClick={onClose}
            className="text-muted hover:bg-surface-2 hover:text-text flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto p-3"
          data-testid="camera-scroll"
          // Exactly six tile rows fit (padding and 5 gaps included); more rows scroll.
          style={{ maxHeight: 'calc((min(96vw, 1120px) - 66px) * 0.5625 + 64px)' }}
        >
          <div
            className="grid gap-2"
            data-testid="camera-grid"
            data-columns={GRID_COLS}
            style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}
          >
            {tiles.map((tile) => (
              <div
                key={tile.owner}
                data-testid="camera-tile"
                className="border-border bg-black relative aspect-video overflow-hidden rounded-lg border"
              >
                <AttachedVideo el={tile.el} />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1 text-[10px] font-semibold text-white">
                  {tile.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function PersonFace({ tile }: { tile: CameraTile }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [tile.avatarUrl])
  if (tile.avatarUrl && !failed) {
    return (
      <img
        src={tile.avatarUrl}
        alt=""
        className="h-full w-full object-cover"
        onError={() => setFailed(true)}
        draggable={false}
      />
    )
  }
  return (
    <span className="text-accent flex h-full w-full items-center justify-center text-[10.5px] font-bold">
      {initials(tile.label)}
    </span>
  )
}

/** Move a voice-owned <video> element into a React tile without recreating it. */
function AttachedVideo({ el }: { el: HTMLVideoElement }) {
  const hostRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.appendChild(el)
    void el.play().catch(() => {})
    return () => {
      if (el.parentElement === host) host.removeChild(el)
    }
  }, [el])
  return <div ref={hostRef} className="h-full w-full [&>video]:h-full [&>video]:w-full [&>video]:object-cover" />
}
