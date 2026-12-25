import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Circle, Loader2, Paperclip, Send, Undo2 } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import {
  ANSWER_MAX_CHARS,
  FILE_ACCEPT,
  MAX_FILES,
  formatDay,
  formatMoment,
  uploadHomeworkFile,
} from '../lib/homework'
import { useToastStore } from '../store/toastStore'
import type { HomeworkFile, HomeworkItem } from '../lib/types'
import HomeworkFiles from '../components/HomeworkFiles'
import HomeworkMaterials from '../components/HomeworkMaterials'
import Splash from '../components/Splash'

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

function statusOf(h: HomeworkItem): { label: string; tone: 'good' | 'bad' | 'wait' | 'plain' } {
  const s = h.submission
  if (s?.status === 'graded') return { label: s.mark ? `Mark: ${s.mark}` : 'Marked', tone: 'good' }
  if (s?.status === 'submitted') return { label: s.late ? 'Handed in late' : 'Handed in', tone: 'wait' }
  if (s?.status === 'returned') return { label: 'Needs changes', tone: 'bad' }
  if (h.completed) return { label: 'Done', tone: 'good' }
  if (h.dueAt === null) return { label: 'No due date', tone: 'plain' }
  return h.dueAt < Date.now()
    ? { label: `Overdue since ${formatDay(h.dueAt)}`, tone: 'bad' }
    : { label: `Due ${formatDay(h.dueAt)}`, tone: 'plain' }
}

const TONES = {
  good: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  wait: 'border-accent/40 bg-accent-soft text-accent',
  bad: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300',
  plain: 'border-border text-muted',
}

function HomeworkCard({ item, onChange }: { item: HomeworkItem; onChange: () => Promise<void> }) {
  const push = useToastStore((s) => s.push)
  const sub = item.submission ?? null
  const editable = !sub || sub.status === 'draft' || sub.status === 'returned'
  const [open, setOpen] = useState(sub?.status === 'draft' || sub?.status === 'returned')
  const [answer, setAnswer] = useState(sub?.answer ?? '')
  const [files, setFiles] = useState<HomeworkFile[]>(sub?.files ?? [])
  const [uploading, setUploading] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const base = `/api/me/homework/${item.id}`
  const status = statusOf(item)

  const addFiles = async (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (input.current) input.current.value = ''
    const room = MAX_FILES - files.length
    if (picked.length > room) push(`You can attach up to ${MAX_FILES} files.`, 'err')
    for (const [i, file] of picked.slice(0, room).entries()) {
      setUploading(picked.length > 1 ? `Uploading ${i + 1} of ${Math.min(picked.length, room)}…` : 'Uploading…')
      try {
        const added = await uploadHomeworkFile(`${base}/files`, file)
        setFiles((prev) => [...prev, added])
      } catch (e) {
        push(errorText(e, `Could not upload ${file.name}.`), 'err')
      }
    }
    setUploading(null)
  }

  const removeFile = async (file: HomeworkFile) => {
    setRemovingId(file.id)
    try {
      await api(`${base}/files/${file.id}`, { method: 'DELETE' })
      setFiles((prev) => prev.filter((f) => f.id !== file.id))
    } catch (e) {
      push(errorText(e, 'Could not remove the file.'), 'err')
    } finally {
      setRemovingId(null)
    }
  }

  const run = async (path: string, body: unknown, done: string, fail: string) => {
    setBusy(true)
    try {
      await api(`${base}/${path}`, { method: 'POST', body: JSON.stringify(body) })
      push(done)
      await onChange()
    } catch (e) {
      push(errorText(e, fail), 'err')
      setBusy(false)
    }
  }

  const canSubmit = !busy && !uploading && !removingId && (files.length > 0 || answer.trim().length > 0)

  return (
    <article className="rounded-card border-border bg-surface/80 flex flex-col border p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-ui bg-accent-soft text-accent min-w-0 truncate rounded-full px-2 py-0.5 text-[11px] font-bold">
          {item.courseName}
        </span>
        <span className={cn('font-ui shrink-0 rounded-md border px-2 py-0.5 text-[11.5px] font-semibold', TONES[status.tone])}>
          {status.label}
        </span>
      </div>
      <h2 className="mt-2 text-[17px] font-semibold break-words">{item.title}</h2>
      <p className="font-ui text-muted mt-0.5 text-[12px]">Set by {item.teacherName}</p>
      {item.description && (
        <p className="font-ui text-muted mt-2 text-[13px] leading-relaxed break-words whitespace-pre-line">{item.description}</p>
      )}
      <HomeworkMaterials materials={item.materials} base={base} />

      {sub?.feedback && (
        <div
          className={cn(
            'font-ui mt-4 rounded-lg border p-3 text-[13px]',
            sub.status === 'returned' ? 'border-red-500/40 bg-red-500/5' : 'border-emerald-500/35 bg-emerald-500/5',
          )}
        >
          <p className="font-semibold">{sub.status === 'returned' ? 'Your teacher asked for changes' : 'Teacher feedback'}</p>
          <p className="text-muted mt-1 leading-relaxed break-words whitespace-pre-line">{sub.feedback}</p>
        </div>
      )}

      {!editable && sub && (
        <div className="mt-4 space-y-2">
          {sub.answer && (
            <p className="font-ui bg-bg/60 border-border rounded-lg border p-3 text-[13px] break-words whitespace-pre-line">
              {sub.answer}
            </p>
          )}
          <HomeworkFiles files={sub.files} base={`${base}/files`} />
        </div>
      )}

      {editable && open && (
        <div className="mt-4 space-y-3">
          <label className="font-ui text-muted block text-[12.5px] font-semibold">
            Your answer
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              maxLength={ANSWER_MAX_CHARS}
              rows={4}
              placeholder="Write here, or attach your work below"
              className="border-border bg-bg text-text placeholder:text-muted/60 focus:border-accent mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] font-normal outline-none"
            />
          </label>
          <HomeworkFiles
            files={files}
            base={`${base}/files`}
            onRemove={(f) => void removeFile(f)}
            removingId={removingId}
          />
          <input
            ref={input}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label={`Attach files to ${item.title}`}
            onChange={(e) => void addFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy || uploading !== null || files.length >= MAX_FILES}
            className="border-border text-muted hover:border-accent hover:text-accent font-ui flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 text-[13px] font-semibold disabled:cursor-default disabled:opacity-60"
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <Paperclip size={15} />}
            <span aria-live="polite">{uploading ?? 'Attach photos, PDF or Word'}</span>
          </button>
          <p className="font-ui text-muted text-[12px]">Up to {MAX_FILES} files, 10 MB each. Photos are shrunk for you.</p>
        </div>
      )}

      <div className="border-border/60 mt-auto pt-4">
        <div className="border-border/60 flex flex-wrap items-center gap-2 border-t pt-3">
          {editable && open && (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void run('submit', { answer }, 'Homework handed in.', 'Could not hand in your homework.')}
              className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold text-white disabled:cursor-default disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Hand in
            </button>
          )}
          {editable && !open && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold text-white"
            >
              <Paperclip size={14} />
              Add your work
            </button>
          )}
          {editable && files.length === 0 && sub?.status !== 'returned' && (
            <button
              type="button"
              disabled={busy || uploading !== null}
              onClick={() =>
                void run('toggle', { done: !item.completed }, item.completed ? 'Marked as not done.' : 'Marked as done.', 'Could not update homework.')
              }
              className="border-border bg-bg/70 hover:border-accent hover:text-accent font-ui inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold disabled:opacity-50"
            >
              {item.completed ? <CheckCircle2 size={14} /> : <Circle size={14} />}
              {item.completed ? 'Done' : 'Mark as done'}
            </button>
          )}
          {sub?.status === 'submitted' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('unsubmit', {}, 'Taken back. Hand it in again when you are ready.', 'Could not take it back.')}
              className="border-border bg-bg/70 hover:border-accent hover:text-accent font-ui inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold disabled:opacity-50"
            >
              <Undo2 size={14} />
              Take back to edit
            </button>
          )}
          {sub?.submittedAt && !editable && (
            <span className="font-ui text-muted text-[12px]">Handed in {formatMoment(sub.submittedAt)}</span>
          )}
        </div>
      </div>
    </article>
  )
}

export default function Homework() {
  const push = useToastStore((s) => s.push)
  const [items, setItems] = useState<HomeworkItem[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  /** Bumped on reload so each card restarts from the server's version. */
  const [version, setVersion] = useState(0)

  const load = useCallback(async () => {
    try {
      setItems(await api<HomeworkItem[]>('/api/me/homework'))
      setVersion((v) => v + 1)
      setFailed(null)
    } catch (e) {
      const message = errorText(e, 'Could not load your homework.')
      setFailed(message)
      push(message, 'err')
    }
  }, [push])

  useEffect(() => {
    void load()
  }, [load])

  const refreshOne = useCallback(
    async (id: number) => {
      const next = await api<HomeworkItem[]>('/api/me/homework')
      const fresh = next.find((h) => h.id === id)
      // Replace only this card: another one may hold unsent text.
      setItems((prev) => (prev && fresh ? prev.map((h) => (h.id === id ? fresh : h)) : next))
    },
    [],
  )

  if (!items && !failed) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Homework</h1>
        <p className="font-ui text-muted mt-1 text-[13.5px]">Hand in your work here and see your teacher’s marks and feedback.</p>
      </header>

      {!items ? (
        <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-12 text-center">
          <p className="text-[16px] font-semibold">{failed}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="border-border hover:border-accent hover:text-accent font-ui mt-4 min-h-10 cursor-pointer rounded-lg border px-4 text-[13px] font-semibold"
          >
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-12 text-center">
          <p className="text-[16px] font-semibold">No homework yet</p>
          <p className="font-ui text-muted mt-1 text-[13px]">Anything your teachers set will appear here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {items.map((h) => (
            <HomeworkCard
              key={`${h.id}-${version}-${h.submission?.status ?? 'none'}-${h.submission?.submittedAt ?? 0}-${h.completed}`}
              item={h}
              onChange={() => refreshOne(h.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
