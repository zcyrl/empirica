import { FormEvent, useRef, useState } from 'react'
import { ExternalLink, FileText, Loader2, Paperclip, X } from 'lucide-react'
import { api } from '../lib/api'
import {
  FILE_ACCEPT,
  MAX_FILE_BYTES,
  MAX_MATERIAL_FILES,
  MAX_MATERIAL_LINKS,
  dateInputFromDue,
  dueFromDateInput,
  formatBytes,
  normalizeLink,
  shortLink,
  uploadHomeworkFile,
} from '../lib/homework'
import { useToastStore } from '../store/toastStore'
import type { HomeworkItem } from '../lib/types'

const labelClass = 'font-ui text-muted mt-4 block text-[12.5px] font-semibold'
const inputClass =
  'border-border bg-bg text-text placeholder:text-muted/60 focus:border-accent mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none'

function Attached({ icon: Icon, text, note, onRemove }: { icon: typeof FileText; text: string; note?: string; onRemove: () => void }) {
  return (
    <li className="border-border bg-bg/60 font-ui flex items-center gap-2.5 rounded-lg border pl-3 text-[12.5px]">
      <Icon size={15} className="text-muted shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate font-semibold">{text}</span>
      {note && <span className="text-muted shrink-0 text-[11.5px]">{note}</span>}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${text}`}
        className="text-muted flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center hover:text-red-500"
      >
        <X size={15} />
      </button>
    </li>
  )
}

/**
 * Assign or edit homework, with worksheets and links. Used by teachers and by
 * assistants (through their own API). Give it a new `key` to start over.
 */
export default function HomeworkForm({
  courses,
  base,
  editing,
  onSaved,
  onChanged,
  onCancel,
}: {
  courses: { id: number; name: string; note?: string }[]
  /** `/api/teacher/homework` or `/api/assistant/homework` */
  base: string
  editing: HomeworkItem | null
  onSaved: () => void
  /** Saved, but a file still needs attention: refresh the list, keep the form. */
  onChanged: () => void
  onCancel: () => void
}) {
  const push = useToastStore((s) => s.push)
  /** Set as soon as the homework exists, so a retry never assigns it twice. */
  const [savedId, setSavedId] = useState<number | null>(editing?.id ?? null)
  const [courseId, setCourseId] = useState<number | null>(editing?.courseId ?? courses[0]?.id ?? null)
  const [title, setTitle] = useState(editing?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [dueAt, setDueAt] = useState(dateInputFromDue(editing?.dueAt ?? null))
  const [kept, setKept] = useState(editing?.materials?.filter((m) => !m.url) ?? [])
  const [removed, setRemoved] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState<string[]>(editing?.materials?.flatMap((m) => m.url ?? []) ?? [])
  const [linkText, setLinkText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const fileCount = kept.length + files.length

  const pickFiles = (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (picker.current) picker.current.value = ''
    // Photos are shrunk before upload, so only other files can be too big here.
    const fits = picked.filter((f) => f.type.startsWith('image/') || f.size <= MAX_FILE_BYTES)
    if (fits.length < picked.length) push(`Files can be up to ${formatBytes(MAX_FILE_BYTES)}. Add a link for anything bigger.`, 'err')
    const room = MAX_MATERIAL_FILES - fileCount
    if (fits.length > room) push(`You can attach up to ${MAX_MATERIAL_FILES} files.`, 'err')
    setFiles((prev) => [...prev, ...fits.slice(0, room)])
  }

  /** The links to save, including one typed but not added yet; null if it is not a link. */
  const withTypedLink = (): string[] | null => {
    if (!linkText.trim()) return links
    const link = normalizeLink(linkText)
    if (!link) {
      push('That does not look like a web link. Paste the full address.', 'err')
      return null
    }
    if (links.includes(link)) return links
    if (links.length >= MAX_MATERIAL_LINKS) {
      push(`You can add up to ${MAX_MATERIAL_LINKS} links.`, 'err')
      return null
    }
    return [...links, link]
  }

  const addLink = () => {
    const next = withTypedLink()
    if (!next) return
    setLinks(next)
    setLinkText('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const allLinks = withTypedLink()
    if (!courseId || !allLinks) return
    setLinks(allLinks)
    setLinkText('')
    setBusy(savedId ? 'Saving…' : 'Assigning…')
    let id = savedId
    try {
      const res = await api<{ id?: number }>(id ? `${base}/${id}` : base, {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({ courseId, title, description, dueAt: dueFromDateInput(dueAt), links: allLinks }),
      })
      id = id ?? res.id!
      setSavedId(id)
      for (const fileId of removed) {
        await api(`${base}/${id}/materials/${fileId}`, { method: 'DELETE' })
        setRemoved((prev) => prev.filter((v) => v !== fileId))
      }
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not save the homework.', 'err')
      setBusy(null)
      return
    }

    const failed: File[] = []
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading file…')
      try {
        const added = await uploadHomeworkFile(`${base}/${id}/materials`, file)
        setKept((prev) => [...prev, { ...added, url: null }])
      } catch (err) {
        failed.push(file)
        push(err instanceof Error ? err.message : `Could not upload ${file.name}.`, 'err')
      }
    }
    setFiles(failed)
    setBusy(null)
    if (failed.length) {
      push('The homework is saved, but a file is missing. Try it again below, or add a link.', 'err')
      onChanged()
      return
    }
    push(editing ? 'Homework updated.' : 'Homework assigned. Your students have been notified.')
    onSaved()
  }

  return (
    <form id="homework-form" onSubmit={submit} className="rounded-card border-border bg-surface/80 h-fit border p-5 sm:p-6">
      <label className="font-ui text-muted block text-[12.5px] font-semibold">
        Course
        <select
          value={courseId ?? ''}
          disabled={savedId !== null}
          onChange={(e) => setCourseId(Number(e.target.value))}
          className={inputClass}
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.note && ` — ${c.note}`}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Homework title
        <input
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Worksheet 3 — Cell division"
          className={inputClass}
        />
      </label>
      <label className={labelClass}>
        Instructions (optional)
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder="What the students should do"
          className={inputClass}
        />
      </label>

      <fieldset className="mt-4">
        <legend className="font-ui text-muted text-[12.5px] font-semibold">Homework file or link (optional)</legend>
        {(fileCount > 0 || links.length > 0) && (
          <ul className="mt-1.5 space-y-1.5">
            {kept.map((f) => (
              <Attached
                key={f.id}
                icon={FileText}
                text={f.name}
                note={formatBytes(f.size)}
                onRemove={() => {
                  setKept((prev) => prev.filter((v) => v.id !== f.id))
                  setRemoved((prev) => [...prev, f.id])
                }}
              />
            ))}
            {files.map((f, i) => (
              <Attached
                key={`${f.name}-${i}`}
                icon={FileText}
                text={f.name}
                note={formatBytes(f.size)}
                onRemove={() => setFiles((prev) => prev.filter((v) => v !== f))}
              />
            ))}
            {links.map((l) => (
              <Attached key={l} icon={ExternalLink} text={shortLink(l)} onRemove={() => setLinks((prev) => prev.filter((v) => v !== l))} />
            ))}
          </ul>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          accept={FILE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label="Homework files"
          onChange={(e) => pickFiles(e.target.files)}
        />
        <button
          type="button"
          onClick={() => picker.current?.click()}
          disabled={busy !== null || fileCount >= MAX_MATERIAL_FILES}
          className="border-border text-muted hover:border-accent hover:text-accent font-ui mt-1.5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 text-[13px] font-semibold disabled:cursor-default disabled:opacity-60"
        >
          <Paperclip size={15} /> Upload PDF, Word or photos
        </button>
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              addLink()
            }}
            aria-label="Homework link"
            placeholder="Or paste a link"
            className={`${inputClass} font-ui mt-0! min-w-0 flex-1 font-semibold`}
          />
          <button
            type="button"
            onClick={addLink}
            disabled={busy !== null || !linkText.trim()}
            className="border-border hover:border-accent hover:text-accent font-ui shrink-0 cursor-pointer rounded-lg border px-4 text-[13px] font-semibold disabled:cursor-default disabled:opacity-50"
          >
            Add link
          </button>
        </div>
        <p className="font-ui text-muted mt-1.5 text-[12px]">
          Up to {MAX_MATERIAL_FILES} files, 10 MB each. For a Google Drive link, let anyone with the link view it.
        </p>
      </fieldset>

      <label className={labelClass}>
        Due by the end of (optional)
        <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={inputClass} />
      </label>
      <button
        type="submit"
        disabled={busy !== null || !courseId}
        className="bg-accent hover:bg-accent-hover font-ui dark:text-bg mt-5 flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg text-[14px] font-semibold text-white disabled:opacity-60"
      >
        {busy && <Loader2 size={15} className="animate-spin" />}
        <span aria-live="polite">{busy ?? (savedId ? 'Save changes' : 'Assign homework')}</span>
      </button>
      {savedId !== null && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={onCancel}
          className="text-muted hover:text-text font-ui mt-2 min-h-10 w-full cursor-pointer text-[13px] font-semibold"
        >
          {editing ? 'Cancel editing' : 'Done'}
        </button>
      )}
    </form>
  )
}
