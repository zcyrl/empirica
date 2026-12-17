/**
 * Shared in-session chat panel (board sessions now; live classes later).
 *
 * Privacy-shaped messages arrive ready to render: no filtering happens here.
 * Every message body is drawn as a plain text node — never HTML, never linked.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Send, UserCheck, UserRound, UserX } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useToastStore } from '../../store/toastStore'
import { CHAT_MAX_CHARS, type ChatMessage } from './types'

interface Props {
  messages: ChatMessage[]
  /** Returns false when the message could not be sent (for example offline). */
  onSend(text: string): boolean
  avatarFor(m: ChatMessage): string | null
  canBlock?: boolean
  blocked?: Set<string>
  onBlock?(uid: string, on: boolean): void
  disabledReason?: string | null
  cooldownUntil?: number
  error?: string | null
}

const fmtTime = (at: number) => {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

type MenuState = { x: number; y: number; msg: ChatMessage }

export default function ChatPanel(p: Props) {
  const push = useToastStore((s) => s.push)
  const [text, setText] = useState('')
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const listRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  /* ── list scrolling: follow new messages unless the user scrolled up ── */
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el || !stick.current) return
    el.scrollTop = el.scrollHeight
  }, [p.messages])

  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  /* ── composer auto-grow up to 4 lines ── */
  const resize = () => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`
  }
  useEffect(resize, [text])

  /* ── cooldown countdown ── */
  useEffect(() => {
    if (!p.cooldownUntil || p.cooldownUntil <= Date.now()) return
    setNow(Date.now())
    const id = window.setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= p.cooldownUntil!) window.clearInterval(id)
    }, 250)
    return () => window.clearInterval(id)
  }, [p.cooldownUntil])
  const cooldownLeft = p.cooldownUntil ? Math.max(0, Math.ceil((p.cooldownUntil - now) / 1000)) : 0

  /* ── floating message menu ── */
  useEffect(() => {
    if (!menu) return
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    const onScroll = () => setMenu(null)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [menu])

  const openMenu = (x: number, y: number, msg: ChatMessage) => {
    const w = 172
    const h = 116
    const left = Math.max(8, Math.min(x, window.innerWidth - w - 8))
    const top = Math.max(8, Math.min(y, window.innerHeight - h - 8))
    setMenu({ x: left, y: top, msg })
  }

  /* ── long-press (500 ms, cancels on move > 8 px or pointerup) ── */
  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null)
  const cancelPress = () => {
    if (!pressRef.current) return
    window.clearTimeout(pressRef.current.timer)
    pressRef.current = null
  }
  useEffect(() => cancelPress, [])
  const startPress = (e: React.PointerEvent, msg: ChatMessage) => {
    if (e.button !== 0) return
    cancelPress()
    const x = e.clientX
    const y = e.clientY
    const timer = window.setTimeout(() => {
      pressRef.current = null
      openMenu(x, y, msg)
    }, 500)
    pressRef.current = { timer, x, y }
  }
  const movePress = (e: React.PointerEvent) => {
    const pr = pressRef.current
    if (!pr) return
    if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 8) cancelPress()
  }

  const copyText = async (value: string) => {
    setMenu(null)
    try {
      await navigator.clipboard.writeText(value)
      push('Copied')
    } catch {
      push('Could not copy.', 'err')
    }
  }

  /* ── sending ── */
  const trimmed = text.trim()
  const blockedComposer = !!p.disabledReason
  const sendDisabled = !trimmed || blockedComposer || cooldownLeft > 0
  const doSend = () => {
    if (sendDisabled) return
    if (p.onSend(text)) {
      setText('')
      stick.current = true
      requestAnimationFrame(() => {
        const el = listRef.current
        if (el) el.scrollTop = el.scrollHeight
      })
    }
  }

  const menuUid = menu?.msg.from.uid
  const menuBlocked = !!menuUid && !!p.blocked?.has(menuUid)

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="chat-panel">
      <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        {p.messages.length === 0 ? (
          <p className="font-ui text-muted px-2 py-8 text-center text-[12.5px]">No messages yet.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {p.messages.map((m) => {
              const own = m.mine
              const isTeacher = m.from.role === 'teacher'
              return (
                <div
                  key={m.id}
                  data-testid="chat-message"
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    openMenu(e.clientX, e.clientY, m)
                  }}
                  onPointerDown={(e) => startPress(e, m)}
                  onPointerMove={movePress}
                  onPointerUp={cancelPress}
                  onPointerCancel={cancelPress}
                  onPointerLeave={cancelPress}
                  className={cn('flex touch-pan-y gap-2 select-none', own && 'flex-row-reverse')}
                >
                  <ChatAvatar src={p.avatarFor(m)} name={m.from.name} />
                  <div className={cn('flex min-w-0 max-w-[calc(100%-36px)] flex-col', own && 'items-end')}>
                    <div className={cn('flex flex-wrap items-baseline gap-1.5', own && 'justify-end')}>
                      <span className="text-[12px] leading-tight font-bold">{m.from.name}</span>
                      {isTeacher && (
                        <span className="bg-accent/15 text-accent rounded-md px-1.5 py-px text-[9.5px] font-bold tracking-wide uppercase">
                          Teacher
                        </span>
                      )}
                      <span className="font-ui text-muted text-[10.5px] tabular-nums">{fmtTime(m.at)}</span>
                    </div>
                    <div
                      className={cn(
                        'mt-0.5 rounded-xl px-2.5 py-1.5 text-[12.5px] leading-snug break-words whitespace-pre-wrap',
                        own ? 'bg-accent/15' : 'bg-surface-2/70',
                      )}
                    >
                      {m.text}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="border-border shrink-0 border-t p-2.5">
        {p.disabledReason && (
          <p className="font-ui text-muted mb-2 px-1 text-[11.5px]" data-testid="chat-disabled">
            {p.disabledReason}
          </p>
        )}
        {p.error && (
          <p className="font-ui mb-2 px-1 text-[11.5px] text-red-600 dark:text-red-400" role="alert">
            {p.error}
          </p>
        )}
        {text.length > 400 && (
          <div className="font-ui text-muted flex justify-end px-1 pb-1 text-[10.5px] tabular-nums">
            {text.length} / {CHAT_MAX_CHARS}
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <textarea
            ref={taRef}
            rows={1}
            value={text}
            maxLength={CHAT_MAX_CHARS}
            disabled={blockedComposer}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                doSend()
              }
            }}
            placeholder={blockedComposer ? 'Chat unavailable' : 'Write a message…'}
            aria-label="Message"
            className="border-border bg-surface placeholder:text-muted focus:border-accent max-h-[96px] min-h-[38px] flex-1 resize-none overflow-y-auto rounded-lg border px-2.5 py-2 text-[13px] leading-5 outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={doSend}
            disabled={sendDisabled}
            aria-label="Send message"
            title={cooldownLeft > 0 ? `Wait ${cooldownLeft}s` : 'Send'}
            className="font-ui bg-accent hover:bg-accent-hover dark:text-bg flex h-[38px] min-w-[46px] shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-[12.5px] font-semibold text-white disabled:opacity-40"
          >
            {cooldownLeft > 0 ? (
              <span className="tabular-nums">{cooldownLeft}s</span>
            ) : (
              <Send size={15} />
            )}
          </button>
        </div>
      </div>

      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="animate-context-menu border-border bg-surface/95 font-ui fixed z-[100] min-w-[160px] rounded-xl border p-1 shadow-2xl backdrop-blur"
            style={{ left: menu.x, top: menu.y }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => void copyText(menu.msg.text)}
              className="hover:bg-surface-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold"
            >
              <Copy size={14} /> Copy
            </button>
            {p.canBlock && menu.msg.from.role === 'student' && menuUid && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  p.onBlock?.(menuUid, !menuBlocked)
                  setMenu(null)
                }}
                className="hover:bg-surface-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold"
              >
                {menuBlocked ? <UserCheck size={14} /> : <UserX size={14} />}
                {menuBlocked ? 'Unblock sender' : 'Block sender'}
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}

function ChatAvatar({ src, name }: { src: string | null; name: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const base =
    'bg-surface-2 text-muted flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10.5px] font-bold'
  if (src && !failed) {
    return (
      <span className={base}>
        <img src={src} alt="" className="h-full w-full object-cover" onError={() => setFailed(true)} draggable={false} />
      </span>
    )
  }
  if (src && failed) return <span className={cn(base, 'bg-accent/15 text-accent')}>{initials(name)}</span>
  return (
    <span className={base}>
      <UserRound size={15} />
    </span>
  )
}
