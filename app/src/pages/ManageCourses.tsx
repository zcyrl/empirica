import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, Wallet } from 'lucide-react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { EnrollmentCourse, LessonRow } from '../lib/types'
import Splash from '../components/Splash'

export default function ManageCourses() {
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const [courses, setCourses] = useState<EnrollmentCourse[] | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [lessons, setLessons] = useState<LessonRow[]>([])

  const reload = () => {
    api<EnrollmentCourse[]>('/api/me/courses')
      .then(setCourses)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load', 'err'))
  }
  useEffect(reload, [])

  const openCourse = async (id: number) => {
    if (openId === id) {
      setOpenId(null)
      return
    }
    setOpenId(id)
    try {
      const rows = await api<LessonRow[]>(`/api/me/courses/${id}/lessons`)
      setLessons(rows)
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to load lessons', 'err')
    }
  }

  const toggleLesson = async (lessonId: number, done: boolean) => {
    try {
      await api('/api/progress', {
        method: 'POST',
        body: JSON.stringify({ lessonId, done }),
      })
      setLessons((rows) => rows.map((r) => (r.id === lessonId ? { ...r, done } : r)))
      if (done) push('Lesson finished — streak updated!')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to update', 'err')
    }
  }

  if (!courses) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Manage Courses</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Your subscriptions, lesson by lesson. Tick a lesson when you finish it.
        </p>
      </header>

      {courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <p className="text-[16px] font-semibold text-foreground">You are not enrolled in any course yet</p>
          <Link
            to="/courses"
            className="bg-accent hover:bg-accent-hover font-ui mt-4 inline-block rounded-lg px-4 py-2 text-[13px] font-semibold text-white dark:text-bg"
          >
            Browse courses
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {courses.map((c) => {
            const pct = c.lessonsTotal > 0 ? Math.round((c.lessonsDone / c.lessonsTotal) * 100) : 0
            const open = openId === c.id
            const accessLocked = c.access ? !c.access.allowed : false
            return (
              <div key={c.id} className="rounded-card overflow-hidden border border-border bg-surface/80">
                {c.bannerUrl && (
                  <div className="aspect-[16/9] max-h-52 w-full overflow-hidden border-b border-border/50 bg-bg">
                    <img src={c.bannerUrl} alt={`${c.name} banner`} className="h-full w-full object-cover" />
                  </div>
                )}
                <div className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-accent/40 bg-accent/15 overflow-hidden shadow-xs">
                      {c.teacherAvatarUrl ? (
                        <img src={c.teacherAvatarUrl} alt={c.teacherName} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-[14px] font-bold text-accent">{c.teacherName.charAt(0)}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[18px] font-semibold">{c.name}</h3>
                      <p className="font-ui text-[12.5px] text-muted">
                        Teacher: <strong className="text-text font-medium">{c.teacherName}</strong> · {c.subject}
                        {c.subjectCode ? ` (${c.subjectCode})` : ''} · {c.level}
                        {c.board ? ` · ${c.board}` : ''}
                        {c.examSession ? ` · ${c.examSession}` : ''}
                      </p>
                    </div>
                  </div>
                  {accessLocked ? (
                    <Link
                      to={c.access?.paymentId ? `/pay/${c.access.paymentId}` : '/dashboard'}
                      className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-semibold text-white dark:text-bg"
                    >
                      <Wallet size={14} /> Pay now
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openCourse(c.id)}
                      className="font-ui rounded-lg border border-border px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors hover:border-accent hover:text-accent cursor-pointer"
                    >
                      {open ? 'Hide lessons' : 'View lessons'}
                    </button>
                  )}
                </div>

                {accessLocked && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
                    <Lock size={14} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
                    <p className="font-ui text-[12px] text-amber-800 dark:text-amber-200">
                      {c.access?.locked
                        ? 'This course is locked because an installment is more than 14 days overdue. Pay it to restore access — your account stays signed in.'
                        : 'Access opens after your teacher confirms the first installment.'}{' '}
                      <Link
                        to={c.access?.paymentId ? `/pay/${c.access.paymentId}` : '/dashboard'}
                        className="font-semibold underline"
                      >
                        Open payment
                      </Link>
                    </p>
                  </div>
                )}

                <div className="mt-3 flex items-center gap-3">
                  <div className="bg-surface-2 h-2 flex-1 overflow-hidden rounded-full">
                    <div className="bg-accent h-full rounded-full" style={{ width: `${Math.max(2, pct)}%` }} />
                  </div>
                  <span className="font-ui text-[12px] text-muted">
                    {c.lessonsDone}/{c.lessonsTotal} · {pct}%
                  </span>
                </div>

                {open && (
                  <div className="border-border/60 mt-4 divide-y divide-border/60 border-t">
                    {lessons.length === 0 ? (
                      <p className="font-ui p-4 text-[13px] text-muted">
                        No lessons uploaded yet — your teacher is preparing them.
                      </p>
                    ) : (
                      lessons.map((l) => (
                        <label key={l.id} className="font-ui flex cursor-pointer items-center gap-3 p-3.5">
                          <input
                            type="checkbox"
                            checked={!!l.done}
                            onChange={(e) => toggleLesson(l.id, e.target.checked)}
                            className="accent-[var(--color-accent)] h-4 w-4"
                          />
                          <span className="flex-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                navigate(`/lesson/${l.id}`)
                              }}
                              className={cnDone(l.done) + ' hover:text-accent text-left text-[14px] font-medium underline-offset-2 hover:underline'}
                            >
                              {l.position}. {l.title}
                            </button>
                            {l.description && (
                              <span className="block text-[12px] text-muted">{l.description}</span>
                            )}
                          </span>
                          <Link
                            to={`/lesson/${l.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-accent shrink-0 text-[12.5px] font-semibold hover:underline"
                          >
                            Watch
                          </Link>
                        </label>
                      ))
                    )}
                  </div>
                )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function cnDone(done?: boolean) {
  return done ? 'line-through text-muted' : 'text-foreground'
}
