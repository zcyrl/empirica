/**
 * Teacher Room "Your courses" panel: themed course cards with inline Edit,
 * plus the Add course button that opens the floating course studio dialog.
 */
import { useState } from 'react'
import { BookOpen, CalendarDays, Pencil, Plus } from 'lucide-react'
import type { Course } from '../lib/types'
import type { EditableCourse } from './CourseCreateForm'
import CourseStudioModal from './CourseStudioModal'
import { CourseStatusBadge } from './CourseFilterSelect'
import { boardBadgeCls, levelBadgeCls, subjectIconFor } from '../lib/subjectTheme'
import { cn } from '../lib/cn'

function toEditableCourse(c: Course): EditableCourse {
  return {
    id: c.id,
    name: c.name,
    subject: c.subject,
    subjectCode: c.subjectCode ?? null,
    board: c.board ?? null,
    level: c.level,
    examSession: c.examSession,
    price: c.price ?? null,
    installments: c.installments,
    installmentIntervalDays: c.installmentIntervalDays,
    installmentAmountsMinor: c.installmentAmountsMinor ?? [],
    description: c.description,
    bannerUrl: c.bannerUrl ?? null,
  }
}

export default function RoomCoursesPanel({
  courses,
  maxCourses,
  onReload,
}: {
  courses: Course[]
  maxCourses: number | null
  onReload: () => void
}) {
  const [studio, setStudio] = useState<
    { mode: 'create' } | { mode: 'edit'; course: Course } | null
  >(null)
  const atLimit = maxCourses !== null && courses.length >= maxCourses

  return (
    <>
      <section
        data-tour="room-add-course"
        className="rounded-card border-border bg-surface/80 border p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[18px] font-semibold">Your courses</h3>
              <span className="font-ui border-border bg-bg text-muted rounded-full border px-2.5 py-0.5 text-[11px] font-semibold">
                {courses.length}
                {maxCourses !== null ? ` / ${maxCourses}` : ''}
              </span>
            </div>
            <p className="font-ui text-muted mt-1 max-w-2xl text-[12.5px]">
              Courses live inside your room — no other teacher can see or edit them. New courses are
              sent to the admin for verification before they appear in the public catalogue.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStudio({ mode: 'create' })}
            disabled={atLimit}
            title={atLimit ? 'Course limit reached — upgrade your plan to add more.' : undefined}
            className="bg-accent hover:bg-accent-hover font-ui inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none dark:text-bg cursor-pointer"
          >
            <Plus size={15} /> Add course
          </button>
        </div>

        {atLimit && (
          <p className="font-ui mt-3 inline-flex items-center rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-300">
            You reached your plan&apos;s course limit — upgrade to add another course.
          </p>
        )}

        {courses.length === 0 ? (
          <div className="border-border bg-bg/40 mt-4 flex flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-9 text-center">
            <span className="bg-accent/10 text-accent mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl">
              <BookOpen size={19} />
            </span>
            <p className="text-[14px] font-semibold">No courses yet</p>
            <p className="font-ui text-muted mt-1 max-w-md text-[12.5px] leading-relaxed">
              Press Add course to search the subject catalogue, pick an exam session and create your
              first course.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course, index) => {
              const Icon = subjectIconFor(course.subjectCode, course.subject)
              const needsReview = Boolean(course.status && course.status !== 'approved')
              return (
                <article
                  key={course.id}
                  style={{ animationDelay: `${Math.min(index * 35, 175)}ms` }}
                  className="animate-fade-up group border-border bg-bg/40 hover:border-accent flex flex-col justify-between rounded-xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="bg-accent/10 text-accent group-hover:bg-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 group-hover:text-white dark:group-hover:text-bg">
                        <Icon size={18} />
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {needsReview && (
                          <CourseStatusBadge status={course.status} note={course.approvalNote} />
                        )}
                        <span className="font-ui border-border bg-surface text-muted rounded-full border px-2 py-0.5 text-[10.5px] font-semibold">
                          {course.price ? `EGP ${course.price.toLocaleString('en-EG')}` : 'Free'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3">
                      <h4 className="text-text group-hover:text-accent text-[15px] leading-tight font-semibold transition-colors">
                        {course.name}
                      </h4>
                      <p className="font-ui text-muted mt-0.5 text-[11.5px]">
                        {course.subject}
                        {course.subjectCode ? ` · ${course.subjectCode}` : ''}
                      </p>
                    </div>

                    <div className="font-ui text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={12} className="text-accent shrink-0" />
                        {course.examSession || 'No session'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <BookOpen size={12} className="text-accent shrink-0" />
                        {course.lessonCount} lesson{course.lessonCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    {course.status === 'pending' && (
                      <p className="font-ui text-muted mt-2 text-[10.5px]">Waiting for admin verification.</p>
                    )}
                    {course.status === 'rejected' && course.approvalNote && (
                      <p className="font-ui mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] leading-snug text-red-700 dark:text-red-300">
                        Admin note: {course.approvalNote} — edit to resubmit.
                      </p>
                    )}
                  </div>

                  <div className="border-border/50 mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {course.subjectCode && (
                        <span className="font-mono border-border bg-surface text-text rounded-md border px-2 py-0.5 text-[11px] font-bold">
                          {course.subjectCode}
                        </span>
                      )}
                      {course.board && (
                        <span
                          className={cn(
                            'font-ui rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                            boardBadgeCls(course.board),
                          )}
                        >
                          {course.board}
                        </span>
                      )}
                      <span
                        className={cn(
                          'font-ui rounded-md border px-2 py-0.5 text-[11px]',
                          levelBadgeCls(course.level),
                        )}
                      >
                        {course.level}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStudio({ mode: 'edit', course })}
                      className="font-ui border-border bg-surface text-text hover:border-accent hover:text-accent inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer"
                    >
                      <Pencil size={11} /> Edit
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {studio && (
        <CourseStudioModal
          mode={studio.mode}
          editCourse={studio.mode === 'edit' ? toEditableCourse(studio.course) : undefined}
          onClose={() => setStudio(null)}
          onSaved={() => {
            setStudio(null)
            onReload()
          }}
        />
      )}
    </>
  )
}
