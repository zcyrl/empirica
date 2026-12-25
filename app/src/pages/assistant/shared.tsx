import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import CourseFilterSelect from '../../components/CourseFilterSelect'

export interface AssistedCourse {
  id: number
  name: string
  subject: string | null
  level: string | null
  teacherName: string
  studentCount: number
}

/** The courses this assistant helps with; null while loading. */
export function useAssistantCourses(): AssistedCourse[] | null {
  const push = useToastStore((s) => s.push)
  const [courses, setCourses] = useState<AssistedCourse[] | null>(null)
  useEffect(() => {
    api<AssistedCourse[]>('/api/assistant/courses')
      .then(setCourses)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Could not load your courses.', 'err')
        setCourses([])
      })
  }, [push])
  return courses
}

export function AssistantHeader({
  title,
  text,
  courses,
  courseId,
  onCourse,
}: {
  title: string
  text: string
  courses: AssistedCourse[]
  courseId: number | null
  onCourse: (id: number | null) => void
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[32px] leading-tight font-semibold sm:text-[36px]">{title}</h1>
        <p className="font-ui text-muted mt-1 text-[13.5px]">{text}</p>
      </div>
      {courses.length > 1 && (
        <CourseFilterSelect courses={courses} value={courseId} onChange={onCourse} label="Course" className="w-full sm:w-[240px]" />
      )}
    </header>
  )
}

export function NoCourses() {
  return (
    <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-12 text-center">
      <p className="text-[16px] font-semibold">You are not assisting a course yet</p>
      <p className="font-ui text-muted mt-1 text-[13px]">Ask the Empirica admin to add you to your teacher’s course.</p>
    </div>
  )
}
