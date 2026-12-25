import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import Splash from '../../components/Splash'
import { AssistantHeader, NoCourses, useAssistantCourses } from './shared'

interface StudentRow {
  id: string
  name: string
  studentCode: string | null
  courseId: number
  courseName: string
  enrolledAt: number
  lessonsDone: number
  handedIn: number
  homeworkTotal: number
}

export default function AssistantStudents() {
  const push = useToastStore((s) => s.push)
  const courses = useAssistantCourses()
  const [rows, setRows] = useState<StudentRow[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)

  useEffect(() => {
    api<StudentRow[]>('/api/assistant/students')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Could not load students.', 'err')
        setRows([])
      })
  }, [push])

  if (!courses || !rows) return <Splash />
  const visible = courseId ? rows.filter((r) => r.courseId === courseId) : rows

  return (
    <div>
      <AssistantHeader
        title="Students"
        text={`${visible.length} enrolled in the courses you assist.`}
        courses={courses}
        courseId={courseId}
        onCourse={setCourseId}
      />
      {courses.length === 0 ? (
        <NoCourses />
      ) : visible.length === 0 ? (
        <p className="font-ui border-border bg-surface/50 text-muted rounded-2xl border border-dashed p-10 text-center text-[13.5px]">
          No students are enrolled yet.
        </p>
      ) : (
        <ul className="rounded-card border-border bg-surface/80 divide-border/60 divide-y border px-5">
          {visible.map((r) => (
            <li key={`${r.id}-${r.courseId}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold">{r.name}</p>
                <p className="font-ui text-muted text-[12px]">
                  {r.courseName}
                  {r.studentCode && ` · ${r.studentCode}`}
                </p>
              </div>
              <p className="font-ui text-muted text-[12.5px]">
                {r.homeworkTotal > 0 && `${r.handedIn} of ${r.homeworkTotal} homework handed in · `}
                {r.lessonsDone} {r.lessonsDone === 1 ? 'lesson' : 'lessons'} done
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
