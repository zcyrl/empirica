import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAuthStore } from '../../store/authStore'
import { useToastStore } from '../../store/toastStore'
import type { EnrollmentCourse, HomeworkItem } from '../../lib/types'
import StatCard from '../../components/StatCard'
import { InstapayBanner, type InstapayState } from '../../components/InstapaySetup'
import Splash from '../../components/Splash'

interface TeacherData {
  courses: EnrollmentCourse[]
  studentCount: number
  lessonsTotal: number
  homework: HomeworkItem[]
}

export default function Overview() {
  const user = useAuthStore((s) => s.user)
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const [data, setData] = useState<TeacherData | null>(null)
  const [instapay, setInstapay] = useState<InstapayState | null>(null)

  useEffect(() => {
    api<TeacherData>('/api/teacher/overview')
      .then(setData)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load', 'err'))
    api<InstapayState>('/api/teacher/instapay')
      .then(setInstapay)
      .catch(() => setInstapay(null))
  }, [push])

  if (!data) return <Splash />
  const name = user?.firstName || user?.displayName || user?.email.split('@')[0]

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Teacher Portal</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            Welcome, {name} — your courses, students and homework at a glance.
          </p>
        </div>
        <Link
          to="/teacher/lessons"
          className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-colors dark:text-bg"
        >
          Upload a lesson
        </Link>
      </header>

      {instapay && !instapay.configured && (
        <InstapayBanner onSetup={() => navigate('/teacher/room')} />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="My courses" value={String(data.courses.length)} sub="Assigned to you" />
        <StatCard label="Students" value={String(data.studentCount)} sub="Enrolled across your courses" />
        <StatCard label="Lessons published" value={String(data.lessonsTotal)} sub="Available to enrolled students" />
        <StatCard label="Homework active" value={String(data.homework.length)} sub="Assigned assignments" />
      </div>

      <h2 className="mt-9 mb-3 text-[22px] font-semibold">My courses</h2>
      {data.courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center">
          <p className="text-[15px] font-semibold text-foreground">No courses assigned to you yet</p>
          <p className="font-ui mt-1 text-[13px] text-muted">
            Ask the admin to assign your courses — then upload lessons here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.courses.map((c) => (
            <div key={c.id} className="rounded-card overflow-hidden border border-border bg-surface/80">
              {c.bannerUrl && (
                <div className="aspect-[16/9] max-h-40 w-full overflow-hidden border-b border-border/50 bg-bg">
                  <img src={c.bannerUrl} alt={`${c.name} banner`} className="h-full w-full object-cover" />
                </div>
              )}
              <div className="p-5">
                <p className="font-ui text-[11.5px] font-bold tracking-[0.1em] text-muted uppercase">
                  {c.subject}
                  {c.subjectCode ? ` (${c.subjectCode})` : ''} · {c.level}
                </p>
                <h3 className="mt-1.5 text-[17px] font-semibold">{c.name}</h3>
                <p className="font-ui mt-1 text-[12.5px] text-muted">
                  {c.lessonCount} lesson{c.lessonCount === 1 ? '' : 's'} ·{' '}
                  {c.price ? `EGP ${c.price.toLocaleString('en-EG')}` : 'Free'}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
