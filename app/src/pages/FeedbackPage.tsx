import { useState, useEffect, useMemo, type FormEvent } from 'react'
import {
  Plus,
  Search,
  MessageSquare,
  Sparkles,
  Lightbulb,
  Bug,
  HelpCircle,
  BookOpen,
  ArrowUp,
  Loader2,
  X,
  Star,
  GraduationCap,
  Globe,
  School,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'
import Turnstile from '../components/Turnstile'
import type { FeedbackItem, FeedbackCategory, TeacherInfo } from '../lib/types'

const CATEGORIES: {
  id: FeedbackCategory | 'All'
  label: string
  icon: typeof Lightbulb
  desc: string
}[] = [
  { id: 'All', label: 'All', icon: Sparkles, desc: 'All submissions' },
  { id: 'Feature', label: 'Feature Idea', icon: Lightbulb, desc: 'Platform improvements & tools' },
  { id: 'Course', label: 'Course & Syllabus', icon: BookOpen, desc: 'Lessons, materials, revision' },
  { id: 'Bug', label: 'Report a Bug', icon: Bug, desc: 'Technical glitch or UI issue' },
  { id: 'Question', label: 'General Question', icon: HelpCircle, desc: 'Inquiries & suggestions' },
]

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  if (diffHours < 1) return 'Just now'
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

export default function FeedbackPage() {
  const { user } = useAuthStore()
  const push = useToastStore((s) => s.push)

  // Submissions state
  const [submissions, setSubmissions] = useState<FeedbackItem[]>([])
  const [teachers, setTeachers] = useState<TeacherInfo[]>([])
  const [loading, setLoading] = useState(true)

  // Filter state
  const [activeCategory, setActiveCategory] = useState<FeedbackCategory | 'All'>('All')
  const [searchQuery, setSearchQuery] = useState('')

  // Local upvote tracker
  const [votedIds, setVotedIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('empirica_upvoted_feedback')
      return stored ? new Set(JSON.parse(stored)) : new Set()
    } catch {
      return new Set()
    }
  })

  // Modal form states
  const [showModal, setShowModal] = useState(false)
  const [targetType, setTargetType] = useState<'platform' | 'teacher'>('platform')
  const [targetTeacher, setTargetTeacher] = useState('')
  const [category, setCategory] = useState<FeedbackCategory>('Feature')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState<number>(5)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileKey, setTurnstileKey] = useState(0)

  // Teacher room application CAPTCHA / honeypot
  const [roomHoneypot, setRoomHoneypot] = useState('')
  const [roomTurnstileToken, setRoomTurnstileToken] = useState('')
  const [roomTurnstileKey, setRoomTurnstileKey] = useState(0)

  // Teacher room application
  const [showRoomModal, setShowRoomModal] = useState(false)
  const [roomForm, setRoomForm] = useState({
    teacherName: '',
    headline: '',
    subjects: '',
    experience: '',
    bio: '',
    avatarUrl: '',
    message: '',
  })
  const [roomBusy, setRoomBusy] = useState(false)
  const [myRequest, setMyRequest] = useState<{
    id: number
    type: string
    status: string
    reviewNote: string | null
    createdAt: number
  } | null>(null)

  useEffect(() => {
    api<{ id: number; type: string; status: string; reviewNote: string | null; createdAt: number }[]>('/api/me/feedback')
      .then((rows) => setMyRequest(rows.find((r) => r.type === 'room_request') ?? null))
      .catch(() => setMyRequest(null))
  }, [])

  // Load submissions & teachers
  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true)
        const [feedbackData, teachersData] = await Promise.all([
          api<FeedbackItem[]>('/api/feedback').catch(() => []),
          api<TeacherInfo[]>('/api/teachers/list').catch(() => []),
        ])
        setSubmissions(feedbackData || [])
        setTeachers(teachersData || [])
        if (teachersData && teachersData.length > 0) {
          setTargetTeacher(teachersData[0].name)
        }
      } finally {
        setLoading(false)
      }
    }
    void loadData()
  }, [])

  // Upvote feedback
  const handleUpvote = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (votedIds.has(id)) {
      push('You already upvoted this item!')
      return
    }

    setSubmissions((prev) =>
      prev.map((item) => (item.id === id ? { ...item, upvotes: (item.upvotes || 0) + 1 } : item)),
    )
    const newVoted = new Set(votedIds).add(id)
    setVotedIds(newVoted)

    try {
      localStorage.setItem('empirica_upvoted_feedback', JSON.stringify([...newVoted]))
      await api('/api/feedback/upvote', {
        method: 'POST',
        body: JSON.stringify({ id }),
      })
      push('Upvote recorded! ▲')
    } catch {
      // silently proceed
    }
  }

  // Submit feedback
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !message.trim()) {
      push('Please enter a subject and message.', 'err')
      return
    }
    if (message.trim().length > 1000) {
      push('Feedback must be 1000 characters or fewer.', 'err')
      return
    }
    if (!turnstileToken) {
      push('Please complete the CAPTCHA challenge.', 'err')
      return
    }

    try {
      setIsSubmitting(true)
      const res = await api<{ ok: boolean; id: string | number }>('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetTeacher: targetType === 'teacher' ? targetTeacher : null,
          category,
          subject: subject.trim(),
          message: message.trim(),
          rating,
          contact: user?.email,
          website: honeypot,
          turnstileToken,
        }),
      })

      const newItem: FeedbackItem = {
        id: String(res.id || Date.now()),
        targetType,
        targetTeacher: targetType === 'teacher' ? targetTeacher : null,
        category,
        subject: subject.trim(),
        message: message.trim(),
        rating,
        upvotes: 1,
        status: 'Under Review',
        createdAt: Date.now(),
        authorName: user?.displayName || user?.firstName || 'Student',
        authorAvatar: user?.avatarUrl,
      }

      setSubmissions((prev) => [newItem, ...prev])
      push('Feedback submitted directly to priority queue ✓')
      setShowModal(false)
      setSubject('')
      setMessage('')
      setHoneypot('')
      setTurnstileToken('')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to submit'
      push(msg, 'err')
      setTurnstileToken('')
      setTurnstileKey((key) => key + 1)
    } finally {
      setIsSubmitting(false)
    }
  }

  // Submit a teacher room application
  const submitRoomRequest = async (e: FormEvent) => {
    e.preventDefault()
    if (!roomForm.teacherName.trim()) {
      push('Tell us your name as it should appear in your room.', 'err')
      return
    }
    if (!roomTurnstileToken) {
      push('Please complete the CAPTCHA challenge.', 'err')
      return
    }
    setRoomBusy(true)
    try {
      await api('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          type: 'room_request',
          ...roomForm,
          website: roomHoneypot,
          turnstileToken: roomTurnstileToken,
        }),
      })
      push('Room request submitted — we review applications within 24 hours ✓')
      setShowRoomModal(false)
      setRoomHoneypot('')
      setRoomTurnstileToken('')
      setMyRequest({ id: Date.now(), type: 'room_request', status: 'pending', reviewNote: null, createdAt: Date.now() })
    } catch (err: unknown) {
      push(err instanceof Error ? err.message : 'Failed to submit request', 'err')
      setRoomTurnstileToken('')
      setRoomTurnstileKey((key) => key + 1)
    } finally {
      setRoomBusy(false)
    }
  }

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: submissions.length }
    for (const s of submissions) {
      counts[s.category] = (counts[s.category] || 0) + 1
    }
    return counts
  }, [submissions])

  // Filtered submissions
  const filteredSubmissions = useMemo(() => {
    return submissions.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false
      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase()
      return (
        item.subject.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.targetTeacher && item.targetTeacher.toLowerCase().includes(q))
      )
    })
  }, [submissions, activeCategory, searchQuery])

  const categoryBadge = (cat: string) => {
    switch (cat) {
      case 'Feature':
        return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
      case 'Course':
        return 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300'
      case 'Bug':
        return 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
      default:
        return 'border-border bg-surface-2 text-muted'
    }
  }

  return (
    <div className="animate-fade-up mx-auto max-w-5xl space-y-6 pb-20">
      {/* ── Page Header & Action CTA (Matching Image 4) ─────────────────────────── */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">Feedback & Community</h1>
          <p className="font-ui text-[13.5px] text-muted">
            Request features, suggest improvements, or report issues directly to the team or your teachers
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="font-ui inline-flex items-center gap-1.5 self-start sm:self-auto rounded-xl bg-accent px-4 py-2.5 text-[13px] font-bold text-white dark:text-bg hover:bg-accent-hover transition-all shadow-sm cursor-pointer"
        >
          <Plus size={15} />
          <span>Submit Feedback</span>
        </button>
      </header>

      {/* ── Teacher Room invitation / application status ─────────────────── */}
      {(!user || (user.role !== 'teacher' && user.role !== 'therapist' && !user.isAdmin)) && (
        <section className="rounded-2xl border border-accent/40 bg-accent/5 p-4 sm:p-5 shadow-xs">
          {myRequest ? (
            <div className="flex items-start gap-3">
              {myRequest.status === 'pending' ? (
                <Clock size={18} className="text-accent mt-0.5 shrink-0" />
              ) : myRequest.status === 'approved' ? (
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />
              ) : (
                <X size={18} className="mt-0.5 shrink-0 text-red-500" />
              )}
              <div>
                <h2 className="text-[15px] font-bold text-text">
                  Teacher Room request ·{' '}
                  <span className="capitalize">{myRequest.status === 'pending' ? 'Under review' : myRequest.status}</span>
                </h2>
                <p className="font-ui text-[13px] text-muted leading-relaxed mt-0.5">
                  {myRequest.status === 'pending' &&
                    'We are reviewing your application. You will be notified once you can pick a room plan.'}
                  {myRequest.status === 'approved' &&
                    'Approved! Head to your Teacher Portal to choose a plan and set up your room.'}
                  {myRequest.status === 'rejected' &&
                    (myRequest.reviewNote || 'This application was not approved. You can reply here with more details.')}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="bg-accent/15 text-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                  <School size={19} />
                </div>
                <div>
                  <h2 className="text-[15px] font-bold text-text">Become a teacher — request your own room</h2>
                  <p className="font-ui text-[13px] text-muted leading-relaxed mt-0.5 max-w-xl">
                    Every teacher gets a private Room with its own portal: your courses, your lessons,
                    your students — invisible to other teachers. Apply to host lessons and contribute to Empirica.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRoomModal(true)}
                className="font-ui shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-accent/50 bg-accent/10 px-4 py-2.5 text-[13px] font-bold text-accent hover:bg-accent/20 transition-colors cursor-pointer"
              >
                <School size={15} /> Request a Room
              </button>
            </div>
          )}
        </section>
      )}

      {/* ── Direct Developer Pipeline Status Banner (Matching Image 4) ─────────── */}
      <section className="rounded-2xl border border-border bg-surface/90 dark:bg-surface/75 p-4 sm:p-5 shadow-xs backdrop-blur-md">
        <div className="flex items-center gap-3">
          {/* Active pulse status indicator */}
          <div className="relative flex h-3 w-3 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
          </div>

          <div>
            <h2 className="text-[15px] font-bold text-text flex items-center gap-2">
              Direct Developer Pipeline
            </h2>
            <p className="font-ui text-[13px] text-muted leading-relaxed mt-0.5 max-w-2xl">
              Every submission is routed directly to our priority development queue and instructor inbox. Expect updates or responses within 24 hours.
            </p>
          </div>
        </div>
      </section>

      {/* ── Dynamic Search & Category Filters (When submissions exist) ── */}
      {submissions.length > 0 && (
        <div className="space-y-3">
          {/* Search bar */}
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search community submissions by keyword, teacher, or topic..."
              className="font-ui w-full rounded-xl border border-border bg-surface pl-9 pr-9 py-2.5 text-[14px] text-text placeholder:text-muted outline-none transition-colors focus:border-accent"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-text cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon
              const isSelected = activeCategory === cat.id
              const count = categoryCounts[cat.id] || 0

              return (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={cn(
                    'font-ui inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-all',
                    isSelected
                      ? 'bg-accent font-semibold text-white dark:text-bg shadow-sm'
                      : 'border border-border bg-surface text-muted hover:border-accent/40 hover:text-text',
                  )}
                >
                  <Icon size={14} />
                  <span>{cat.label}</span>
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                      isSelected ? 'bg-black/20 text-white dark:text-bg' : 'bg-surface-2 text-muted',
                    )}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Submissions Grid / Empty State (Matching Image 4) ────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-center font-ui text-[14px] text-muted">
          <Loader2 size={24} className="animate-spin text-accent mr-2" />
          <span>Loading feedback submissions...</span>
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border border-dashed border-border bg-surface/50 p-12 text-center shadow-xs backdrop-blur-md">
          {/* Translucent message bubble with glow */}
          <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/15 text-accent shadow-[0_0_24px_rgba(228,155,92,0.25)]">
            <MessageSquare size={30} />
          </div>

          <h3 className="text-xl font-bold text-text">No submissions yet</h3>
          <p className="font-ui mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-muted">
            Have a course request, spotted an issue, or have an idea to make Empirica better? Let us know!
          </p>

          <div className="mt-6">
            <button
              onClick={() => setShowModal(true)}
              className="font-ui inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-[13.5px] font-bold text-white dark:text-bg hover:bg-accent-hover transition-all shadow-md cursor-pointer"
            >
              <Plus size={15} />
              <span>Submit Feedback</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSubmissions.map((item) => {
            const hasVoted = votedIds.has(item.id)

            return (
              <div
                key={item.id}
                className="group flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-xl border border-border bg-surface/90 dark:bg-surface/75 p-4 shadow-xs backdrop-blur-md transition-all hover:border-accent/40"
              >
                {/* Left: Upvote Pill */}
                <button
                  type="button"
                  onClick={(e) => handleUpvote(item.id, e)}
                  className={cn(
                    'font-ui flex sm:flex-col items-center justify-center gap-1 rounded-xl border px-3 py-1.5 sm:w-12 transition-all cursor-pointer select-none',
                    hasVoted
                      ? 'border-accent bg-accent/15 text-accent font-bold'
                      : 'border-border bg-bg/80 text-muted hover:border-accent/60 hover:text-accent',
                  )}
                  title="Upvote this submission"
                >
                  <ArrowUp size={14} className={hasVoted ? 'stroke-[2.5]' : ''} />
                  <span className="font-mono text-[12px]">{item.upvotes ?? 1}</span>
                </button>

                {/* Center: Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span
                      className={cn(
                        'font-ui rounded-md border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider',
                        categoryBadge(item.category),
                      )}
                    >
                      {item.category}
                    </span>

                    {item.targetType === 'teacher' && item.targetTeacher ? (
                      <span className="font-ui inline-flex items-center gap-1 rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-purple-600 dark:text-purple-300">
                        <GraduationCap size={11} />
                        To: {item.targetTeacher}
                      </span>
                    ) : (
                      <span className="font-ui inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <Globe size={11} />
                        Website
                      </span>
                    )}

                    <span className="font-ui text-[11px] text-muted">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>

                  <h3 className="font-semibold text-[15px] text-text">{item.subject}</h3>
                  <p className="font-ui mt-1 text-[13px] leading-relaxed text-muted line-clamp-3">
                    {item.message}
                  </p>
                </div>

                {/* Right: Status badge */}
                <div className="shrink-0 self-start sm:self-center">
                  <span className="font-ui inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                    {item.status || 'Under Review'}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Submit Feedback Modal ────────────────────────────────────────────── */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-lg font-bold text-text">Submit Feedback</h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-muted hover:text-text hover:bg-surface-2 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4 font-ui">
              {/* Target Selector: Platform vs Teacher */}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-2">
                  Who is this feedback for?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetType('platform')}
                    className={cn(
                      'flex items-center justify-center gap-2 rounded-xl border p-2.5 text-[13px] font-semibold transition-all cursor-pointer',
                      targetType === 'platform'
                        ? 'border-accent bg-accent/15 text-accent shadow-xs'
                        : 'border-border bg-bg text-muted hover:border-accent/40 hover:text-text',
                    )}
                  >
                    <Globe size={15} />
                    <span>The Website</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetType('teacher')}
                    className={cn(
                      'flex items-center justify-center gap-2 rounded-xl border p-2.5 text-[13px] font-semibold transition-all cursor-pointer',
                      targetType === 'teacher'
                        ? 'border-accent bg-accent/15 text-accent shadow-xs'
                        : 'border-border bg-bg text-muted hover:border-accent/40 hover:text-text',
                    )}
                  >
                    <GraduationCap size={15} />
                    <span>A Specific Teacher</span>
                  </button>
                </div>
              </div>

              {/* If Teacher, pick which teacher */}
              {targetType === 'teacher' && (
                <div className="animate-fade-in">
                  <label className="block text-[12px] font-semibold text-muted mb-1">
                    Select Teacher
                  </label>
                  <select
                    value={targetTeacher}
                    onChange={(e) => setTargetTeacher(e.target.value)}
                    className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent cursor-pointer"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name} {t.title ? `(${t.title})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Category */}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                  className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent cursor-pointer"
                >
                  <option value="Feature">Feature Idea</option>
                  <option value="Course">Course & Syllabus Feedback</option>
                  <option value="Bug">Bug Report</option>
                  <option value="Question">Question or Praise</option>
                </select>
              </div>

              {/* Subject */}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">Subject</label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Please add formula sheets before Chapter 4"
                  className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </div>

              {/* Message */}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">Details</label>
                <textarea
                  required
                  rows={4}
                  maxLength={1000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe your feedback, suggestion, or question in detail..."
                  className="w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent resize-none"
                />
                <p className="mt-1 text-right text-[10.5px] text-muted/70">
                  {message.length}/1000
                </p>
              </div>

              {/* Rating */}
              <div>
                <label className="block text-[12px] font-semibold text-muted mb-1">
                  Overall Rating (optional)
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className={cn(
                        'p-1 transition-colors cursor-pointer',
                        star <= rating ? 'text-amber-400' : 'text-muted/30 hover:text-muted/60',
                      )}
                    >
                      <Star size={20} fill={star <= rating ? 'currentColor' : 'none'} />
                    </button>
                  ))}
                  <span className="text-[12px] text-muted ml-2">{rating}/5 stars</span>
                </div>
              </div>

              {/* Honeypot — hidden from people, tempting for bots */}
              <div className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                <label>
                  Website
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </label>
              </div>

              <div className="rounded-xl border border-border bg-surface-2/60 px-3 py-3">
                <Turnstile
                  action="feedback"
                  resetKey={turnstileKey}
                  onToken={setTurnstileToken}
                  className="flex justify-center"
                />
                <p className="mt-1.5 text-center text-[10.5px] text-muted/70">
                  Protected by Cloudflare Turnstile
                </p>
              </div>

              {/* Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl px-4 py-2 text-[13px] font-semibold text-muted hover:bg-accent-soft cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-accent px-5 py-2 text-[13px] font-bold text-white dark:text-bg hover:bg-accent-hover transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                >
                  {isSubmitting && <Loader2 size={14} className="animate-spin" />}
                  <span>{isSubmitting ? 'Submitting…' : 'Submit Feedback'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ── Teacher Room application modal ───────────────────────────────────── */}
      {showRoomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in">
          <div className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h3 className="text-lg font-bold text-text">Request a Teacher Room</h3>
                <p className="font-ui text-[12px] text-muted">
                  Tell students who you are. We review every application before a room goes live.
                </p>
              </div>
              <button
                onClick={() => setShowRoomModal(false)}
                className="rounded-lg p-1 text-muted hover:text-text hover:bg-surface-2 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={submitRoomRequest} className="mt-4 space-y-4 font-ui">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[12px] font-semibold text-muted">
                  Your name (public)
                  <input
                    required
                    maxLength={120}
                    value={roomForm.teacherName}
                    onChange={(e) => setRoomForm({ ...roomForm, teacherName: e.target.value })}
                    placeholder="e.g. Mr. Ahmed Hassan"
                    className="mt-1 w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                  />
                </label>
                <label className="block text-[12px] font-semibold text-muted">
                  Headline
                  <input
                    maxLength={160}
                    value={roomForm.headline}
                    onChange={(e) => setRoomForm({ ...roomForm, headline: e.target.value })}
                    placeholder="e.g. IGCSE Chemistry · 12 years"
                    className="mt-1 w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                  />
                </label>
              </div>
              <label className="block text-[12px] font-semibold text-muted">
                Subjects you teach
                <input
                  maxLength={200}
                  value={roomForm.subjects}
                  onChange={(e) => setRoomForm({ ...roomForm, subjects: e.target.value })}
                  placeholder="Chemistry, Physics"
                  className="mt-1 w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </label>
              <label className="block text-[12px] font-semibold text-muted">
                Experience & qualifications
                <input
                  maxLength={600}
                  value={roomForm.experience}
                  onChange={(e) => setRoomForm({ ...roomForm, experience: e.target.value })}
                  placeholder="12 years teaching IGCSE, BSc Chemistry (Cairo University)"
                  className="mt-1 w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </label>
              <label className="block text-[12px] font-semibold text-muted">
                Profile picture URL (optional)
                <input
                  maxLength={500}
                  value={roomForm.avatarUrl}
                  onChange={(e) => setRoomForm({ ...roomForm, avatarUrl: e.target.value })}
                  placeholder="https://…"
                  className="mt-1 w-full rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </label>
              <label className="block text-[12px] font-semibold text-muted">
                About you
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={roomForm.bio}
                  onChange={(e) => setRoomForm({ ...roomForm, bio: e.target.value })}
                  placeholder="Teaching style, results, what students should expect…"
                  className="mt-1 w-full resize-none rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </label>
              <label className="block text-[12px] font-semibold text-muted">
                Why do you want to join Empirica? (optional)
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={roomForm.message}
                  onChange={(e) => setRoomForm({ ...roomForm, message: e.target.value })}
                  placeholder="Plans, ideas, what you can contribute…"
                  className="mt-1 w-full resize-none rounded-xl border border-border bg-bg px-3.5 py-2.5 text-[13.5px] text-text outline-none focus:border-accent"
                />
              </label>

              {/* Honeypot — hidden from people, tempting for bots */}
              <div className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                <label>
                  Website
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={roomHoneypot}
                    onChange={(e) => setRoomHoneypot(e.target.value)}
                  />
                </label>
              </div>

              <div className="rounded-xl border border-border bg-surface-2/60 px-3 py-3">
                <Turnstile
                  action="teacher_request"
                  resetKey={roomTurnstileKey}
                  onToken={setRoomTurnstileToken}
                  className="flex justify-center"
                />
                <p className="mt-1.5 text-center text-[10.5px] text-muted/70">
                  Protected by Cloudflare Turnstile
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowRoomModal(false)}
                  className="rounded-xl px-4 py-2 text-[13px] font-semibold text-muted hover:bg-accent-soft cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={roomBusy}
                  className="rounded-xl bg-accent px-5 py-2 text-[13px] font-bold text-white dark:text-bg hover:bg-accent-hover transition-colors cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                >
                  {roomBusy && <Loader2 size={14} className="animate-spin" />}
                  <span>{roomBusy ? 'Submitting…' : 'Submit application'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
