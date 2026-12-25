import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { UserRow, Announcement, AdminCourse, AdminTeacher } from '../lib/types'
import CourseManageActions from '../components/CourseManageActions'
import { CourseStatusBadge } from '../components/CourseFilterSelect'
import Splash from '../components/Splash'
import TeacherDrawer from '../components/TeacherDrawer'
import CourseCreateForm from '../components/CourseCreateForm'
import AssistantCourses from '../components/AssistantCourses'
import {
  Users,
  Send,
  Mail,
  CheckCircle2,
  Clock,
  Sparkles,
  Link as LinkIcon,
  Image as ImageIcon,
  Loader2,
  ExternalLink,
  BookOpen,
  GraduationCap,
  Search,
  Filter,
  Ban,
  ShieldCheck,
  ShieldAlert,
  Crown,
  UserRound,
  HeartHandshake,
  Plus,
  ClipboardCheck,
} from 'lucide-react'
import { cn } from '../lib/cn'

type Role = 'student' | 'teacher' | 'therapist' | 'assistant'
type UserFilter =
  | 'all'
  | 'banned'
  | 'authorized'
  | 'unauthorized'
  | 'admin'
  | 'teacher'
  | 'therapist'
  | 'assistant'
  | 'student'

export default function UsersPage() {
  const push = useToastStore((s) => s.push)
  const [activeTab, setActiveTab] = useState<'users' | 'courses' | 'broadcast'>('users')
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [grantEmail, setGrantEmail] = useState('')
  const [grantRole, setGrantRole] = useState<Role>('teacher')
  const [busy, setBusy] = useState(false)
  const [coursesFor, setCoursesFor] = useState<string | null>(null)
  const [banFor, setBanFor] = useState<string | null>(null)
  const [banReason, setBanReason] = useState('')
  const [userFilter, setUserFilter] = useState<UserFilter>('all')
  const [drawerTeacherId, setDrawerTeacherId] = useState<number | null>(null)

  // Course assignment state
  const [courses, setCourses] = useState<AdminCourse[] | null>(null)
  const [teachers, setTeachers] = useState<AdminTeacher[]>([])
  const [courseQuery, setCourseQuery] = useState('')
  const [selectedCourses, setSelectedCourses] = useState<Set<number>>(new Set())
  const [bulkTeacherId, setBulkTeacherId] = useState('')
  const [courseBusy, setCourseBusy] = useState(false)
  const [showNewCourse, setShowNewCourse] = useState(false)

  // Broadcast state
  const [subscribersCount, setSubscribersCount] = useState<number | null>(null)
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [subject, setSubject] = useState('')
  const [bannerUrl, setBannerUrl] = useState('https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200&auto=format&fit=crop&q=80')
  const [description, setDescription] = useState('')
  const [actionText, setActionText] = useState('Explore New Features')
  const [actionUrl, setActionUrl] = useState('https://empirica.pages.dev/app/courses')
  const [sendingBroadcast, setSendingBroadcast] = useState(false)

  const reload = () => {
    api<UserRow[]>('/api/admin/users')
      .then(setUsers)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load users', 'err'))

    api<{ count: number }>('/api/admin/announcements/subscribers-count')
      .then((res) => setSubscribersCount(res.count))
      .catch(() => {})

    api<Announcement[]>('/api/admin/announcements')
      .then(setAnnouncements)
      .catch(() => {})
  }

  const loadCourseData = () =>
    Promise.all([
      api<AdminCourse[]>('/api/admin/courses'),
      api<AdminTeacher[]>('/api/admin/teachers'),
    ])
      .then(([courseRows, teacherRows]) => {
        setCourses(courseRows)
        setTeachers(teacherRows)
      })
      .catch((e) => {
        push(e instanceof Error ? e.message : 'Failed to load courses', 'err')
        setCourses([])
      })

  useEffect(() => {
    void reload()
    void loadCourseData()
  }, [])

  const assignCourses = async (courseIds: number[], teacherId: number) => {
    if (courseBusy || courseIds.length === 0 || !teacherId) return
    setCourseBusy(true)
    const targetTeacher = teachers.find((teacher) => teacher.id === teacherId)
    if (targetTeacher) {
      setCourses((previous) =>
        previous
          ? previous.map((course) =>
              courseIds.includes(course.id)
                ? { ...course, teacherId, teacherName: targetTeacher.name }
                : course,
            )
          : previous,
      )
    }
    try {
      const res = await api<{ updated: number; teacherName: string }>('/api/admin/courses/assign', {
        method: 'POST',
        body: JSON.stringify({ courseIds, teacherId }),
      })
      push(
        `${res.updated} course${res.updated === 1 ? '' : 's'} assigned to ${res.teacherName}.`,
      )
      setSelectedCourses(new Set())
      await loadCourseData()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to assign courses', 'err')
      await loadCourseData()
    } finally {
      setCourseBusy(false)
    }
  }

  const courseList = courses ?? []
  const courseSearch = courseQuery.trim().toLowerCase()
  const visibleCourses = courseSearch
    ? courseList.filter((course) =>
        [course.name, course.subject, course.level, course.teacherName]
          .join(' ')
          .toLowerCase()
          .includes(courseSearch),
      )
    : courseList
  const allVisibleSelected =
    visibleCourses.length > 0 && visibleCourses.every((course) => selectedCourses.has(course.id))

  const toggleCourse = (id: number) => {
    setSelectedCourses((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelectedCourses((previous) => {
      const next = new Set(previous)
      if (allVisibleSelected) visibleCourses.forEach((course) => next.delete(course.id))
      else visibleCourses.forEach((course) => next.add(course.id))
      return next
    })
  }

  const setRole = async (email: string, role: Role) => {
    setBusy(true)
    try {
      await api('/api/admin/users/role', { method: 'POST', body: JSON.stringify({ email, role }) })
      push(
        role === 'student'
          ? `${email} is now a student — portal rights removed.`
          : role === 'assistant'
            ? `${email} is now an assistant. Choose their courses next.`
            : `${email} is now a ${role} — their portal tab appears on next login/refresh.`,
      )
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to update role', 'err')
    } finally {
      setBusy(false)
    }
  }

  const [tempPw, setTempPw] = useState<{ email: string; password: string } | null>(null)
  const resetPassword = async (email: string) => {
    if (!window.confirm(`Reset the password for ${email}? They will be signed out everywhere and must use the new password you give them.`))
      return
    const chosen = window.prompt(
      `New password for ${email} (at least 8 characters) — or leave blank to generate a temporary one:`,
    )
    if (chosen === null) return
    const password = chosen.trim()
    if (password && password.length < 8) {
      push('The new password must be at least 8 characters.', 'err')
      return
    }
    setBusy(true)
    try {
      const res = await api<{ email: string; tempPassword: string }>(
        '/api/admin/users/' + encodeURIComponent(email) + '/action',
        { method: 'POST', body: JSON.stringify({ action: 'reset_password', ...(password ? { password } : {}) }) },
      )
      setTempPw({ email: res.email, password: res.tempPassword })
      push(`Password set for ${res.email}. Give it to them privately.`, 'ok')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to reset password', 'err')
    } finally {
      setBusy(false)
    }
  }

  const revokeSession = async (email: string) => {
    setBusy(true)
    try {
      const res = await api<{ email: string }>('/api/admin/users/' + encodeURIComponent(email) + '/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'revoke_session' }),
      })
      push(`${res.email} signed out everywhere — their device is kicked.`, 'ok')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to revoke session', 'err')
    } finally {
      setBusy(false)
    }
  }

  const banUser = async (email: string) => {
    const reason = (banReason || '').trim()
    if (!reason) {
      push('Type a reason — the user will see it when they try to sign in.', 'err')
      return
    }
    setBusy(true)
    try {
      await api('/api/admin/users/' + encodeURIComponent(email) + '/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'ban', reason }),
      })
      push(`${email} banned. Their devices were signed out.`)
      setBanFor(null)
      setBanReason('')
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to ban user', 'err')
    } finally {
      setBusy(false)
    }
  }

  const unbanUser = async (email: string) => {
    setBusy(true)
    try {
      await api('/api/admin/users/' + encodeURIComponent(email) + '/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'unban' }),
      })
      push(`${email} can sign in again.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to unban user', 'err')
    } finally {
      setBusy(false)
    }
  }

  const deleteUser = async (email: string) => {
    const typed = window.prompt(
      `Permanently delete ${email}?\n\nThis cannot be undone. Teacher/therapist rooms and courses are kept but unlinked.\n\nType the account email to confirm.`,
    )
    if (typed === null) return
    if (typed.trim().toLowerCase() !== email.toLowerCase()) {
      push('Email did not match — deletion cancelled.', 'err')
      return
    }
    setBusy(true)
    try {
      await api('/api/admin/users/' + encodeURIComponent(email) + '/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'delete', confirmEmail: email }),
      })
      push(`${email} was permanently deleted.`)
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to delete user', 'err')
    } finally {
      setBusy(false)
    }
  }

  // Handle Send Email Blast
  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !description.trim()) {
      push('Please enter a subject and announcement description.', 'err')
      return
    }

    if (!confirm(`Are you sure you want to send this broadcast to ${subscribersCount ?? 0} subscribed users via Resend?`)) {
      return
    }

    setSendingBroadcast(true)
    try {
      const res = await api<{ ok: boolean; recipientCount: number; delivered: number; errors: number }>(
        '/api/admin/announcements/broadcast',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: subject.trim(),
            bannerUrl: bannerUrl.trim() || null,
            description: description.trim(),
            actionText: actionText.trim() || null,
            actionUrl: actionUrl.trim() || null,
          }),
        },
      )
      push(`Broadcast delivered via Resend to ${res.delivered} subscribers! 🚀`)
      setSubject('')
      setDescription('')
      reload()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send broadcast'
      push(msg, 'err')
    } finally {
      setSendingBroadcast(false)
    }
  }

  if (!users) return <Splash />

  const matchesUserFilter = (u: UserRow) => {
    switch (userFilter) {
      case 'banned':
        return Boolean(u.banned)
      case 'authorized':
        return Boolean(u.teacherRoom?.authorized)
      case 'unauthorized':
        return Boolean(u.teacherRoom && !u.teacherRoom.authorized)
      case 'admin':
        return u.isAdmin
      case 'teacher':
        return u.role === 'teacher' && !u.isAdmin
      case 'therapist':
        return u.role === 'therapist'
      case 'assistant':
        return u.role === 'assistant' && !u.isAdmin
      case 'student':
        return u.role === 'student' && !u.isAdmin
      default:
        return true
    }
  }
  const visibleUsers = users.filter(matchesUserFilter)
  const filterOptions: Array<{
    key: UserFilter
    label: string
    icon: typeof Users
    count: number
  }> = [
    { key: 'all', label: 'All', icon: Users, count: users.length },
    { key: 'banned', label: 'Banned', icon: Ban, count: users.filter((u) => u.banned).length },
    {
      key: 'authorized',
      label: 'Authorized',
      icon: ShieldCheck,
      count: users.filter((u) => u.teacherRoom?.authorized).length,
    },
    {
      key: 'unauthorized',
      label: 'Unauthorized',
      icon: ShieldAlert,
      count: users.filter((u) => u.teacherRoom && !u.teacherRoom.authorized).length,
    },
    { key: 'admin', label: 'Admin', icon: Crown, count: users.filter((u) => u.isAdmin).length },
    {
      key: 'teacher',
      label: 'Teacher',
      icon: GraduationCap,
      count: users.filter((u) => u.role === 'teacher' && !u.isAdmin).length,
    },
    {
      key: 'therapist',
      label: 'Therapist',
      icon: HeartHandshake,
      count: users.filter((u) => u.role === 'therapist').length,
    },
    {
      key: 'assistant',
      label: 'Assistant',
      icon: ClipboardCheck,
      count: users.filter((u) => u.role === 'assistant' && !u.isAdmin).length,
    },
    {
      key: 'student',
      label: 'Student',
      icon: UserRound,
      count: users.filter((u) => u.role === 'student' && !u.isAdmin).length,
    },
  ]

  return (
    <div className="max-w-5xl space-y-6">
      {tempPw && (
        <div
          role="alert"
          className="font-ui rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-[13px]"
        >
          <p className="font-semibold">Temporary password for {tempPw.email}</p>
          <p className="mt-1 text-muted">
            Shown once. Give it to them privately; they can change it from their profile after signing in.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-border bg-bg px-3 py-1.5 text-[15px] font-bold tracking-wider select-all">
              {tempPw.password}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(tempPw.password).then(
                  () => push('Copied.', 'ok'),
                  () => push('Copy failed — select the text and copy it.', 'err'),
                )
              }}
              className="rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold hover:border-accent hover:text-accent cursor-pointer"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => setTempPw(null)}
              className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-muted hover:text-text cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[32px] sm:text-[36px] leading-tight font-semibold">Admin Center</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            Manage user accounts, assign courses to teachers, and blast announcements via Resend.
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={cn(
              'font-ui flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer',
              activeTab === 'users'
                ? 'bg-accent text-white dark:text-bg shadow-xs'
                : 'text-muted hover:text-text',
            )}
          >
            <Users size={15} />
            <span>Users & Roles ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('courses')}
            className={cn(
              'font-ui flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer',
              activeTab === 'courses'
                ? 'bg-accent text-white dark:text-bg shadow-xs'
                : 'text-muted hover:text-text',
            )}
          >
            <BookOpen size={15} />
            <span>Courses & Teachers{courses ? ` (${courses.length})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('broadcast')}
            className={cn(
              'font-ui flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer',
              activeTab === 'broadcast'
                ? 'bg-accent text-white dark:text-bg shadow-xs'
                : 'text-muted hover:text-text',
            )}
          >
            <Mail size={15} />
            <span>Email Broadcast (Resend)</span>
          </button>
        </div>
      </header>

      {/* ── TAB 1: USER ACCOUNTS & ROLES ────────────────────────────────────────── */}
      {activeTab === 'users' && (
        <div className="space-y-6 animate-fade-in">
          {/* Grant rights by email */}
          <div className="rounded-2xl border border-accent/40 bg-accent/5 p-5">
            <h2 className="text-[17px] font-semibold">Grant portal rights by email</h2>
            <p className="font-ui mt-1 text-[12.5px] text-muted">
              The account must already exist — ask them to sign up first. Teachers get the Teacher
              Portal; therapists get the Therapy Portal (private sessions, encrypted Meet links);
              assistants help teachers with the courses you choose.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="email"
                value={grantEmail}
                onChange={(e) => setGrantEmail(e.target.value)}
                placeholder="name@example.com"
                className="border-border bg-bg min-w-[240px] flex-1 rounded-xl border px-3.5 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
              />
              <select
                value={grantRole}
                onChange={(e) => setGrantRole(e.target.value as Role)}
                className="border-border bg-bg rounded-xl border px-3.5 py-2.5 text-[14px] outline-none focus:border-accent"
              >
                <option value="teacher">Teacher</option>
                <option value="therapist">Therapist</option>
                <option value="assistant">Assistant</option>
              </select>
              <button
                type="button"
                disabled={busy || !grantEmail.trim()}
                onClick={() => setRole(grantEmail.trim().toLowerCase(), grantRole)}
                className="bg-accent hover:bg-accent-hover font-ui rounded-xl px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg cursor-pointer"
              >
                Grant {grantRole[0].toUpperCase() + grantRole.slice(1)} rights
              </button>
            </div>
          </div>

          {/* Status filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-ui flex items-center gap-1.5 pr-1 text-[11px] font-bold tracking-wider text-muted uppercase">
              <Filter size={13} /> Filter
            </span>
            {filterOptions.map(({ key, label, icon: Icon, count }) => (
              <button
                key={key}
                type="button"
                onClick={() => setUserFilter(key)}
                title={`Show ${label.toLowerCase()} accounts`}
                className={cn(
                  'font-ui inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors',
                  userFilter === key
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-surface text-muted hover:border-accent/40 hover:text-text',
                )}
              >
                <Icon size={13} />
                <span>{label}</span>
                <span
                  className={cn(
                    'rounded px-1 text-[10.5px] tabular-nums',
                    userFilter === key ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted',
                  )}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>

          {/* Users List */}
          <div className="rounded-2xl border border-border bg-surface divide-y divide-border/60 overflow-hidden shadow-xs">
            {visibleUsers.length === 0 ? (
              <div className="p-8 text-center">
                <p className="font-ui text-[13px] text-muted">
                  No accounts match this filter.
                </p>
              </div>
            ) : (
              visibleUsers.map((u) => (
              <div key={u.id}>
              <div className="flex flex-wrap items-center gap-3 p-4 hover:bg-surface-2/40 transition-colors">
                <div className="bg-accent/15 text-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold overflow-hidden border border-border">
                  {u.avatarUrl ? (
                    <img src={u.avatarUrl} alt={u.email} className="h-full w-full object-cover" />
                  ) : (
                    (u.firstName || u.email).slice(0, 1).toUpperCase()
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => u.teacherRoom && setDrawerTeacherId(u.teacherRoom.id)}
                  className={
                    'min-w-0 flex-1 text-left ' +
                    (u.teacherRoom ? 'hover:text-accent cursor-pointer transition-colors' : 'cursor-default')
                  }
                  title={u.teacherRoom ? 'Open teacher profile panel' : undefined}
                >
                  <p className="truncate text-[14px] font-semibold">
                    {u.displayName || [u.firstName, (u as { middleName?: string | null }).middleName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]}
                    {u.teacherRoom && (
                      <span
                        className={
                          'font-ui ml-2 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ' +
                          (u.teacherRoom.authorized
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300')
                        }
                      >
                        {u.teacherRoom.authorized ? 'AUTHORIZED' : 'UNAUTHORIZED'}
                      </span>
                    )}
                  </p>
                  <p className="font-ui truncate text-[12px] text-muted">
                    {u.email}
                    {u.teacherRoom ? ` · ${u.teacherRoom.plan ?? 'no plan'}${u.teacherRoom.unlimited ? ' · unlimited' : ''}` : ''}
                    {u.banned && u.banDeleteAt
                      ? ` · deletes ${new Date(u.banDeleteAt).toLocaleDateString()}`
                      : ''}
                  </p>
                </button>
                <span
                  className={
                    'font-ui rounded-md border px-2 py-0.5 text-[11px] font-bold ' +
                    (u.isAdmin
                      ? 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                      : u.role === 'teacher'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        : u.role === 'therapist'
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : u.role === 'assistant'
                            ? 'border-accent/40 bg-accent-soft text-accent'
                            : 'border-border bg-surface-2 text-muted')
                  }
                >
                  {u.isAdmin ? 'Admin' : u.role === 'teacher' ? 'Teacher' : u.role === 'therapist' ? 'Therapist' : u.role === 'assistant' ? 'Assistant' : 'Student'}
                </span>
                {u.whatsapp && (
                  <a
                    href={`https://wa.me/${u.whatsapp.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`WhatsApp ${u.whatsapp}`}
                    className="font-ui rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    {u.whatsapp}
                  </a>
                )}
                {u.banned && (
                  <span
                    title={
                      u.banReason
                        ? `Reason: ${u.banReason}`
                        : 'This account is suspended'
                    }
                    className="font-ui rounded-md border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10.5px] font-bold text-red-600 dark:text-red-400"
                  >
                    BANNED
                  </span>
                )}
                {!u.isAdmin && (
                  <>
                    <select
                      value={u.role}
                      disabled={busy}
                      onChange={(e) => setRole(u.email, e.target.value as Role)}
                      className="border-border bg-bg font-ui rounded-lg border px-2.5 py-1.5 text-[12px] outline-none focus:border-accent cursor-pointer"
                      title="Change role"
                    >
                      <option value="student">Student</option>
                      <option value="teacher">Teacher</option>
                      <option value="therapist">Therapist</option>
                      <option value="assistant">Assistant</option>
                    </select>
                    {u.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => setCoursesFor(coursesFor === u.id ? null : u.id)}
                        aria-expanded={coursesFor === u.id}
                        className="font-ui border-accent/40 text-accent hover:bg-accent-soft cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-semibold"
                      >
                        Courses
                      </button>
                    )}
                    {!u.isAdmin && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => resetPassword(u.email)}
                        title="Create a one-time temporary password (use while password-reset emails are off)"
                        className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-50 cursor-pointer"
                      >
                        Reset password
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => revokeSession(u.email)}
                      title="Sign this account out on all devices"
                      className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold text-muted transition-colors hover:border-red-500 hover:text-red-500 disabled:opacity-50 cursor-pointer"
                    >
                      Revoke session
                    </button>
                    {u.banned ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => unbanUser(u.email)}
                          className="font-ui rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300 disabled:opacity-50 cursor-pointer"
                        >
                          Unban
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => deleteUser(u.email)}
                          className="font-ui rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[12px] font-semibold text-red-600 transition-colors hover:bg-red-500/20 dark:text-red-400 disabled:opacity-50 cursor-pointer"
                        >
                          Delete permanently
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setBanFor(banFor === u.email ? null : u.email)
                          setBanReason('')
                        }}
                        className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold text-muted transition-colors hover:border-red-500 hover:text-red-500 disabled:opacity-50 cursor-pointer"
                      >
                        Ban
                      </button>
                    )}
                  </>
                )}
              </div>
              {coursesFor === u.id && u.role === 'assistant' && courses && (
                <AssistantCourses userId={u.id} courses={courses} onClose={() => setCoursesFor(null)} />
              )}
              {banFor === u.email && (
                <div className="border-t border-border flex flex-wrap items-center gap-2 bg-red-500/5 px-4 py-3">
                  <input
                    autoFocus
                    value={banReason}
                    onChange={(e) => setBanReason(e.target.value)}
                    placeholder="Reason shown to the user (e.g. Repeated payment abuse)"
                    className="border-border bg-bg font-ui min-w-[240px] flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-red-400"
                  />
                  <span className="font-ui text-[11.5px] text-muted">
                    Sends email in the notice: contact@empirica-igcse.com
                  </span>
                  <p className="font-ui w-full text-[11.5px] font-medium text-red-600/80 dark:text-red-400/80">
                    The account will be permanently deleted 90 days after the ban unless unbanned.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => banUser(u.email)}
                    className="font-ui rounded-lg bg-red-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-red-500 disabled:opacity-60 cursor-pointer"
                  >
                    Confirm ban
                  </button>
                  <button
                    type="button"
                    onClick={() => setBanFor(null)}
                    className="font-ui rounded-lg border border-border px-3 py-2 text-[12.5px] font-semibold text-muted hover:text-text cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
              </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: COURSES & TEACHER ASSIGNMENT ─────────────────────────────────── */}
      {activeTab === 'courses' && (
        <div className="space-y-6 animate-fade-in">
          <div className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="bg-accent/15 text-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                  <BookOpen size={20} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[17px] font-semibold">Create a new course</h2>
                  <p className="font-ui mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">
                    Build the course exactly like the Teacher Portal — same board, level, subject,
                    exam session, price, and cover photo. Choose which teacher room owns it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewCourse((value) => !value)}
                className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] font-semibold text-white disabled:opacity-50 dark:text-bg cursor-pointer"
              >
                <Plus size={15} /> {showNewCourse ? 'Close' : 'New course'}
              </button>
            </div>
            {showNewCourse && (
              <CourseCreateForm
                teacherOptions={teachers}
                successMessage="Course created and assigned."
                onCreated={() => {
                  setShowNewCourse(false)
                  void loadCourseData()
                }}
              />
            )}
          </div>

          <div className="rounded-2xl border border-accent/40 bg-accent/5 p-5">
            <div className="flex items-start gap-3">
              <span className="bg-accent/15 text-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <GraduationCap size={20} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold">Assign courses to teachers</h2>
                <p className="font-ui mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">
                  A course belongs to one teacher room. Reassigning moves the course, its lessons,
                  and its enrolled students to the selected teacher. Existing enrollments stay intact.
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-2">
              <label className="font-ui min-w-[240px] flex-1 text-[11.5px] font-semibold text-muted">
                Bulk assign selected courses to
                <select
                  value={bulkTeacherId}
                  onChange={(e) => setBulkTeacherId(e.target.value)}
                  disabled={courseBusy || selectedCourses.size === 0}
                  className="border-border bg-bg mt-1 w-full rounded-xl border px-3.5 py-2.5 text-[13px] font-normal text-text outline-none focus:border-accent disabled:opacity-50"
                >
                  <option value="">Choose a teacher…</option>
                  {teachers.map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.name}
                      {teacher.email ? ` — ${teacher.email}` : ' (no login linked)'}
                      {teacher.roomStatus !== 'active' ? ' (suspended)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={courseBusy || selectedCourses.size === 0 || !bulkTeacherId}
                onClick={() => void assignCourses([...selectedCourses], Number(bulkTeacherId))}
                className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] font-semibold text-white disabled:opacity-50 dark:text-bg"
              >
                {courseBusy ? <Loader2 size={14} className="animate-spin" /> : <BookOpen size={14} />}
                Assign {selectedCourses.size > 0 ? selectedCourses.size : ''} course
                {selectedCourses.size === 1 ? '' : 's'}
              </button>
              {selectedCourses.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCourses(new Set())}
                  className="font-ui rounded-xl border border-border px-3.5 py-2.5 text-[12.5px] font-semibold text-muted transition-colors hover:text-text"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search
                size={15}
                className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
              />
              <input
                value={courseQuery}
                onChange={(e) => setCourseQuery(e.target.value)}
                placeholder="Search by course, subject, level, or teacher…"
                className="border-border bg-bg font-ui w-full rounded-xl border py-2.5 pr-3.5 pl-9 text-[13px] outline-none placeholder:text-muted/50 focus:border-accent"
              />
            </div>
            <label className="font-ui flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-muted">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
                disabled={visibleCourses.length === 0}
                className="accent-accent h-4 w-4"
              />
              Select all visible
            </label>
            <span className="font-ui text-[12px] text-muted">
              {visibleCourses.length} course{visibleCourses.length === 1 ? '' : 's'}
            </span>
          </div>

          {courses === null ? (
            <div className="border-border bg-surface flex items-center justify-center rounded-2xl border p-12">
              <Loader2 size={22} className="text-accent animate-spin" />
            </div>
          ) : courseList.length === 0 ? (
            <div className="border-border bg-surface rounded-2xl border border-dashed p-12 text-center">
              <BookOpen size={26} className="text-muted mx-auto" />
              <p className="mt-3 text-[15px] font-semibold">No courses yet</p>
              <p className="font-ui mt-1 text-[12.5px] text-muted">
                Use “New course” above, or teachers can create courses from their Teacher Room. Both
                appear here for assignment.
              </p>
            </div>
          ) : visibleCourses.length === 0 ? (
            <div className="border-border bg-surface rounded-2xl border p-10 text-center">
              <p className="font-ui text-[13px] text-muted">No courses match “{courseQuery}”.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleCourses.map((course) => {
                const selected = selectedCourses.has(course.id)
                return (
                  <div
                    key={course.id}
                    className={cn(
                      'rounded-2xl border bg-surface p-4 transition-colors',
                      selected ? 'border-accent bg-accent/[0.04]' : 'border-border',
                    )}
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleCourse(course.id)}
                        aria-label={`Select ${course.name}`}
                        className="accent-accent mt-1 h-4 w-4 shrink-0 cursor-pointer"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold">{course.name}</h3>
                          {course.status && course.status !== 'approved' && (
                            <CourseStatusBadge status={course.status} note={course.approvalNote} />
                          )}
                          <span className="font-ui rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-bold text-muted">
                            {course.level}
                          </span>
                          {course.examSession && (
                            <span className="font-ui rounded-md border border-border px-1.5 py-0.5 text-[10.5px] font-semibold text-muted">
                              {course.examSession}
                            </span>
                          )}
                        </div>
                        <p className="font-ui mt-1 text-[12px] text-muted">
                          {course.subject} · {course.lessonCount} lesson
                          {course.lessonCount === 1 ? '' : 's'} · {course.studentCount} student
                          {course.studentCount === 1 ? '' : 's'}
                          {course.price ? ` · EGP ${course.price}` : ' · Free'}
                        </p>
                        <div className="mt-2.5">
                          <CourseManageActions
                            compact
                            course={{ ...course, subjectCode: course.subjectCode ?? null, board: course.board ?? null, bannerUrl: course.bannerUrl ?? null }}
                            endpointBase="/api/admin/courses"
                            onChanged={() => void loadCourseData()}
                          />
                        </div>
                      </div>

                      <div className="w-full sm:w-[300px]">
                        <label className="font-ui block text-[10.5px] font-bold tracking-[0.08em] text-muted uppercase">
                          Assigned teacher
                        </label>
                        <select
                          value={course.teacherId}
                          disabled={courseBusy}
                          onChange={(e) => {
                            const teacherId = Number(e.target.value)
                            if (teacherId !== course.teacherId) {
                              void assignCourses([course.id], teacherId)
                            }
                          }}
                          className="border-border bg-bg font-ui mt-1 w-full rounded-lg border px-2.5 py-2 text-[12.5px] outline-none focus:border-accent disabled:opacity-50"
                        >
                          {!teachers.some((teacher) => teacher.id === course.teacherId) && (
                            <option value={course.teacherId}>{course.teacherName}</option>
                          )}
                          {teachers.map((teacher) => (
                            <option key={teacher.id} value={teacher.id}>
                              {teacher.name}
                              {teacher.email ? ` — ${teacher.email}` : ' (no login linked)'}
                              {teacher.roomStatus !== 'active' ? ' (suspended)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      <TeacherDrawer teacherId={drawerTeacherId} onClose={() => setDrawerTeacherId(null)} onChanged={reload} />

      {/* ── TAB 2: EMAIL ANNOUNCEMENTS & RESEND BROADCAST ───────────────────────── */}
      {activeTab === 'broadcast' && (
        <div className="space-y-6 animate-fade-in">
          {/* Stat banner: Opted-in subscribers */}
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-accent">
                <Mail size={22} />
              </div>
              <div>
                <h3 className="font-semibold text-[16px] text-text">
                  Resend Email Pipeline Active
                </h3>
                <p className="font-ui text-[12.5px] text-muted">
                  Users who checked &quot;Email me new features and tips&quot; during sign up or profile settings.
                </p>
              </div>
            </div>
            <div className="text-right font-ui">
              <div className="text-2xl font-bold text-accent">{subscribersCount ?? 0}</div>
              <div className="text-[11px] uppercase tracking-wider text-muted font-semibold">Subscribers</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Form Column */}
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="text-[18px] font-semibold text-text mb-1">Compose Feature Blast</h2>
              <p className="font-ui text-[12.5px] text-muted mb-4">
                Blast announcements, study tips, or new course drops directly via Resend API.
              </p>

              <form onSubmit={handleSendBroadcast} className="space-y-4 font-ui">
                <div>
                  <label className="block text-[12px] font-semibold text-muted mb-1">
                    Email Subject / Headline *
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. New Chemistry AS Masterclass & Practice Drills!"
                    className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-muted mb-1 flex items-center justify-between">
                    <span>Banner Image URL (optional)</span>
                    <span className="text-[11px] font-normal text-muted">Presets available</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={bannerUrl}
                      onChange={(e) => setBannerUrl(e.target.value)}
                      placeholder="https://example.com/banner.jpg"
                      className="flex-1 rounded-xl border border-border bg-bg px-3.5 py-2 text-[13px] text-text outline-none focus:border-accent"
                    />
                  </div>
                  {/* Preset quick buttons */}
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setBannerUrl('https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200&auto=format&fit=crop&q=80')}
                      className="rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-[11px] text-muted hover:text-text cursor-pointer"
                    >
                      Study Laptop
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerUrl('https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=1200&auto=format&fit=crop&q=80')}
                      className="rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-[11px] text-muted hover:text-text cursor-pointer"
                    >
                      Exam Prep
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerUrl('')}
                      className="rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-[11px] text-muted hover:text-red-400 cursor-pointer"
                    >
                      No Banner
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-muted mb-1">
                    Announcement Body *
                  </label>
                  <textarea
                    required
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="We've just released complete past paper topical worksheets for IGCSE Chemistry with full step-by-step video explanations by Dr. Mohamed Adel! Check your dashboard to access."
                    className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent resize-none leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-muted mb-1">
                      Action Button Text
                    </label>
                    <input
                      type="text"
                      value={actionText}
                      onChange={(e) => setActionText(e.target.value)}
                      placeholder="e.g. Explore Courses"
                      className="w-full rounded-xl border border-border bg-bg px-3.5 py-2 text-[13px] text-text outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-muted mb-1">
                      Action Button Link
                    </label>
                    <input
                      type="url"
                      value={actionUrl}
                      onChange={(e) => setActionUrl(e.target.value)}
                      placeholder="https://empirica.pages.dev/app/courses"
                      className="w-full rounded-xl border border-border bg-bg px-3.5 py-2 text-[13px] text-text outline-none focus:border-accent"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={sendingBroadcast || !subject.trim() || !description.trim()}
                    className="w-full rounded-xl bg-accent px-5 py-3 text-[14px] font-bold text-white dark:text-bg hover:bg-accent-hover transition-all shadow-md cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {sendingBroadcast ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Sending via Resend…</span>
                      </>
                    ) : (
                      <>
                        <Send size={16} />
                        <span>Send Blast to {subscribersCount ?? 0} Subscribed Users</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* Live Preview Column */}
            <div className="space-y-4">
              <h2 className="text-[18px] font-semibold text-text flex items-center gap-2">
                <Sparkles size={16} className="text-accent" />
                <span>Live Email Preview</span>
              </h2>

              <div className="rounded-2xl border border-white/10 bg-[#141210] overflow-hidden shadow-2xl text-white font-sans max-w-md mx-auto">
                {bannerUrl && (
                  <div className="h-44 w-full overflow-hidden bg-surface-2 border-b border-white/10">
                    <img
                      src={bannerUrl}
                      alt="Banner Preview"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        ;(e.target as HTMLElement).style.display = 'none'
                      }}
                    />
                  </div>
                )}

                <div className="p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="h-7 w-7 rounded-lg bg-accent text-[#0d0c0a] font-bold flex items-center justify-center text-sm">
                      E
                    </div>
                    <span className="font-bold text-[15px] text-white">Empirica</span>
                    <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-bold text-accent uppercase tracking-wider ml-1">
                      Update
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-white mb-2 leading-snug">
                    {subject || 'Your Subject Headline Appears Here'}
                  </h3>

                  <p className="text-[13.5px] leading-relaxed text-[#c9c0b5] whitespace-pre-line mb-5">
                    {description || 'This is where your announcement content and description will be displayed cleanly to every subscribed student.'}
                  </p>

                  {actionText && (
                    <div className="mb-4">
                      <span className="inline-block rounded-xl bg-accent px-5 py-2.5 text-[13.5px] font-bold text-[#0d0c0a] shadow-md">
                        {actionText} &rarr;
                      </span>
                    </div>
                  )}

                  <div className="border-t border-white/10 pt-4 text-[11px] text-[#857c72] leading-relaxed">
                    <p>You received this email because you opted into new features and tips on Empirica.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Broadcasts History */}
          {announcements.length > 0 && (
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
              <h2 className="text-[17px] font-semibold text-text mb-3">Past Broadcasts</h2>
              <div className="divide-y divide-border/60">
                {announcements.map((ann) => (
                  <div key={ann.id} className="py-3 flex items-center justify-between gap-4 font-ui">
                    <div>
                      <h4 className="font-semibold text-[14px] text-text">{ann.subject}</h4>
                      <p className="text-[12px] text-muted line-clamp-1">{ann.description}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 size={11} /> {ann.recipient_count} sent
                      </span>
                      <p className="text-[10.5px] text-muted mt-0.5">
                        {new Date(ann.created_at).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
