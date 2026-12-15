import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import Splash from '../components/Splash'
import { cn } from '../lib/cn'
import { BookOpen, Check, GraduationCap, MessageSquare, X } from 'lucide-react'
import { CourseStatusBadge } from '../components/CourseFilterSelect'
import RoomSubscriptionsPanel from '../components/admin/RoomSubscriptionsPanel'

function Avatar({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false)
  const url = src?.trim()
  const initial = (name.trim().slice(0, 1) || '?').toUpperCase()

  if (!url || failed) {
    return (
      <div className="bg-accent/10 text-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-bold">
        {initial}
      </div>
    )
  }

  return (
    <img
      src={url}
      alt=""
      onError={() => setFailed(true)}
      className="h-11 w-11 shrink-0 rounded-full object-cover"
    />
  )
}

interface FeedbackRow {
  id: number
  type: string
  message: string | null
  teacherName: string | null
  headline: string | null
  subjects: string | null
  experience: string | null
  bio: string | null
  avatarUrl: string | null
  status: string
  reviewNote: string | null
  createdAt: number
  userEmail: string
  userName: string | null
}

interface CourseRequestRow {
  id: number
  name: string
  subject: string
  subjectCode: string | null
  board: string | null
  level: string
  examSession: string | null
  price: number | null
  description: string | null
  bannerUrl: string | null
  status: string
  approvalNote: string | null
  submittedAt: number | null
  teacherName: string
  teacherEmail: string | null
  teacherAvatarUrl: string | null
  lessonCount: number
}

export default function RequestsPage() {
  const push = useToastStore((s) => s.push)
  const [rows, setRows] = useState<FeedbackRow[] | null>(null)
  const [courseRequests, setCourseRequests] = useState<CourseRequestRow[] | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [courseBusy, setCourseBusy] = useState<number | null>(null)
  const [courseNotes, setCourseNotes] = useState<Record<number, string>>({})

  const reload = () => {
    api<FeedbackRow[]>('/api/admin/feedback')
      .then(setRows)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load requests', 'err'))
    api<CourseRequestRow[]>('/api/admin/course-requests')
      .then(setCourseRequests)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load course requests', 'err'))
  }
  useEffect(reload, [])

  const reviewCourse = async (id: number, action: 'approve' | 'reject') => {
    setCourseBusy(id)
    try {
      await api(`/api/admin/courses/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, note: courseNotes[id] || undefined }),
      })
      push(action === 'approve' ? 'Course approved and published.' : 'Course rejected — the teacher can edit and resubmit.')
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Course review failed', 'err')
    } finally {
      setCourseBusy(null)
    }
  }

  const review = async (id: number, action: 'approve' | 'reject') => {
    setBusy(id)
    try {
      await api(`/api/admin/feedback/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, note: notes[id] || undefined }),
      })
      push(action === 'approve' ? 'Approved — the teacher can now pick a plan.' : 'Request rejected.')
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Review failed', 'err')
    } finally {
      setBusy(null)
    }
  }

  if (!rows || !courseRequests) return <Splash />

  const pending = rows.filter((r) => r.status === 'pending')
  const reviewed = rows.filter((r) => r.status !== 'pending')

  const Card = ({ r }: { r: FeedbackRow }) => (
    <div className="border-border/70 border-b p-5 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Avatar
            src={r.avatarUrl}
            name={r.teacherName || r.userName || r.userEmail || ''}
          />
          <div>
            <p className="text-[15px] font-semibold">{r.teacherName || r.userName || r.userEmail}</p>
            <p className="font-ui text-[12px] text-muted">
              {r.userEmail} · {new Date(r.createdAt).toLocaleString()}
            </p>
          </div>
        </div>
        <span
          className={cn(
            'font-ui rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize',
            r.status === 'pending'
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : r.status === 'approved'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400',
          )}
        >
          {r.status}
        </span>
      </div>

      {r.type === 'room_request' ? (
        <>
          {r.headline && <p className="mt-3 text-[14px] font-medium">{r.headline}</p>}
          <div className="font-ui mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
            {r.subjects && (
              <p>
                <span className="text-muted">Subjects:</span> {r.subjects}
              </p>
            )}
            {r.experience && (
              <p>
                <span className="text-muted">Experience:</span> {r.experience}
              </p>
            )}
          </div>
          {r.bio && <p className="font-ui mt-2 text-[13px] leading-relaxed text-muted">{r.bio}</p>}
          {r.message && <p className="font-ui mt-2 text-[13px] leading-relaxed">{r.message}</p>}

          {r.status === 'pending' && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                value={notes[r.id] || ''}
                onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                placeholder="Optional note (e.g. room name / title)"
                className="border-border bg-bg font-ui min-w-[220px] flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => review(r.id, 'approve')}
                className="font-ui inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                <Check size={14} /> Confirm & approve
              </button>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => review(r.id, 'reject')}
                className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold text-muted hover:border-red-500/50 hover:text-red-500 disabled:opacity-60"
              >
                <X size={14} /> Reject
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="font-ui mt-3 whitespace-pre-wrap text-[13.5px] leading-relaxed">{r.message}</p>
      )}
      {r.reviewNote && <p className="font-ui mt-2 text-[12px] text-muted">Note: {r.reviewNote}</p>}
    </div>
  )

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Requests & Feedback</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Confirm teacher room applications, verify new courses and InstaPay room subscriptions.
        </p>
      </header>

      <RoomSubscriptionsPanel />

      <div className="rounded-card border border-border bg-surface/80 mb-6">
        <div className="border-border/70 flex items-center gap-2 border-b px-5 py-3.5">
          <BookOpen size={16} className="text-accent" />
          <h2 className="text-[16px] font-semibold">Course verification ({courseRequests.length})</h2>
        </div>
        {courseRequests.length === 0 ? (
          <p className="font-ui p-5 text-[13px] text-muted">No courses are waiting for verification.</p>
        ) : (
          courseRequests.map((c) => (
            <div key={c.id} className="border-border/70 border-b p-5 last:border-b-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar src={c.teacherAvatarUrl} name={c.teacherName} />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-semibold">{c.name}</p>
                      <CourseStatusBadge status={c.status} note={c.approvalNote} />
                    </div>
                    <p className="font-ui mt-0.5 text-[12px] text-muted">
                      {c.teacherName}
                      {c.teacherEmail ? ` · ${c.teacherEmail}` : ''} ·{' '}
                      {c.submittedAt ? new Date(c.submittedAt).toLocaleString() : 'submitted'}
                    </p>
                  </div>
                </div>
              </div>
              {c.bannerUrl && (
                <img
                  src={c.bannerUrl}
                  alt=""
                  className="border-border mt-3 h-24 w-full max-w-[360px] rounded-lg border object-cover"
                />
              )}
              <div className="font-ui mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
                <p>
                  <span className="text-muted">Subject:</span> {c.subject}
                  {c.subjectCode ? ` (${c.subjectCode})` : ''}
                </p>
                <p>
                  <span className="text-muted">Level:</span> {c.level}
                  {c.board ? ` · ${c.board}` : ''}
                  {c.examSession ? ` · ${c.examSession}` : ''}
                </p>
                <p>
                  <span className="text-muted">Price:</span> {c.price ? `EGP ${c.price}` : 'Free'}
                </p>
                <p>
                  <span className="text-muted">Lessons:</span> {c.lessonCount}
                </p>
              </div>
              {c.description && (
                <p className="font-ui mt-2 text-[13px] leading-relaxed text-muted">{c.description}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <input
                  value={courseNotes[c.id] || ''}
                  onChange={(e) => setCourseNotes({ ...courseNotes, [c.id]: e.target.value })}
                  placeholder="Optional note (shown to the teacher, e.g. fix the price / title)"
                  className="border-border bg-bg font-ui min-w-[240px] flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={courseBusy === c.id}
                  onClick={() => reviewCourse(c.id, 'approve')}
                  className="font-ui inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  <Check size={14} /> Approve &amp; publish
                </button>
                <button
                  type="button"
                  disabled={courseBusy === c.id}
                  onClick={() => reviewCourse(c.id, 'reject')}
                  className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-[12.5px] font-semibold text-muted hover:border-red-500/50 hover:text-red-500 disabled:opacity-60"
                >
                  <X size={14} /> Reject
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="rounded-card border border-border bg-surface/80 mb-6">
        <div className="border-border/70 flex items-center gap-2 border-b px-5 py-3.5">
          <GraduationCap size={16} className="text-accent" />
          <h2 className="text-[16px] font-semibold">Pending ({pending.length})</h2>
        </div>
        {pending.length === 0 ? (
          <p className="font-ui p-5 text-[13px] text-muted">Nothing waiting for review.</p>
        ) : (
          pending.map((r) => <Card key={r.id} r={r} />)
        )}
      </div>

      <div className="rounded-card border border-border bg-surface/80">
        <div className="border-border/70 flex items-center gap-2 border-b px-5 py-3.5">
          <MessageSquare size={16} className="text-accent" />
          <h2 className="text-[16px] font-semibold">History</h2>
        </div>
        {reviewed.length === 0 ? (
          <p className="font-ui p-5 text-[13px] text-muted">No reviewed submissions yet.</p>
        ) : (
          reviewed.slice(0, 50).map((r) => <Card key={r.id} r={r} />)
        )}
      </div>
    </div>
  )
}
