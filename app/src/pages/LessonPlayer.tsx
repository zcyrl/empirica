import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Hls from 'hls.js'
import { api } from '../lib/api'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import Splash from '../components/Splash'
import { ArrowLeft, CheckCircle2, ShieldOff } from 'lucide-react'

interface LessonData {
  id: number
  title: string
  description: string | null
  videoUrl: string | null
  storagePath: string | null
  position: number
  courseId: number
  courseName: string
  done: boolean
  positionSec: number
  lessons: { id: number; title: string; position: number }[]
}

/** Convert a YouTube URL to a privacy-enhanced embed, or null if not YouTube. */
const youtubeEmbed = (url: string): string | null => {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{6,20})/,
  )
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&modestbranding=1` : null
}

/** Anti-capture watermark: alias + timestamp, drifting every 8–12 s at ~18% opacity. */
function Watermark({ alias }: { alias: string }) {
  const [pos, setPos] = useState({ x: 10, y: 70, rot: -8 })
  useEffect(() => {
    let alive = true
    const tick = () => {
      if (!alive) return
      setPos({
        x: 5 + Math.random() * 80,
        y: 8 + Math.random() * 76,
        rot: -14 + Math.random() * 28,
      })
      timer = window.setTimeout(tick, 8000 + Math.random() * 4000)
    }
    let timer = window.setTimeout(tick, 500)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [])
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 select-none overflow-hidden"
    >
      <span
        className="absolute text-[13px] font-bold whitespace-nowrap text-white/20 dark:text-white/25"
        style={{ left: `${pos.x}%`, top: `${pos.y}%`, transform: `rotate(${pos.rot}deg)` }}
      >
        {alias} · {new Date().toLocaleDateString()} {new Date().toLocaleTimeString()}
      </span>
    </div>
  )
}

export default function LessonPlayer() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const push = useToastStore((s) => s.push)
  const user = useAuthStore((s) => s.user)
  const [lesson, setLesson] = useState<LessonData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [blurred, setBlurred] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const lastSavedRef = useRef(0)
  const lessonId = Number(id)

  useEffect(() => {
    if (!lessonId) return
    setError(null)
    setLesson(null)
    api<LessonData>(`/api/me/lessons/${lessonId}`)
      .then((d) => {
        setLesson(d)
        setDone(d.done)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load lesson'))
  }, [lessonId])

  const saveProgress = useCallback(
    (positionSec?: number, markDone?: boolean) => {
      if (!lessonId) return
      api('/api/progress', {
        method: 'POST',
        body: JSON.stringify({ lessonId, positionSec, done: markDone === true }),
      }).catch(() => {})
    },
    [lessonId],
  )

  /* Attach the encrypted HLS stream (Drive-mastered, R2-served) via hls.js. */
  useEffect(() => {
    const v = videoRef.current
    if (!v || !lesson?.storagePath) return
    const src = `/api/video/${lesson.id}/playlist`
    let hls: Hls | null = null
    if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 })
      hls.loadSource(src)
      hls.attachMedia(v)
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = src
    }
    return () => {
      hls?.destroy()
    }
  }, [lesson?.storagePath, lesson?.id])

  /* Watch-position heartbeat: every 15 s while the video plays. */
  useEffect(() => {
    if (!lesson || done) return
    const t = window.setInterval(() => {
      const v = videoRef.current
      if (v && !v.paused && v.currentTime > lastSavedRef.current + 5) {
        lastSavedRef.current = v.currentTime
        saveProgress(Math.floor(v.currentTime))
      }
    }, 15000)
    return () => window.clearInterval(t)
  }, [lesson, done, saveProgress])

  /* Focus-loss blanking: leave the tab/window → pause + blank immediately. */
  useEffect(() => {
    if (!lesson) return
    const hide = () => {
      setBlurred(true)
      videoRef.current?.pause()
    }
    const show = () => setBlurred(false)
    const onVis = () => (document.hidden ? hide() : show())
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('blur', hide)
    window.addEventListener('focus', show)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('blur', hide)
      window.removeEventListener('focus', show)
    }
  }, [lesson])

  /* Block context menu & common inspection shortcuts inside the player. */
  useEffect(() => {
    if (!lesson) return
    const noMenu = (e: MouseEvent) => e.preventDefault()
    const noKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (k === 'f12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(k)) || (e.ctrlKey && k === 'u'))
        e.preventDefault()
    }
    document.addEventListener('contextmenu', noMenu)
    document.addEventListener('keydown', noKey)
    return () => {
      document.removeEventListener('contextmenu', noMenu)
      document.removeEventListener('keydown', noKey)
    }
  }, [lesson])

  const markDone = async () => {
    saveProgress(undefined, true)
    setDone(true)
    push('Lesson completed — nice work!')
  }

  const embed = useMemo(() => (lesson?.videoUrl ? youtubeEmbed(lesson.videoUrl) : null), [lesson])

  if (error)
    return (
      <div className="rounded-card border border-border bg-surface/80 mx-auto max-w-lg p-8 text-center">
        <ShieldOff className="text-danger mx-auto mb-3" size={32} />
        <h1 className="text-[20px] font-semibold">{error}</h1>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="font-ui text-accent mt-4 text-[13px] font-semibold hover:underline"
        >
          Go back
        </button>
      </div>
    )
  if (!lesson) return <Splash />

  const alias = user?.alias || 'Empirica'

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
      <div>
        <Link
          to="/manage-courses"
          className="font-ui text-muted hover:text-accent mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
        >
          <ArrowLeft size={14} /> {lesson.courseName}
        </Link>
        <h1 className="mt-1 mb-4 text-[28px] leading-tight font-semibold">{lesson.title}</h1>

        <div className="border-border bg-black relative aspect-video overflow-hidden rounded-xl border">
          {embed ? (
            <iframe
              src={embed}
              title={lesson.title}
              allow="autoplay; encrypted-media; picture-in-picture-disabled"
              allowFullScreen
              className="h-full w-full"
            />
          ) : lesson.storagePath || lesson.videoUrl ? (
            <video
              ref={videoRef}
              src={lesson.storagePath ? undefined : lesson.videoUrl ?? undefined}
              controls
              controlsList="nodownload"
              disablePictureInPicture
              className="h-full w-full"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget
                if (lesson.positionSec > 5 && lesson.positionSec < (v.duration || Infinity) - 10)
                  v.currentTime = lesson.positionSec
              }}
              onEnded={markDone}
            />
          ) : (
            <div className="text-muted flex h-full flex-col items-center justify-center gap-2">
              <p className="text-[14px]">No video attached to this lesson yet.</p>
            </div>
          )}
          <Watermark alias={alias} />
          {blurred && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/95">
              <p className="font-ui text-[14px] font-semibold text-white/80">
                Paused — come back to the lesson tab to continue
              </p>
            </div>
          )}
        </div>

        {lesson.description && (
          <p className="font-ui text-muted mt-4 text-[14px] leading-relaxed">{lesson.description}</p>
        )}

        <button
          type="button"
          onClick={markDone}
          disabled={done}
          className={
            'font-ui mt-5 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold disabled:opacity-70 ' +
            (done
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'bg-accent hover:bg-accent-hover text-white dark:text-bg')
          }
        >
          <CheckCircle2 size={15} /> {done ? 'Completed' : 'Mark as complete'}
        </button>
      </div>

      {/* Lesson list for this course */}
      <aside className="rounded-card border-border bg-surface/80 h-fit border p-4">
        <h2 className="font-ui text-muted mb-2 text-[11.5px] font-bold tracking-[0.1em] uppercase">
          Course lessons
        </h2>
        <div className="divide-border/60 divide-y">
          {lesson.lessons.map((l) => {
            const active = l.id === lesson.id
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => navigate(`/app/lesson/${l.id}`)}
                className={
                  'font-ui flex w-full items-start gap-2 px-1 py-2.5 text-left text-[13px] leading-snug transition-colors ' +
                  (active ? 'text-accent font-semibold' : 'text-muted hover:text-text')
                }
              >
                <span className="w-5 shrink-0 text-right opacity-70">{l.position}</span>
                <span>{l.title}</span>
              </button>
            )
          })}
        </div>
      </aside>
    </div>
  )
}
