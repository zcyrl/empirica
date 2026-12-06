import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useNavigate, useLocation, Link } from 'react-router-dom'
import {
  Landmark,
  LayoutDashboard,
  Compass,
  BookMarked,
  ClipboardList,
  History,
  UserCircle,
  Users,
  LogOut,
  GraduationCap,
  ArrowLeft,
  Upload,
  UsersRound,
  ClipboardPlus,
  HeartHandshake,
  Video,
  Sun,
  MessageSquareHeart,
  Crown,
  Inbox,
  Wallet,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Check,
} from 'lucide-react'
import Logo from './Logo'
import PlanIcon from './PlanIcon'
import TherapyLogo from './TherapyLogo'
import NotificationBell from './NotificationBell'
import { cn } from '../lib/cn'
import { maskEmail } from '../lib/maskEmail'
import { useAuthStore, isTeacher, isTherapist } from '../store/authStore'
import { useHideEmail } from '../store/emailPrivacyStore'
import { useThemeStore, THEME_OPTIONS } from '../store/themeStore'
import { useSidebarStore } from '../store/sidebarStore'

const studentItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/courses', icon: Compass, label: 'Courses' },
  { to: '/manage-courses', icon: BookMarked, label: 'Manage Courses' },
  { to: '/live-sessions', icon: Video, label: 'Live Sessions' },
  { to: '/homework', icon: ClipboardList, label: 'Homework' },
  { to: '/history', icon: History, label: 'History' },
  { to: '/therapy', icon: HeartHandshake, label: 'Psychotherapy' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const teacherItems = [
  { to: '/teacher', icon: LayoutDashboard, label: 'Overview' },
  { to: '/teacher/room', icon: Crown, label: 'Room & Plan' },
  { to: '/teacher/lessons', icon: Upload, label: 'Upload Lessons' },
  { to: '/teacher/live', icon: Video, label: 'Live Sessions' },
  { to: '/teacher/homework', icon: ClipboardPlus, label: 'Assign Homework' },
  { to: '/teacher/students', icon: UsersRound, label: 'My Students' },
  { to: '/teacher/payments', icon: Wallet, label: 'Payments' },
  { to: '/teacher/history', icon: History, label: 'History' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const therapistItems = [
  { to: '/therapy-portal', icon: LayoutDashboard, label: 'My Profile' },
  { to: '/therapy-portal/requests', icon: Inbox, label: 'Requests' },
  { to: '/therapy-portal/sessions', icon: Video, label: 'Upcoming Sessions' },
  { to: '/therapy-portal/history', icon: History, label: 'History' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

interface ContextMenuPos {
  x: number
  y: number
}

const CONTEXT_MENU_WIDTH = 248
const CONTEXT_MENU_HEIGHT = 176
const PEEK_CLOSE_DELAY_MS = 190

export default function Sidebar() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const { hideEmail } = useHideEmail()
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const compact = useSidebarStore((s) => s.compact)
  const setCompact = useSidebarStore((s) => s.setCompact)

  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [peekOpen, setPeekOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<ContextMenuPos | null>(null)

  const themeMenuRef = useRef<HTMLDivElement>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const closeTimerRef = useRef<number | null>(null)

  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const therapist = isTherapist(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const inTherapyArea = location.pathname.startsWith('/therapy-portal')

  const items = inTeacherArea ? teacherItems : inTherapyArea ? therapistItems : studentItems

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const openPeek = useCallback(() => {
    clearCloseTimer()
    setPeekOpen(true)
  }, [clearCloseTimer])

  const scheduleClosePeek = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      setPeekOpen(false)
      closeTimerRef.current = null
    }, PEEK_CLOSE_DELAY_MS)
  }, [clearCloseTimer])

  const handleToggleCompact = useCallback(() => {
    clearCloseTimer()
    setContextMenu(null)
    setThemeMenuOpen(false)
    if (compact) {
      setCompact(false)
      setPeekOpen(false)
    } else {
      setPeekOpen(false)
      setCompact(true)
    }
  }, [clearCloseTimer, compact, setCompact])

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      clearCloseTimer()
      const maxX = window.innerWidth - CONTEXT_MENU_WIDTH - 12
      const maxY = window.innerHeight - CONTEXT_MENU_HEIGHT - 12
      setContextMenu({
        x: Math.max(12, Math.min(e.clientX, maxX)),
        y: Math.max(12, Math.min(e.clientY, maxY)),
      })
    },
    [clearCloseTimer],
  )

  // Clean up any pending hover close timer on unmount
  useEffect(() => clearCloseTimer, [clearCloseTimer])

  // Close theme menu / context menu on outside click or Escape
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node
      const insideTheme = themeMenuRef.current?.contains(target) ?? false
      const insideContext = contextMenuRef.current?.contains(target) ?? false
      const insideAside = asideRef.current?.contains(target) ?? false

      if (!insideTheme) {
        setThemeMenuOpen(false)
      }
      if (!insideContext) {
        setContextMenu(null)
      }
      if (compact && !insideAside && !insideContext && !insideTheme) {
        clearCloseTimer()
        setPeekOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setThemeMenuOpen(false)
        setContextMenu(null)
        if (compact) {
          clearCloseTimer()
          setPeekOpen(false)
        }
        return
      }
      // Alt+S toggles Zen-style compact mode when not typing in a form field
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
        const el = document.activeElement as HTMLElement | null
        const tag = el?.tagName?.toLowerCase()
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) {
          return
        }
        e.preventDefault()
        handleToggleCompact()
      }
    }
    const handleWindowBlur = () => {
      setContextMenu(null)
      setThemeMenuOpen(false)
      if (compact) {
        clearCloseTimer()
        setPeekOpen(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('blur', handleWindowBlur)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('blur', handleWindowBlur)
    }
  }, [clearCloseTimer, compact, handleToggleCompact])

  const signOut = async () => {
    await logout()
    navigate('/login')
  }

  const name =
    user?.displayName ||
    [user?.firstName, user?.middleName, user?.lastName].filter(Boolean).join(' ') ||
    user?.email.split('@')[0] ||
    'Student'
  const initials = (name.slice(0, 1) || 'E').toUpperCase()

  const isVisible = !compact || peekOpen || Boolean(contextMenu)

  return (
    <>
      {/* Animated layout spacer so main content smoothly shifts when toggling Compact Mode */}
      <div
        aria-hidden="true"
        className={cn(
          'zen-sidebar-ease hidden shrink-0 transition-[width] duration-350 md:block',
          compact ? 'w-0' : 'w-[268px]',
        )}
      />

      {/* Left-edge hover trigger & subtle Zen pill indicator when Compact Mode is active */}
      {compact && !isVisible && (
        <div
          onMouseEnter={openPeek}
          onClick={openPeek}
          onContextMenu={handleContextMenu}
          aria-label="Reveal sidebar"
          title="Hover to reveal sidebar · Right-click for options"
          className="group fixed inset-y-0 left-0 z-40 hidden w-4 cursor-pointer md:flex md:items-center"
        >
          <div className="zen-sidebar-ease ml-1 h-16 w-[3px] rounded-full bg-border/80 transition-all duration-200 group-hover:h-24 group-hover:w-1 group-hover:bg-accent/85 group-hover:shadow-[0_0_12px_var(--color-accent)]" />
        </div>
      )}

      {/* Floating Sidebar Panel */}
      <aside
        ref={asideRef}
        onContextMenu={handleContextMenu}
        onMouseEnter={() => {
          if (compact) clearCloseTimer()
        }}
        onMouseLeave={() => {
          if (compact && !contextMenu && !themeMenuOpen) {
            scheduleClosePeek()
          }
        }}
        aria-hidden={compact && !isVisible}
        className={cn(
          'zen-sidebar-ease fixed top-3 bottom-3 left-3 z-50 hidden w-[252px] flex-col rounded-2xl border backdrop-blur-xl transition-[transform,opacity,box-shadow,background-color,border-color] duration-350 will-change-transform md:flex',
          !compact &&
            'translate-x-0 scale-100 opacity-100 pointer-events-auto border-border/80 bg-surface/95 shadow-[0_12px_36px_-14px_rgba(0,0,0,0.42),0_0_0_1px_rgba(255,255,255,0.03)_inset]',
          compact &&
            isVisible &&
            'translate-x-0 scale-100 opacity-100 pointer-events-auto border-border bg-surface/92 backdrop-blur-2xl shadow-[0_24px_60px_-14px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.05)_inset]',
          compact &&
            !isVisible &&
            '-translate-x-[calc(100%+24px)] scale-[0.975] opacity-0 pointer-events-none border-border/70 bg-surface/92 shadow-none',
        )}
      >
        {/* Top Header Row with Logo, Notifications, Theme Switcher & Pin (when peeking) */}
        <div className="flex items-center justify-between border-b border-border/50 px-4 pt-4 pb-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="shrink-0 transition-transform duration-200 hover:scale-105">
              {inTherapyArea ? (
                <TherapyLogo size={38} />
              ) : user?.teacherPlan && (user.role === 'teacher' || (inTeacherArea && teacher)) ? (
                <PlanIcon tier={user.teacherPlan} size={38} />
              ) : (
                <Logo size={38} />
              )}
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] leading-tight font-semibold">Empirica</h1>
              <p className="font-ui truncate text-[10.5px] font-medium text-muted">
                {inTeacherArea
                  ? 'Teacher Portal'
                  : inTherapyArea
                    ? 'Therapy Portal'
                    : 'Your partner in IGCSE success'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {compact && (
              <button
                type="button"
                onClick={handleToggleCompact}
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-accent-soft hover:text-accent cursor-pointer"
                title="Pin sidebar (Exit Compact Mode)"
                aria-label="Pin sidebar"
              >
                <Pin size={15} />
              </button>
            )}
            <NotificationBell />
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setThemeMenuOpen(!themeMenuOpen)}
                className={cn(
                  'rounded-lg p-1.5 text-muted transition-colors hover:bg-accent-soft hover:text-accent cursor-pointer',
                  themeMenuOpen && 'bg-accent-soft text-accent',
                )}
                title="Switch theme"
                aria-label="Switch theme"
                aria-expanded={themeMenuOpen}
              >
                <Sun size={17} />
              </button>

              {themeMenuOpen && (
                <div
                  className="animate-context-menu absolute right-0 top-full z-[60] mt-2 w-48 rounded-2xl border border-border p-2 shadow-2xl backdrop-blur-xl"
                  style={{ backgroundColor: 'var(--color-surface-2)' }}
                >
                  {THEME_OPTIONS.map((t) => {
                    const isActive = resolvedTheme === t.id
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setTheme(t.id)
                          setThemeMenuOpen(false)
                        }}
                        className={cn(
                          'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors text-left cursor-pointer',
                          isActive
                            ? 'bg-accent/15 text-accent font-semibold'
                            : 'text-text hover:bg-accent/10',
                        )}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-border/80 shadow-xs"
                          style={{ background: t.swatch }}
                        />
                        <span className="flex-1">{t.name}</span>
                        {isActive && <Check size={14} className="shrink-0 text-accent" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Area */}
        <nav className="no-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
          {/* Portal entry tabs */}
          {teacher && !inTeacherArea && (
            <NavLink
              to="/teacher"
              className="font-ui group mb-1.5 flex items-center gap-2.5 rounded-xl border border-accent/35 bg-gradient-to-r from-accent/14 via-accent/8 to-transparent px-3 py-2.5 text-[13.5px] font-semibold text-accent transition-all duration-200 hover:border-accent/60 hover:from-accent/22 hover:shadow-xs"
            >
              <GraduationCap
                size={17}
                strokeWidth={2}
                className="shrink-0 transition-transform duration-200 group-hover:scale-110"
              />
              <span className="flex-1 leading-snug">Teacher Portal</span>
              <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-bold">
                Teacher
              </span>
            </NavLink>
          )}
          {therapist && !inTherapyArea && (
            <NavLink
              to="/therapy-portal"
              className="font-ui group mb-2 flex items-center gap-2.5 rounded-xl border border-teal-500/35 bg-gradient-to-r from-teal-500/14 via-teal-500/8 to-transparent px-3 py-2.5 text-[13.5px] font-semibold text-teal-400 transition-all duration-200 hover:border-teal-500/60 hover:from-teal-500/22 hover:shadow-xs"
            >
              <HeartHandshake
                size={17}
                strokeWidth={2}
                className="shrink-0 transition-transform duration-200 group-hover:scale-110"
              />
              <span className="flex-1 leading-snug">Therapist Portal</span>
              <span className="rounded-full border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 text-[10px] font-bold">
                Therapist
              </span>
            </NavLink>
          )}
          {(inTeacherArea || inTherapyArea) && (
            <NavLink
              to="/dashboard"
              className="font-ui group mb-2 flex items-center gap-2.5 rounded-xl border border-border/80 bg-surface-2/40 px-3 py-2.5 text-[13.5px] font-semibold text-muted transition-all duration-200 hover:border-accent/40 hover:bg-accent-soft/40 hover:text-text"
            >
              <ArrowLeft
                size={16}
                strokeWidth={2}
                className="shrink-0 transition-transform duration-200 group-hover:-translate-x-0.5"
              />
              <span className="flex-1">Student view</span>
            </NavLink>
          )}

          <div
            data-tour={
              inTeacherArea
                ? 'nav-teacher-menu'
                : inTherapyArea
                  ? 'nav-therapy-menu'
                  : 'nav-student-menu'
            }
            className="space-y-0.5"
          >
            {items.map(({ to, icon: Icon, label }) => {
              const end = to === '/teacher' || to === '/dashboard' || to === '/therapy-portal'
              const tourId = `nav-${to.replace(/^\//, '').replace(/\//g, '-')}`
              return (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  data-tour={tourId}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-all duration-150',
                      isActive
                        ? 'bg-accent-soft/90 text-accent font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                        : 'text-text/80 hover:bg-accent-soft/55 hover:text-text',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-accent transition-all duration-200',
                          isActive ? 'h-4 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0',
                        )}
                      />
                      <Icon
                        size={17}
                        strokeWidth={isActive ? 2.2 : 1.9}
                        className="shrink-0 transition-transform duration-150 group-hover:scale-105"
                      />
                      <span className="flex-1 truncate">{label}</span>
                    </>
                  )}
                </NavLink>
              )
            })}
          </div>

          {isAdmin && !inTeacherArea && !inTherapyArea && (
            <div className="mt-2.5 space-y-0.5 border-t border-border/50 pt-2.5 pb-1">
              <p className="font-ui px-3 pb-1 text-[10px] font-semibold tracking-[0.12em] text-muted/70 uppercase">
                Admin
              </p>
              <NavLink
                to="/requests"
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-all duration-150',
                    isActive
                      ? 'bg-accent-soft/90 text-accent font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-text/80 hover:bg-accent-soft/55 hover:text-text',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-accent transition-all duration-200',
                        isActive ? 'h-4 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0',
                      )}
                    />
                    <Inbox
                      size={17}
                      strokeWidth={isActive ? 2.2 : 1.9}
                      className="shrink-0 transition-transform duration-150 group-hover:scale-105"
                    />
                    <span className="flex-1 truncate">Requests</span>
                    <span className="font-ui rounded-full border border-accent/35 bg-accent/8 px-2 py-0.5 text-[10px] font-bold text-accent">
                      Admin
                    </span>
                  </>
                )}
              </NavLink>

              <NavLink
                to="/users"
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-all duration-150',
                    isActive
                      ? 'bg-accent-soft/90 text-accent font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-text/80 hover:bg-accent-soft/55 hover:text-text',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-accent transition-all duration-200',
                        isActive ? 'h-4 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0',
                      )}
                    />
                    <Users
                      size={17}
                      strokeWidth={isActive ? 2.2 : 1.9}
                      className="shrink-0 transition-transform duration-150 group-hover:scale-105"
                    />
                    <span className="flex-1 truncate">Users & Broadcasts</span>
                    <span className="font-ui rounded-full border border-accent/35 bg-accent/8 px-2 py-0.5 text-[10px] font-bold text-accent">
                      Admin
                    </span>
                  </>
                )}
              </NavLink>

              <NavLink
                to="/admin/money"
                className={({ isActive }) =>
                  cn(
                    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-all duration-150',
                    isActive
                      ? 'bg-accent-soft/90 text-accent font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-text/80 hover:bg-accent-soft/55 hover:text-text',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-accent transition-all duration-200',
                        isActive ? 'h-4 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0',
                      )}
                    />
                    <Landmark
                      size={17}
                      strokeWidth={isActive ? 2.2 : 1.9}
                      className="shrink-0 transition-transform duration-150 group-hover:scale-105"
                    />
                    <span className="flex-1 truncate">Cashflow</span>
                    <span className="font-ui rounded-full border border-accent/35 bg-accent/8 px-2 py-0.5 text-[10px] font-bold text-accent">
                      Admin
                    </span>
                  </>
                )}
              </NavLink>
            </div>
          )}
        </nav>

        {/* Footer Profile Card */}
        <div className="border-t border-border/50 p-3">
          <Link
            to="/profile"
            className="group flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-surface-2/45 p-2 transition-all duration-200 hover:border-accent/40 hover:bg-accent-soft/40 cursor-pointer"
            title="View profile settings"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="bg-accent/15 text-accent flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-accent/30 text-[12px] font-bold shadow-xs">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={name} className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[12.5px] leading-tight font-semibold text-text transition-colors group-hover:text-accent">
                  {name}
                </p>
                <p className="font-ui truncate text-[10.5px] text-muted">
                  {maskEmail(user?.email, hideEmail)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void signOut()
              }}
              title="Log out"
              aria-label="Log out"
              className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-danger/15 hover:text-danger cursor-pointer"
            >
              <LogOut size={14} />
            </button>
          </Link>
        </div>
      </aside>

      {/* Right-Click Zen-Style Context Menu */}
      {contextMenu &&
        createPortal(
          <div
            ref={contextMenuRef}
            role="menu"
            aria-label="Sidebar options"
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: contextMenu.x,
              top: contextMenu.y,
              backgroundColor: 'var(--color-surface-2)',
            }}
            className="animate-context-menu fixed z-[120] w-[248px] rounded-2xl border border-border/90 p-1.5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,255,255,0.04)_inset] backdrop-blur-2xl"
          >
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={compact}
              onClick={handleToggleCompact}
              className="font-ui group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-accent/14 cursor-pointer"
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors',
                  compact
                    ? 'border-accent/40 bg-accent/15 text-accent'
                    : 'border-border/80 bg-surface/60 text-muted group-hover:text-accent',
                )}
              >
                {compact ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-text">Compact Mode</span>
                  <span
                    className={cn(
                      'inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors duration-200',
                      compact ? 'bg-accent' : 'bg-border',
                    )}
                  >
                    <span
                      className={cn(
                        'h-3 w-3 rounded-full bg-surface shadow-xs transition-transform duration-200',
                        compact ? 'translate-x-3' : 'translate-x-0',
                      )}
                    />
                  </span>
                </div>
                <p className="text-[10.5px] text-muted">
                  {compact ? 'Slide in on left-edge hover' : 'Hide panel · Alt+S'}
                </p>
              </div>
            </button>

            <div className="my-1.5 h-px bg-border/60" />

            <div className="px-2.5 py-1.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-ui text-[10.5px] font-semibold tracking-wider text-muted uppercase">
                  Theme
                </span>
                <span className="font-ui text-[10px] text-muted/80">Alt+S to toggle</span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                {THEME_OPTIONS.map((t) => {
                  const isActive = resolvedTheme === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.name}
                      aria-label={`Switch to ${t.name} theme`}
                      onClick={() => {
                        setTheme(t.id)
                        setContextMenu(null)
                      }}
                      className={cn(
                        'flex h-7 w-7 items-center justify-center rounded-full border transition-transform duration-150 hover:scale-110 cursor-pointer',
                        isActive
                          ? 'border-accent ring-2 ring-accent/35 scale-105'
                          : 'border-border/80',
                      )}
                      style={{ background: t.swatch }}
                    >
                      {isActive && (
                        <Check
                          size={12}
                          className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
