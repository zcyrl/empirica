import { useState, useRef, useEffect } from 'react'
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
} from 'lucide-react'
import Logo from './Logo'
import NotificationBell from './NotificationBell'
import { cn } from '../lib/cn'
import { maskEmail } from '../lib/maskEmail'
import { useAuthStore, isTeacher, isTherapist } from '../store/authStore'
import { useHideEmail } from '../store/emailPrivacyStore'
import { useThemeStore, THEME_OPTIONS } from '../store/themeStore'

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

export default function Sidebar() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const { hideEmail } = useHideEmail()
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const therapist = isTherapist(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const inTherapyArea = location.pathname.startsWith('/therapy-portal')

  const items = inTeacherArea ? teacherItems : inTherapyArea ? therapistItems : studentItems

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false)
    }
    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [])

  const signOut = async () => {
    await logout()
    navigate('/login')
  }

  const name = user?.displayName || [user?.firstName, user?.middleName, user?.lastName].filter(Boolean).join(' ') || user?.email.split('@')[0] || 'Student'
  const initials = (name.slice(0, 1) || 'E').toUpperCase()

  return (
    <aside className="bg-surface hidden h-full w-60 shrink-0 flex-col border-r border-border md:flex">
      {/* Top Header Row with Logo and Theme Switcher (Matching Image 3 & Image 5) */}
      <div className="flex items-center justify-between px-5 pt-6 pb-7">
        <div className="flex items-center gap-3">
          <Logo size={40} />
          <div>
            <h1 className="text-[15px] leading-tight font-semibold">Empirica</h1>
            <p className="font-ui text-[11px] font-medium text-muted">
              {inTeacherArea ? 'Teacher Portal' : inTherapyArea ? 'Therapy Portal' : 'Your partner in IGCSE success'}
            </p>
          </div>
        </div>

        {/* Theme Dropdown Toggle Button (Matching Image 3) */}
        <div className="flex items-center gap-1">
          <NotificationBell />
          <div className="relative" ref={themeMenuRef}>
          <button
            type="button"
            onClick={() => setThemeMenuOpen(!themeMenuOpen)}
            className="rounded-lg p-1.5 text-muted hover:bg-accent-soft hover:text-accent transition-colors cursor-pointer"
            title="Switch theme"
            aria-label="Switch theme"
            aria-expanded={themeMenuOpen}
          >
            <Sun size={17} />
          </button>

          {themeMenuOpen && (
            <div
              className="absolute right-0 top-full z-[60] mt-2 w-48 rounded-2xl border border-border p-2 shadow-2xl"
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
                      'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors text-left cursor-pointer',
                      isActive
                        ? 'bg-accent/15 text-accent font-semibold'
                        : 'text-text hover:bg-accent/10',
                    )}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-border/80 shadow-xs"
                      style={{ background: t.swatch }}
                    />
                    <span>{t.name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-3 overflow-y-auto no-scrollbar">
        {/* Portal entry tabs */}
        {teacher && !inTeacherArea && (
          <NavLink
            to="/teacher"
            className="font-ui group mb-2 flex items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2.5 text-[14px] font-semibold text-accent transition-colors hover:bg-accent/20"
          >
            <GraduationCap size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Teacher Portal</span>
            <span className="rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold">
              Teacher
            </span>
          </NavLink>
        )}
        {therapist && !inTherapyArea && (
          <NavLink
            to="/therapy-portal"
            className="font-ui group mb-2 flex items-center gap-3 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2.5 text-[14px] font-semibold text-teal-400 transition-colors hover:bg-teal-500/20"
          >
            <HeartHandshake size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Therapist Portal</span>
            <span className="rounded-full border border-teal-500/40 px-2 py-0.5 text-[10px] font-bold">
              Therapist
            </span>
          </NavLink>
        )}
        {(inTeacherArea || inTherapyArea) && (
          <NavLink
            to="/dashboard"
            className="font-ui group mb-2 flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-[14px] font-semibold text-muted transition-colors hover:text-text"
          >
            <ArrowLeft size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Student view</span>
          </NavLink>
        )}

        {items.map(({ to, icon: Icon, label }) => {
          const end = to === '/teacher' || to === '/dashboard' || to === '/therapy-portal'
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors',
                  isActive
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-text/80 hover:bg-accent-soft/60 hover:text-text',
                )
              }
            >
              <Icon size={17} strokeWidth={2} className="shrink-0" />
              <span className="flex-1">{label}</span>
            </NavLink>
          )
        })}

        {isAdmin && !inTeacherArea && !inTherapyArea && (
          <NavLink
            to="/requests"
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors',
                isActive
                  ? 'bg-accent-soft text-accent font-semibold'
                  : 'text-text/80 hover:bg-accent-soft/60 hover:text-text',
              )
            }
          >
            <Inbox size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Requests</span>
            <span className="font-ui rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold text-accent">
              Admin
            </span>
          </NavLink>
        )}

        {isAdmin && !inTeacherArea && !inTherapyArea && (
          <NavLink
            to="/users"
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors',
                isActive
                  ? 'bg-accent-soft text-accent font-semibold'
                  : 'text-text/80 hover:bg-accent-soft/60 hover:text-text',
              )
            }
          >
            <Users size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Users & Broadcasts</span>
            <span className="font-ui rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold text-accent">
              Admin
            </span>
          </NavLink>
        )}
        {isAdmin && !inTeacherArea && !inTherapyArea && (
          <NavLink
            to="/admin/money"
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors',
                isActive
                  ? 'bg-accent-soft text-accent font-semibold'
                  : 'text-text/80 hover:bg-accent-soft/60 hover:text-text',
              )
            }
          >
            <Landmark size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Cashflow</span>
            <span className="font-ui rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold text-accent">
              Admin
            </span>
          </NavLink>
        )}
      </nav>

      {/* Footer Profile Bar with Avatar */}
      <div className="border-t border-border px-4 py-3">
        <Link
          to="/profile"
          className="group flex items-center justify-between gap-2 rounded-lg p-1.5 transition-colors hover:bg-accent-soft cursor-pointer"
          title="View profile settings"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="bg-accent/15 text-accent flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-bold overflow-hidden border border-border">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt={name} className="h-full w-full object-cover" />
              ) : (
                initials
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[12.5px] leading-tight font-semibold text-text group-hover:text-accent transition-colors">
                {name}
              </p>
              <p className="font-ui truncate text-[10.5px] text-muted">{maskEmail(user?.email, hideEmail)}</p>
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
            className="text-muted hover:text-red-500 rounded p-1 transition-colors cursor-pointer shrink-0"
          >
            <LogOut size={14} />
          </button>
        </Link>
      </div>
    </aside>
  )
}
