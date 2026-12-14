/**
 * Appearance picker: one component for the sidebar, its right-click menu and
 * the mobile bar. Each option is a small preview drawn in the theme's real
 * colours, plus "Auto", which follows the device's light/dark setting.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { Check, Moon, Sun, SunMoon } from 'lucide-react'
import { cn } from '../lib/cn'
import {
  AUTO_DARK,
  AUTO_LIGHT,
  THEME_OPTIONS,
  themeOption,
  useThemeStore,
  type ThemeOption,
  type ThemePref,
} from '../store/themeStore'

type Palette = ThemeOption['palette']

/** A tiny window in the theme's colours: sidebar, heading, text lines, accent button. */
function Preview({ p, className }: { p: Palette; className?: string }) {
  return (
    <div className={cn('flex h-full w-full', className)} style={{ background: p.bg }} aria-hidden="true">
      <div className="flex w-[30%] flex-col gap-[3px] p-[5px]" style={{ background: p.surface, borderRight: `1px solid ${p.border}` }}>
        <div className="mb-[2px] h-[5px] w-[5px] rounded-full" style={{ background: p.accent }} />
        <div className="h-[3px] w-[80%] rounded-full" style={{ background: p.accent, opacity: 0.85 }} />
        <div className="h-[3px] w-[65%] rounded-full" style={{ background: p.muted, opacity: 0.55 }} />
        <div className="h-[3px] w-[72%] rounded-full" style={{ background: p.muted, opacity: 0.55 }} />
      </div>
      <div className="flex flex-1 flex-col p-[6px]">
        <div className="h-[4px] w-[55%] rounded-full" style={{ background: p.text }} />
        <div className="mt-[5px] flex-1 rounded-[4px] p-[4px]" style={{ background: p.surface2, border: `1px solid ${p.border}` }}>
          <div className="h-[3px] w-[85%] rounded-full" style={{ background: p.muted, opacity: 0.7 }} />
          <div className="mt-[3px] h-[3px] w-[60%] rounded-full" style={{ background: p.muted, opacity: 0.5 }} />
          <div className="mt-[5px] h-[6px] w-[38%] rounded-full" style={{ background: p.accent }} />
        </div>
      </div>
    </div>
  )
}

interface Choice {
  pref: ThemePref
  name: string
  caption: string
}

const CHOICES: Choice[] = [
  { pref: 'auto', name: 'Auto', caption: 'Matches device' },
  ...THEME_OPTIONS.map((t) => ({ pref: t.id, name: t.name, caption: t.mode === 'dark' ? 'Dark' : 'Light' })),
]

/** The grid of preview cards (a radio group with arrow-key navigation). */
export function ThemeCards({ onPicked, compact = false }: { onPicked?: () => void; compact?: boolean }) {
  const pref = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const activeIndex = Math.max(0, CHOICES.findIndex((c) => c.pref === pref))

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const cols = 3
    const i = refs.current.findIndex((el) => el === document.activeElement)
    if (i < 0) return
    const next =
      e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' ? i + cols : e.key === 'ArrowUp' ? i - cols : e.key === 'Home' ? 0 : e.key === 'End' ? CHOICES.length - 1 : null
    if (next === null) return
    e.preventDefault()
    refs.current[Math.min(CHOICES.length - 1, Math.max(0, next))]?.focus()
  }

  return (
    <div role="radiogroup" aria-label="Theme" className={cn('grid grid-cols-3', compact ? 'gap-1.5' : 'gap-2.5')} onKeyDown={onKeyDown}>
      {CHOICES.map((c, i) => {
        const active = c.pref === pref
        return (
          <button
            key={c.pref}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={i === activeIndex ? 0 : -1}
            data-theme-choice={c.pref}
            onClick={() => {
              setTheme(c.pref)
              onPicked?.()
            }}
            className={cn(
              'group flex flex-col rounded-xl text-left outline-none transition-colors cursor-pointer',
              compact ? 'gap-1 p-1' : 'gap-1.5 p-1.5',
              active ? 'bg-accent-soft' : 'hover:bg-surface-2 focus-visible:bg-surface-2',
              'focus-visible:ring-2 focus-visible:ring-accent/60',
            )}
          >
            <span
              className={cn(
                'relative block w-full overflow-hidden rounded-lg border transition-shadow',
                compact ? 'aspect-[16/11]' : 'aspect-[16/10]',
                active ? 'border-accent ring-2 ring-accent/40' : 'border-border group-hover:border-muted/50',
              )}
            >
              {c.pref === 'auto' ? (
                <>
                  <Preview p={themeOption(AUTO_LIGHT).palette} className="absolute inset-0" />
                  <Preview p={themeOption(AUTO_DARK).palette} className="absolute inset-0 [clip-path:polygon(62%_0,100%_0,100%_100%,38%_100%)]" />
                </>
              ) : (
                <Preview p={themeOption(c.pref).palette} />
              )}
              {active && (
                <span className="bg-accent absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full text-white shadow">
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </span>
            <span className="font-ui min-w-0 px-0.5 leading-tight">
              <span className={cn('block truncate font-semibold', compact ? 'text-[10.5px]' : 'text-[11.5px]', active ? 'text-accent' : 'text-text')}>
                {c.name}
              </span>
              {!compact && <span className="text-muted block truncate text-[10px]">{c.caption}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Icon for the current choice: half sun/moon for Auto, else the painted mode. */
export function ThemeIcon({ size = 17 }: { size?: number }) {
  const pref = useThemeStore((s) => s.theme)
  const resolved = useThemeStore((s) => s.resolvedTheme)
  if (pref === 'auto') return <SunMoon size={size} />
  return themeOption(resolved).mode === 'dark' ? <Moon size={size} /> : <Sun size={size} />
}

const PANEL_W = 340

/**
 * Trigger + panel. `side`: a panel beside the trigger (desktop sidebar), so it
 * never covers the navigation. `sheet`: a bottom sheet with a backdrop (mobile).
 */
export function AppearanceMenu({
  placement,
  className,
  activeClassName,
  iconSize = 17,
  open: controlledOpen,
  onOpenChange,
}: {
  placement: 'side' | 'sheet'
  className?: string
  activeClassName?: string
  iconSize?: number
  /** Optional controlled state (the sidebar uses it to stay open while the panel is). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [innerOpen, setInnerOpen] = useState(false)
  const open = controlledOpen ?? innerOpen
  const setOpen = useCallback(
    (next: boolean | ((o: boolean) => boolean)) => {
      const value = typeof next === 'function' ? next(controlledOpen ?? innerOpen) : next
      if (controlledOpen === undefined) setInnerOpen(value)
      onOpenChange?.(value)
    },
    [controlledOpen, innerOpen, onOpenChange],
  )
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const resolved = useThemeStore((s) => s.resolvedTheme)
  const pref = useThemeStore((s) => s.theme)

  const close = useCallback(
    (refocus = false) => {
      setOpen(false)
      if (refocus) triggerRef.current?.focus()
    },
    [setOpen],
  )

  // Close on navigation.
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    closeRef.current()
  }, [location.pathname])

  // Position the side panel next to the trigger, kept inside the viewport.
  useLayoutEffect(() => {
    if (!open || placement !== 'side') return
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect()
      const h = panelRef.current?.offsetHeight ?? 300
      if (!r) return
      let left = r.right + 14
      if (left + PANEL_W > window.innerWidth - 8) left = Math.max(8, r.right - PANEL_W)
      const top = Math.min(Math.max(8, r.top - 10), Math.max(8, window.innerHeight - h - 8))
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, placement])

  // Outside click and Escape; focus the selected card on open.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close(true)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    const raf = requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])

  const current = pref === 'auto' ? `Auto · ${themeOption(resolved).name}` : themeOption(resolved).name

  const header = (
    <div className="mb-3 flex items-baseline justify-between gap-3 px-0.5">
      <h2 className="font-ui text-text text-[13px] font-semibold">Appearance</h2>
      <span className="font-ui text-muted truncate text-[11px]">{current}</span>
    </div>
  )

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(className, open && activeClassName)}
        title="Appearance"
        aria-label="Appearance"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <ThemeIcon size={iconSize} />
      </button>
      {open &&
        createPortal(
          placement === 'side' ? (
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Appearance"
              data-appearance-panel=""
              className="animate-context-menu border-border bg-surface fixed z-[80] rounded-2xl border p-3.5 shadow-2xl"
              style={{ width: PANEL_W, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
            >
              {header}
              <ThemeCards onPicked={() => close(true)} />
            </div>
          ) : (
            <div className="fixed inset-0 z-[80] md:hidden">
              <div className="animate-fade-in absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={() => close(true)} />
              <div
                ref={panelRef}
                role="dialog"
                aria-label="Appearance"
                data-appearance-panel=""
                className="animate-fade-up border-border bg-surface absolute inset-x-0 bottom-0 rounded-t-3xl border-t px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
              >
                <div className="bg-border mx-auto mb-3 h-1 w-10 rounded-full" />
                {header}
                <ThemeCards onPicked={() => close()} />
              </div>
            </div>
          ),
          document.body,
        )}
    </>
  )
}
