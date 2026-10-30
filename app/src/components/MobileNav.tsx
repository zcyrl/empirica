import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Compass,
  BookMarked,
  ClipboardList,
  History,
  UserCircle,
  Users,
  GraduationCap,
  Upload,
  UsersRound,
  ClipboardPlus,
  ArrowLeft,
} from 'lucide-react'
import Logo from './Logo'
import { cn } from '../lib/cn'
import { useAuthStore, isTeacher } from '../store/authStore'

const studentItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/courses', icon: Compass, label: 'Courses' },
  { to: '/manage-courses', icon: BookMarked, label: 'Courses' },
  { to: '/homework', icon: ClipboardList, label: 'Homework' },
  { to: '/history', icon: History, label: 'History' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const teacherItems = [
  { to: '/teacher', icon: LayoutDashboard, label: 'Overview' },
  { to: '/teacher/lessons', icon: Upload, label: 'Lessons' },
  { to: '/teacher/homework', icon: ClipboardPlus, label: 'Homework' },
  { to: '/teacher/students', icon: UsersRound, label: 'Students' },
]

export default function MobileNav() {
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const items = inTeacherArea ? teacherItems : studentItems

  return (
    <nav className="bg-surface fixed inset-x-0 bottom-0 z-40 flex border-t border-border md:hidden">
      <button
        type="button"
        onClick={async () => {
          await logout()
          navigate('/login')
        }}
        className="text-muted flex w-12 flex-col items-center justify-center gap-0.5 py-2"
        title="Log out"
      >
        <Logo size={22} />
      </button>
      <div className="flex flex-1 items-stretch justify-around overflow-x-auto">
        {items.map(({ to, icon: Icon, label }) => {
          const end = to === '/teacher' || to === '/dashboard'
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 px-2 py-2 text-[10px] font-medium transition-colors',
                  isActive ? 'text-accent' : 'text-muted',
                )
              }
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          )
        })}
        {isAdmin && !inTeacherArea && (
          <NavLink
            to="/users"
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-0.5 px-2 py-2 text-[10px] font-medium transition-colors',
                isActive ? 'text-accent' : 'text-muted',
              )
            }
          >
            <Users size={18} />
            <span>Users</span>
          </NavLink>
        )}
        {teacher && !inTeacherArea && (
          <NavLink
            to="/teacher"
            className="text-accent flex flex-col items-center justify-center gap-0.5 px-2 py-2 text-[10px] font-semibold"
          >
            <GraduationCap size={18} />
            <span>Portal</span>
          </NavLink>
        )}
        {teacher && inTeacherArea && (
          <NavLink
            to="/dashboard"
            className="text-muted flex flex-col items-center justify-center gap-0.5 px-2 py-2 text-[10px] font-medium"
          >
            <ArrowLeft size={18} />
            <span>Student</span>
          </NavLink>
        )}
      </div>
    </nav>
  )
}
