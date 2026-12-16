import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import type { Course } from '../../lib/types'
import Splash from '../../components/Splash'
import CourseFilterSelect from '../../components/CourseFilterSelect'
import { UserMinus } from 'lucide-react'

interface StudentRow {
  enrollmentId: number
  id: string
  email: string
  studentCode: string | null
  whatsapp: string | null
  displayName: string | null
  courseName: string
  courseId: number
  enrolledAt: number
  lessonsDone: number
}

export default function Students() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<StudentRow[] | null>(null)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [filterCourseId, setFilterCourseId] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  useEffect(() => {
    api<StudentRow[]>('/api/teacher/students')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load students', 'err')
        setRows([])
      })
    api<Course[]>('/api/teacher/my-courses')
      .then(setCourses)
      .catch(() => setCourses([]))
  }, [push])

  const revoke = async (row: StudentRow) => {
    if (!confirm(`Remove ${row.displayName || row.email} from "${row.courseName}"? They will lose access to this course's lessons.`))
      return
    setBusyId(row.enrollmentId)
    try {
      await api(`/api/teacher/enrollments/${row.enrollmentId}`, { method: 'DELETE' })
      push(`${row.displayName || row.email} was removed from ${row.courseName}.`)
      setRows((prev) => (prev || []).filter((r) => r.enrollmentId !== row.enrollmentId))
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to remove student', 'err')
    } finally {
      setBusyId(null)
    }
  }

  if (!rows || !courses) return <Splash />

  const visibleRows = filterCourseId ? rows.filter((r) => r.courseId === filterCourseId) : rows
  const selectedFilterCourse = courses.find((c) => c.id === filterCourseId)
  const totalStudents = new Set(rows.map((r) => r.id)).size

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">My Students</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            {totalStudents} student{totalStudents === 1 ? '' : 's'} across your courses. Filter by course to see one
            class at a time.
          </p>
        </div>
        <CourseFilterSelect
          courses={courses}
          value={filterCourseId}
          onChange={setFilterCourseId}
          label="Filter by course"
          className="w-full sm:w-[240px]"
        />
      </header>

      {selectedFilterCourse && (
        <p className="font-ui mb-3 text-[12px] text-muted">
          Showing {visibleRows.length} enrollment{visibleRows.length === 1 ? '' : 's'} in {selectedFilterCourse.name}.
        </p>
      )}

      {rows.length === 0 ? (
        <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-12 text-center">
          <p className="text-foreground text-[16px] font-semibold">No students enrolled yet</p>
          <p className="font-ui text-muted mt-1 text-[13px]">Students will appear here as they enroll.</p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="border-border bg-surface/50 rounded-2xl border border-dashed p-12 text-center">
          <p className="text-foreground text-[16px] font-semibold">No students enrolled in this course yet</p>
          <p className="font-ui text-muted mt-1 text-[13px]">Choose another course or All courses.</p>
        </div>
      ) : (
        <div className="rounded-card border-border bg-surface/80 divide-border/60 divide-y border">
          {visibleRows.map((s) => (
            <div key={s.enrollmentId} className="flex flex-wrap items-center gap-3 p-4">
              <div className="bg-accent text-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
                {(s.displayName || s.email).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{s.displayName || s.email.split('@')[0]}</p>
                <p className="font-ui truncate text-[12px] text-muted">{s.email}</p>
                {s.whatsapp && (
                  <a
                    href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-ui inline-block text-[11.5px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    WhatsApp {s.whatsapp}
                  </a>
                )}
                {s.studentCode && (
                  <p className="font-mono text-[11px] tracking-wide text-muted/80">{s.studentCode}</p>
                )}
              </div>
              <span className="font-ui rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                {s.courseName}
              </span>
              <span className="font-ui text-muted text-[12px]">{s.lessonsDone} lessons done</span>
              <button
                type="button"
                disabled={busyId === s.enrollmentId}
                onClick={() => revoke(s)}
                title="Remove this student from the course"
                className="font-ui border-border hover:border-danger hover:text-danger inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold text-muted transition-colors disabled:opacity-50"
              >
                <UserMinus size={13} /> {busyId === s.enrollmentId ? 'Removing…' : 'Revoke'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
