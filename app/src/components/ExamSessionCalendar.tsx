/**
 * Calendar-button exam session picker. Opens a floating window anchored to the
 * field, lists upcoming sessions per year and disables invalid combinations
 * (for example January for Cambridge / AQA / OCR).
 */
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ban, CalendarDays, Check, ChevronDown, Info, X } from 'lucide-react'
import {
  defaultExamSession,
  examSessionIssue,
  groupedExamSessions,
} from '../lib/examSessions'
import type { Board } from '../data/syllabusSeeds'
import { cn } from '../lib/cn'

interface PopoverPosition {
  top: number
  left: number
  width: number
  maxHeight: number
}

export default function ExamSessionCalendar({
  board,
  level,
  value,
  onChange,
  allowPastValue = false,
  now = new Date(),
}: {
  board: Board
  level: string
  value: string
  onChange: (session: string) => void
  /** Editing an older course: keep its saved past value as a non-blocking note. */
  allowPastValue?: boolean
  now?: Date
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<PopoverPosition | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const messageId = useId()

  const issue = examSessionIssue(board, value, now)
  const savedPast = issue?.code === 'past' && allowPastValue
  const groups = groupedExamSessions(board, now)
  const validOptions = groups.flatMap((g) => g.sessions.filter((s) => !s.issue).map((s) => s.session))
  const fallbackDefault = validOptions.includes(defaultExamSession(now))
    ? defaultExamSession(now)
    : (validOptions[0] ?? defaultExamSession(now))

  const openPopover = () => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(360, window.innerWidth - 24)
    const maxHeight = Math.min(430, window.innerHeight - 24)
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openAbove = spaceBelow < 300 && spaceAbove > spaceBelow
    const available = Math.max(120, Math.min(maxHeight, openAbove ? spaceAbove : spaceBelow))
    const top = openAbove
      ? Math.max(12, rect.top - available - 8)
      : Math.min(rect.bottom + 8, window.innerHeight - available - 12)
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12)
    setPos({ top, left, width, maxHeight: available })
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    const onResize = () => setOpen(false)
    const onScroll = (e: Event) => {
      if (popoverRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  const choose = (session: string) => {
    onChange(session)
    setOpen(false)
    buttonRef.current?.focus()
  }

  const message = issue
    ? savedPast
      ? `Saved session (${value}) has passed — choose an upcoming session to update it.`
      : issue.message
    : null

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPopover())}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={message ? messageId : undefined}
        className={cn(
          'font-ui group border-border bg-bg text-text hover:border-accent flex h-14 w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-[13px] transition-all duration-200 outline-none cursor-pointer',
          open && 'border-accent ring-accent/20 ring-2',
          issue && !savedPast && 'border-red-500/70 ring-red-500/15 ring-2',
          issue && savedPast && 'border-amber-500/60',
        )}
      >
        <span
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
            issue && !savedPast
              ? 'bg-red-500/10 text-red-600 dark:text-red-400'
              : savedPast
                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'bg-accent/10 text-accent group-hover:bg-accent group-hover:text-white dark:group-hover:text-bg',
          )}
        >
          <CalendarDays size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{value || 'Choose exam session'}</span>
          <span className="font-ui text-muted block truncate text-[10.5px] font-normal">
            {issue
              ? savedPast
                ? 'Saved session (past)'
                : 'Not available for this choice'
              : value.startsWith('Jan ')
                ? 'January series'
                : value.startsWith('May/Jun ')
                  ? 'May–June series'
                  : value.startsWith('Oct/Nov ')
                    ? 'October–November series'
                    : 'Exam series'}
          </span>
        </span>
        <ChevronDown
          size={14}
          className={cn('text-muted shrink-0 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {message && (
        <p
          id={messageId}
          className={cn(
            'font-ui mt-1 text-[10.5px] leading-snug font-medium',
            savedPast ? 'text-amber-700 dark:text-amber-300' : 'text-red-600 dark:text-red-400',
          )}
        >
          {message}
        </p>
      )}

      {open &&
        pos &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Choose exam session"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="animate-popover-in border-border bg-surface z-[130] flex flex-col overflow-hidden rounded-2xl border shadow-2xl"
          >
            <div className="border-border/70 border-b p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-ui text-muted text-[10.5px] font-bold tracking-[0.12em] uppercase">
                    Exam session
                  </p>
                  <p className="mt-0.5 text-[14px] font-semibold">
                    {board} <span className="text-muted font-normal">·</span> {level}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close exam session picker"
                  className="text-muted hover:text-text hover:bg-bg -mt-0.5 rounded-lg p-1.5 transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
              <p className="font-ui bg-bg/70 text-muted mt-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[11px] leading-snug">
                <Info size={12} className="text-accent mt-0.5 shrink-0" />
                <span>
                  {board === 'Edexcel'
                    ? 'January, May/Jun and Oct/Nov series are offered for Edexcel qualifications.'
                    : `${board} qualifications do not offer a January series — choose May/Jun or Oct/Nov.`}
                </span>
              </p>
              {issue?.code === 'past' && value && (
                <p className="font-ui mt-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                  Current saved value: {value} (already passed)
                </p>
              )}
            </div>

            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5">
              {groups.map((group) => (
                <section key={group.year}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="font-serif text-[15px] font-semibold">{group.year}</span>
                    <span className="bg-border h-px flex-1" />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {group.sessions.map(({ session, label, name, issue: sessionIssue }) => {
                      const selected = session === value
                      const allowed = !sessionIssue
                      return (
                        <button
                          key={session}
                          type="button"
                          disabled={!allowed}
                          title={sessionIssue?.message}
                          onClick={() => choose(session)}
                          aria-pressed={selected}
                          className={cn(
                            'group relative flex flex-col items-start gap-0.5 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
                            selected
                              ? 'border-accent bg-accent-soft/50 ring-accent/20 ring-2 cursor-pointer'
                              : allowed
                                ? 'border-border bg-bg hover:border-accent hover:-translate-y-0.5 hover:shadow-sm cursor-pointer'
                                : 'border-border/60 bg-bg/40 cursor-not-allowed opacity-45',
                          )}
                        >
                          <span className="flex w-full items-center justify-between gap-1">
                            <span className="font-ui text-[11.5px] font-bold">{label}</span>
                            {selected ? (
                              <Check size={11} className="text-accent shrink-0" />
                            ) : !allowed ? (
                              <Ban size={10} className="text-muted shrink-0" />
                            ) : null}
                          </span>
                          <span className="font-ui text-muted block text-[10px] leading-tight">{name}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}
              {validOptions.length === 0 && (
                <button
                  type="button"
                  onClick={() => choose(fallbackDefault)}
                  className="font-ui border-border bg-bg hover:border-accent w-full rounded-xl border px-3 py-2 text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  Pick {fallbackDefault}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
