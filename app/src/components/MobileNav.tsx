import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Landmark,
  LayoutDashboard,
  Compass,
  BookMarked,
  ClipboardList,
  History,
  UserCircle,
  Users,
  Upload,
  UsersRound,
  ClipboardPlus,
  MessageSquareHeart,
  HeartHandshake,
  Sun,
  Check,
  Video,
  Wallet,
} from 'lucide-react'
import { cn } from '../lib/cn'
import { useAuthStore, isTeacher } from '../store/authStore'
import { useThemeStore, THEME_OPTIONS } from '../store/themeStore'
import NotificationBell from './NotificationBell'

const studentItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/courses', icon: Compass, label: 'Courses' },
  { to: '/manage-courses', icon: BookMarked, label: 'My Courses' },
  { to: '/live-sessions', icon: Video, label: 'Live' },
  { to: '/homework', icon: ClipboardList, label: 'Homework' },
  { to: '/history', icon: History, label: 'History' },
  { to: '/therapy', icon: HeartHandshake, label: 'Therapy' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const teacherItems = [
  { to: '/teacher', icon: LayoutDashboard, label: 'Overview' },
  { to: '/teacher/lessons', icon: Upload, label: 'Lessons' },
  { to: '/teacher/live', icon: Video, label: 'Live' },
  { to: '/teacher/homework', icon: ClipboardPlus, label: 'Homework' },
  { to: '/teacher/students', icon: UsersRound, label: 'Students' },
  { to: '/teacher/payments', icon: Wallet, label: 'Payments' },
  { to: '/teacher/history', icon: History, label: 'History' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

export default function MobileNav() {
  const user = useAuthStore((s) => s.user)
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const location = useLocation()
  const [themeOpen, setThemeOpen] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const items = inTeacherArea ? teacherItems : studentItems

  useEffect(() => {
    if (!themeOpen) return

    const onPointerDown = (e: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setThemeOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeOpen(false)
    }

    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [themeOpen])

  // Close the theme card when navigating to another page.
  useEffect(() => {
    setThemeOpen(false)
  }, [location.pathname])

  return (
    <nav
      ref={navRef}
      className="bg-surface fixed inset-x-0 bottom-0 z-40 flex items-center border-t border-border pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
    >
      <NotificationBell mobile />
      <button
        type="button"
        onClick={() => setThemeOpen((open) => !open)}
        className={cn(
          'flex w-11 shrink-0 flex-col items-center justify-center py-2.5 transition-colors cursor-pointer',
          themeOpen ? 'text-accent' : 'text-muted hover:text-accent',
        )}
        title="Choose theme"
        aria-label="Choose theme"
        aria-haspopup="menu"
        aria-expanded={themeOpen}
      >
        <Sun size={17} />
      </button>

      {themeOpen && (
        <div
          role="menu"
          aria-label="Theme"
          className="animate-fade-up absolute bottom-full left-[max(0.5rem,env(safe-area-inset-left))] z-[60] mb-2 w-64 max-w-[calc(100vw-1rem)] rounded-2xl border border-border bg-surface p-2 shadow-2xl"
        >
          <div className="px-2.5 pt-1 pb-2 font-ui text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
            Appearance
          </div>
          <div className="max-h-[55vh] overflow-y-auto">
            {THEME_OPTIONS.map((t) => {
              const active = resolvedTheme === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setTheme(t.id)
                    setThemeOpen(false)
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left font-ui text-[13px] font-medium transition-colors cursor-pointer',
                    active ? 'bg-accent/15 font-semibold text-accent' : 'text-text hover:bg-accent/10',
                  )}
                >
                  <span
                    className="h-5 w-5 shrink-0 rounded-full border border-border/80 shadow-xs"
                    style={{ background: t.swatch }}
                  />
                  <span className="flex-1">{t.name}</span>
                  {active && <Check size={15} className="shrink-0 text-accent" />}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div
        data-tour={inTeacherArea ? 'mobile-teacher-menu' : 'mobile-student-menu'}
        className="flex flex-1 items-stretch justify-around overflow-x-auto no-scrollbar py-1"
      >
        {items.map(({ to, icon: Icon, label }) => {
          const end = to === '/teacher' || to === '/dashboard'
          const tourId = `mobile-${to.replace(/^\//, '').replace(/\//g, '-')}`
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-tour={tourId}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[10px] font-medium transition-colors shrink-0',
                  isActive ? 'text-accent font-semibold' : 'text-muted',
                )
              }
            >
              <Icon size={17} />
              <span>{label}</span>
            </NavLink>
          )
        })}
        {isAdmin && !inTeacherArea && (
          <NavLink
            to="/users"
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[10px] font-medium transition-colors shrink-0',
                isActive ? 'text-accent font-semibold' : 'text-muted',
              )
            }
          >
            <Users size={17} />
            <span>Admin</span>
          </NavLink>
        )}
        {isAdmin && !inTeacherArea && (
          <NavLink
            to="/admin/money"
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[10px] font-medium transition-colors shrink-0',
                isActive ? 'text-accent font-semibold' : 'text-muted',
              )
            }
          >
            <Landmark size={17} />
            <span>Cashflow</span>
          </NavLink>
        )}
      </div>
    </nav>
  )
}
