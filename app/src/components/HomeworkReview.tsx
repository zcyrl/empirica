import { FormEvent, useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Loader2, RotateCcw } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import { formatDay, formatMoment } from '../lib/homework'
import { useToastStore } from '../store/toastStore'
import type { HomeworkItem, HomeworkStudent } from '../lib/types'
import HomeworkFiles from './HomeworkFiles'
import HomeworkMaterials from './HomeworkMaterials'
import Splash from './Splash'

const LABEL = { submitted: 'To mark', graded: 'Marked', returned: 'Redoing', draft: 'Not handed in' }

function StudentWork({ url, row, onSaved }: { url: string; row: HomeworkStudent; onSaved: () => Promise<void> }) {
  const push = useToastStore((s) => s.push)
  const sub = row.submission!
  const [mark, setMark] = useState(sub.mark ?? '')
  const [feedback, setFeedback] = useState(sub.feedback ?? '')
  const [busy, setBusy] = useState<'grade' | 'return' | null>(null)

  const save = async (action: 'grade' | 'return') => {
    setBusy(action)
    try {
      await api(`${url}/review`, {
        method: 'POST',
        body: JSON.stringify({ userId: row.userId, action, mark, feedback, submittedAt: sub.submittedAt }),
      })
      push(action === 'grade' ? `Saved. ${row.name} can see it now.` : `Sent back to ${row.name}.`)
      await onSaved()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not save.', 'err')
    } finally {
      setBusy(null)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save('grade')
  }

  return (
    <div className="mt-3 space-y-3">
      {sub.answer && (
        <p className="font-ui bg-bg/60 border-border rounded-lg border p-3 text-[13.5px] leading-relaxed break-words whitespace-pre-line">
          {sub.answer}
        </p>
      )}
      <HomeworkFiles files={sub.files} base={`${url}/files`} />
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[130px_1fr]">
        <label className="font-ui text-muted block text-[12.5px] font-semibold">
          Mark
          <input
            value={mark}
            onChange={(e) => setMark(e.target.value)}
            maxLength={20}
            placeholder="18/20 or A*"
            className="border-border bg-bg text-text placeholder:text-muted/60 focus:border-accent mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none"
          />
        </label>
        <label className="font-ui text-muted block text-[12.5px] font-semibold">
          Feedback
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            maxLength={2000}
            rows={2}
            placeholder="What went well, what to fix"
            className="border-border bg-bg text-text placeholder:text-muted/60 focus:border-accent mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={busy !== null || (!mark.trim() && !feedback.trim())}
            className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold text-white disabled:cursor-default disabled:opacity-50"
          >
            {busy === 'grade' && <Loader2 size={14} className="animate-spin" />}
            {sub.status === 'graded' ? 'Update mark' : 'Save mark'}
          </button>
          <button
            type="button"
            onClick={() => void save('return')}
            disabled={busy !== null || !feedback.trim()}
            title={feedback.trim() ? undefined : 'Write feedback first so the student knows what to change'}
            className="border-border bg-bg/70 hover:border-accent hover:text-accent font-ui inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold disabled:cursor-default disabled:opacity-50"
          >
            {busy === 'return' ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            Ask to redo
          </button>
        </div>
      </form>
    </div>
  )
}

export default function HomeworkReview({
  homework,
  onBack,
  base = '/api/teacher/homework',
}: {
  homework: HomeworkItem
  onBack: () => void
  /** Assistants mark the same work through their own, narrower API. */
  base?: string
}) {
  const url = `${base}/${homework.id}`
  const [rows, setRows] = useState<HomeworkStudent[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setRows(await api<HomeworkStudent[]>(`${url}/submissions`))
      setFailed(null)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'Could not load the students’ work.')
    }
  }, [url])

  useEffect(() => {
    void load()
  }, [load])

  const handedIn = rows?.filter((r) => r.submission?.status === 'submitted' || r.submission?.status === 'graded') ?? []
  const missing = rows?.filter((r) => !handedIn.includes(r)) ?? []
  // Unmarked work first, oldest hand-in first.
  handedIn.sort(
    (a, b) =>
      Number(a.submission!.status === 'graded') - Number(b.submission!.status === 'graded') ||
      a.submission!.submittedAt! - b.submission!.submittedAt!,
  )

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="text-muted hover:text-accent font-ui mb-2 inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-[13px] font-semibold"
      >
        <ArrowLeft size={15} /> All homework
      </button>
      <header className="mb-5">
        <h1 className="text-[28px] leading-tight font-semibold break-words sm:text-[32px]">{homework.title}</h1>
        <p className="font-ui text-muted mt-1 text-[13.5px]">
          {homework.courseName} · {homework.dueAt ? `Due ${formatDay(homework.dueAt)}` : 'No due date'}
          {rows && ` · ${handedIn.length} of ${rows.length} handed in`}
        </p>
        <div className="max-w-xl">
          <HomeworkMaterials materials={homework.materials} base={url} />
        </div>
      </header>

      {failed ? (
        <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-10 text-center">
          <p className="text-[15px] font-semibold">{failed}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="border-border hover:border-accent hover:text-accent font-ui mt-4 min-h-10 cursor-pointer rounded-lg border px-4 text-[13px] font-semibold"
          >
            Try again
          </button>
        </div>
      ) : !rows ? (
        <Splash />
      ) : rows.length === 0 ? (
        <p className="font-ui border-border bg-surface/50 text-muted rounded-2xl border border-dashed p-10 text-center text-[13.5px]">
          No students are enrolled in this course yet.
        </p>
      ) : (
        <div className="space-y-3">
          {handedIn.map((r) => {
            const s = r.submission!
            return (
              <section key={`${r.userId}-${s.submittedAt}-${s.reviewedAt}`} className="rounded-card border-border bg-surface/80 border p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-semibold">{r.name}</h2>
                    <p className="font-ui text-muted text-[12px]">
                      Handed in {formatMoment(s.submittedAt!)}
                      {s.status === 'graded' && r.reviewedBy && ` · Marked by ${r.reviewedBy}`}
                      {s.late && <span className="font-semibold text-red-600 dark:text-red-300"> · Late</span>}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'font-ui rounded-md border px-2 py-0.5 text-[11.5px] font-semibold',
                      s.status === 'graded'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-accent/40 bg-accent-soft text-accent',
                    )}
                  >
                    {LABEL[s.status]}
                  </span>
                </div>
                <StudentWork url={url} row={r} onSaved={load} />
              </section>
            )
          })}
          {missing.length > 0 && (
            <section className="rounded-card border-border bg-surface/50 border p-5">
              <h2 className="text-[16px] font-semibold">Not handed in ({missing.length})</h2>
              <ul className="font-ui text-muted mt-2 flex flex-wrap gap-2 text-[12.5px]">
                {missing.map((r) => (
                  <li key={r.userId} className="border-border rounded-full border px-2.5 py-1">
                    {r.name}
                    {r.submission?.status === 'returned' && ' · redoing'}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
