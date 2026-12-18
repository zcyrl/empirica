import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, FileText, Loader2, PenLine, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import PageRangeDialog from '../../components/board/PageRangeDialog'
import { downloadBlob, exportPagesPdf, sanitizeFileName } from '../../components/board/export'
import { pageTops, type Stroke } from '../../components/board/model'
import { noteAssetUrl, type LibraryNote } from '../../lib/notes'

function svgPath(s: Stroke, top: number): string {
  const p = s.p
  const n = p.length / 2
  if (!n) return ''
  const xy = (x: number, y: number) => `${Math.round(x * 10) / 10} ${Math.round((y - top) * 10) / 10}`
  let d = `M ${xy(p[0], p[1])}`
  if (n === 1) return d
  if (n === 2) return `${d} L ${xy(p[2], p[3])}`
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 2]
    const y = p[i * 2 + 1]
    const mx = (x + p[i * 2 + 2]) / 2
    const my = (y + p[i * 2 + 3]) / 2
    d += ` Q ${xy(x, y)} ${xy(mx, my)}`
  }
  return `${d} L ${xy(p[p.length - 2], p[p.length - 1])}`
}

function strokeOnPage(s: Stroke, top: number, height: number, width: number): boolean {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < s.p.length; i += 2) {
    const x = s.p[i]
    const y = s.p[i + 1]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return maxX >= 0 && minX <= width && maxY >= top && minY <= top + height
}

function NotePageView({
  noteId,
  page,
  index,
  top,
  strokes,
}: {
  noteId: string
  page: LibraryNote['tab']['pages'][number]
  index: number
  top: number
  strokes: Stroke[]
}) {
  const localStrokes = useMemo(
    () => strokes.filter((s) => strokeOnPage(s, top, page.h, page.w)),
    [strokes, top, page.h, page.w],
  )
  return (
    <div
      id={`page-${index + 1}`}
      className="mx-auto w-full max-w-[860px] scroll-mt-24"
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 1000px' }}
    >
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="font-ui text-muted text-[11.5px] font-semibold">Page {index + 1}</span>
        <span className="font-ui text-muted text-[11px]">{localStrokes.length ? `${localStrokes.length} edit${localStrokes.length === 1 ? '' : 's'}` : ''}</span>
      </div>
      <div
        className="border-border bg-surface relative w-full overflow-hidden rounded-xl border shadow-sm"
        style={{ aspectRatio: `${page.w} / ${page.h}` }}
      >
        <div className="absolute inset-0 bg-white">
          {page.a ? (
            <img
              src={noteAssetUrl(noteId, page.a)}
              alt={`Page ${index + 1}`}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="font-ui text-muted flex h-full items-center justify-center text-[13px]">
              Page image unavailable
            </div>
          )}
        </div>
        {localStrokes.length > 0 && (
          <svg
            viewBox={`0 0 ${page.w} ${page.h}`}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden
          >
            {localStrokes.map((s) => (
              <path
                key={s.id}
                d={svgPath(s, top)}
                fill="none"
                stroke={s.c}
                strokeWidth={s.w}
                strokeLinecap={s.tool === 'pen' ? 'round' : 'butt'}
                strokeLinejoin="round"
                opacity={s.tool === 'hl' ? 0.4 : 1}
                style={s.tool === 'hl' ? { mixBlendMode: 'multiply' } : undefined}
              />
            ))}
          </svg>
        )}
      </div>
    </div>
  )
}

export default function NotePreview() {
  const { noteId = '' } = useParams()
  const navigate = useNavigate()
  const push = useToastStore((s) => s.push)
  const [note, setNote] = useState<LibraryNote | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    api<LibraryNote>(`/api/teacher/notes/${encodeURIComponent(noteId)}`)
      .then(setNote)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load this note.'))
      .finally(() => setLoading(false))
  }, [noteId])

  useEffect(load, [load])

  const tops = useMemo(() => (note ? pageTops(note.tab) : []), [note])

  if (loading) return <Splash />

  if (error || !note) {
    return (
      <div>
        <Link to="/teacher/live" className="font-ui text-muted hover:text-accent inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
          <ArrowLeft size={14} /> Back to Live Sessions
        </Link>
        <div className="border-border bg-surface/80 rounded-card mt-4 border p-8 text-center">
          <FileText size={30} className="text-muted/60 mx-auto mb-3" />
          <h1 className="text-[20px] font-semibold">Note unavailable</h1>
          <p className="font-ui text-muted mt-1 text-[13px]">{error || 'This note was not found.'}</p>
        </div>
      </div>
    )
  }

  const startBoard = async () => {
    setStarting(true)
    try {
      const res = await api<{ id: number }>('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'board',
          now: true,
          title: note.title,
          courseId: note.courseId,
          noteId: note.id,
        }),
      })
      navigate(`/board/${res.id}`)
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not start the board.', 'err')
      setStarting(false)
    }
  }

  const exportSelected = async (indices: number[]) => {
    setExporting(true)
    try {
      const blob = await exportPagesPdf(
        {
          tab: note.tab,
          strokes: note.strokes,
          assetUrl: (hash) => noteAssetUrl(note.id, hash),
        },
        indices,
      )
      downloadBlob(blob, `${sanitizeFileName(note.title, 'notes')}.pdf`)
      push(`Exported ${indices.length} page${indices.length === 1 ? '' : 's'} as PDF.`)
      setExportOpen(false)
    } catch (e) {
      push(e instanceof Error ? e.message : 'Export failed.', 'err')
    } finally {
      setExporting(false)
    }
  }

  const remove = async () => {
    if (!window.confirm(`Delete “${note.title}” from the Library? This cannot be undone.`)) return
    setDeleting(true)
    try {
      await api(`/api/teacher/notes/${encodeURIComponent(note.id)}`, { method: 'DELETE' })
      push(`Deleted “${note.title}”.`)
      navigate('/teacher/live')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not delete the note.', 'err')
      setDeleting(false)
    }
  }

  return (
    <div>
      <div className="mb-4">
        <Link
          to="/teacher/live"
          className="font-ui text-muted hover:text-accent inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
        >
          <ArrowLeft size={14} /> Back to Live Sessions
        </Link>
      </div>

      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-semibold sm:text-[30px]">{note.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {note.courseName && (
              <span className="font-ui bg-accent/12 text-accent rounded-md px-2 py-0.5 text-[11.5px] font-semibold">
                {note.courseName}
              </span>
            )}
            <span className="font-ui text-muted text-[12px]">
              {note.pageCount} page{note.pageCount === 1 ? '' : 's'}
              {note.strokeCount > 0 ? ` · ${note.strokeCount} saved edit${note.strokeCount === 1 ? '' : 's'}` : ''}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            disabled={exporting || !note.pageCount}
            className="font-ui border-border bg-surface hover:border-accent hover:text-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors disabled:opacity-50"
          >
            {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export pages
          </button>
          <button
            type="button"
            onClick={() => void startBoard()}
            disabled={starting}
            className="font-ui dark:text-bg inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-60"
          >
            {starting ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />}
            {starting ? 'Opening board…' : 'Start board session'}
          </button>
          <button
            type="button"
            onClick={() => void remove()}
            disabled={deleting}
            title="Delete note"
            aria-label="Delete note"
            className="text-muted hover:text-danger hover:bg-surface-2 rounded-lg p-2.5 disabled:opacity-50"
          >
            {deleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
          </button>
        </div>
      </header>

      {note.tab.pages.length === 0 ? (
        <div className="border-border bg-surface/70 rounded-card border p-10 text-center">
          <p className="text-[15px] font-semibold">This note has no pages yet.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {note.tab.pages.map((pg, i) => (
            <NotePageView
              key={i}
              noteId={note.id}
              page={pg}
              index={i}
              top={tops[i]}
              strokes={note.strokes}
            />
          ))}
        </div>
      )}

      {exportOpen && (
        <PageRangeDialog
          pageCount={note.pageCount}
          title="Export note pages"
          busy={exporting}
          onCancel={() => setExportOpen(false)}
          onExport={(indices) => void exportSelected(indices)}
        />
      )}
    </div>
  )
}
