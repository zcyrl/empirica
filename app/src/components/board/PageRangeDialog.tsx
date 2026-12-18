import { useEffect, useMemo, useState } from 'react'
import { FileText, Loader2, X } from 'lucide-react'
import { parsePageSelection } from './pageSelection'

export default function PageRangeDialog({
  pageCount,
  title = 'Export pages',
  busy = false,
  onCancel,
  onExport,
}: {
  pageCount: number
  title?: string
  busy?: boolean
  onCancel: () => void
  onExport: (pageIndices: number[]) => void
}) {
  const [value, setValue] = useState(pageCount ? `1-${pageCount}` : '')
  const parsed = useMemo(() => parsePageSelection(value, pageCount), [value, pageCount])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [busy, onCancel])

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
      onClick={() => !busy && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-pages-title"
        className="border-border bg-surface w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="export-pages-title" className="flex items-center gap-2 text-[17px] font-semibold">
              <FileText size={17} className="text-accent" /> {title}
            </h2>
            <p className="font-ui text-muted mt-1 text-[12.5px]">
              Your writing is included. This note has {pageCount} page{pageCount === 1 ? '' : 's'}.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close"
            className="text-muted hover:bg-surface-2 hover:text-text rounded-lg p-1.5 disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        <label className="font-ui mt-4 block text-[12px] font-semibold text-muted">
          Pages
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
            placeholder="e.g. 1-5, 8, 12-20"
            className="border-border bg-bg text-text font-ui mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent disabled:opacity-60"
          />
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setValue(pageCount ? `1-${pageCount}` : '')}
            disabled={busy}
            className="font-ui border-border hover:border-accent hover:text-accent rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors disabled:opacity-50"
          >
            All pages
          </button>
          <button
            type="button"
            onClick={() => setValue('')}
            disabled={busy}
            className="font-ui border-border hover:border-accent hover:text-accent rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors disabled:opacity-50"
          >
            Clear
          </button>
          <span className="font-ui ml-auto text-[11.5px] text-muted">
            {parsed.error ? parsed.error : `${parsed.pages.length} selected`}
          </span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !!parsed.error || !parsed.pages.length}
            onClick={() => onExport(parsed.pages)}
            className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            {busy ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </div>
    </div>
  )
}
