/**
 * Gallery of Empirica's default banners (one per catalogue subject code, in the
 * exercise-book link-preview style). Used for course covers and profile banners.
 * The server only accepts these exact paths (functions/api/_default-banners.js).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search, X } from 'lucide-react'
import { DEFAULT_BANNERS, type DefaultBanner } from '../data/defaultBanners'
import { cn } from '../lib/cn'

const BOARDS = ['All', 'Cambridge', 'Edexcel', 'AQA', 'OCR'] as const

export default function DefaultBannerPicker({
  selectedUrl,
  preferredCodes = [],
  onPick,
  onClose,
}: {
  selectedUrl?: string | null
  /** Subject codes to list first (e.g. the course's subject, the teacher's courses). */
  preferredCodes?: string[]
  onPick: (banner: DefaultBanner) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [board, setBoard] = useState<(typeof BOARDS)[number]>('All')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Capture phase so Escape closes only the picker, not a dialog underneath it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    searchRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const preferredKey = preferredCodes.map((c) => c.toUpperCase()).join(',')
  const banners = useMemo(() => {
    const preferred = preferredKey ? preferredKey.split(',') : []
    const q = query.trim().toLowerCase()
    const rank = (b: DefaultBanner) => {
      const i = preferred.indexOf(b.code.toUpperCase())
      return i === -1 ? preferred.length : i
    }
    return DEFAULT_BANNERS.filter(
      (b) =>
        (board === 'All' || b.board === board) &&
        (!q || b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q) || b.level.toLowerCase().includes(q)),
    ).sort((a, b) => rank(a) - rank(b))
  }, [query, board, preferredKey])

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/55 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose a default banner"
        className="border-border bg-surface my-6 flex max-h-[min(720px,calc(100dvh-3rem))] w-full max-w-3xl flex-col rounded-2xl border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-border/70 space-y-3 border-b p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold">Choose a banner</h2>
              <p className="font-ui text-muted text-[12px]">One for every subject code. You can still upload your own photo.</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-text rounded-lg p-1.5 cursor-pointer">
              <X size={16} />
            </button>
          </div>
          <label className="border-border bg-bg focus-within:border-accent flex items-center gap-2 rounded-lg border px-3 py-2">
            <Search size={14} className="text-muted shrink-0" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search subject or code, e.g. Biology or 9700"
              aria-label="Search banners"
              className="text-text w-full bg-transparent text-[13px] outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Exam board">
            {BOARDS.map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={board === b}
                onClick={() => setBoard(b)}
                className={cn(
                  'font-ui rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer',
                  board === b ? 'border-accent bg-accent-soft text-accent' : 'border-border text-muted hover:text-text',
                )}
              >
                {b}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto p-4 sm:p-5">
          {banners.length === 0 ? (
            <p className="font-ui text-muted py-10 text-center text-[13px]">No banner matches “{query}”.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {banners.map((b) => {
                const selected = selectedUrl === b.url
                return (
                  <li key={b.code}>
                    <button
                      type="button"
                      onClick={() => onPick(b)}
                      aria-pressed={selected}
                      className={cn(
                        'group w-full overflow-hidden rounded-xl border text-left transition-colors cursor-pointer',
                        selected ? 'border-accent ring-accent/40 ring-2' : 'border-border hover:border-accent',
                      )}
                    >
                      <span className="relative block aspect-[3/1] w-full overflow-hidden bg-[#f6efe4]">
                        <img src={b.thumbUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        {selected && (
                          <span className="bg-accent absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-white">
                            <Check size={12} />
                          </span>
                        )}
                      </span>
                      <span className="font-ui block px-2.5 py-1.5">
                        <span className="text-text block truncate text-[12px] font-semibold">
                          {b.name} <span className="text-accent">{b.code}</span>
                        </span>
                        <span className="text-muted block truncate text-[11px]">
                          {b.board} · {b.level}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
