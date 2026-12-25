import { FormEvent, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { dateInputFromDue, dueFromDateInput, formatBytes, formatDay } from '../../lib/homework'
import { useToastStore } from '../../store/toastStore'
import type { Course, HomeworkItem } from '../../lib/types'
import Splash from '../../components/Splash'
import CourseFilterSelect from '../../components/CourseFilterSelect'
import HomeworkReview from '../../components/HomeworkReview'

export default function Homework() {
  const push = useToastStore((s) => s.push)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
  const [filterCourseId, setFilterCourseId] = useState<number | null>(null)
  const [items, setItems] = useState<HomeworkItem[] | null>(null)
  const [storage, setStorage] = useState<{ usedBytes: number; limitBytes: number } | null>(null)
  const [editing, setEditing] = useState<HomeworkItem | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [params, setParams] = useSearchParams()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    api<HomeworkItem[]>('/api/teacher/homework')
      .then(setItems)
      .catch((e) => {
        setItems((prev) => prev ?? [])
        push(e instanceof Error ? e.message : 'Failed to load homework', 'err')
      })
    api<{ usedBytes: number; limitBytes: number }>('/api/teacher/homework/storage')
      .then(setStorage)
      .catch(() => setStorage(null))
  }, [push])

  useEffect(() => {
    api<Course[]>('/api/teacher/my-courses')
      .then((cs) => {
        setCourses(cs)
        if (cs.length > 0) setCourseId(cs[0].id)
      })
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load courses', 'err'))
    reload()
  }, [push, reload])

  const clearForm = () => {
    setEditing(null)
    setTitle('')
    setDescription('')
    setDueAt('')
  }

  const startEdit = (h: HomeworkItem) => {
    setEditing(h)
    setCourseId(h.courseId)
    setTitle(h.title)
    setDescription(h.description ?? '')
    setDueAt(dateInputFromDue(h.dueAt))
    document.getElementById('homework-form')?.scrollIntoView({ block: 'start' })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!courseId) return
    setBusy(true)
    try {
      await api(editing ? `/api/teacher/homework/${editing.id}` : '/api/teacher/homework', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({ courseId, title, description, dueAt: dueFromDateInput(dueAt) }),
      })
      push(editing ? 'Homework updated.' : 'Homework assigned. Your students have been notified.')
      clearForm()
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not save the homework', 'err')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (h: HomeworkItem) => {
    setBusy(true)
    try {
      await api(`/api/teacher/homework/${h.id}`, { method: 'DELETE' })
      push('Homework deleted.')
      if (editing?.id === h.id) clearForm()
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not delete the homework', 'err')
    } finally {
      setConfirmId(null)
      setBusy(false)
    }
  }

  if (!courses || !items) return <Splash />

  const reviewing = items.find((h) => h.id === Number(params.get('review')))
  if (reviewing)
    return (
      <HomeworkReview
        homework={reviewing}
        onBack={() => {
          setParams({})
          reload()
        }}
      />
    )

  const visibleItems = filterCourseId ? items.filter((h) => h.courseId === filterCourseId) : items
  const selectedFilterCourse = courses.find((c) => c.id === filterCourseId)

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Assign Homework</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Set work for a course, then open it to read and mark what students hand in.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form id="homework-form" onSubmit={submit} className="rounded-card border border-border bg-surface/80 h-fit p-6">
          <label className="font-ui block text-[12.5px] font-semibold text-muted">
            Course
            <select
              value={courseId ?? ''}
              disabled={editing !== null}
              onChange={(e) => setCourseId(Number(e.target.value))}
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.status && c.status !== 'approved' ? ` — ${c.status === 'pending' ? 'Pending verification' : 'Rejected'}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Homework title
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Worksheet 3 — Cell division"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Instructions (optional)
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="What the students should do"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Due by the end of (optional)
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !courseId}
            className="bg-accent hover:bg-accent-hover font-ui mt-5 w-full rounded-lg py-2.5 text-[14px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            {editing ? (busy ? 'Saving…' : 'Save changes') : busy ? 'Assigning…' : 'Assign homework'}
          </button>
          {editing && (
            <button
              type="button"
              onClick={clearForm}
              className="text-muted hover:text-text font-ui mt-2 min-h-10 w-full cursor-pointer text-[13px] font-semibold"
            >
              Cancel editing
            </button>
          )}
        </form>

        <div className="rounded-card border border-border bg-surface/80 p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-[18px] font-semibold">Assigned homework</h2>
            <CourseFilterSelect
              courses={courses}
              value={filterCourseId}
              onChange={setFilterCourseId}
              label="Filter by course"
              className="w-full sm:w-[220px]"
            />
          </div>
          {selectedFilterCourse && (
            <p className="font-ui mt-1 text-[11.5px] text-muted">
              Showing homework for {selectedFilterCourse.name}.
            </p>
          )}
          <div className="border-border/60 mt-3 divide-y divide-border/60 border-t">
            {visibleItems.length === 0 ? (
              <p className="font-ui p-4 text-[13px] text-muted">
                {filterCourseId ? 'Nothing assigned for this course yet.' : 'Nothing assigned yet.'}
              </p>
            ) : (
              visibleItems.map((h) => (
                <div key={h.id} className="py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold break-words">{h.title}</p>
                      <p className="font-ui text-muted mt-0.5 text-[12px]">
                        {h.courseName} · {h.dueAt ? `Due ${formatDay(h.dueAt)}` : 'No due date'}
                      </p>
                    </div>
                    <div className="-mt-1.5 -mr-2 flex shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(h)}
                        aria-label={`Edit ${h.title}`}
                        className="text-muted hover:text-accent flex h-10 w-10 cursor-pointer items-center justify-center"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmId(h.id)}
                        aria-label={`Delete ${h.title}`}
                        className="text-muted flex h-10 w-10 cursor-pointer items-center justify-center hover:text-red-500"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  {confirmId === h.id ? (
                    <div role="alert" className="font-ui mt-2 rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-[12.5px]">
                      <p>Delete this homework and everything students handed in for it? This cannot be undone.</p>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void remove(h)}
                          className="min-h-10 cursor-pointer rounded-lg bg-red-600 px-3 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Delete homework
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmId(null)}
                          className="border-border min-h-10 cursor-pointer rounded-lg border px-3 font-semibold"
                        >
                          Keep it
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setParams({ review: String(h.id) })}
                      className="border-border hover:border-accent hover:text-accent font-ui mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[12.5px] font-semibold"
                    >
                      View work
                      <span className={h.toMark ? 'text-accent' : 'text-muted'}>
                        {h.toMark
                          ? `${h.toMark} to mark`
                          : `${h.graded ?? 0} of ${h.studentCount ?? 0} marked`}
                      </span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          {storage && (
            <p className="font-ui text-muted border-border/60 border-t pt-3 text-[12px]">
              Student files use {formatBytes(storage.usedBytes)} of {formatBytes(storage.limitBytes)}. Deleting old homework frees space.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
