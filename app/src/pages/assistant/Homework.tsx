import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { api } from '../../lib/api'
import { formatDay } from '../../lib/homework'
import { useToastStore } from '../../store/toastStore'
import type { HomeworkItem } from '../../lib/types'
import HomeworkForm from '../../components/HomeworkForm'
import HomeworkMaterials from '../../components/HomeworkMaterials'
import HomeworkReview from '../../components/HomeworkReview'
import Splash from '../../components/Splash'
import { AssistantHeader, NoCourses, useAssistantCourses } from './shared'

export default function AssistantHomework() {
  const push = useToastStore((s) => s.push)
  const courses = useAssistantCourses()
  const [items, setItems] = useState<HomeworkItem[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
  const [editing, setEditing] = useState<HomeworkItem | null>(null)
  /** Bumped to start the form over. */
  const [formKey, setFormKey] = useState(0)
  const [params, setParams] = useSearchParams()

  const load = useCallback(() => {
    api<HomeworkItem[]>('/api/assistant/homework')
      .then(setItems)
      .catch((e) => {
        setItems((prev) => prev ?? [])
        push(e instanceof Error ? e.message : 'Could not load homework.', 'err')
      })
  }, [push])
  useEffect(load, [load])

  if (!courses || !items) return <Splash />

  const reviewing = items.find((h) => h.id === Number(params.get('review')))
  if (reviewing)
    return (
      <HomeworkReview
        homework={reviewing}
        base="/api/assistant/homework"
        onBack={() => {
          setParams({})
          load()
        }}
      />
    )

  const resetForm = () => {
    setEditing(null)
    setFormKey((k) => k + 1)
    load()
  }

  const visible = courseId ? items.filter((h) => h.courseId === courseId) : items

  return (
    <div>
      <AssistantHeader
        title="Homework"
        text="Mark what students handed in, or set new homework for the teacher’s course."
        courses={courses}
        courseId={courseId}
        onCourse={setCourseId}
      />
      {courses.length === 0 ? (
        <NoCourses />
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {visible.length > 0 && (
            <button
              type="button"
              onClick={() => document.getElementById('homework-form')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
              className="border-accent/40 text-accent hover:bg-accent-soft font-ui min-h-11 cursor-pointer rounded-lg border text-[13.5px] font-semibold lg:hidden"
            >
              Set new homework
            </button>
          )}
          {visible.length === 0 ? (
            <p className="font-ui border-border bg-surface/50 text-muted rounded-2xl border border-dashed p-10 text-center text-[13.5px]">
              No homework has been set yet.
            </p>
          ) : (
            <ul className="rounded-card border-border bg-surface/80 divide-border/60 divide-y border px-5">
              {visible.map((h) => (
                <li key={h.id} className="py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold break-words">{h.title}</p>
                      <p className="font-ui text-muted mt-0.5 text-[12px]">
                        {h.courseName} · {h.teacherName} · {h.dueAt ? `Due ${formatDay(h.dueAt)}` : 'No due date'}
                      </p>
                    </div>
                    {h.mine && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(h)
                          document.getElementById('homework-form')?.scrollIntoView({ block: 'start' })
                        }}
                        aria-label={`Edit ${h.title}`}
                        className="text-muted hover:text-accent -mt-1.5 -mr-2 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center"
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                  </div>
                  <HomeworkMaterials materials={h.materials} base={`/api/assistant/homework/${h.id}`} />
                  <button
                    type="button"
                    onClick={() => setParams({ review: String(h.id) })}
                    className="border-border hover:border-accent hover:text-accent font-ui mt-2 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[12.5px] font-semibold"
                  >
                    View work
                    <span className={h.toMark ? 'text-accent' : 'text-muted'}>
                      {h.toMark ? `${h.toMark} to mark` : `${h.graded ?? 0} of ${h.studentCount ?? 0} marked`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <HomeworkForm
            key={`${editing?.id ?? 'new'}-${formKey}`}
            courses={courses.map((c) => ({ id: c.id, name: c.name, note: c.teacherName }))}
            base="/api/assistant/homework"
            editing={editing}
            onSaved={resetForm}
            onChanged={load}
            onCancel={resetForm}
          />
        </div>
      )}
    </div>
  )
}
