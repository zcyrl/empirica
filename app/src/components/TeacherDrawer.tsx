import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'
import { BadgeCheck, Ban, Crown, ExternalLink, Infinity as InfinityIcon, Video, X } from 'lucide-react'

interface TeacherDetail {
  id: number
  name: string
  title: string | null
  bio: string | null
  subjects: string | null
  email: string | null
  userName: string | null
  avatarUrl: string | null
  roomStatus: string
  conferenceMode?: 'empirica' | 'external'
  studentTier?: string
  authorized: boolean
  unlimited: boolean
  plan: {
    key: string
    label: string
    conferenceMode?: 'empirica' | 'external'
    studentTier?: string
    studentTierLabel?: string
    maxStudents?: number
    maxVideoQuality?: '720p' | '1080p'
    priceEgp: number
    days: number
    startedAt: number
    expiresAt: number | null
    active: boolean
  } | null
  limits: { maxStudents?: number | null; maxCourses: number | null; maxLessons: number | null; maxOnlineSessions: number | null }
  overrides: { unlimited: boolean; maxCourses: number | null; maxLessons: number | null; maxSessions: number | null }
  usage: { courses: number; lessons: number; hostedVideos: number; sessions: number }
  courses: { id: number; name: string; subject: string; level: string; price: number | null; lessonCount: number; studentCount: number }[]
  videos: { id: number; title: string; courseName: string; hosted: boolean }[]
  sessions: { id: number; title: string; startsAt: number; endsAt: number }[]
  planHistory: { plan: string; startedAt: number; createdAt: number }[]
}

const fmtDate = (ts: number | null) => (ts ? new Date(ts).toLocaleDateString() : '—')

export default function TeacherDrawer({
  teacherId,
  onClose,
  onChanged,
}: {
  teacherId: number | null
  onClose: () => void
  onChanged: () => void
}) {
  const push = useToastStore((s) => s.push)
  const [data, setData] = useState<TeacherDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [unlimited, setUnlimited] = useState(false)
  const [maxCourses, setMaxCourses] = useState('')
  const [maxLessons, setMaxLessons] = useState('')
  const [maxSessions, setMaxSessions] = useState('')
  const [plan, setPlan] = useState('')
  const [conferenceMode, setConferenceMode] = useState<'empirica' | 'external'>('empirica')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (teacherId === null) return
    setData(null)
    setError(null)
    api<TeacherDetail>(`/api/admin/teachers/${teacherId}`)
      .then((d) => {
        setData(d)
        setUnlimited(d.overrides.unlimited)
        setMaxCourses(d.overrides.maxCourses === null ? '' : String(d.overrides.maxCourses))
        setMaxLessons(d.overrides.maxLessons === null ? '' : String(d.overrides.maxLessons))
        setMaxSessions(d.overrides.maxSessions === null ? '' : String(d.overrides.maxSessions))
        setPlan(d.plan?.key ?? '')
        setConferenceMode(
          d.conferenceMode === 'external' || d.plan?.conferenceMode === 'external'
            ? 'external'
            : 'empirica',
        )
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load teacher'))
  }, [teacherId])

  const saveLimits = async () => {
    if (teacherId === null) return
    setBusy(true)
    try {
      await api(`/api/admin/teachers/${teacherId}/limits`, {
        method: 'POST',
        body: JSON.stringify({
          unlimited,
          maxCourses: maxCourses === '' ? null : Number(maxCourses),
          maxLessons: maxLessons === '' ? null : Number(maxLessons),
          maxSessions: maxSessions === '' ? null : Number(maxSessions),
        }),
      })
      push('Limits updated.')
      const d = await api<TeacherDetail>(`/api/admin/teachers/${teacherId}`)
      setData(d)
      onChanged()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to save limits', 'err')
    } finally {
      setBusy(false)
    }
  }

  const savePlan = async () => {
    if (teacherId === null || !plan) return
    setBusy(true)
    try {
      await api(`/api/admin/teachers/${teacherId}/plan`, {
        method: 'POST',
        // Setting a plan is the admin's confirmation step: activate the room
        // at the same time so a pending request becomes usable.
        body: JSON.stringify({ plan, conferenceMode, roomStatus: 'active' }),
      })
      push('Plan activated and recorded in the subscription history.')
      const d = await api<TeacherDetail>(`/api/admin/teachers/${teacherId}`)
      setData(d)
      onChanged()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to change plan', 'err')
    } finally {
      setBusy(false)
    }
  }

  if (teacherId === null) return null

  return (
    <>
      {/* backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] transition-opacity duration-300"
      />
      {/* panel */}
      <aside
        className="border-border bg-surface fixed top-0 right-0 z-50 flex h-full w-full max-w-md flex-col border-l shadow-2xl transition-transform duration-300 ease-out"
        style={{ transform: 'translateX(0)' }}
      >
        <div className="border-border flex items-start justify-between gap-3 border-b p-5">
          <div className="flex items-center gap-3">
            {data?.avatarUrl ? (
              <img src={data.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
            ) : (
              <div className="bg-accent/15 text-accent flex h-12 w-12 items-center justify-center rounded-full text-[16px] font-bold">
                {(data?.name || '?').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[19px] leading-tight font-semibold">{data?.name || 'Loading…'}</h2>
              <p className="font-ui truncate text-[12.5px] text-muted">{data?.email || ''}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {data && (
                  <span
                    className={cn(
                      'font-ui inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold',
                      data.authorized
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
                    )}
                  >
                    {data.authorized ? <BadgeCheck size={11} /> : <Ban size={11} />}
                    {data.authorized ? 'Authorized' : 'Unauthorized'}
                  </span>
                )}
                {data?.plan && (
                  <span className="font-ui inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                    <Crown size={11} /> {data.plan.label}
                    {' · '}
                    {(data.conferenceMode || data.plan.conferenceMode) === 'external'
                      ? 'External (Meet/Zoom)'
                      : 'Empirica Conf.'}
                    {data.plan.studentTierLabel ? ` · ${data.plan.studentTierLabel}` : ''}
                    {data.plan.maxVideoQuality ? ` · ${data.plan.maxVideoQuality}` : ''}
                  </span>
                )}
                {data?.unlimited && (
                  <span className="font-ui inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10.5px] font-bold text-accent">
                    <InfinityIcon size={11} /> Unlimited
                  </span>
                )}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-text rounded-lg p-1.5">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && <p className="font-ui text-[13px] text-red-500">{error}</p>}
          {!data && !error && <p className="font-ui text-[13px] text-muted">Loading profile…</p>}

          {data && (
            <>
              {/* profile */}
              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Profile</h3>
                {data.title && <p className="text-[14px] font-medium">{data.title}</p>}
                {data.subjects && <p className="font-ui mt-0.5 text-[12.5px] text-muted">Subjects: {data.subjects}</p>}
                {data.bio && <p className="font-ui mt-2 text-[13px] leading-relaxed text-muted">{data.bio}</p>}
                <div className="font-ui mt-2 flex items-center gap-2 text-[12px] text-muted">
                  <span>Room status: {data.roomStatus}</span>
                  {data.plan && (
                    <>
                      <span>·</span>
                      <span>
                        {fmtDate(data.plan.startedAt)} → {fmtDate(data.plan.expiresAt)}
                      </span>
                    </>
                  )}
                </div>
              </section>

              {/* usage */}
              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Usage vs limits</h3>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['Courses', data.usage.courses, data.limits.maxCourses],
                      ['Videos', data.usage.lessons, data.limits.maxLessons],
                      [
                        (data.conferenceMode || data.plan?.conferenceMode) === 'external'
                          ? 'External classes'
                          : 'Live sessions',
                        data.usage.sessions,
                        (data.conferenceMode || data.plan?.conferenceMode) === 'external'
                          ? null
                          : data.limits.maxOnlineSessions,
                      ],
                    ] as [string, number, number | null][]
                  ).map(([label, used, max]) => (
                    <div key={label} className="border-border bg-bg rounded-xl border p-3 text-center">
                      <p className="text-[20px] leading-none font-semibold">
                        {used}
                        <span className="font-ui text-[12px] font-normal text-muted">
                          {max === null ? ' / ∞' : ` / ${max}`}
                        </span>
                      </p>
                      <p className="font-ui mt-1 text-[10.5px] font-semibold text-muted">{label}</p>
                    </div>
                  ))}
                </div>
                <p className="font-ui mt-2 text-[11.5px] text-muted">
                  {data.usage.hostedVideos} of {data.usage.lessons} lessons have an encrypted hosted video · Max students:{' '}
                  <strong>{data.limits.maxStudents === null || data.limits.maxStudents === undefined ? '∞' : data.limits.maxStudents}</strong> ·{' '}
                  {(data.conferenceMode || data.plan?.conferenceMode) === 'external'
                    ? 'R2 upload cap:'
                    : 'Quality cap:'}{' '}
                  <strong>{data.plan?.maxVideoQuality ?? '720p'}</strong>.
                </p>
              </section>

              {/* plan */}
              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Subscription</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                    className="border-border bg-bg font-ui rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
                  >
                    <option value="free">Free Trial</option>
                    <option value="monthly">1 Month</option>
                    <option value="quarterly">3 Months</option>
                    <option value="yearly">1 Year Session</option>
                  </select>
                  <select
                    value={conferenceMode}
                    onChange={(e) => setConferenceMode(e.target.value === 'external' ? 'external' : 'empirica')}
                    className="border-border bg-bg font-ui rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent"
                  >
                    <option value="empirica">Empirica Conference</option>
                    <option value="external">External (Meet/Zoom)</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={savePlan}
                    className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-3.5 py-2 text-[12.5px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                  >
                    Set plan
                  </button>
                </div>
                {data.planHistory.length > 0 && (
                  <ul className="font-ui mt-3 space-y-1 text-[12px] text-muted">
                    {data.planHistory.slice(0, 5).map((h, i) => (
                      <li key={i}>
                        {h.plan} · started {fmtDate(h.startedAt)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* limits */}
              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Limit overrides</h3>
                <label className="font-ui border-border bg-bg flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-[13px] font-medium">
                  <span className="inline-flex items-center gap-2">
                    <InfinityIcon size={15} className="text-accent" /> Unlimited (bypass plan)
                  </span>
                  <input
                    type="checkbox"
                    checked={unlimited}
                    onChange={(e) => setUnlimited(e.target.checked)}
                    className="accent-[var(--color-accent)] h-4 w-4"
                  />
                </label>
                {!unlimited && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(
                      [
                        ['Courses', maxCourses, setMaxCourses, data.limits.maxCourses],
                        ['Videos', maxLessons, setMaxLessons, data.limits.maxLessons],
                        ['Sessions', maxSessions, setMaxSessions, data.limits.maxOnlineSessions],
                      ] as [string, string, (v: string) => void, number | null][]
                    ).map(([label, value, setter, fallback]) => (
                      <label key={label} className="font-ui block text-[11px] font-semibold text-muted">
                        {label}
                        <input
                          type="number"
                          min={0}
                          value={value}
                          onChange={(e) => setter(e.target.value)}
                          placeholder={fallback === null ? '∞' : String(fallback)}
                          className="border-border bg-bg mt-1 w-full rounded-lg border px-2.5 py-2 text-[13px] outline-none focus:border-accent"
                        />
                      </label>
                    ))}
                  </div>
                )}
                <p className="font-ui mt-2 text-[11px] text-muted">
                  Leave a field empty to use the plan default. Overrides apply immediately to uploads and live sessions.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={saveLimits}
                  className="bg-accent hover:bg-accent-hover font-ui mt-2 w-full rounded-lg py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
                >
                  {busy ? 'Saving…' : 'Save limits'}
                </button>
              </section>

              {/* content */}
              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
                  Courses ({data.courses.length})
                </h3>
                {data.courses.length === 0 ? (
                  <p className="font-ui text-[12.5px] text-muted">No courses in this room yet.</p>
                ) : (
                  <ul className="border-border divide-border/60 divide-y rounded-xl border">
                    {data.courses.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium">{c.name}</p>
                          <p className="font-ui text-[11.5px] text-muted">
                            {c.subject} · {c.level} · {c.lessonCount} lessons · {c.studentCount} students
                          </p>
                        </div>
                        <a
                          href={`/app/courses`}
                          className="text-muted hover:text-accent shrink-0"
                          title="View catalog"
                        >
                          <ExternalLink size={14} />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="font-ui mb-2 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">
                  Live sessions ({data.sessions.length})
                </h3>
                {data.sessions.length === 0 ? (
                  <p className="font-ui text-[12.5px] text-muted">No live sessions scheduled.</p>
                ) : (
                  <ul className="font-ui space-y-1 text-[12.5px] text-muted">
                    {data.sessions.slice(0, 6).map((s) => (
                      <li key={s.id} className="flex items-center gap-2">
                        <Video size={12} /> {s.title} · {new Date(s.startsAt).toLocaleString()}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </>
  )
}
