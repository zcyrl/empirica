import { useState, useRef, useEffect, type ChangeEvent, type FormEvent } from 'react'
import {
  User,
  Mail,
  Lock,
  Trash2,
  Camera,
  Edit2,
  X,
  Calendar,
  Layers,
  GraduationCap,
  Flame,
  ShieldCheck,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Copy,
  Eye,
  EyeOff,
  Bell,
  Loader2,
  LayoutTemplate,
} from 'lucide-react'
import { useAuthStore, isTeacher, isTherapist } from '../store/authStore'
import { useHideEmail } from '../store/emailPrivacyStore'
import { useToastStore } from '../store/toastStore'
import { processAvatarImage, processBannerImage } from '../lib/imageUtils'
import { maskEmail } from '../lib/maskEmail'
import { api } from '../lib/api'
import { cn } from '../lib/cn'
import DefaultBannerPicker from '../components/DefaultBannerPicker'
import type { DefaultBanner } from '../data/defaultBanners'
import type { Overview } from '../lib/types'

export default function ProfilePage() {
  const { user, updateProfile, changePassword, deleteAccount } = useAuthStore()
  const canBanner = isTeacher(user) || isTherapist(user)
  const push = useToastStore((s) => s.push)

  const [overview, setOverview] = useState<Overview | null>(null)
  const { hideEmail, setHideEmail, toggleHideEmail } = useHideEmail()

  // File refs
  const fileInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)

  // Uploading state
  const [isUploadingBanner, setIsUploadingBanner] = useState(false)
  const [pickingBanner, setPickingBanner] = useState(false)
  const [isUploadingPfp, setIsUploadingPfp] = useState(false)
  const [idCopied, setIdCopied] = useState(false)

  const copyStudentCode = async () => {
    if (!user?.studentCode) return
    try {
      await navigator.clipboard.writeText(user.studentCode)
      setIdCopied(true)
      window.setTimeout(() => setIdCopied(false), 1800)
    } catch {
      push('Could not copy your ID.', 'err')
    }
  }

  // Edit personal info state
  const [isEditingInfo, setIsEditingInfo] = useState(false)
  const [firstName, setFirstName] = useState(user?.firstName || '')
  const [middleName, setMiddleName] = useState(user?.middleName || '')
  const [lastName, setLastName] = useState(user?.lastName || '')
  const [displayName, setDisplayName] = useState(user?.displayName || '')
  const [savingInfo, setSavingInfo] = useState(false)

  // Password change state
  const [isChangingPass, setIsChangingPass] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPass, setSavingPass] = useState(false)
  const [passError, setPassError] = useState('')

  // Delete account modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deletePass, setDeletePass] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  // Newsletter toggle
  const [newsletterOptIn, setNewsletterOptIn] = useState(user?.newsletterOptIn !== false)
  const [savingNewsletter, setSavingNewsletter] = useState(false)

  // Fetch overview stats
  useEffect(() => {
    api<Overview>('/api/me/overview')
      .then(setOverview)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName || '')
      setMiddleName(user.middleName || '')
      setLastName(user.lastName || '')
      setDisplayName(user.displayName || '')
      setNewsletterOptIn(user.newsletterOptIn !== false)
    }
  }, [user])

  // Get user initials
  const initials = (() => {
    if (user?.firstName && user?.lastName) {
      return `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase()
    }
    if (user?.firstName) return user.firstName.slice(0, 2).toUpperCase()
    if (user?.displayName) return user.displayName.slice(0, 2).toUpperCase()
    if (user?.email) return user.email.slice(0, 2).toUpperCase()
    return 'EP'
  })()

  // Format member since date
  const memberSinceFormatted = (() => {
    if (!user?.createdAt) return 'October 2026'
    try {
      const ts = typeof user.createdAt === 'string' ? Date.parse(user.createdAt) : user.createdAt
      const date = new Date(ts)
      return date.toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    } catch {
      return 'October 2026'
    }
  })()

  const fullName =
    [user?.firstName, user?.middleName, user?.lastName].filter(Boolean).join(' ') ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Student'
  const effectiveDisplayName = user?.displayName || fullName

  // Avatar upload handler
  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setIsUploadingPfp(true)
      const processed = await processAvatarImage(file)
      await updateProfile({ avatarUrl: processed.dataUrl })
      push(`Profile picture updated (${processed.width}x${processed.height}) ✓`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to process avatar'
      push(msg, 'err')
    } finally {
      setIsUploadingPfp(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // Remove avatar
  const handleRemoveAvatar = async () => {
    try {
      await updateProfile({ avatarUrl: null })
      push('Profile picture removed.')
    } catch {
      push('Failed to remove avatar', 'err')
    }
  }

  // Banner upload handler
  const handleBannerFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setIsUploadingBanner(true)
      const processed = await processBannerImage(file)
      await updateProfile({ bannerUrl: processed.dataUrl })
      push(`Profile banner updated (${processed.width}x${processed.height}) ✓`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to process banner'
      push(msg, 'err')
    } finally {
      setIsUploadingBanner(false)
      if (bannerInputRef.current) bannerInputRef.current.value = ''
    }
  }

  // Pick one of the default subject banners
  const handlePickBanner = async (banner: DefaultBanner) => {
    setPickingBanner(false)
    try {
      setIsUploadingBanner(true)
      await updateProfile({ bannerUrl: banner.url })
      push(`Profile banner set to ${banner.name} ${banner.code} ✓`)
    } catch (err: unknown) {
      push(err instanceof Error ? err.message : 'Failed to set banner', 'err')
    } finally {
      setIsUploadingBanner(false)
    }
  }

  // Remove banner
  const handleRemoveBanner = async () => {
    try {
      await updateProfile({ bannerUrl: null })
      push('Profile banner removed.')
    } catch {
      push('Failed to remove banner', 'err')
    }
  }

  // Save personal info
  const handleSaveInfo = async (e: FormEvent) => {
    e.preventDefault()
    try {
      setSavingInfo(true)
      await updateProfile({
        firstName: firstName.trim() || undefined,
        middleName: middleName.trim() || undefined,
        lastName: lastName.trim() || undefined,
        displayName: displayName.trim() || undefined,
      })
      setIsEditingInfo(false)
      push('Personal information updated ✓')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update info'
      push(msg, 'err')
    } finally {
      setSavingInfo(false)
    }
  }

  // Password change
  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault()
    setPassError('')

    if (newPassword.length < 8) {
      setPassError('New password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPassError('Passwords do not match.')
      return
    }

    try {
      setSavingPass(true)
      await changePassword(currentPassword, newPassword)
      push('Password updated successfully ✓')
      setIsChangingPass(false)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update password'
      setPassError(msg)
    } finally {
      setSavingPass(false)
    }
  }

  // Delete account
  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault()
    setDeleteError('')
    if (!deletePass) {
      setDeleteError('Please enter your password.')
      return
    }

    try {
      setIsDeleting(true)
      await deleteAccount(deletePass)
      push('Account permanently deleted.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete account'
      setDeleteError(msg)
      setIsDeleting(false)
    }
  }

  // Toggle newsletter opt-in
  const handleToggleNewsletter = async () => {
    const next = !newsletterOptIn
    setNewsletterOptIn(next)
    setSavingNewsletter(true)
    try {
      await updateProfile({ newsletterOptIn: next })
      push(next ? 'Subscribed to features and tips ✓' : 'Unsubscribed from email updates')
    } catch {
      setNewsletterOptIn(!next)
      push('Failed to update email preferences', 'err')
    } finally {
      setSavingNewsletter(false)
    }
  }

  // Export JSON backup
  const handleExportJSON = async () => {
    try {
      const data = await api('/api/auth/export-data')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `empirica-backup-${user?.email || 'user'}-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      push('Data backup downloaded ✓')
    } catch {
      push('Failed to export data', 'err')
    }
  }

  // Export CSV
  const handleExportCSV = async () => {
    try {
      const history = await api<Array<{ id: number; title: string; courseName: string; completedAt: number }>>(
        '/api/me/history',
      )
      let csv = 'ID,Lesson Title,Course Name,Completed Date\n'
      for (const row of history || []) {
        csv += `"${row.id}","${row.title.replace(/"/g, '""')}","${row.courseName.replace(/"/g, '""')}","${new Date(row.completedAt).toISOString()}"\n`
      }
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `empirica-learning-history-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      push('Learning history exported as CSV ✓')
    } catch {
      push('Failed to export CSV', 'err')
    }
  }

  return (
    <div className="animate-fade-up mx-auto max-w-4xl space-y-6 pb-16">
      {/* Page Header */}
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">Profile Settings</h1>
        <p className="font-ui text-[13.5px] text-muted">Manage your account information and preferences</p>
      </header>

      {/* Hero profile card. Custom banners: teachers, therapists and admins. */}
      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-xs">
        {/* Banner Graphic Header */}
        <div className="relative h-36 sm:h-52 w-full overflow-hidden bg-gradient-to-r from-amber-600/90 via-amber-700 to-amber-900 group">
          {user?.bannerUrl ? (
            <img
              src={user.bannerUrl}
              alt="Profile Banner"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.01]"
            />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-white/15 to-transparent" />
          )}

          {/* Banner Controls (Top Right Overlay) — teachers, therapists and admins only */}
          {canBanner && (
          <div className="absolute top-3 right-3 flex items-center gap-2 z-10">
            <button
              type="button"
              onClick={() => bannerInputRef.current?.click()}
              disabled={isUploadingBanner}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-md hover:bg-black/80 transition-all cursor-pointer shadow-sm disabled:opacity-50"
              title="Upload custom banner (max 1080p · 10MB)"
            >
              <Camera size={13} />
              <span>{isUploadingBanner ? 'Uploading...' : user?.bannerUrl ? 'Upload' : 'Upload Banner'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPickingBanner(true)}
              disabled={isUploadingBanner}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-black/60 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-md hover:bg-black/80 transition-all cursor-pointer shadow-sm disabled:opacity-50"
              title="Choose one of the subject banners"
            >
              <LayoutTemplate size={13} />
              <span>Choose</span>
            </button>
            {user?.bannerUrl && (
              <button
                type="button"
                onClick={handleRemoveBanner}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/20 bg-black/60 text-white/85 backdrop-blur-md hover:bg-red-500/80 hover:text-white transition-all cursor-pointer shadow-sm"
                title="Remove banner image"
              >
                <X size={14} />
              </button>
            )}
          </div>
          )}

          {pickingBanner && (
            <DefaultBannerPicker
              selectedUrl={user?.bannerUrl}
              onPick={(b) => void handlePickBanner(b)}
              onClose={() => setPickingBanner(false)}
            />
          )}

          {/* Hidden Banner File Input */}
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleBannerFile}
            className="hidden"
          />
        </div>

        {/* Profile Card Body */}
        <div className="px-5 pb-5 sm:px-6 sm:pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            {/* Left side: Avatar + User Details */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-5">
              {/* Avatar circle - overlaps banner */}
              <div className="relative group -mt-12 sm:-mt-16 shrink-0 self-start">
                <div className="relative flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center rounded-full border-4 border-surface bg-surface shadow-xl overflow-hidden ring-1 ring-border/40">
                  {user?.avatarUrl ? (
                    <img src={user.avatarUrl} alt={fullName} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-500/20 to-accent/30">
                      <span className="text-2xl sm:text-3xl font-extrabold text-accent">{initials}</span>
                    </div>
                  )}

                  {/* Camera Hover Overlay */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingPfp}
                    className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer backdrop-blur-[2px]"
                    title="Change profile picture (max 1080p · 10MB)"
                  >
                    <Camera size={20} />
                    <span className="text-[10px] font-semibold mt-0.5">Upload</span>
                  </button>
                </div>

                {/* Hidden Avatar File Input */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarFile}
                  className="hidden"
                />

                {/* Small remove avatar button */}
                {user?.avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-muted hover:text-red-500 shadow-xs cursor-pointer"
                    title="Remove profile picture"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {/* Names & Member Since */}
              <div className="min-w-0 pt-2 sm:pt-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl sm:text-2xl font-bold text-text truncate">{fullName}</h2>
                  {user?.isAdmin ? (
                    <span className="font-ui rounded-full bg-accent/15 px-2 py-0.5 text-[10.5px] font-bold text-accent">
                      Admin
                    </span>
                  ) : user?.role === 'teacher' ? (
                    <span className="font-ui rounded-full bg-blue-500/15 px-2 py-0.5 text-[10.5px] font-bold text-blue-600 dark:text-blue-400">
                      Teacher
                    </span>
                  ) : (
                    <span className="font-ui rounded-full bg-surface-2 border border-border px-2 py-0.5 text-[10.5px] font-semibold text-muted">
                      Student
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 mt-0.5">
                  <p className="font-ui text-[13px] text-muted">{maskEmail(user?.email, hideEmail)}</p>
                  <button
                    type="button"
                    onClick={toggleHideEmail}
                    className="inline-flex items-center justify-center rounded p-1 text-muted hover:text-text hover:bg-surface-2 transition-colors cursor-pointer"
                    title={hideEmail ? 'Show email' : 'Hide email'}
                  >
                    {hideEmail ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                </div>

                <p className="font-ui text-[11.5px] text-muted/80 mt-0.5">
                  Display name: <span className="font-medium text-text">{effectiveDisplayName}</span>
                </p>

                <div className="mt-1.5 flex items-center gap-1.5 font-ui text-[11.5px] text-muted">
                  <Calendar size={12} />
                  <span>Member since {memberSinceFormatted}</span>
                </div>
              </div>
            </div>

            {/* Quick Stats Counters on the right */}
            <div className="flex items-center gap-6 border-t border-border/60 pt-3 sm:border-t-0 sm:pt-3 font-ui">
              <div className="text-center">
                <div className="flex items-center justify-center gap-1 text-lg font-bold text-text">
                  <Layers size={14} className="text-accent" />
                  {overview?.coursesEnrolled ?? 0}
                </div>
                <div className="text-[11px] text-muted uppercase tracking-wider font-semibold">Courses</div>
              </div>
              <div className="text-center">
                <div className="flex items-center justify-center gap-1 text-lg font-bold text-text">
                  <GraduationCap size={15} className="text-accent" />
                  {overview?.lessonsFinished ?? 0}
                </div>
                <div className="text-[11px] text-muted uppercase tracking-wider font-semibold">Lessons</div>
              </div>
              <div className="text-center">
                <div className="flex items-center justify-center gap-1 text-lg font-bold text-text">
                  <Flame size={14} className="text-amber-500" />
                  {overview?.streakDays ?? 0}d
                </div>
                <div className="text-[11px] text-muted uppercase tracking-wider font-semibold">Streak</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Settings Grid (Matching Image 3) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Card 1: Personal Information */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <User size={18} />
                </div>
                <div>
                  <h3 className="font-semibold text-[15px] text-text">Personal Information</h3>
                  <p className="font-ui text-[12px] text-muted">Update your name and display preferences</p>
                </div>
              </div>
              {!isEditingInfo && (
                <button
                  type="button"
                  onClick={() => setIsEditingInfo(true)}
                  className="font-ui inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[12px] font-semibold text-accent hover:bg-accent-soft transition-colors cursor-pointer"
                >
                  <Edit2 size={12} /> Edit
                </button>
              )}
            </div>

            {isEditingInfo ? (
              <form onSubmit={handleSaveInfo} className="space-y-3 font-ui text-[13px]">
                <div>
                  <label className="block text-[11.5px] font-semibold text-muted mb-1">First Name</label>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-muted mb-1">
                    Middle Name <span className="text-muted/70 font-normal">(optional)</span>
                  </label>
                  <input
                    value={middleName}
                    onChange={(e) => setMiddleName(e.target.value)}
                    placeholder="e.g. Ahmed"
                    className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-muted mb-1">Last Name</label>
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-muted mb-1">
                    Display Name <span className="text-muted/70 font-normal">(optional nickname)</span>
                  </label>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Softbrick"
                    className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingInfo(false)}
                    className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-muted hover:bg-accent-soft cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingInfo}
                    className="rounded-lg bg-accent px-4 py-1.5 text-[12px] font-semibold text-bg hover:bg-accent-hover transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {savingInfo ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3 font-ui text-[13px] pt-1">
                <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted">First Name</span>
                  <span className="font-semibold text-text">{user?.firstName || '—'}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted">Middle Name</span>
                  <span className="font-semibold text-text">{user?.middleName || '—'}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                  <span className="text-muted">Last Name</span>
                  <span className="font-semibold text-text">{user?.lastName || '—'}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-muted">Display Name</span>
                  <span className="font-semibold text-text">{effectiveDisplayName}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Card 2: Email Address */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start gap-3 mb-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Mail size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-text">Email Address</h3>
                <p className="font-ui text-[12px] text-muted">Manage your email for login and sync</p>
              </div>
            </div>

            <div className="space-y-3 font-ui text-[13px] pt-1">
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <div className="flex items-center gap-1.5">
                  <span className="text-muted">Current Email</span>
                  <button
                    type="button"
                    onClick={toggleHideEmail}
                    className="inline-flex items-center justify-center rounded p-1 text-muted hover:text-text hover:bg-surface-2 transition-colors cursor-pointer"
                    title={hideEmail ? 'Show email' : 'Hide email'}
                  >
                    {hideEmail ? <Eye size={13} /> : <EyeOff size={13} />}
                  </button>
                </div>
                <span className="font-mono text-[12.5px] font-semibold text-text">
                  {maskEmail(user?.email, hideEmail)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-border/50">
                <span className="text-muted">User ID</span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="font-mono text-[12px] font-semibold text-text truncate">
                    {user?.studentCode || 'Assigned on next sign-in'}
                  </span>
                  {user?.studentCode && (
                    <button
                      type="button"
                      onClick={() => void copyStudentCode()}
                      className="inline-flex shrink-0 items-center justify-center rounded p-1 text-muted transition-colors hover:bg-surface-2 hover:text-text"
                      title="Copy ID"
                    >
                      {idCopied ? <CheckCircle2 size={13} /> : <Copy size={13} />}
                    </button>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-muted">Status</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck size={12} /> Active & Verified
                </span>
              </div>
            </div>
          </div>

          <p className="font-ui text-[11.5px] text-muted mt-4 border-t border-border/50 pt-3">
            All course updates, session links, and password reset notifications are routed to this verified address.
          </p>
        </section>

        {/* Card 3: Password & Security */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <Lock size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-text">Password</h3>
                <p className="font-ui text-[12px] text-muted">Keep your account secure with a strong password</p>
              </div>
            </div>

            {!isChangingPass && (
              <button
                type="button"
                onClick={() => {
                  setPassError('')
                  setIsChangingPass(true)
                }}
                className="font-ui inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[12px] font-semibold text-accent hover:bg-accent-soft transition-colors cursor-pointer"
              >
                Change
              </button>
            )}
          </div>

          {isChangingPass ? (
            <form onSubmit={handleChangePassword} className="space-y-3 font-ui text-[13px]">
              {passError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">
                  {passError}
                </div>
              )}
              <div>
                <label className="block text-[11.5px] font-semibold text-muted mb-1">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  autoFocus
                  className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-muted mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-muted mb-1">Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-border bg-bg px-3 py-1.5 text-text outline-none focus:border-accent"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsChangingPass(false)}
                  className="rounded-lg px-3 py-1.5 text-[12px] font-semibold text-muted hover:bg-accent-soft cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPass}
                  className="rounded-lg bg-accent px-4 py-1.5 text-[12px] font-semibold text-bg hover:bg-accent-hover transition-colors cursor-pointer disabled:opacity-60"
                >
                  {savingPass ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between py-1.5 font-ui text-[13px]">
              <span className="text-muted">Password</span>
              <span className="font-mono text-muted tracking-widest">••••••••••••</span>
            </div>
          )}
        </section>

        {/* Card 4: Data Backup & Portability */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start gap-3 mb-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Download size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-text">Data Backup & Portability</h3>
                <p className="font-ui text-[12px] text-muted">Export your full study logs or restore an existing backup</p>
              </div>
            </div>

            <p className="font-ui text-[12px] leading-relaxed text-muted mt-2">
              Export your enrolled courses, lesson progress, and history as JSON or CSV spreadsheets. Your data belongs to you and is always portable.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-border/60 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-surface-2 transition-colors cursor-pointer"
              title="Export learning history as CSV spreadsheet"
            >
              <FileSpreadsheet size={13} className="text-emerald-500" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportJSON}
              className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-text hover:bg-surface-2 transition-colors cursor-pointer"
              title="Download full backup as JSON"
            >
              <Download size={13} className="text-accent" />
              Export JSON
            </button>
          </div>
        </section>

        {/* Card 5: Permanent Delete */}
        <section className="rounded-2xl border border-red-500/30 bg-red-500/5 p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start gap-3 mb-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-500">
                <Trash2 size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-red-500">Permanent Delete</h3>
                <p className="font-ui text-[12px] text-muted">Permanently delete your account and all data</p>
              </div>
            </div>

            <p className="font-ui text-[12px] leading-relaxed text-muted mt-2">
              Once you delete your account, all of your data will be permanently removed. This includes all your
              enrolled courses, progress, assignments, and streak.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-red-500/20 flex justify-end">
            <button
              type="button"
              onClick={() => {
                setDeleteError('')
                setDeletePass('')
                setShowDeleteModal(true)
              }}
              className="font-ui inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-red-500 hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
            >
              <Trash2 size={13} />
              Permanent Delete
            </button>
          </div>
        </section>

        {/* Card 6: Email Preferences / Resend Updates */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start gap-3 mb-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-accent">
                <Bell size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-text">Email Features & Updates</h3>
                <p className="font-ui text-[12px] text-muted">Manage announcement notifications</p>
              </div>
            </div>

            <p className="font-ui text-[12px] leading-relaxed text-muted mt-2">
              Receive notifications about new feature launches, IGCSE exam tips, and announcements directly in your inbox.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-border/50 font-ui text-[13px] flex items-center justify-between">
            <span className="text-text font-medium text-[12.5px]">Email me new features and tips</span>
            <button
              type="button"
              role="switch"
              aria-checked={newsletterOptIn}
              disabled={savingNewsletter}
              onClick={handleToggleNewsletter}
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out focus:outline-hidden disabled:opacity-50',
                newsletterOptIn ? 'bg-accent' : 'bg-surface-2 border border-border',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none inline-block h-4 w-4 transform rounded-full shadow-xs transition duration-200 ease-in-out',
                  newsletterOptIn ? 'translate-x-4 bg-white' : 'translate-x-0 bg-white/80 dark:bg-muted/70',
                )}
              />
            </button>
          </div>
        </section>

        {/* Card 7: Legal */}
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-start gap-3 mb-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-[15px] text-text">Legal &amp; privacy</h3>
                <p className="font-ui text-[12px] text-muted">How Empirica protects your account and data</p>
              </div>
            </div>

            <p className="font-ui text-[12px] leading-relaxed text-muted mt-2">
              Read the rules for courses, live classes and therapy, including our zero-tolerance
              policy on lesson and account sharing.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-border/50 flex flex-wrap gap-2">
            <a
              href="/terms/"
              target="_blank"
              rel="noopener"
              className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12.5px] font-semibold text-text transition-colors hover:border-accent hover:text-accent"
            >
              Terms of Service
            </a>
            <a
              href="/privacy/"
              target="_blank"
              rel="noopener"
              className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12.5px] font-semibold text-text transition-colors hover:border-accent hover:text-accent"
            >
              Privacy Policy
            </a>
          </div>
        </section>
      </div>

      {/* Delete Account Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-surface p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-red-500 mb-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/15">
                <Trash2 size={20} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-text">Delete Account</h3>
                <p className="text-[12px] text-muted">This action is permanent and cannot be undone.</p>
              </div>
            </div>

            {deleteError && (
              <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-[12px] text-red-400">
                {deleteError}
              </div>
            )}

            <form onSubmit={handleDeleteAccount} className="space-y-4 font-ui">
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">
                  Enter your password to confirm
                </label>
                <input
                  type="password"
                  value={deletePass}
                  onChange={(e) => setDeletePass(e.target.value)}
                  required
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-[13.5px] text-text outline-none focus:border-red-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="rounded-lg px-4 py-2 text-[13px] font-semibold text-muted hover:bg-accent-soft cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeleting}
                  className="rounded-lg bg-red-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                >
                  {isDeleting && <Loader2 size={14} className="animate-spin" />}
                  <span>{isDeleting ? 'Deleting…' : 'Permanently Delete'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
