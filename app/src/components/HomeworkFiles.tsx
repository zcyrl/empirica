import { Download, FileText, Image as ImageIcon, Loader2, X } from 'lucide-react'
import type { HomeworkFile } from '../lib/types'
import { formatBytes } from '../lib/homework'

/** Attached files: open in a new tab, download, and (while editing) remove. */
export default function HomeworkFiles({
  files,
  base,
  onRemove,
  removingId,
}: {
  files: HomeworkFile[]
  /** e.g. `/api/me/homework/12/files` */
  base: string
  onRemove?: (file: HomeworkFile) => void
  removingId?: string | null
}) {
  if (files.length === 0) return null
  return (
    <ul className="space-y-1.5">
      {files.map((f) => {
        const Icon = f.mime.startsWith('image/') ? ImageIcon : FileText
        return (
          <li key={f.id} className="border-border bg-bg/60 font-ui flex items-center gap-1 rounded-lg border pl-3 text-[12.5px]">
            <Icon size={15} className="text-muted shrink-0" aria-hidden />
            <a
              href={`${base}/${f.id}`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-accent min-w-0 flex-1 truncate px-1.5 py-2.5 font-semibold"
            >
              {f.name}
            </a>
            <span className="text-muted shrink-0 text-[11.5px]">{formatBytes(f.size)}</span>
            {onRemove ? (
              <button
                type="button"
                onClick={() => onRemove(f)}
                disabled={removingId === f.id}
                aria-label={`Remove ${f.name}`}
                className="text-muted flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center hover:text-red-500"
              >
                {removingId === f.id ? <Loader2 size={14} className="animate-spin" /> : <X size={15} />}
              </button>
            ) : (
              <a
                href={`${base}/${f.id}?download`}
                aria-label={`Download ${f.name}`}
                className="text-muted hover:text-accent flex h-10 w-10 shrink-0 items-center justify-center"
              >
                <Download size={15} />
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}
