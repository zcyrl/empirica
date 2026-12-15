import { FormEvent, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import type { Course, HomeworkItem } from '../../lib/types'
import Splash from '../../components/Splash'
import CourseFilterSelect from '../../components/CourseFilterSelect'

export default function Homework() {
  const push = useToastStore((s) => s.push)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
  const [filterCourseId, setFilterCourseId] = useState<number | null>(null)
  const [items, setItems] = useState<HomeworkItem[]>([])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = () => {
    api<HomeworkItem[]>('/api/teacher/homework')
      .then(setItems)
      .catch(() => setItems([]))
  }

  useEffect(() => {
    api<Course[]>('/api/teacher/my-courses')
      .then((cs) => {
        setCourses(cs)
        if (cs.length > 0) setCourseId(cs[0].id)
      })
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load courses', 'err'))
    reload()
  }, [push])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!courseId) return
    setBusy(true)
    try {
      await api('/api/teacher/homework', {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          title,
          description,
          dueAt: dueAt ? new Date(dueAt).getTime() : null,
        }),
      })
      push('Homework assigned.')
      setTitle('')
      setDescription('')
      setDueAt('')
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to assign', 'err')
    } finally {
      setBusy(false)
    }
  }

  if (!courses) return <Splash />

  const fmt = (ts: number | null) =>
    ts ? new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '—'
  const visibleItems = filterCourseId ? items.filter((h) => h.courseId === filterCourseId) : items
  const selectedFilterCourse = courses.find((c) => c.id === filterCourseId)

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Assign Homework</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Assigned homework appears for every student enrolled in the course.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={submit} className="rounded-card border border-border bg-surface/80 h-fit p-6">
          <label className="font-ui block text-[12.5px] font-semibold text-muted">
            Course
            <select
              value={courseId ?? ''}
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
            Due date (optional)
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
            {busy ? 'Assigning…' : 'Assign homework'}
          </button>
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
                <div key={h.id} className="p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[14px] font-semibold">{h.title}</p>
                    <span className="font-ui text-[11.5px] text-muted">Due {fmt(h.dueAt)}</span>
                  </div>
                  <p className="font-ui mt-0.5 text-[12px] text-muted">{h.courseName}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
