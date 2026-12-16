import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { useToastStore } from '../../store/toastStore'
import { useNow, useTabRefresh } from '../../lib/useNow'
import { cn } from '../../lib/cn'
import Splash from '../../components/Splash'
import SessionTimeBadge, { formatTimeLeft } from '../../components/SessionTimeBadge'
import CourseFilterSelect from '../../components/CourseFilterSelect'
import type { Course } from '../../lib/types'
import { Archive, CalendarPlus, Download, FileText, Layers, Video, Trash2, Lock, PlayCircle, PenLine, Share2, Link2, Zap } from 'lucide-react'
import { shareSessionLink } from '../../lib/share'

type SessionKind = 'live' | 'board'
type SessionProvider = 'empirica_live' | 'google_meet' | 'zoom'

interface SessionRow {
  id: number
  title: string
  startsAt: number
  endsAt: number
  startedAt: number | null
  endedAt: number | null
  endedReason?: string | null
  createdAt: number
  kind: SessionKind
  provider?: SessionProvider
  meetUrl?: string | null
  /** Signed key so the share preview may show this session's details. */
  shareKey?: string | null
  /** Board sessions: bytes stored in the board's Durable Object (page images + strokes). */
  boardBytes?: number | null
  courseId?: number | null
  courseName?: string | null
}
interface RoomInfo {
  room?: { id: number; name: string }
  authorized: boolean
  unlimited: boolean
  conferenceMode?: 'empirica' | 'external'
  externalMeeting?: { configured: boolean; provider: string | null; url: string | null }
  plan: {
    label: string
    maxOnlineSessions: number | null
    maxBoardSessions?: number | null
    usage: { sessions: number; boardSessions?: number }
  }
}

/** Per-teacher board storage cap across all board sessions. Keep in sync with
 *  BOARD_STORAGE_LIMIT_BYTES in functions/api/_board.ts (enforced at upload). */
const BOARD_STORAGE_LIMIT_BYTES = 500 * 1024 * 1024

const fmtMb = (bytes: number) => {
  const mb = bytes / (1024 * 1024)
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`
}

/** Compact meta timestamp for session rows: "Dec 15, 06:25 AM". */
const fmtMeta = (ts: number) =>
  new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Full range on ONE line: same-day sessions share the date and (when alike) the
 * meridiem — "Dec 15, 06:50→06:51 AM" — short enough for narrow rows. The space
 * before AM/PM is non-breaking so the meridiem never wraps alone.
 */
const fmtRange = (a: number, b: number) => {
  const da = new Date(a)
  const db = new Date(b)
  const day = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const hm = (d: Date) =>
    `${String(d.getHours() % 12 || 12).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const mer = (d: Date) => (d.getHours() < 12 ? 'AM' : 'PM')
  const sameDay =
    da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate()
  if (sameDay) {
    return mer(da) === mer(db)
      ? `${day(da)}, ${hm(da)}→${hm(db)}\u00A0${mer(da)}`
      : `${day(da)}, ${hm(da)}\u00A0${mer(da)} → ${hm(db)}\u00A0${mer(db)}`
  }
  return `${day(da)}, ${hm(da)}\u00A0${mer(da)} → ${day(db)}, ${hm(db)}\u00A0${mer(db)}`
}

/** Mirror of the server's Meet/Zoom link rules (`parseExternalMeetingUrl`), so a bad
 *  link errors in place with a toast instead of navigating away and failing later. */
const isValidExternalLink = (value: string): boolean => {
  try {
    const u = new URL(value.trim())
    if (u.protocol !== 'https:' || u.username || u.password) return false
    if (u.hostname === 'meet.google.com') return u.pathname !== '/'
    const host = u.hostname.toLowerCase()
    const zoomHost =
      host === 'zoom.us' || host.endsWith('.zoom.us') || host === 'zoom.com' || host.endsWith('.zoom.com')
    return zoomHost && /^\/(j|wc|my)\/[A-Za-z0-9._-]+/i.test(u.pathname)
  } catch {
    return false
  }
}

const EXTERNAL_LINK_HINT = 'https://meet.google.com/abc-defg-hij or https://zoom.us/j/1234567890'

export default function TeacherLiveSessions() {
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const now = useNow()
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [courses, setCourses] = useState<Course[]>([])
  const [courseId, setCourseId] = useState<number | null>(null)
  const [filterCourseId, setFilterCourseId] = useState<number | null>(null)
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [startingId, setStartingId] = useState<number | null>(null)
  const [form, setForm] = useState({ title: '', date: '', from: '', to: '', meetUrl: '' })
  const [kind, setKind] = useState<SessionKind>('live')
  const [startingBoard, setStartingBoard] = useState(false)
  const [startingExternal, setStartingExternal] = useState(false)
  const [startingInstant, setStartingInstant] = useState(false)
  const [extLinkInput, setExtLinkInput] = useState('')
  const [extSaving, setExtSaving] = useState(false)
  const [liveShareKey, setLiveShareKey] = useState<string | null>(null)
  const [exportMenuId, setExportMenuId] = useState<number | null>(null)
  const [expandedMetaId, setExpandedMetaId] = useState<number | null>(null)
  const exportMenuRef = useRef<HTMLDivElement>(null)

  const reload = useCallback(() => {
    // Signed share key for the live room link (preview shows details only with it).
    api<{ shareUrl: string }>('/api/teacher/invites/live')
      .then((res) => setLiveShareKey(new URL(res.shareUrl).searchParams.get('k')))
      .catch(() => setLiveShareKey(null))
    api<SessionRow[]>('/api/teacher/sessions')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load sessions', 'err')
        setRows([])
      })
    api<Course[]>('/api/teacher/my-courses')
      .then((cs) => {
        setCourses(cs)
        // Default new sessions to the teacher's first course so classes are
        // separated by course without having to pick it every time.
        setCourseId((prev) => prev ?? cs[0]?.id ?? null)
      })
      .catch(() => setCourses([]))
    api<RoomInfo>('/api/teacher/room')
      .then((res) => {
        setRoom(res)
        if (res.externalMeeting?.url) {
          setExtLinkInput((prev) => prev || res.externalMeeting?.url || '')
          setForm((prev) => (prev.meetUrl ? prev : { ...prev, meetUrl: res.externalMeeting?.url || '' }))
        }
      })
      .catch(() => {})
  }, [push])

  useEffect(reload, [reload])
  useTabRefresh(reload)

  // Floating export menu (session rows): close on any outside press.
  useEffect(() => {
    if (exportMenuId === null) return
    const close = (e: PointerEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) setExportMenuId(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [exportMenuId])

  const saveDefaultExternalLink = async () => {
    const trimmed = extLinkInput.trim()
    if (!trimmed) {
      push('Paste a valid Google Meet or Zoom link first.', 'err')
      return
    }
    setExtSaving(true)
    try {
      const res = await api<{ ok: boolean; provider: string | null; url: string | null }>(
        '/api/teacher/room/external-link',
        {
          method: 'PUT',
          body: JSON.stringify({ meetUrl: trimmed }),
        },
      )
      setForm((prev) => ({ ...prev, meetUrl: res.url || trimmed }))
      push(`Saved default ${res.provider === 'zoom' ? 'Zoom' : 'Google Meet'} link.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not save meeting link', 'err')
    } finally {
      setExtSaving(false)
    }
  }

  /** Instant start: begin an external Meet / Zoom class right now at the current time. */
  const startExternalNow = async () => {
    const url = (extLinkInput.trim() || room?.externalMeeting?.url || '').trim()
    if (!url) {
      push('Paste your Google Meet or Zoom room link below first to start.', 'err')
      return
    }
    if (!isValidExternalLink(url)) {
      push(`That doesn't look like a working Google Meet or Zoom link. Paste a link like ${EXTERNAL_LINK_HINT}.`, 'err')
      return
    }
    setStartingExternal(true)
    try {
      const res = await api<{ id: number }>('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'live',
          now: true,
          title: form.title.trim() || 'Live class',
          meetUrl: url,
          courseId: courseId ?? undefined,
        }),
      })
      navigate(`/live/external/${res.id}`)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not start the class', 'err')
      setStartingExternal(false)
    }
  }

  /** Open a board right now (creates a board session that starts immediately). */
  const startBoardNow = async () => {
    setStartingBoard(true)
    try {
      const res = await api<{ id: number }>('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({ kind: 'board', now: true, title: 'Board session', courseId: courseId ?? undefined }),
      })
      navigate(`/board/${res.id}`)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not start the board', 'err')
      setStartingBoard(false)
    }
  }

  /**
   * Instant start from the schedule form: skip the picked date/time and begin right
   * now at the current time, using the form's title, kind and meeting link. The server
   * stamps `startsAt` as now for board sessions and for live sessions begun from a
   * Meet/Zoom link (either conference mode).
   */
  const instantStart = async () => {
    if (kind === 'board') {
      setStartingInstant(true)
      try {
        const res = await api<{ id: number }>('/api/teacher/sessions', {
          method: 'POST',
          body: JSON.stringify({ kind: 'board', now: true, title: form.title.trim() || 'Board session', courseId: courseId ?? undefined }),
        })
        navigate(`/board/${res.id}`)
      } catch (err) {
        push(err instanceof Error ? err.message : 'Could not start the board', 'err')
        setStartingInstant(false)
      }
      return
    }
    // A form link means "run this Meet/Zoom class instead of LiveKit" (see the field
    // label), in either conference mode. No/invalid link stays here with a toast —
    // never navigate away to a page that then fails. An Empirica (LiveKit) class
    // starts from "Start live class" at the top of this page.
    const url = (form.meetUrl || extLinkInput || room?.externalMeeting?.url || '').trim()
    if (!url) {
      push(
        room?.conferenceMode === 'external'
          ? 'Paste a Google Meet or Zoom link first to instant-start this class.'
          : 'Paste a Google Meet or Zoom link above to instant-start it here — or use “Start live class” at the top for an Empirica class.',
        'err',
      )
      return
    }
    if (!isValidExternalLink(url)) {
      push(`That doesn't look like a working Google Meet or Zoom link. Paste a link like ${EXTERNAL_LINK_HINT}.`, 'err')
      return
    }
    setStartingInstant(true)
    try {
      const res = await api<{ id: number }>('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'live',
          now: true,
          title: form.title.trim() || 'Live class',
          meetUrl: url,
          courseId: courseId ?? undefined,
        }),
      })
      navigate(`/live/external/${res.id}`)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not start the class', 'err')
      setStartingInstant(false)
    }
  }

  const openClass = async (session: SessionRow) => {
    setStartingId(session.id)
    try {
      if (!session.startedAt || (session.kind === 'board' && session.endedAt)) {
        await api(`/api/teacher/sessions/${session.id}/start`, { method: 'POST' })
      }
      if (session.kind === 'board') {
        navigate(`/board/${session.id}`)
      } else if (
        session.provider === 'google_meet' ||
        session.provider === 'zoom' ||
        session.meetUrl ||
        room?.conferenceMode === 'external'
      ) {
        navigate(`/live/external/${session.id}`)
      } else {
        navigate('/live/teacher')
      }
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not start the class', 'err')
    } finally {
      setStartingId(null)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const isExt = room?.conferenceMode === 'external'
    const meetUrl = (form.meetUrl || (isExt ? extLinkInput || room?.externalMeeting?.url || '' : '')).trim()
    if (kind === 'live' && isExt && !meetUrl) {
      push('Please provide a Google Meet or Zoom link for this session.', 'err')
      return
    }
    const startsAt = new Date(`${form.date}T${form.from}`).getTime()
    const endsAt = new Date(`${form.date}T${form.to}`).getTime()
    setBusy(true)
    try {
      await api('/api/teacher/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          startsAt,
          endsAt,
          kind,
          meetUrl: kind === 'live' && meetUrl ? meetUrl : undefined,
          courseId: courseId ?? undefined,
        }),
      })
      push(kind === 'board' ? 'Board session scheduled.' : 'Live session scheduled.')
      setForm({
        title: '',
        date: '',
        from: '',
        to: '',
        meetUrl: room?.externalMeeting?.url || '',
      })
      reload()
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to schedule session', 'err')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: number) => {
    try {
      await api(`/api/teacher/sessions/${id}`, { method: 'DELETE' })
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to delete', 'err')
    }
  }

  if (!rows || !room) return <Splash />
  const isExternalMode = room.conferenceMode === 'external'
  const maxLive = room.plan.maxOnlineSessions
  const usedLive = room.plan.usage.sessions
  const maxBoard = room.plan.maxBoardSessions ?? room.plan.maxOnlineSessions
  const usedBoard = room.plan.usage.boardSessions ?? 0
  const atLiveLimit = !room.unlimited && !isExternalMode && maxLive !== null && usedLive >= maxLive
  const atBoardLimit = !room.unlimited && maxBoard !== null && usedBoard >= maxBoard
  const atCurrentKindLimit = kind === 'board' ? atBoardLimit : atLiveLimit
  const boardStorageUsed = rows.reduce((n, s) => n + (s.kind === 'board' ? s.boardBytes || 0 : 0), 0)
  const visibleRows = filterCourseId ? rows.filter((s) => s.courseId === filterCourseId) : rows
  const boardStoragePct = Math.min(100, Math.round((boardStorageUsed / BOARD_STORAGE_LIMIT_BYTES) * 100))

  const shareSession = (s: SessionRow) => {
    const board = s.kind === 'board'
    const ext = !board && (s.provider === 'google_meet' || s.provider === 'zoom' || Boolean(s.meetUrl))
    const k = s.shareKey ? `?k=${encodeURIComponent(s.shareKey)}` : ''
    const path = board
      ? `/share/board/${s.id}${k}`
      : ext
        ? `/share/external/${s.id}${k}`
        : room.room?.id
          ? `/share/live/${room.room.id}?s=${s.id}${liveShareKey ? `&k=${encodeURIComponent(liveShareKey)}` : ''}`
          : `/app/live-sessions`
    void shareSessionLink({
      path,
      title: `${s.title} · Empirica`,
      text: `Join ${s.title} live on Empirica:`,
    })
  }

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Live Sessions</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            {isExternalMode
              ? 'External Conference (Google Meet / Zoom) · Unlimited live classes · '
              : `${usedLive}${maxLive === null ? ' live (unlimited)' : ` / ${maxLive} live`} · `}
            {usedBoard}
            {maxBoard === null ? ' board (unlimited)' : ` / ${maxBoard} board`} used on your{' '}
            {room.plan.label} plan.
          </p>
        </div>
        {room.authorized && (
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {isExternalMode ? (
                <button
                  type="button"
                  onClick={startExternalNow}
                  disabled={startingExternal}
                  title="Start a Meet/Zoom class right now at the current time — no scheduling needed"
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-sm transition-colors disabled:opacity-60 dark:text-bg"
                >
                  <Zap size={15} /> {startingExternal ? 'Opening class…' : 'Instant start'}
                </button>
              ) : (
                <Link
                  to="/live/teacher"
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-sm transition-colors dark:text-bg"
                >
                  <Video size={15} /> Start live class
                </Link>
              )}
              <button
                type="button"
                onClick={startBoardNow}
                disabled={startingBoard || atBoardLimit}
                title={atBoardLimit ? 'Your plan has no board sessions left' : 'Auto-stops if teacher leaves for >15 min'}
                className="font-ui inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-60"
              >
                <PenLine size={15} /> {startingBoard ? 'Opening board…' : 'Start board session'}
              </button>
            </div>
            <p className="font-ui text-[11px] text-muted">
              Note: Board &amp; live sessions auto-end if the host is away for &gt;15 minutes.
            </p>
          </div>
        )}
      </header>

      {isExternalMode && room.authorized && (
        <div className="mb-5 rounded-xl border border-accent/35 bg-surface/85 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-ui flex items-center gap-1.5 text-[13px] font-semibold">
                <Link2 size={14} className="text-accent" />
                {room.externalMeeting?.configured
                  ? `External Conference Room (${room.externalMeeting.provider === 'zoom' ? 'Zoom' : 'Google Meet'})`
                  : 'Set your Google Meet or Zoom room link'}
              </p>
              <p className="font-ui mt-0.5 text-[12px] text-muted">
                Students join from an Empirica launch page that opens the meeting in a new tab or
                the Meet/Zoom app — keep that page open while the class runs.
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:min-w-[360px]">
              <input
                type="url"
                value={extLinkInput}
                onChange={(e) => setExtLinkInput(e.target.value)}
                placeholder="https://meet.google.com/abc-defg-hij or https://zoom.us/j/..."
                className="border-border bg-bg font-ui min-w-[220px] flex-1 rounded-lg border px-3 py-1.5 text-[12.5px] outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={saveDefaultExternalLink}
                disabled={extSaving || !extLinkInput.trim()}
                className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50 dark:text-bg"
              >
                {extSaving ? 'Saving…' : room.externalMeeting?.configured ? 'Update' : 'Save link'}
              </button>
            </div>
          </div>
        </div>
      )}

      {!room.authorized && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <Lock size={15} className="text-amber-600 dark:text-amber-400" />
          <p className="font-ui text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
            Your room is unauthorized — choose a plan in Room &amp; Plan before starting live sessions.
          </p>
        </div>
      )}
      {atCurrentKindLimit && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3">
          <Lock size={15} className="text-red-500" />
          <p className="font-ui text-[12.5px] font-medium text-red-600 dark:text-red-400">
            You reached your plan&apos;s {kind === 'board' ? `${maxBoard} board` : `${maxLive} live`}{' '}
            sessions. Upgrade or renew your plan to continue.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={submit}
          className="rounded-card border-border bg-surface/80 h-fit border p-6"
        >
          <h2 className="text-[18px] font-semibold">Schedule a session</h2>
          <div
            role="radiogroup"
            aria-label="Session type"
            className="border-border bg-bg font-ui mt-3 grid grid-cols-2 gap-1 rounded-lg border p-1 text-[12.5px] font-semibold"
          >
            {(
              [
                ['live', 'Live class', Video],
                ['board', 'Board session', PenLine],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-md py-2 transition-colors',
                  kind === k ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text',
                )}
              >
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
          <p className="font-ui mt-2 text-[11.5px] text-muted">
            {kind === 'board'
              ? 'A live writing board: only you write; enrolled students watch in real time. Auto-ends if host leaves for >15 min.'
              : isExternalMode
                ? 'Opens a launch page for your Google Meet or Zoom classroom (the meeting itself opens in a new tab/app). Auto-ends if host leaves for >15 min.'
                : 'A live video class inside Empirica with camera, mic & screen share. Auto-ends if host leaves for >15 min.'}
          </p>
          <CourseFilterSelect
            courses={courses}
            value={courseId}
            onChange={setCourseId}
            label="Course"
            allLabel="No course — general session"
            className="mt-3"
          />
          <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
            Title
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={kind === 'board' ? 'Worked solutions — Paper 2 (2024)' : 'Past-paper clinic — Paper 4'}
              className="border-border bg-bg font-ui mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
            />
          </label>
          <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
            Date
            <input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
            />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="font-ui block text-[12px] font-semibold text-muted">
              From
              <input
                type="time"
                required
                value={form.from}
                onChange={(e) => setForm({ ...form, from: e.target.value })}
                className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
            <label className="font-ui block text-[12px] font-semibold text-muted">
              To
              <input
                type="time"
                required
                value={form.to}
                onChange={(e) => setForm({ ...form, to: e.target.value })}
                className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
          </div>
          {kind === 'live' && (
            <label className="font-ui mt-3 block text-[12px] font-semibold text-muted">
              {isExternalMode
                ? 'Google Meet or Zoom link * (opens in a new tab)'
                : 'Optional Google Meet / Zoom link (runs in-app instead of LiveKit)'}
              <input
                type="url"
                required={isExternalMode && !room.externalMeeting?.configured && !extLinkInput.trim()}
                value={form.meetUrl}
                onChange={(e) => setForm({ ...form, meetUrl: e.target.value })}
                placeholder="https://meet.google.com/abc-defg-hij or https://zoom.us/j/1234567890"
                className="border-border bg-bg mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
              />
            </label>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={busy || !room.authorized || atCurrentKindLimit}
              className="bg-accent hover:bg-accent-hover font-ui inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-semibold whitespace-nowrap text-white disabled:opacity-60 dark:text-bg"
            >
              <CalendarPlus size={15} className="shrink-0" /> {busy ? 'Scheduling…' : kind === 'board' ? 'Schedule board' : 'Schedule session'}
            </button>
            <button
              type="button"
              onClick={instantStart}
              disabled={startingInstant || !room.authorized || atCurrentKindLimit}
              title={
                kind === 'board'
                  ? 'Start a board right now at the current time, ignoring the date and times above'
                  : isExternalMode
                    ? 'Start this Meet/Zoom class right now at the current time, ignoring the date and times above'
                    : 'Start the Meet/Zoom class from the link above right now, ignoring the date and times above'
              }
              className="font-ui border-accent/50 text-accent hover:bg-accent hover:text-white inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors disabled:opacity-60 dark:hover:text-bg"
            >
              <Zap size={15} className="shrink-0" /> {startingInstant ? 'Starting…' : 'Instant start'}
            </button>
          </div>
        </form>

        <div className="rounded-card border-border bg-surface/80 border p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-[18px] font-semibold">Your sessions</h2>
            <CourseFilterSelect
              courses={courses}
              value={filterCourseId}
              onChange={setFilterCourseId}
              label="Filter by course"
              className="w-full sm:w-[200px]"
            />
          </div>
          <p className="font-ui text-muted mt-1.5 text-[12px]">
            Board storage: <span className="font-semibold">{fmtMb(boardStorageUsed)}</span> of{' '}
            {BOARD_STORAGE_LIMIT_BYTES / (1024 * 1024)} MB used
          </p>
          <div className="bg-border mt-1.5 h-1.5 w-full overflow-hidden rounded-full">
            <div
              className={cn('h-full rounded-full transition-[width]', boardStoragePct >= 90 ? 'bg-danger' : 'bg-accent')}
              style={{ width: `${boardStoragePct}%` }}
            />
          </div>
          <p className="font-ui text-muted mt-1.5 text-[11.5px] leading-relaxed">
            Please delete board sessions you no longer need to free up space. If you go over the{' '}
            {BOARD_STORAGE_LIMIT_BYTES / (1024 * 1024)} MB limit, your
            oldest ended boards are removed automatically to make room — export a board first if you want to keep it.
          </p>
          <div className="divide-border/60 mt-3 divide-y">
            {visibleRows.length === 0 ? (
              <p className="font-ui p-3 text-[13px] text-muted">
                {filterCourseId ? 'No sessions for this course yet.' : 'No live sessions yet.'}
              </p>
            ) : (
              visibleRows.map((s) => {
                const live = s.startedAt !== null && s.endedAt === null
                const board = s.kind === 'board'
                // A board keeps its writing, so an ended board can be reopened until its slot ends.
                const missed = board
                  ? now >= s.endsAt && !live
                  : s.endedAt !== null || (s.startedAt === null && now >= s.endsAt)
                // Show actual run times once started/ended; the scheduled window alone
                // would claim an instant class "ran" for its whole max window (e.g. 4h).
                const actualStart = s.startedAt ?? s.startsAt
                const actualEnd = s.endedAt ?? s.endsAt
                const KindIcon = board ? PenLine : Video
                const metaLine = `${fmtMeta(actualStart)} → ${fmtMeta(actualEnd)}${
                  s.startedAt !== null && s.endedAt !== null ? ` · lasted ${formatTimeLeft(s.endedAt - s.startedAt)}` : ''
                }${board && (s.boardBytes || 0) > 0 ? ` · ${fmtMb(s.boardBytes || 0)}` : ''}`
                const metaRest = [
                  s.startedAt !== null && s.endedAt !== null
                    ? `lasted ${formatTimeLeft(s.endedAt - s.startedAt)}`
                    : '',
                  board && (s.boardBytes || 0) > 0 ? fmtMb(s.boardBytes || 0) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <div key={s.id} className="flex flex-wrap items-start gap-3 py-3">
                    <KindIcon
                      size={15}
                      className={cn('mt-1 shrink-0', live ? 'text-emerald-500' : 'text-accent')}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <button
                          type="button"
                          disabled={missed}
                          onClick={() => openClass(s)}
                          title={missed ? s.title : `Open ${s.title}`}
                          className="min-w-0 truncate text-left text-[13.5px] font-medium enabled:cursor-pointer enabled:hover:text-accent disabled:cursor-default"
                        >
                          {s.title}
                        </button>
                        {s.courseName && (
                          <span
                            title={`Course: ${s.courseName}`}
                            className="font-ui shrink-0 max-w-[160px] truncate whitespace-nowrap rounded-md bg-accent/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent"
                          >
                            {s.courseName}
                          </span>
                        )}
                        {board ? (
                          <span className="font-ui shrink-0 whitespace-nowrap rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Board
                          </span>
                        ) : s.provider === 'zoom' ? (
                          <span className="font-ui shrink-0 whitespace-nowrap rounded-md bg-blue-500/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-blue-600 dark:text-blue-300">
                            Zoom
                          </span>
                        ) : s.provider === 'google_meet' || s.meetUrl ? (
                          <span className="font-ui shrink-0 whitespace-nowrap rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                            Google Meet
                          </span>
                        ) : null}
                        <SessionTimeBadge startsAt={actualStart} endsAt={actualEnd} now={now} />
                        {s.endedReason === 'host_absent' && (
                          <span className="font-ui shrink-0 whitespace-nowrap rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                            Auto-ended (15m away)
                          </span>
                        )}
                      </div>
                      {expandedMetaId === s.id ? (
                        <div className="mt-1 min-w-0">
                          <p className="font-ui text-[11.5px] leading-relaxed whitespace-nowrap text-muted">
                            {fmtRange(actualStart, actualEnd)}
                          </p>
                          <p className="font-ui mt-0.5 flex flex-wrap items-baseline gap-1.5 text-[11.5px] text-muted">
                            {metaRest && <span>{metaRest}</span>}
                            <button
                              type="button"
                              onClick={() => setExpandedMetaId(null)}
                              aria-expanded={true}
                              className="font-ui text-[11px] text-muted underline decoration-dotted underline-offset-2 transition-colors hover:text-accent"
                            >
                              show less
                            </button>
                          </p>
                        </div>
                      ) : (
                        <div className="mt-1 flex min-w-0 items-baseline gap-1.5">
                          <p
                            className="font-ui min-w-0 truncate text-[11.5px] whitespace-nowrap text-muted"
                            title={metaLine}
                          >
                            {fmtRange(actualStart, actualEnd)}
                          </p>
                          <button
                            type="button"
                            onClick={() => setExpandedMetaId(s.id)}
                            aria-expanded={false}
                            className="font-ui shrink-0 text-[11px] text-muted underline decoration-dotted underline-offset-2 transition-colors hover:text-accent"
                          >
                            more info
                          </button>
                        </div>
                      )}
                      {live && (
                        <p className="font-ui mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {board ? 'Board is live — students can watch now.' : 'Class is live — students can join now.'}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!missed && (
                        <>
                          {board && (
                            <div ref={exportMenuId === s.id ? exportMenuRef : undefined} className="relative">
                              <button
                                type="button"
                                onClick={() => setExportMenuId(exportMenuId === s.id ? null : s.id)}
                                aria-haspopup="menu"
                                aria-expanded={exportMenuId === s.id}
                                title="Export this board (PDF or backup file)"
                                className="font-ui border-border hover:border-accent hover:text-accent inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold transition-colors"
                              >
                                <Download size={13} />
                              </button>
                              {exportMenuId === s.id && (
                                <div
                                  role="menu"
                                  aria-label="Export format"
                                  className="animate-context-menu border-border bg-surface/95 absolute top-full right-0 z-30 mt-2 w-[240px] rounded-2xl border p-1.5 shadow-2xl backdrop-blur"
                                  style={{ transformOrigin: 'top right' }}
                                >
                                  <p className="font-ui text-muted px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide uppercase">
                                    Export as
                                  </p>
                                  {[
                                    { Icon: FileText, label: 'PDF — this tab', desc: 'Current tab, with your writing', intent: 'pdf-tab' },
                                    { Icon: Layers, label: 'PDF — all tabs', desc: 'Every tab, in order', intent: 'pdf-all' },
                                    { Icon: Archive, label: 'Backup (.zip)', desc: 'Page images + writing data', intent: 'zip' },
                                  ].map(({ Icon, label, desc, intent }) => (
                                    <button
                                      key={intent}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setExportMenuId(null)
                                        navigate(`/board/${s.id}?export=${intent}`)
                                      }}
                                      className="font-ui hover:bg-surface-2 flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors"
                                    >
                                      <Icon size={16} className="text-accent mt-0.5 shrink-0" />
                                      <span>
                                        <span className="block text-[12.5px] font-semibold">{label}</span>
                                        <span className="text-muted block text-[11.5px]">{desc}</span>
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => shareSession(s)}
                            title="Share session link (WhatsApp preview banner)"
                            className="font-ui border-border hover:border-accent hover:text-accent inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold transition-colors"
                          >
                            <Share2 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openClass(s)}
                            disabled={startingId === s.id || !room.authorized}
                            className={cn(
                              'font-ui inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors disabled:opacity-60',
                              live
                                ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-accent hover:bg-accent-hover text-white dark:text-bg',
                            )}
                          >
                            <PlayCircle size={13} />
                            {startingId === s.id
                              ? 'Opening…'
                              : live
                                ? board
                                  ? 'Open board'
                                  : 'Open class'
                                : board
                                  ? s.endedAt
                                    ? 'Reopen board'
                                    : 'Start board'
                                  : 'Start class'}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => remove(s.id)}
                        title="Delete session"
                        className="text-muted hover:text-danger p-1.5"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
