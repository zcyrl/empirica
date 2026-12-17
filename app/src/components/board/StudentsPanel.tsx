/**
 * Left-edge slide-out panel for the board.
 * Teacher mode: the student list (waiting requests, raised hands, mute controls)
 * on the Students tab, plus the session Chat tab with an unread count.
 * Student mode: Chat only, with no roster data rendered at all.
 */
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Hand, MessageCircle, Mic, MicOff, UserX, Users, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { RosterEntry } from './model'

const PANEL_W = 320

interface Props {
  /** Teacher: student list + chat tabs. Student: chat only. */
  mode: 'teacher' | 'student'
  tab: 'students' | 'chat'
  setTab: (tab: 'students' | 'chat') => void
  /** Chat panel content (shared with live classes later). */
  chat: React.ReactNode
  /** Unread chat messages while the chat is not visible. */
  unread: number
  roster: RosterEntry[]
  open: boolean
  setOpen: (v: boolean) => void
  voice: boolean
  speaking: Set<string>
  onAdmit: (u: string | null) => void
  onDeny: (u: string) => void
  onRemove: (u: string) => void
  onMute: (u: string | null, muted: boolean) => void
  onLower: (u: string | null) => void
  /** Kill every invite link for this board (optional). */
  onResetInvite?: () => void
}

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export default function StudentsPanel(p: Props) {
  const waiting = p.roster.filter((r) => r.s === 'pending')
  const admitted = p.roster
    .filter((r) => r.s === 'approved')
    .sort((a, b) => (b.h ? 1 : 0) - (a.h ? 1 : 0) || (a.h && b.h ? a.h - b.h : 0) || Number(b.on) - Number(a.on) || a.n.localeCompare(b.n))
  const online = admitted.filter((r) => r.on).length
  const hands = admitted.filter((r) => r.h).length
  const [confirmRemove, setConfirmRemove] = useState<RosterEntry | null>(null)

  /* ── drag-to-snap ── */
  const [drag, setDrag] = useState<number | null>(null) // current panel offset in px (0..PANEL_W)
  const start = useRef<{ x: number; base: number; moved: boolean } | null>(null)
  const onDown = (e: React.PointerEvent) => {
    start.current = { x: e.clientX, base: p.open ? PANEL_W : 0, moved: false }
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
  const onMove = (e: React.PointerEvent) => {
    const s = start.current
    if (!s) return
    const dx = e.clientX - s.x
    if (Math.abs(dx) > 4) s.moved = true
    if (s.moved) setDrag(Math.max(0, Math.min(PANEL_W, s.base + dx)))
  }
  const onUp = () => {
    const s = start.current
    start.current = null
    if (!s) return
    if (!s.moved) p.setOpen(!p.open)
    else p.setOpen((drag ?? 0) > PANEL_W * 0.35)
    setDrag(null)
  }

  useEffect(() => {
    if (!p.open) setConfirmRemove(null)
  }, [p.open])

  const offset = drag ?? (p.open ? PANEL_W : 0)
  const showStudents = p.mode === 'teacher' && p.tab === 'students'
  const unreadLabel = p.unread > 99 ? '99+' : String(p.unread)

  return (
    <div className="pointer-events-none absolute inset-y-0 left-0 z-30" data-testid="students-panel">
      {/* Panel */}
      <aside
        aria-label={p.mode === 'student' ? 'Chat' : p.tab === 'chat' ? 'Students and chat' : 'Students'}
        aria-hidden={offset === 0}
        className={cn(
          'border-border bg-surface/97 pointer-events-auto absolute inset-y-0 left-0 flex flex-col border-r shadow-2xl backdrop-blur',
          drag === null && 'transition-transform duration-200 ease-out',
        )}
        style={{ width: PANEL_W, transform: `translateX(${offset - PANEL_W}px)` }}
      >
        {p.mode === 'teacher' ? (
          <div className="border-border flex h-12 shrink-0 items-center gap-1 border-b px-2">
            <div role="tablist" aria-label="Board panel" className="flex min-w-0 flex-1 items-center gap-1">
              <button
                type="button"
                role="tab"
                aria-selected={p.tab === 'students'}
                onClick={() => p.setTab('students')}
                className={cn(
                  'font-ui flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold transition-colors',
                  p.tab === 'students' ? 'bg-surface-2 text-text' : 'text-muted hover:text-text',
                )}
              >
                <Users size={14} className={p.tab === 'students' ? 'text-accent' : undefined} />
                Students
                <span className="font-ui text-muted text-[10.5px] font-normal" data-testid="students-online">
                  {online} online
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={p.tab === 'chat'}
                onClick={() => p.setTab('chat')}
                className={cn(
                  'font-ui flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold transition-colors',
                  p.tab === 'chat' ? 'bg-surface-2 text-text' : 'text-muted hover:text-text',
                )}
              >
                <MessageCircle size={14} className={p.tab === 'chat' ? 'text-accent' : undefined} />
                Chat
                {p.unread > 0 && (
                  <span
                    className="font-ui min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10px] font-bold text-white tabular-nums"
                    data-testid="chat-unread"
                  >
                    {unreadLabel}
                  </span>
                )}
              </button>
            </div>
            <button
              type="button"
              aria-label="Close panel"
              onClick={() => p.setOpen(false)}
              className="hover:bg-surface-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            >
              <ChevronLeft size={17} />
            </button>
          </div>
        ) : (
          <div className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3">
            <MessageCircle size={16} className="text-accent" />
            <p className="text-[15px] font-semibold">Chat</p>
            <button
              type="button"
              aria-label="Close chat"
              onClick={() => p.setOpen(false)}
              className="hover:bg-surface-2 ml-auto flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <ChevronLeft size={17} />
            </button>
          </div>
        )}

        {showStudents ? (
          <>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {waiting.length > 0 && (
            <section className="mb-3">
              <div className="flex items-center justify-between px-1.5 pb-1.5">
                <p className="font-ui text-[11px] font-semibold tracking-wide text-amber-600 uppercase dark:text-amber-400">
                  Waiting to join · {waiting.length}
                </p>
                {waiting.length > 1 && (
                  <button
                    type="button"
                    onClick={() => p.onAdmit(null)}
                    className="font-ui rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                  >
                    Admit all
                  </button>
                )}
              </div>
              {waiting.map((r) => (
                <div
                  key={r.u}
                  className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 px-2.5 py-2"
                  data-testid="waiting-row"
                >
                  <Avatar name={r.n} online />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold">
                      <span className="truncate">{r.n}</span>
                      {r.g && (
                        <span title="Joined with an invite link — not enrolled in your courses" className="font-ui shrink-0 rounded-md border border-amber-500/40 bg-amber-500/12 px-1.5 py-px text-[9.5px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                          Guest
                        </span>
                      )}
                    </p>
                    {r.c && <p className="font-ui text-muted truncate text-[10.5px]">{r.c}</p>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Admit ${r.n}`}
                    title="Admit"
                    onClick={() => p.onAdmit(r.u)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
                  >
                    <Check size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Decline ${r.n}`}
                    title="Decline"
                    onClick={() => p.onDeny(r.u)}
                    className="border-border hover:bg-surface-2 flex h-8 w-8 items-center justify-center rounded-lg border"
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </section>
          )}

          <section>
            <p className="font-ui text-muted px-1.5 pb-1.5 text-[11px] font-semibold tracking-wide uppercase">
              In the board · {admitted.length}
            </p>
            {admitted.length === 0 ? (
              <p className="font-ui text-muted px-2 py-6 text-center text-[12.5px]">
                No students yet. Share the invite link — they'll appear here to be admitted.
              </p>
            ) : (
              admitted.map((r) => (
                <div
                  key={r.u}
                  data-testid="student-row"
                  className={cn(
                    'group flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors',
                    r.h ? 'bg-amber-500/12' : 'hover:bg-surface-2',
                    !r.on && 'opacity-55',
                  )}
                >
                  <Avatar name={r.n} online={r.on} speaking={p.speaking.has(r.u)} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold">
                      <span className="truncate">{r.n}</span>
                      {r.g && (
                        <span title="Joined with an invite link — not enrolled in your courses" className="font-ui shrink-0 rounded-md border border-amber-500/40 bg-amber-500/12 px-1.5 py-px text-[9.5px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                          Guest
                        </span>
                      )}
                      {r.h > 0 && (
                        <span role="img" aria-label="Hand raised" className="text-[15px] leading-none" data-testid="hand-emoji">
                          ✋
                        </span>
                      )}
                    </p>
                    <p className="font-ui text-muted truncate text-[10.5px]">
                      {!r.on ? 'Left the board' : p.speaking.has(r.u) ? 'Speaking…' : r.m ? 'Muted' : 'Can speak'}
                      {r.c ? ` · ${r.c}` : ''}
                    </p>
                  </div>
                  {r.h > 0 && (
                    <button
                      type="button"
                      aria-label={`Lower ${r.n}'s hand`}
                      title="Lower hand"
                      onClick={() => p.onLower(r.u)}
                      className="hover:bg-surface-2 flex h-8 w-8 items-center justify-center rounded-lg text-amber-600 dark:text-amber-400"
                    >
                      <Hand size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={r.m ? `Unmute ${r.n}` : `Mute ${r.n}`}
                    aria-pressed={!r.m}
                    title={r.m ? 'Unmute (let them speak and use their camera)' : 'Mute microphone and camera'}
                    onClick={() => p.onMute(r.u, !r.m)}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-lg transition-colors',
                      r.m
                        ? 'border-border text-muted hover:text-text border hover:bg-surface-2'
                        : 'bg-emerald-600 text-white hover:bg-emerald-500',
                    )}
                  >
                    {r.m ? <MicOff size={15} /> : <Mic size={15} />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${r.n}`}
                    title="Remove from board"
                    onClick={() => setConfirmRemove(r)}
                    className="text-muted hover:text-danger flex h-8 w-7 items-center justify-center rounded-lg opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                  >
                    <UserX size={15} />
                  </button>
                </div>
              ))
            )}
          </section>
        </div>

        {confirmRemove && (
          <div className="border-border bg-surface-2/60 border-t px-3 py-2.5">
            <p className="font-ui text-[12.5px]">
              Remove <b>{confirmRemove.n}</b>? They'll have to ask to join again.
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemove(null)}
                className="font-ui hover:bg-surface-2 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  p.onRemove(confirmRemove.u)
                  setConfirmRemove(null)
                }}
                className="font-ui bg-danger rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white"
              >
                Remove
              </button>
            </div>
          </div>
        )}

        <div className="border-border flex shrink-0 flex-col gap-1.5 border-t p-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={!admitted.some((r) => !r.m)}
              onClick={() => p.onMute(null, true)}
              title="Mute every microphone and camera"
              className="font-ui border-border hover:bg-surface-2 flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-semibold disabled:opacity-40"
            >
              <MicOff size={14} /> Mute all
            </button>
            <button
              type="button"
              disabled={!hands}
              onClick={() => p.onLower(null)}
              className="font-ui border-border hover:bg-surface-2 flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-semibold disabled:opacity-40"
            >
              <Hand size={14} /> Lower all hands
            </button>
          </div>
          {p.onResetInvite && (
            <button
              type="button"
              onClick={p.onResetInvite}
              title="Every invite link you shared stops working"
              className="font-ui text-muted hover:text-text w-full rounded-lg py-1.5 text-[11.5px] font-semibold"
            >
              Reset invite link
            </button>
          )}
          {!p.voice && (
            <p className="font-ui text-muted px-1 text-[10.5px]">
              Voice isn't available on this server, so mute only changes the student's status.
            </p>
          )}
        </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden">{p.chat}</div>
        )}
      </aside>

      {/* Snapping handle */}
      <button
        type="button"
        aria-label={
          p.mode === 'student'
            ? p.open
              ? 'Close chat'
              : 'Open chat'
            : p.open
              ? 'Close student list'
              : 'Open student list'
        }
        aria-expanded={p.open}
        data-testid="students-handle"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        className={cn(
          'bg-surface border-border text-text pointer-events-auto absolute top-1/2 flex w-[38px] -translate-y-1/2 touch-none flex-col items-center gap-1.5 rounded-r-2xl border border-l-0 py-3 shadow-lg',
          drag === null && 'transition-[left] duration-200 ease-out',
          p.mode === 'teacher' && (hands > 0 || waiting.length > 0) && !p.open && 'ring-2 ring-amber-400/70',
          p.mode === 'student' && p.unread > 0 && !p.open && 'ring-2 ring-red-400/70',
        )}
        style={{ left: offset }}
      >
        {p.mode === 'student' ? (
          <>
            <MessageCircle size={17} />
            {p.unread > 0 && (
              <span
                className="font-ui min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10.5px] font-bold text-white tabular-nums"
                title={`${p.unread} unread chat messages`}
                data-testid="chat-unread"
              >
                {unreadLabel}
              </span>
            )}
          </>
        ) : (
          <>
            <Users size={17} />
            <span className="font-ui text-[11px] font-bold tabular-nums">{online}</span>
            {hands > 0 && (
              <span className="font-ui flex items-center gap-0.5 rounded-full bg-amber-500 px-1.5 text-[10.5px] font-bold text-white">
                ✋{hands}
              </span>
            )}
            {waiting.length > 0 && (
              <span
                className="font-ui min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10.5px] font-bold text-white"
                title={`${waiting.length} waiting to join`}
              >
                {waiting.length}
              </span>
            )}
            {p.unread > 0 && (
              <span
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-500"
                title={`${p.unread} unread chat messages`}
                data-testid="chat-unread-dot"
              />
            )}
          </>
        )}
      </button>
    </div>
  )
}

function Avatar({ name, online, speaking }: { name: string; online: boolean; speaking?: boolean }) {
  return (
    <span
      className={cn(
        'bg-accent/15 text-accent relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-bold',
        speaking && 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-transparent',
      )}
    >
      {initials(name)}
      <span
        className={cn(
          'ring-surface absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2',
          online ? 'bg-emerald-500' : 'bg-muted',
        )}
      />
    </span>
  )
}
