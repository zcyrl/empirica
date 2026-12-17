import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, PenLine, Video } from 'lucide-react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import { useNow, useTabRefresh } from '../lib/useNow'
import SessionTimeBadge, { formatTimeLeft } from '../components/SessionTimeBadge'
import Splash from '../components/Splash'

interface StudentSession {
  id: number
  title: string
  startsAt: number
  endsAt: number
  startedAt: number | null
  endedAt: number | null
  endedReason?: string | null
  teacherId: number
  teacherName: string
  roomName: string
  meetUrl: string | null
  provider?: 'empirica_live' | 'google_meet' | 'zoom'
  kind?: 'live' | 'board'
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export default function StudentLiveSessions() {
  const push = useToastStore((s) => s.push)
  const now = useNow()
  const [rows, setRows] = useState<StudentSession[] | null>(null)

  const reload = useCallback(() => {
    api<StudentSession[]>('/api/me/live-sessions')
      .then(setRows)
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load live sessions', 'err')
        setRows([])
      })
  }, [push])

  useEffect(reload, [reload])
  // Students waiting for a class should see it start quickly.
  useTabRefresh(reload, 30_000)

  if (!rows) return <Splash />

  return (
    <div>
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Live Sessions</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">
          Classes scheduled by your teachers. Join when your teacher starts the class.
        </p>
      </header>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center">
          <Video size={30} className="mx-auto mb-3 text-muted/60" />
          <p className="text-[16px] font-semibold text-foreground">No live sessions scheduled</p>
          <p className="font-ui mt-1 text-[13px] text-muted">
            Your teacher&apos;s upcoming classes will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {rows.map((s) => {
            const live = s.startedAt !== null && s.endedAt === null
            // Actual run times once started/ended, not the scheduled window.
            const actualStart = s.startedAt ?? s.startsAt
            const actualEnd = s.endedAt ?? s.endsAt
            const board = s.kind === 'board'
            const isExternal = !board && (s.provider === 'google_meet' || s.provider === 'zoom' || Boolean(s.meetUrl))
            const extLabel = s.provider === 'zoom' ? 'Zoom' : 'Google Meet'
            const KindIcon = board ? PenLine : Video
            return (
              <div
                key={s.id}
                className="rounded-card border border-border bg-surface/80 p-5 transition-colors hover:border-accent/60"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={
                        live
                          ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent'
                      }
                    >
                      <KindIcon size={18} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[16px] leading-tight font-semibold">{s.title}</h3>
                      <p className="font-ui mt-0.5 text-[12px] text-muted">
                        {s.teacherName}
                        {board ? ' · Board session' : isExternal ? ` · ${extLabel} (in Empirica)` : ''}
                      </p>
                    </div>
                  </div>
                  <SessionTimeBadge startsAt={actualStart} endsAt={actualEnd} now={now} />
                </div>

                <div className="font-ui mt-4 flex items-center gap-2 text-[12px] text-muted">
                  <Clock size={13} className="shrink-0" />
                  <span>
                    {fmt(actualStart)} → {fmt(actualEnd)}
                    {s.startedAt !== null && s.endedAt !== null &&
                      ` · lasted ${formatTimeLeft(s.endedAt - s.startedAt)}`}
                  </span>
                </div>

                <div className="mt-4 border-t border-border/60 pt-3">
                  {live ? (
                    <Link
                      to={
                        board
                          ? `/board/${s.id}`
                          : isExternal
                            ? `/live/external/${s.id}`
                            : `/live/student/${encodeURIComponent(s.roomName)}`
                      }
                      className="bg-accent hover:bg-accent-hover font-ui inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-[13px] font-semibold text-white transition-colors dark:text-bg"
                    >
                      <KindIcon size={15} />
                      {board ? 'Watch board' : isExternal ? `Join ${extLabel} in Empirica` : 'Join class'}
                    </Link>
                  ) : !s.endedAt && now < s.endsAt ? (
                    <p className="font-ui flex items-center gap-2 text-[12px] font-medium text-amber-700 dark:text-amber-300">
                      <Clock size={13} />
                      Waiting for {s.teacherName} to start the {board ? 'board' : isExternal ? extLabel : 'class'}.
                    </p>
                  ) : (
                    <p className="font-ui text-[12px] text-muted">
                      {s.endedReason === 'host_absent'
                        ? 'Session closed automatically (teacher away for 15 minutes).'
                        : 'This session has ended.'}
                    </p>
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
