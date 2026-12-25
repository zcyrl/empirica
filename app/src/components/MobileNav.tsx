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
  Video,
  Wallet,
} from 'lucide-react'
import { cn } from '../lib/cn'
import { useAuthStore, isTeacher } from '../store/authStore'
import { AppearanceMenu } from './ThemePicker'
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

const assistantItems = [
  { to: '/assistant', icon: ClipboardList, label: 'Homework' },
  { to: '/assistant/students', icon: UsersRound, label: 'Students' },
  { to: '/assistant/sessions', icon: Video, label: 'Sessions' },
  { to: '/dashboard', icon: LayoutDashboard, label: 'Student view' },
  { to: '/profile', icon: UserCircle, label: 'Profile' },
]

export default function MobileNav() {
  const user = useAuthStore((s) => s.user)
  const location = useLocation()
  const navRef = useRef<HTMLElement>(null)
  const isAdmin = user?.isAdmin === true
  const teacher = isTeacher(user)
  const inTeacherArea = location.pathname.startsWith('/teacher')
  const inAssistantArea = location.pathname.startsWith('/assistant')
  const items = inTeacherArea
    ? teacherItems
    : inAssistantArea
      ? assistantItems
      : user?.role === 'assistant'
        ? [{ to: '/assistant', icon: ClipboardPlus, label: 'Assistant' }, ...studentItems]
        : studentItems

  return (
    <nav
      ref={navRef}
      className="bg-surface fixed inset-x-0 bottom-0 z-40 flex items-center border-t border-border pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
    >
      <NotificationBell mobile />
      <AppearanceMenu
        placement="sheet"
        className="flex w-11 shrink-0 flex-col items-center justify-center py-2.5 text-muted transition-colors hover:text-accent cursor-pointer"
        activeClassName="text-accent"
      />

      <div
        data-tour={inTeacherArea ? 'mobile-teacher-menu' : 'mobile-student-menu'}
        className="flex flex-1 items-stretch justify-around overflow-x-auto no-scrollbar py-1"
      >
        {items.map(({ to, icon: Icon, label }) => {
          const end = to === '/teacher' || to === '/dashboard' || to === '/assistant'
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
