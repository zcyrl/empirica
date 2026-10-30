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
  MessageSquareHeart,
  Sun,
  Moon,
} from 'lucide-react'
import Logo from './Logo'
import { cn } from '../lib/cn'
import { useAuthStore, isTeacher } from '../store/authStore'
import { useThemeStore } from '../store/themeStore'

const studentItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/courses', icon: Compass, label: 'Courses' },
  { to: '/manage-courses', icon: BookMarked, label: 'My Courses' },
  { to: '/homework', icon: ClipboardList, label: 'Homework' },
  { to: '/history', icon: History, label: 'History' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

const teacherItems = [
  { to: '/teacher', icon: LayoutDashboard, label: 'Overview' },
  { to: '/teacher/lessons', icon: Upload, label: 'Lessons' },
  { to: '/teacher/homework', icon: ClipboardPlus, label: 'Homework' },
  { to: '/teacher/students', icon: UsersRound, label: 'Students' },
  { to: '/feedback', icon: MessageSquareHeart, label: 'Feedback' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

export default function MobileNav() {
  const user = useAuthStore((s) => s.user)
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme)
  const toggleTheme = useThemeStore((s) => s.toggleTheme)
  const location = useLocation()
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const items = inTeacherArea ? teacherItems : studentItems

  return (
    <nav className="bg-surface fixed inset-x-0 bottom-0 z-40 flex items-center border-t border-border md:hidden">
      <button
        type="button"
        onClick={toggleTheme}
        className="text-muted flex w-10 flex-col items-center justify-center py-2 hover:text-accent transition-colors cursor-pointer"
        title="Toggle theme"
      >
        {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
      </button>

      <div className="flex flex-1 items-stretch justify-around overflow-x-auto no-scrollbar py-1">
        {items.map(({ to, icon: Icon, label }) => {
          const end = to === '/teacher' || to === '/dashboard'
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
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
      </div>
    </nav>
  )
}
