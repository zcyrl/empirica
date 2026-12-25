import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../lib/api'
import { formatDay } from '../../lib/homework'
import { useToastStore } from '../../store/toastStore'
import type { HomeworkItem } from '../../lib/types'
import HomeworkReview from '../../components/HomeworkReview'
import Splash from '../../components/Splash'
import { AssistantHeader, NoCourses, useAssistantCourses } from './shared'

export default function AssistantHomework() {
  const push = useToastStore((s) => s.push)
  const courses = useAssistantCourses()
  const [items, setItems] = useState<HomeworkItem[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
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

  const visible = courseId ? items.filter((h) => h.courseId === courseId) : items

  return (
    <div>
      <AssistantHeader
        title="Homework to mark"
        text="Open a homework to read what students handed in, mark it and write feedback."
        courses={courses}
        courseId={courseId}
        onCourse={setCourseId}
      />
      {courses.length === 0 ? (
        <NoCourses />
      ) : visible.length === 0 ? (
        <p className="font-ui border-border bg-surface/50 text-muted rounded-2xl border border-dashed p-10 text-center text-[13.5px]">
          The teacher has not set any homework yet.
        </p>
      ) : (
        <ul className="rounded-card border-border bg-surface/80 divide-border/60 divide-y border px-5">
          {visible.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold break-words">{h.title}</p>
                <p className="font-ui text-muted mt-0.5 text-[12px]">
                  {h.courseName} · {h.teacherName} · {h.dueAt ? `Due ${formatDay(h.dueAt)}` : 'No due date'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setParams({ review: String(h.id) })}
                className="border-border hover:border-accent hover:text-accent font-ui inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[12.5px] font-semibold"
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
    </div>
  )
}
