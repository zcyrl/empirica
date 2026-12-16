/**
 * Floating course studio used from the Teacher Room: a subject picker in the
 * Past Paper Tracker card style (with search + board/level filter) followed by
 * course details and a calendar-driven exam session picker. Also edits courses
 * in the same dialog.
 */
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  Plus,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import { useAuthStore } from '../store/authStore'
import { defaultBannerFor, isDefaultBannerUrl } from '../data/defaultBanners'
import DefaultBannerPicker from './DefaultBannerPicker'
import CourseSubjectPicker from './CourseSubjectPicker'
import ExamSessionCalendar from './ExamSessionCalendar'
import { processCourseBannerImage } from '../lib/imageUtils'
import { cn } from '../lib/cn'
import {
  formatEgp,
  formatEgpMinor,
  INSTALLMENT_INTERVALS,
  splitEgpAmounts,
} from '../lib/payments'
import {
  CATALOGUE_BOARDS,
  SYLLABUS_SEEDS,
  levelsForBoard,
  type Board,
  type Level,
  type LevelTag,
  type SyllabusSeed,
} from '../data/syllabusSeeds'
import { defaultExamSession, examSessionIssue } from '../lib/examSessions'
import {
  CATEGORY_ICONS,
  boardBadgeCls,
  levelBadgeCls,
  subjectCategoryFor,
} from '../lib/subjectTheme'
import type { EditableCourse } from './CourseCreateForm'

interface Props {
  mode: 'create' | 'edit'
  editCourse?: EditableCourse
  onClose: () => void
  onSaved: () => void
}

const normalizeBoard = (value: string | null | undefined): Board =>
  (CATALOGUE_BOARDS as string[]).includes(value ?? '') ? (value as Board) : CATALOGUE_BOARDS[0]

const normalizeLevel = (board: Board, value: string | null | undefined): LevelTag =>
  (levelsForBoard(board) as string[]).includes(value ?? '')
    ? (value as LevelTag)
    : (levelsForBoard(board)[0] ?? 'IGCSE')

const levelToCourseLevel = (level: LevelTag): Level =>
  level === 'IAL' || level === 'A-level' ? 'IAL' : 'OL'

function findCatalogueSubject(
  code: string | null | undefined,
  board: Board,
  level: LevelTag,
): SyllabusSeed | null {
  const normalized = (code ?? '').trim().toUpperCase()
  if (!normalized) return null
  return (
    SYLLABUS_SEEDS.find(
      (s) => s.code.toUpperCase() === normalized && s.board === board && s.levelTag === level,
    ) ??
    SYLLABUS_SEEDS.find((s) => s.code.toUpperCase() === normalized && s.board === board) ??
    SYLLABUS_SEEDS.find((s) => s.code.toUpperCase() === normalized) ??
    null
  )
}

function legacySubject(course: EditableCourse, board: Board, level: LevelTag): SyllabusSeed {
  return {
    name: course.subject,
    code: course.subjectCode ?? '',
    board,
    level: levelToCourseLevel(level),
    levelTag: level,
    category: subjectCategoryFor(course.subjectCode, course.subject) ?? 'Sciences',
    url: '',
    topics: [],
  }
}

export default function CourseStudioModal({ mode, editCourse, onClose, onSaved }: Props) {
  const editing = mode === 'edit' && Boolean(editCourse)
  const push = useToastStore((s) => s.push)
  const now = useMemo(() => new Date(), [])

  const editInit = useMemo(() => {
    if (!editing || !editCourse) return null
    const board = normalizeBoard(editCourse.board)
    const level = normalizeLevel(board, editCourse.level)
    const subject =
      findCatalogueSubject(editCourse.subjectCode, board, level) ?? legacySubject(editCourse, board, level)
    return { board, level, subject }
  }, [editing, editCourse])

  const [step, setStep] = useState<'subject' | 'details'>(() => (editInit ? 'details' : 'subject'))
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const [selectedSubject, setSelectedSubject] = useState<SyllabusSeed | null>(editInit?.subject ?? null)
  const [pickerSelection, setPickerSelection] = useState<SyllabusSeed | null>(editInit?.subject ?? null)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const closeTimer = useRef<number | null>(null)

  const [form, setForm] = useState(() => {
    const board = editInit?.board ?? CATALOGUE_BOARDS[0]
    const level = editInit?.level ?? normalizeLevel(board, null)
    return {
      name: editCourse?.name ?? '',
      board,
      level,
      subjectCode: editInit?.subject.code ?? '',
      examSession: editCourse?.examSession ?? defaultExamSession(now),
      price: editCourse?.price ? String(editCourse.price) : '',
      installments: Math.min(3, Math.max(1, editCourse?.installments || 1)),
      installmentIntervalDays: editCourse?.installmentIntervalDays || 30,
      description: editCourse?.description ?? '',
    }
  })

  const editAmounts = editCourse?.installmentAmountsMinor ?? []
  const editCustom = editAmounts.length > 1 && editAmounts.some((a) => a !== editAmounts[0])
  const [splitMode, setSplitMode] = useState<'equal' | 'custom'>(editCustom ? 'custom' : 'equal')
  const [customAmounts, setCustomAmounts] = useState<string[]>(
    editCustom ? [0, 1, 2].map((i) => (editAmounts[i] ? String(editAmounts[i] / 100) : '')) : ['', '', ''],
  )

  const [bannerUrl, setBannerUrl] = useState<string | null>(editCourse?.bannerUrl ?? null)
  /** Only send the cover when it changed (it can be a large data URL). */
  const [bannerChanged, setBannerChanged] = useState(false)
  const [bannerMode, setBannerMode] = useState<'auto' | 'custom' | 'none'>(() => {
    if (!editCourse) return 'auto'
    if (!editCourse.bannerUrl) return 'none'
    if (isDefaultBannerUrl(editCourse.bannerUrl)) return 'auto'
    return 'custom'
  })
  const bannerModeRef = useRef(bannerMode)
  bannerModeRef.current = bannerMode
  const [bannerZoomOpen, setBannerZoomOpen] = useState(false)
  const [pickingBanner, setPickingBanner] = useState(false)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const bannerInput = useRef<HTMLInputElement>(null)

  const subjectBanner = defaultBannerFor(selectedSubject?.code)
  const defaultCourseName = selectedSubject
    ? selectedSubject.code
      ? `${selectedSubject.name} - ${selectedSubject.code}`
      : selectedSubject.name
    : ''

  const prevSubjectCodeRef = useRef<string | null>(selectedSubject?.code ?? null)
  const initializedBannerRef = useRef(false)

  // Follow the selected subject's default banner unless a custom upload is active.
  useEffect(() => {
    const code = selectedSubject?.code ?? ''
    const previous = prevSubjectCodeRef.current
    const next = subjectBanner?.url ?? null
    const first = !initializedBannerRef.current
    initializedBannerRef.current = true
    prevSubjectCodeRef.current = code
    if (!code) return
    if (first) {
      if (!editCourse && bannerModeRef.current === 'auto') {
        setBannerUrl((current) => (current === next ? current : next))
        setBannerChanged(true)
      }
      return
    }
    if (previous !== code && bannerModeRef.current !== 'custom') {
      setBannerUrl(next)
      setBannerMode(next ? 'auto' : 'none')
      setBannerChanged(true)
    }
  }, [selectedSubject?.code, subjectBanner?.url, editCourse])

  // Lock background scrolling while the dialog is open.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  // Keep Escape while the banner is zoomed from closing the whole studio.
  useEffect(() => {
    if (!bannerZoomOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setBannerZoomOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [bannerZoomOpen])

  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current)
    },
    [],
  )

  const closeWith = (after: () => void) => {
    if (leaving) return
    setLeaving(true)
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(after, 190)
  }

  const requestClose = () => {
    if (busy) return
    closeWith(onClose)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (busy || leaving) return
      closeWith(onClose)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, leaving, onClose])

  const sessionIssue = examSessionIssue(form.board, form.examSession, now)
  const keepingSavedSession = Boolean(
    editing &&
      editCourse &&
      editInit &&
      form.board === editInit.board &&
      form.examSession === editCourse.examSession &&
      // any issue (past, legacy label, January on a non-Edexcel board): the server
      // only re-checks a session that changed, so an untouched saved value is fine
      sessionIssue != null,
  )

  let equalSchedule: number[] = []
  let equalError = ''
  if (Number(form.price) > 0) {
    try {
      equalSchedule = splitEgpAmounts(Number(form.price), form.installments)
    } catch (err) {
      equalError = err instanceof Error ? err.message : 'The installment split is invalid.'
    }
  }

  const customValues = customAmounts.slice(0, form.installments).map((value) => Number(value))
  let customSchedule: number[] = []
  let customError = ''
  if (splitMode === 'custom' && Number(form.price) > 0 && form.installments > 1) {
    if (customAmounts.slice(0, form.installments).some((value) => !value.trim())) {
      customError = 'Enter all installment amounts.'
    } else if (customValues.some((value) => !Number.isSafeInteger(value) || value < 1)) {
      customError = 'Each installment must be a whole number of EGP, at least 1 EGP.'
    } else {
      const total = customValues.reduce((sum, value) => sum + value, 0)
      if (total !== Number(form.price)) {
        customError = `The installments add up to ${total.toLocaleString('en-EG')} EGP, but the course price is ${Number(form.price).toLocaleString('en-EG')} EGP.`
      } else {
        customSchedule = customValues.map((value) => value * 100)
      }
    }
  }

  const useCustom = splitMode === 'custom' && form.installments > 1
  const schedule = useCustom ? customSchedule : equalSchedule
  const scheduleError = useCustom ? customError : equalError
  const customTotal = customValues.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0)

  const chooseCustomSplit = () => {
    const initial = equalSchedule.map((minor) => String(minor / 100))
    setCustomAmounts([initial[0] ?? '', initial[1] ?? '', initial[2] ?? ''])
    setSplitMode('custom')
  }

  const applySubject = (seed: SyllabusSeed) => {
    setSelectedSubject(seed)
    setForm((f) => {
      const issue = examSessionIssue(seed.board, f.examSession, now)
      const canKeepSavedPast =
        editing &&
        editCourse &&
        f.examSession === editCourse.examSession &&
        f.board === seed.board &&
        issue != null
      const examSession =
        issue && !canKeepSavedPast
          ? defaultExamSession(now)
          : f.examSession
      return {
        ...f,
        board: seed.board,
        level: seed.levelTag,
        subjectCode: seed.code,
        examSession,
      }
    })
  }

  const continueFromSubject = () => {
    if (!pickerSelection) return
    applySubject(pickerSelection)
    setDirection('forward')
    setStep('details')
  }

  const backToSubjects = () => {
    setPickerSelection(selectedSubject)
    setDirection('back')
    setStep('subject')
  }

  const handleBanner = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingBanner(true)
    try {
      const processed = await processCourseBannerImage(file)
      setBannerMode('custom')
      setBannerUrl(processed.dataUrl)
      setBannerChanged(true)
    } catch (err) {
      push(err instanceof Error ? err.message : 'Could not process the banner image', 'err')
    } finally {
      setUploadingBanner(false)
      e.target.value = ''
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedSubject) {
      push('Choose a subject first.', 'err')
      return
    }
    const courseName = form.name.trim() || defaultCourseName
    if (!courseName) {
      push('Enter a course name.', 'err')
      return
    }
    if (sessionIssue && !keepingSavedSession) {
      push(sessionIssue.message, 'err')
      return
    }
    if (Number(form.price) > 0 && form.installments > 1 && scheduleError) {
      push(scheduleError, 'err')
      return
    }
    setBusy(true)
    try {
      const res = await api<{
        profile?: { bannerUrl?: string; avatarUrl?: string }
        status?: string
        pending?: boolean
        message?: string | null
      }>(editing && editCourse ? `/api/teacher/courses/${editCourse.id}` : '/api/teacher/courses', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: courseName,
          subject: selectedSubject.name,
          subjectCode: selectedSubject.code,
          board: form.board,
          level: form.level,
          examSession: form.examSession,
          price: form.price ? Number(form.price) : 0,
          installments: form.price ? form.installments : 1,
          installmentIntervalDays: form.installmentIntervalDays,
          ...(form.price && form.installments > 1 && useCustom
            ? { installmentAmounts: customSchedule.map((minor) => minor / 100) }
            : {}),
          description: form.description,
          ...(editing ? (bannerChanged ? { bannerUrl } : {}) : { bannerUrl }),
        }),
      })
      const filled = res?.profile
      if (filled && (filled.bannerUrl || filled.avatarUrl)) {
        useAuthStore.setState((state) => (state.user ? { user: { ...state.user, ...filled } } : state))
      }
      if (res?.pending) {
        push(res.message || 'Course submitted for admin verification.')
      } else if (editing) {
        push(res?.status === 'pending' ? 'Course resubmitted for admin verification.' : 'Course updated.')
      } else {
        push('Course created inside your room.')
      }
      closeWith(onSaved)
    } catch (err) {
      push(err instanceof Error ? err.message : editing ? 'Could not save the course' : 'Could not create course', 'err')
    } finally {
      setBusy(false)
    }
  }

  const input =
    'border-border bg-bg text-text focus:border-accent focus:ring-accent/15 mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none transition-all focus:ring-2'
  const label = 'font-ui block text-[11.5px] font-semibold text-muted'
  const SelectedIcon = selectedSubject
    ? (CATEGORY_ICONS[selectedSubject.category] ?? CATEGORY_ICONS.All)
    : BookOpen

  return createPortal(
    <div
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
      className={cn(
        'fixed inset-0 z-[85] flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] transition-opacity duration-200 sm:items-center sm:p-4',
        leaving ? 'pointer-events-none opacity-0' : 'animate-fade-in opacity-100',
      )}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="course-studio-title"
        className={cn(
          'border-border bg-surface relative flex h-[94dvh] max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl border shadow-2xl transition-all duration-200 ease-out sm:h-[88dvh] sm:max-h-[840px] sm:max-w-4xl sm:rounded-2xl',
          leaving
            ? 'translate-y-4 scale-[0.97] opacity-0 sm:translate-y-2'
            : 'animate-studio-panel translate-y-0 scale-100 opacity-100',
        )}
      >
        {/* Header */}
        <header className="border-border/70 shrink-0 border-b px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="bg-accent/10 text-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                {editing ? <BookOpen size={18} /> : <Plus size={18} />}
              </span>
              <div className="min-w-0">
                <h2 id="course-studio-title" className="truncate text-[17px] leading-tight font-semibold sm:text-[19px]">
                  {editing ? 'Edit course' : 'Add a course'}
                </h2>
                <p className="font-ui text-muted mt-0.5 truncate text-[12px]">
                  {editing
                    ? editCourse?.name
                    : step === 'subject'
                      ? 'Search and pick the subject for this course.'
                      : 'Set the session, price and cover, then create the course.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={busy}
              aria-label="Close"
              className="text-muted hover:text-text hover:bg-bg rounded-lg p-1.5 transition-colors disabled:opacity-40 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {!editing && (
            <div className="mt-3 flex items-center gap-2" aria-label="Course creation steps">
              {(
                [
                  ['subject', '1', 'Subject'],
                  ['details', '2', 'Details'],
                ] as ['subject' | 'details', string, string][]
              ).map(([key, number, title], index) => {
                const active = step === key
                const done = key === 'subject' && step === 'details'
                return (
                  <div key={key} className="flex items-center gap-2">
                    {index > 0 && <span className="bg-border h-px w-5 sm:w-8" />}
                    <span
                      className={cn(
                        'font-ui inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px] font-semibold transition-colors duration-200',
                        active
                          ? 'bg-accent text-white dark:text-bg'
                          : done
                            ? 'bg-accent/15 text-accent'
                            : 'bg-bg text-muted border border-border',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold',
                          active ? 'bg-black/15' : done ? 'bg-accent/15' : 'bg-border/60',
                        )}
                      >
                        {done ? <Check size={10} /> : number}
                      </span>
                      {title}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </header>

        {step === 'subject' ? (
          <>
            <div
              key="subject-step"
              className={cn(
                'flex min-h-0 flex-1 flex-col overflow-hidden',
                direction === 'forward' ? 'animate-studio-step-in' : 'animate-studio-step-back',
              )}
            >
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4 sm:px-5">
                <CourseSubjectPicker
                  value={pickerSelection?.code ?? null}
                  onSelect={setPickerSelection}
                  autoFocus={!editing}
                />
              </div>
            </div>
            <footer className="border-border/70 bg-surface/95 relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
              <div className="font-ui text-muted min-w-0 text-[12px]">
                {pickerSelection ? (
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <span className="bg-accent/10 text-accent flex h-6 w-6 shrink-0 items-center justify-center rounded-md">
                      <Check size={12} />
                    </span>
                    <span className="truncate">
                      Selected <strong className="text-text">{pickerSelection.name}</strong>{' '}
                      <span className="font-mono text-accent">{pickerSelection.code}</span>
                    </span>
                  </span>
                ) : (
                  'Select a subject card to continue'
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className="font-ui text-muted hover:text-text rounded-lg px-2.5 py-2 text-[12.5px] font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={continueFromSubject}
                  disabled={!pickerSelection}
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 dark:text-bg cursor-pointer"
                >
                  Continue <ArrowRight size={14} />
                </button>
              </div>
            </footer>
          </>
        ) : (
          <form
            key="details-step"
            onSubmit={submit}
            className={cn(
              'flex min-h-0 flex-1 flex-col',
              direction === 'forward' ? 'animate-studio-step-in' : 'animate-studio-step-back',
            )}
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
              {selectedSubject && (
                <div className="border-border bg-bg/60 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="bg-accent/10 text-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                      <SelectedIcon size={19} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold">
                        {selectedSubject.name}{' '}
                        {selectedSubject.code && (
                          <span className="font-mono text-accent text-[11.5px]">{selectedSubject.code}</span>
                        )}
                      </p>
                      <div className="font-ui mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          className={cn(
                            'rounded-md border px-1.5 py-0.5 font-semibold',
                            boardBadgeCls(form.board),
                          )}
                        >
                          {form.board}
                        </span>
                        <span
                          className={cn(
                            'rounded-md border px-1.5 py-0.5',
                            levelBadgeCls(form.level),
                          )}
                        >
                          {form.level}
                        </span>
                        {selectedSubject.topics.length > 0 && (
                          <span className="text-muted">{selectedSubject.topics.length} syllabus topics</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={backToSubjects}
                    disabled={busy}
                    className="font-ui border-border bg-surface hover:border-accent hover:text-accent inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowLeft size={12} /> Change subject
                  </button>
                </div>
              )}

              {/* Course cover */}
              <div>
                <span className={label}>Course banner</span>
                <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <button
                    type="button"
                    onClick={() => {
                      if (bannerUrl) setBannerZoomOpen(true)
                    }}
                    aria-label={bannerUrl ? 'Zoom course banner preview' : 'No course banner selected'}
                    className={cn(
                      'group border-border bg-bg relative block h-24 w-full overflow-hidden rounded-lg border border-dashed transition-colors',
                      bannerUrl ? 'hover:border-accent cursor-zoom-in' : 'cursor-default',
                    )}
                  >
                    {bannerUrl ? (
                      <>
                        <img src={bannerUrl} alt="Course banner preview" className="h-full w-full object-cover" />
                        {!uploadingBanner && (
                          <span className="font-ui pointer-events-none absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[10.5px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
                            <ZoomIn size={11} /> Zoom
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="font-ui text-muted flex h-full flex-col items-center justify-center gap-1 text-[11.5px]">
                        <ImagePlus size={20} className="text-accent" />
                        No banner chosen
                      </span>
                    )}
                    {uploadingBanner && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                        <Loader2 size={20} className="animate-spin" />
                      </span>
                    )}
                  </button>
                  <div className="flex flex-wrap gap-1.5 sm:max-w-[170px] sm:flex-col">
                    <button
                      type="button"
                      onClick={() => bannerInput.current?.click()}
                      disabled={uploadingBanner}
                      className="font-ui border-border bg-bg text-text hover:border-accent hover:text-accent inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <ImagePlus size={12} /> {uploadingBanner ? 'Processing…' : bannerUrl ? 'Upload photo' : 'Upload a cover photo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickingBanner(true)}
                      className="font-ui border-border bg-bg text-text hover:border-accent hover:text-accent inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer"
                    >
                      <LayoutTemplate size={12} /> Choose default banner
                    </button>
                  </div>
                </div>
                <input
                  ref={bannerInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleBanner}
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {subjectBanner && bannerUrl !== subjectBanner.url && (
                    <button
                      type="button"
                      onClick={() => {
                        setBannerMode('auto')
                        setBannerUrl(subjectBanner.url)
                        setBannerChanged(true)
                      }}
                      className="font-ui text-accent text-[11px] font-semibold hover:underline cursor-pointer"
                    >
                      Use the {subjectBanner.code} banner
                    </button>
                  )}
                  {bannerUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setBannerMode('none')
                        setBannerUrl(null)
                        setBannerChanged(true)
                      }}
                      className="font-ui text-muted inline-flex items-center gap-1 text-[11px] font-semibold hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 size={11} /> Remove banner
                    </button>
                  )}
                </div>
                {!editing && bannerMode === 'auto' && subjectBanner && (
                  <p className="font-ui text-muted mt-1 text-[11px]">
                    Follows the subject you choose. If your profile has no banner or photo yet, it gets this
                    subject's too.
                  </p>
                )}
                {bannerZoomOpen && bannerUrl &&
                  createPortal(
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Course banner preview"
                      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
                      onClick={() => setBannerZoomOpen(false)}
                    >
                      <button
                        type="button"
                        aria-label="Close banner preview"
                        onClick={() => setBannerZoomOpen(false)}
                        className="fixed top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 cursor-pointer"
                      >
                        <X size={18} />
                      </button>
                      <img
                        src={bannerUrl}
                        alt="Course banner enlarged"
                        className="max-h-[86dvh] max-w-[94vw] rounded-2xl border border-white/15 object-contain shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                      />
                    </div>,
                    document.body,
                  )}
                {pickingBanner && (
                  <DefaultBannerPicker
                    selectedUrl={bannerUrl}
                    preferredCodes={selectedSubject ? [selectedSubject.code] : []}
                    onPick={(b) => {
                      const match = SYLLABUS_SEEDS.find((s) => s.code === b.code && s.board === b.board)
                      if (match && (CATALOGUE_BOARDS as string[]).includes(match.board)) applySubject(match)
                      setBannerMode('auto')
                      setBannerUrl(b.url)
                      setBannerChanged(true)
                      setPickingBanner(false)
                    }}
                    onClose={() => setPickingBanner(false)}
                  />
                )}
              </div>

              <label className={label}>
                Course name
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={defaultCourseName || 'e.g. Biology - 0610'}
                  className={input}
                />
                {!form.name.trim() && defaultCourseName && (
                  <span className="font-ui text-muted mt-1 block text-[10.5px] font-normal">
                    Leave blank to use “{defaultCourseName}”.
                  </span>
                )}
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className={label}>Exam session</span>
                  <div className="mt-1">
                    <ExamSessionCalendar
                      board={form.board}
                      level={form.level}
                      value={form.examSession}
                      onChange={(session) => setForm((f) => ({ ...f, examSession: session }))}
                      allowPastValue={keepingSavedSession}
                      now={now}
                    />
                  </div>
                </div>
                <label className={label}>
                  Price (EGP, 0 = free)
                  <input
                    type="number"
                    min={0}
                    value={form.price}
                    onChange={(e) => {
                      setForm({ ...form, price: e.target.value })
                      setSplitMode('equal')
                      setCustomAmounts(['', '', ''])
                    }}
                    className={`${input} h-14`}
                  />
                </label>
              </div>

              {Number(form.price) > 0 && (
                <div className="border-border bg-bg/60 rounded-lg border p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className={label}>
                      Payment plan
                      <select
                        value={form.installments}
                        onChange={(e) => {
                          setForm({ ...form, installments: Number(e.target.value) })
                          setSplitMode('equal')
                          setCustomAmounts(['', '', ''])
                        }}
                        className={input}
                      >
                        <option value={1}>Pay in full</option>
                        <option value={2}>2 installments</option>
                        <option value={3}>3 installments</option>
                      </select>
                    </label>
                    <label className={label}>
                      Installment every
                      <select
                        value={form.installmentIntervalDays}
                        onChange={(e) =>
                          setForm({ ...form, installmentIntervalDays: Number(e.target.value) })
                        }
                        className={input}
                      >
                        {INSTALLMENT_INTERVALS.map((days) => (
                          <option key={days} value={days}>
                            {days} days
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {form.installments > 1 && (
                    <div className="mt-3">
                      <div className="border-border bg-surface inline-flex rounded-lg border p-0.5">
                        <button
                          type="button"
                          onClick={() => setSplitMode('equal')}
                          className={`font-ui rounded-md px-3 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                            splitMode === 'equal' ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text'
                          }`}
                        >
                          Equal split
                        </button>
                        <button
                          type="button"
                          onClick={chooseCustomSplit}
                          className={`font-ui rounded-md px-3 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                            splitMode === 'custom' ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text'
                          }`}
                        >
                          Custom amounts
                        </button>
                      </div>

                      {splitMode === 'equal' ? (
                        <p className="font-ui text-muted mt-2 text-[11px]">
                          Divided equally. Any piastre remainder goes on the first installment.
                        </p>
                      ) : (
                        <>
                          <div
                            className={`mt-2 grid gap-2 ${
                              form.installments === 2 ? 'grid-cols-2' : 'grid-cols-3'
                            }`}
                          >
                            {Array.from({ length: form.installments }).map((_, index) => (
                              <label key={index} className={label}>
                                {['1st', '2nd', '3rd'][index]} (EGP)
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={customAmounts[index] ?? ''}
                                  onChange={(e) => {
                                    const next = [...customAmounts]
                                    next[index] = e.target.value
                                    setCustomAmounts(next)
                                  }}
                                  className={input}
                                />
                              </label>
                            ))}
                          </div>
                          <p
                            className={`font-ui mt-1.5 text-[11px] font-medium ${
                              customError ? 'text-red-600 dark:text-red-400' : 'text-muted'
                            }`}
                          >
                            Total: {customTotal.toLocaleString('en-EG')} EGP
                            {customError
                              ? ` · must equal ${Number(form.price).toLocaleString('en-EG')} EGP`
                              : ' · matches the course price ✓'}
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {scheduleError ? (
                    <p className="font-ui mt-2 text-[11.5px] font-medium text-red-600 dark:text-red-400">
                      {scheduleError}
                    </p>
                  ) : schedule.length > 0 ? (
                    <div className="font-ui text-muted mt-2 space-y-1 text-[11.5px]">
                      <p className="text-text font-semibold">
                        {formatEgp(Number(form.price))}
                        {form.installments > 1
                          ? useCustom
                            ? ` · ${form.installments} custom payments`
                            : ` · or ${form.installments} × ${formatEgpMinor(schedule[0])}`
                          : ' · paid in full'}
                      </p>
                      {form.installments > 1 &&
                        schedule.map((minor, index) => (
                          <p key={index}>
                            Installment {index + 1}:{' '}
                            <strong className="text-text">{formatEgpMinor(minor)}</strong> ·{' '}
                            {index === 0
                              ? 'due when the student enrolls'
                              : `due ${form.installmentIntervalDays} days after the previous one`}
                          </p>
                        ))}
                      {form.installments > 1 && (
                        <p className="text-muted/80">
                          A 14-day grace period applies after each due date. Reminders go out automatically.
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              )}

              <label className={label}>
                Description
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={input}
                />
              </label>
            </div>

            <footer className="border-border/70 bg-surface/95 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={requestClose}
                disabled={busy}
                className="font-ui text-muted hover:text-text rounded-lg px-2.5 py-2 text-[12.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <div className="flex items-center gap-2">
                {!editing && (
                  <button
                    type="button"
                    onClick={backToSubjects}
                    disabled={busy}
                    className="font-ui border-border bg-bg hover:border-accent hover:text-accent inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowLeft size={13} /> Back to subjects
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    busy ||
                    uploadingBanner ||
                    !selectedSubject ||
                    Boolean(scheduleError) ||
                    Boolean(sessionIssue && !keepingSavedSession)
                  }
                  className="bg-accent hover:bg-accent-hover font-ui inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-55 dark:text-bg cursor-pointer"
                >
                  {busy ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> {editing ? 'Saving…' : 'Creating…'}
                    </>
                  ) : editing ? (
                    <>
                      <Check size={14} /> Save changes
                    </>
                  ) : (
                    <>
                      <Plus size={14} /> Create course
                    </>
                  )}
                </button>
              </div>
            </footer>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
