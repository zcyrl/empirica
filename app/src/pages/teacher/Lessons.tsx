import { FormEvent, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import type { Course, LessonRow } from '../../lib/types'
import Splash from '../../components/Splash'
import { CourseStatusBadge } from '../../components/CourseFilterSelect'

async function probeDirectVideoHeight(url: string): Promise<number | null> {
  if (!/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url.trim())) return null
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    const done = (h: number | null) => {
      clearTimeout(timer)
      v.removeAttribute('src')
      v.load()
      resolve(h)
    }
    const timer = window.setTimeout(() => done(null), 2500)
    v.onloadedmetadata = () => done(v.videoHeight > 0 ? v.videoHeight : null)
    v.onerror = () => done(null)
    v.src = url.trim()
  })
}

export default function Lessons() {
  const push = useToastStore((s) => s.push)
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [courseId, setCourseId] = useState<number | null>(null)
  const [lessons, setLessons] = useState<LessonRow[]>([])
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [sourceHeight, setSourceHeight] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<Course[]>('/api/teacher/my-courses')
      .then((cs) => {
        setCourses(cs)
        if (cs.length > 0) setCourseId(cs[0].id)
      })
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load courses', 'err'))
  }, [push])

  const loadLessons = (id: number) => {
    api<LessonRow[]>(`/api/teacher/courses/${id}/lessons`)
      .then(setLessons)
      .catch(() => setLessons([]))
  }

  useEffect(() => {
    if (courseId) loadLessons(courseId)
  }, [courseId])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!courseId) return
    setBusy(true)
    try {
      const detectedHeight = sourceHeight
        ? Number(sourceHeight)
        : await probeDirectVideoHeight(videoUrl)
      const res = await api<{ id: number; downscaled?: boolean; notice?: string | null }>(
        '/api/teacher/lessons',
        {
          method: 'POST',
          body: JSON.stringify({
            courseId,
            title,
            description,
            videoUrl,
            ...(detectedHeight ? { sourceHeight: detectedHeight, forceAutoScale: true } : {}),
          }),
        },
      )
      push(res.notice || 'Lesson published — enrolled students can see it now.')
      setTitle('')
      setDescription('')
      setVideoUrl('')
      setSourceHeight('')
      loadLessons(courseId)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to publish', 'err')
    } finally {
      setBusy(false)
    }
  }

  if (!courses) return <Splash />

  if (courses.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
        <p className="text-[16px] font-semibold text-foreground">No courses assigned to you yet</p>
        <p className="font-ui mt-1 text-[13px] text-muted">
          Create a course in <a href="/app/teacher/room" className="text-accent underline">My Room</a> first.
        </p>
      </div>
    )
  }

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Upload Lessons</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Publish a lesson to one of your courses. Paste the protected video link from your hosting.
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
          {(() => {
            const selected = courses.find((c) => c.id === courseId)
            if (!selected) return null
            return (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <CourseStatusBadge status={selected.status} note={selected.approvalNote} />
                {selected.status === 'pending' && (
                  <span className="font-ui text-[11px] text-muted">
                    Lessons can be prepared now; students see the course once the admin approves it.
                  </span>
                )}
              </div>
            )
          })()}
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Lesson title
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Lesson 5 — Enzymes"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Short description (optional)
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this lesson covers"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Video link (protected hosting)
            <input
              required
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://…"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Source resolution (auto-scaled if above your plan limit)
            <select
              value={sourceHeight}
              onChange={(e) => setSourceHeight(e.target.value)}
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
            >
              <option value="">Auto-detect from video URL</option>
              <option value="720">720p HD</option>
              <option value="1080">1080p Full HD (downscales to 720p on 720p plans)</option>
              <option value="2160">4K / 2160p (downscales to plan cap)</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="bg-accent hover:bg-accent-hover font-ui mt-5 w-full rounded-lg py-2.5 text-[14px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            {busy ? 'Publishing…' : 'Publish lesson'}
          </button>
        </form>

        <div className="rounded-card border border-border bg-surface/80 p-6">
          <h2 className="text-[18px] font-semibold">
            Published lessons{' '}
            <span className="font-ui text-[12.5px] font-normal text-muted">
              ({courses.find((c) => c.id === courseId)?.name ?? ''})
            </span>
          </h2>
          <div className="border-border/60 mt-3 divide-y divide-border/60 border-t">
            {lessons.length === 0 ? (
              <p className="font-ui p-4 text-[13px] text-muted">No lessons yet for this course.</p>
            ) : (
              lessons.map((l) => (
                <div key={l.id} className="flex items-center gap-3 p-3.5">
                  <span className="font-mono text-[12px] text-muted">{l.position}.</span>
                  <p className="min-w-0 flex-1 truncate text-[14px] font-medium">{l.title}</p>
                  {l.videoUrl && (
                    <a
                      href={l.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent shrink-0 text-[12px] hover:underline"
                    >
                      Open
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
