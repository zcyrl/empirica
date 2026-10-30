import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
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
} from 'lucide-react'
import Logo from './Logo'
import { cn } from '../lib/cn'
import { useAuthStore, isTeacher, isTherapist } from '../store/authStore'

const studentItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/courses', icon: Compass, label: 'Courses' },
  { to: '/manage-courses', icon: BookMarked, label: 'Manage Courses' },
  { to: '/homework', icon: ClipboardList, label: 'Homework' },
  { to: '/therapy', icon: HeartHandshake, label: 'Therapy' },
  { to: '/history', icon: History, label: 'History' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const teacherItems = [
  { to: '/teacher', icon: LayoutDashboard, label: 'Overview' },
  { to: '/teacher/lessons', icon: Upload, label: 'Upload Lessons' },
  { to: '/teacher/homework', icon: ClipboardPlus, label: 'Assign Homework' },
  { to: '/teacher/students', icon: UsersRound, label: 'My Students' },
]

const therapistItems = [
  { to: '/therapy-portal', icon: LayoutDashboard, label: 'Overview' },
  { to: '/therapy-portal/availability', icon: ClipboardPlus, label: 'Availability' },
  { to: '/therapy-portal/sessions', icon: UsersRound, label: 'Sessions' },
]

export default function Sidebar() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const therapist = isTherapist(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const inTherapyArea = location.pathname.startsWith('/therapy-portal')

  const items = inTeacherArea ? teacherItems : inTherapyArea ? therapistItems : studentItems

  const signOut = async () => {
    await logout()
    navigate('/login')
  }

  const name = user?.displayName || user?.firstName || user?.email.split('@')[0]

  return (
    <aside className="bg-surface hidden h-full w-60 shrink-0 flex-col border-r border-border md:flex">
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
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-3">
        {/* Portal entry tabs — pinned at the top, role-gated */}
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
        {therapist && !inTeacherArea && (
          <NavLink
            to="/therapy-portal"
            className="font-ui group mb-2 flex items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2.5 text-[14px] font-semibold text-accent transition-colors hover:bg-accent/20"
          >
            <HeartHandshake size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Therapy Portal</span>
            <span className="rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold">
              Therapist
            </span>
          </NavLink>
        )}
        {(teacher || therapist) && (inTeacherArea || inTherapyArea) && (
          <NavLink
            to="/dashboard"
            className="font-ui group mb-2 flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-[14px] font-semibold text-muted transition-colors hover:text-text"
          >
            <ArrowLeft size={17} strokeWidth={2} className="shrink-0" />
            <span className="flex-1">Student view</span>
          </NavLink>
        )}

        {items.map(({ to, icon: Icon, label }) => {
          const end = ['/teacher', '/therapy-portal', '/dashboard'].includes(to)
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

        {isAdmin && !inTeacherArea && (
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
            <span className="flex-1">Users</span>
            <span className="font-ui rounded-full border border-accent/40 px-2 py-0.5 text-[10px] font-bold text-accent">
              Admin
            </span>
          </NavLink>
        )}
      </nav>

      <div className="border-t border-border px-4 py-3">
        <div className="group flex items-center justify-between gap-2 rounded-lg p-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="bg-accent text-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
              {(name || '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[13px] leading-tight font-semibold">{name}</p>
              <p className="font-ui truncate text-[11px] text-muted">{user?.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={signOut}
            title="Log out"
            className="text-muted hover:text-accent rounded-lg p-1.5 transition-colors hover:bg-accent-soft"
          >
            <LogOut size={16} />
          </button>
        </div>
        <p className="font-ui mt-2 px-1.5 text-[10.5px] text-muted/70">© 2026 Empirica</p>
      </div>
    </aside>
  )
}
