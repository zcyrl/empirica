import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, FileText, Loader2, Plus, Trash2, Upload, X } from 'lucide-react'
import { api } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import type { CourseLite } from '../CourseFilterSelect'
import { NOTES_ACCEPT, planImport } from '../board/importers'
import { uid, type Tab } from '../board/model'
import { noteAssetUrl, type LibraryNoteMeta } from '../../lib/notes'

const fmtDate = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export default function NotesLibrary({
  courses,
  defaultCourseId,
}: {
  courses: CourseLite[]
  defaultCourseId?: number | null
}) {
  const push = useToastStore((s) => s.push)
  const [notes, setNotes] = useState<LibraryNoteMeta[] | null>(null)
  const [filterCourseId, setFilterCourseId] = useState<number | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadCourseId, setUploadCourseId] = useState<number | null>(defaultCourseId ?? null)
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<{ title: string; done: number; total: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(() => {
    api<LibraryNoteMeta[]>('/api/teacher/notes')
      .then(setNotes)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Could not load the notes library.', 'err')
        setNotes([])
      })
  }, [push])

  useEffect(reload, [reload])

  const openUpload = () => {
    const preferred =
      (filterCourseId && courses.some((c) => c.id === filterCourseId) ? filterCourseId : null) ??
      (defaultCourseId && courses.some((c) => c.id === defaultCourseId) ? defaultCourseId : null) ??
      courses[0]?.id ??
      null
    setUploadCourseId(preferred)
    setUploadTitle('')
    setUploadFiles([])
    setUploadOpen(true)
  }

  const pickFiles = (files: File[]) => {
    setUploadFiles(files)
    if (files.length === 1) setUploadTitle(files[0].name.replace(/\.[^.]+$/, '').slice(0, 200))
  }

  const submitUpload = async () => {
    if (!uploadCourseId) return push('Choose a course for these notes.', 'err')
    if (!uploadFiles.length) return push('Choose a PDF, image or text file to save.', 'err')
    setUploading(true)
    try {
      const plans = await planImport(uploadFiles, 'notes')
      try {
        for (const plan of plans) {
          const title = (plans.length === 1 ? uploadTitle.trim() : '') || plan.title
          const tab: Tab = {
            id: uid(8),
            kind: 'notes',
            title,
            pages: plan.pages.map((p) => ({ ...p, a: null })),
          }
          let noteId: string | null = null
          try {
            if (!plan.pages.length) throw new Error('That file has no pages to save.')
            const created = await api<{ id: string }>('/api/teacher/notes', {
              method: 'POST',
              body: JSON.stringify({ courseId: uploadCourseId, title, tab, strokes: [] }),
            })
            noteId = created.id
            const hashes: Array<string | null> = new Array(plan.pages.length).fill(null)
            const uploads: Promise<void>[] = []
            let failed: Error | null = null
            setProgress({ title, done: 0, total: plan.pages.length })
            for (let i = 0; i < plan.pages.length; i++) {
              if (failed) break
              const blob = await plan.render(i)
              const pageIndex = i
              const task = (async () => {
                const res = await fetch(`/api/teacher/notes/${encodeURIComponent(noteId!)}/assets`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'content-type': blob.type },
                  body: blob,
                })
                if (!res.ok) {
                  const err = (await res.json().catch(() => null))?.error || `Page ${pageIndex + 1} upload failed.`
                  throw new Error(err)
                }
                const data = (await res.json()) as { hash: string }
                hashes[pageIndex] = data.hash
              })()
              task.catch((e) => {
                failed = e instanceof Error ? e : new Error('Page upload failed.')
              })
              uploads.push(task)
              if (uploads.length >= 4) await uploads.shift()
              setProgress({
                title,
                done: hashes.filter(Boolean).length,
                total: plan.pages.length,
              })
            }
            await Promise.all(uploads)
            if (failed) throw failed
            const finalTab: Tab = {
              ...tab,
              pages: tab.pages.map((p, i) => ({ ...p, a: hashes[i] })),
            }
            await api(`/api/teacher/notes/${encodeURIComponent(noteId)}`, {
              method: 'PUT',
              body: JSON.stringify({ courseId: uploadCourseId, title, tab: finalTab, strokes: [] }),
            })
            setProgress({ title, done: plan.pages.length, total: plan.pages.length })
          } catch (e) {
            if (noteId) await api(`/api/teacher/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' }).catch(() => {})
            throw e
          }
        }
        push(
          plans.length === 1
            ? `Saved “${(plans.length === 1 && uploadTitle.trim()) || plans[0].title}” to the Library.`
            : `Saved ${plans.length} notes to the Library.`,
        )
        setUploadOpen(false)
        reload()
      } finally {
        plans.forEach((p) => p.dispose())
      }
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not import these notes.', 'err')
    } finally {
      setUploading(false)
      setProgress(null)
    }
  }

  const remove = async (n: LibraryNoteMeta) => {
    if (!window.confirm(`Delete “${n.title}” from the Library? This cannot be undone.`)) return
    try {
      await api(`/api/teacher/notes/${encodeURIComponent(n.id)}`, { method: 'DELETE' })
      push(`Deleted “${n.title}”.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not delete the note.', 'err')
    }
  }

  const visible = filterCourseId ? (notes || []).filter((n) => n.courseId === filterCourseId) : notes || []

  return (
    <section className="rounded-card border-border bg-surface/80 border p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[18px] font-semibold">
            <BookOpen size={17} className="text-accent" /> Library
          </h2>
          <p className="font-ui mt-1 text-[12px] text-muted">
            Saved course notes. Open one to preview, export pages, or start a board with your edits.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterCourseId ?? ''}
            onChange={(e) => setFilterCourseId(e.target.value ? Number(e.target.value) : null)}
            aria-label="Filter notes by course"
            className="border-border bg-bg text-text font-ui rounded-lg border px-2.5 py-1.5 text-[12px] outline-none focus:border-accent"
          >
            <option value="">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={openUpload}
            disabled={!courses.length}
            className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white transition-colors disabled:opacity-50"
          >
            <Plus size={14} /> Add notes
          </button>
        </div>
      </div>

      {notes === null ? (
        <div className="font-ui text-muted mt-5 flex items-center gap-2 text-[12.5px]">
          <Loader2 size={15} className="animate-spin" /> Loading Library…
        </div>
      ) : visible.length === 0 ? (
        <div className="border-border/80 mt-5 rounded-xl border border-dashed p-6 text-center">
          <FileText size={26} className="text-muted/60 mx-auto mb-2" />
          <p className="text-[13.5px] font-semibold">No saved notes yet</p>
          <p className="font-ui text-muted mt-1 text-[12px]">
            Add a PDF or images once, then reuse them in every board session for that course.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((n) => (
            <div
              key={n.id}
              className="group border-border bg-bg/40 hover:border-accent relative flex flex-col overflow-hidden rounded-xl border transition-all hover:shadow-md"
            >
              <Link to={`/teacher/library/${encodeURIComponent(n.id)}`} className="flex flex-1 flex-col">
                <div className="bg-surface-2 relative aspect-[4/3] w-full overflow-hidden">
                  {n.coverHash ? (
                    <img
                      src={noteAssetUrl(n.id, n.coverHash)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <FileText size={30} className="text-muted/50" />
                    </div>
                  )}
                  <span className="font-ui text-text absolute right-2 bottom-2 rounded-md border border-border bg-surface/90 px-1.5 py-0.5 text-[10.5px] font-semibold backdrop-blur">
                    {n.pageCount} page{n.pageCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="p-3">
                  <h3 className="group-hover:text-accent truncate text-[13px] font-semibold transition-colors">
                    {n.title}
                  </h3>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {n.courseName && (
                      <span className="font-ui bg-accent/12 text-accent max-w-full truncate rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold">
                        {n.courseName}
                      </span>
                    )}
                    {n.strokeCount > 0 && (
                      <span className="font-ui bg-emerald-500/12 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {n.strokeCount} edit{n.strokeCount === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <p className="font-ui text-muted mt-1.5 text-[11px]">Updated {fmtDate(n.updated)}</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => void remove(n)}
                title={`Delete ${n.title}`}
                aria-label={`Delete ${n.title}`}
                className="text-muted hover:text-danger hover:bg-surface-2 absolute top-2 left-2 rounded-lg p-1.5 opacity-0 transition-all group-hover:opacity-100 focus:opacity-100"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {uploadOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4"
          onClick={() => !uploading && setUploadOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-notes-title"
            className="border-border bg-surface w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="add-notes-title" className="flex items-center gap-2 text-[17px] font-semibold">
                  <Upload size={16} className="text-accent" /> Add notes to Library
                </h2>
                <p className="font-ui text-muted mt-1 text-[12px]">
                  PDF, images or text. Pages are compressed and saved once for reuse in any board session.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                disabled={uploading}
                aria-label="Close"
                className="text-muted hover:bg-surface-2 hover:text-text rounded-lg p-1.5 disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            <label className="font-ui mt-4 block text-[12px] font-semibold text-muted">
              Course
              <select
                value={uploadCourseId ?? ''}
                onChange={(e) => setUploadCourseId(e.target.value ? Number(e.target.value) : null)}
                disabled={uploading}
                className="border-border bg-bg text-text font-ui mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent disabled:opacity-60"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
              File
              <input
                ref={fileInputRef}
                type="file"
                accept={NOTES_ACCEPT}
                multiple
                disabled={uploading}
                onChange={(e) => pickFiles(Array.from(e.target.files || []))}
                className="border-border bg-bg font-ui mt-1 block w-full rounded-lg border px-3 py-2 text-[12.5px] outline-none file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-2.5 file:py-1 file:text-[11.5px] file:font-semibold file:text-white disabled:opacity-60"
              />
            </label>
            {uploadFiles.length > 0 && (
              <p className="font-ui text-muted mt-1.5 truncate text-[11.5px]">
                {uploadFiles.length === 1 ? uploadFiles[0].name : `${uploadFiles.length} files selected`}
              </p>
            )}

            <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
              Title {uploadFiles.length > 1 && <span className="font-normal">(uses each file name)</span>}
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                disabled={uploading || uploadFiles.length !== 1}
                placeholder="Notes title"
                className="border-border bg-bg font-ui mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent disabled:opacity-60"
              />
            </label>

            {progress && (
              <div className="border-border bg-bg/60 font-ui mt-4 rounded-xl border px-3 py-2.5 text-[12px]">
                <div className="flex items-center gap-2">
                  <Loader2 size={14} className="text-accent animate-spin" />
                  <span className="truncate">
                    Saving <b>{progress.title}</b>
                    {progress.total ? ` — page ${progress.done} of ${progress.total}` : '…'}
                  </span>
                </div>
                {progress.total > 0 && (
                  <div className="bg-border mt-2 h-1.5 w-full overflow-hidden rounded-full">
                    <div
                      className="bg-accent h-full rounded-full transition-[width]"
                      style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                disabled={uploading}
                className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitUpload()}
                disabled={uploading || !uploadFiles.length || !uploadCourseId}
                className={cn(
                  'bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50',
                )}
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                {uploading ? 'Saving…' : 'Save to Library'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
