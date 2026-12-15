import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import { useAuthStore } from '../store/authStore'
import { defaultBannerFor, isDefaultBannerUrl } from '../data/defaultBanners'
import DefaultBannerPicker from './DefaultBannerPicker'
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
  subjectsFor,
  type Board,
  type LevelTag,
} from '../data/syllabusSeeds'
import {
  defaultExamSession,
  examSessionIssue,
  examSessionsForBoard,
} from '../lib/examSessions'
import { ImagePlus, LayoutTemplate, Loader2, Trash2, X, ZoomIn } from 'lucide-react'

export interface CourseTeacherOption {
  id: number
  name: string
  email?: string | null
}

/** A course as returned by the API, for edit mode. */
export interface EditableCourse {
  id: number
  name: string
  subject: string
  subjectCode: string | null
  board: string | null
  level: string
  examSession: string | null
  price: number | null
  installments: number
  installmentIntervalDays: number
  installmentAmountsMinor: number[]
  description: string | null
  bannerUrl: string | null
}

interface Props {
  /** When provided, the form runs in admin mode and requires an owner teacher. */
  teacherOptions?: CourseTeacherOption[]
  successMessage?: string
  onCreated?: () => void
  /** Edit an existing course instead of creating one. */
  editCourse?: EditableCourse
  /** PUT endpoint for edit mode, e.g. /api/teacher/courses/12 or /api/admin/courses/12 */
  editEndpoint?: string
  onCancel?: () => void
}

const firstLevel = (board: Board) => levelsForBoard(board)[0] ?? 'IGCSE'
const firstSubjectCode = (board: Board, level: LevelTag) => subjectsFor(board, level)[0]?.code ?? ''

export default function CourseCreateForm({
  teacherOptions,
  successMessage = 'Course created inside your room.',
  onCreated,
  editCourse,
  editEndpoint,
  onCancel,
}: Props) {
  const push = useToastStore((s) => s.push)
  const editing = Boolean(editCourse && editEndpoint)
  const adminMode = Boolean(teacherOptions) && !editing
  const [busy, setBusy] = useState(false)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [bannerUrl, setBannerUrl] = useState<string | null>(editCourse?.bannerUrl ?? null)
  /** Only send the cover when it changed (it can be a large data URL). */
  const [bannerChanged, setBannerChanged] = useState(false)
  /**
   * 'auto' follows the selected subject's default banner; 'custom' is an
   * uploaded photo (never overwritten by subject changes); 'none' is removed.
   */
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
  const [teacherId, setTeacherId] = useState('')
  const editAmounts = editCourse?.installmentAmountsMinor ?? []
  const editCustom = editAmounts.length > 1 && editAmounts.some((a) => a !== editAmounts[0])
  const [splitMode, setSplitMode] = useState<'equal' | 'custom'>(editCustom ? 'custom' : 'equal')
  const [customAmounts, setCustomAmounts] = useState<string[]>(
    editCustom ? [0, 1, 2].map((i) => (editAmounts[i] ? String(editAmounts[i] / 100) : '')) : ['', '', ''],
  )
  const bannerInput = useRef<HTMLInputElement>(null)
  const editInitialBoard: Board | null = editCourse
    ? (CATALOGUE_BOARDS as string[]).includes(editCourse.board ?? '')
      ? (editCourse.board as Board)
      : CATALOGUE_BOARDS[0]
    : null
  const [form, setForm] = useState(() => {
    if (editCourse) {
      const board = editInitialBoard ?? CATALOGUE_BOARDS[0]
      const level = (levelsForBoard(board) as string[]).includes(editCourse.level)
        ? (editCourse.level as LevelTag)
        : firstLevel(board)
      return {
        name: editCourse.name,
        board,
        level,
        subjectCode: editCourse.subjectCode ?? '',
        examSession: editCourse.examSession ?? defaultExamSession(),
        price: editCourse.price ? String(editCourse.price) : '',
        installments: Math.min(3, Math.max(1, editCourse.installments || 1)),
        installmentIntervalDays: editCourse.installmentIntervalDays || 30,
        description: editCourse.description ?? '',
      }
    }
    const board = CATALOGUE_BOARDS[0]
    const level = firstLevel(board)
    return {
      name: '',
      board,
      level,
      subjectCode: firstSubjectCode(board, level),
      examSession: defaultExamSession(),
      price: '',
      installments: 1,
      installmentIntervalDays: 30,
      description: '',
    }
  })

  const levels = levelsForBoard(form.board)
  const catalogueSubjects = subjectsFor(form.board, form.level as LevelTag)
  // Editing a course whose subject is not in the catalogue: keep it as an option
  // so saving never silently swaps it for another subject.
  const subjects =
    editCourse && !catalogueSubjects.some((x) => x.code === form.subjectCode) && form.subjectCode === (editCourse.subjectCode ?? '')
      ? [{ ...(catalogueSubjects[0] ?? {}), code: form.subjectCode, name: editCourse.subject } as (typeof catalogueSubjects)[number], ...catalogueSubjects]
      : catalogueSubjects
  const selectedSubject = subjects.find((s) => s.code === form.subjectCode) ?? subjects[0] ?? null
  const upcomingSessions = examSessionsForBoard(form.board)
  const sessionIssue = examSessionIssue(form.board, form.examSession)
  const keepingSavedPastSession = Boolean(
    editing &&
      editCourse &&
      form.board === editInitialBoard &&
      form.examSession === editCourse.examSession &&
      // any issue (past, legacy label, January on a non-Edexcel board): the server
      // only re-checks a session that changed, so an untouched saved value is fine
      sessionIssue != null,
  )
  const sessionOptions =
    editing && form.examSession && !upcomingSessions.includes(form.examSession)
      ? [form.examSession, ...upcomingSessions]
      : upcomingSessions
  const subjectBanner = defaultBannerFor(selectedSubject?.code)
  const defaultCourseName = selectedSubject ? `${selectedSubject.name} - ${selectedSubject.code}` : ''
  const prevSubjectCodeRef = useRef<string | null>(selectedSubject?.code ?? null)
  const initializedBannerRef = useRef(false)

  // Keep the banner in sync with the subject menu: picking 0620 shows the
  // 0620 banner. Custom uploads are kept; removing lets a later subject change
  // sync the new subject's banner again.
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

  useEffect(() => {
    if (!bannerZoomOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setBannerZoomOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [bannerZoomOpen])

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

  const changeBoard = (nextBoard: Board) => {
    setForm((f) => {
      const nextLevels = levelsForBoard(nextBoard)
      const level = (nextLevels as string[]).includes(f.level) ? f.level : firstLevel(nextBoard)
      const nextSubjects = subjectsFor(nextBoard, level as LevelTag)
      const subjectCode = nextSubjects.some((s) => s.code === f.subjectCode)
        ? f.subjectCode
        : firstSubjectCode(nextBoard, level as LevelTag)
      const examSession = examSessionIssue(nextBoard, f.examSession)
        ? defaultExamSession()
        : f.examSession
      return { ...f, board: nextBoard, level, subjectCode, examSession }
    })
  }

  const changeLevel = (level: LevelTag) => {
    setForm((f) => {
      const nextSubjects = subjectsFor(f.board, level)
      const subjectCode = nextSubjects.some((s) => s.code === f.subjectCode)
        ? f.subjectCode
        : firstSubjectCode(f.board, level)
      return { ...f, level, subjectCode }
    })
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
      push('Choose a board, level and subject first.', 'err')
      return
    }
    const courseName = form.name.trim() || defaultCourseName
    if (!courseName) {
      push('Enter a course name.', 'err')
      return
    }
    if (adminMode && !teacherId) {
      push('Choose the teacher who owns this course.', 'err')
      return
    }
    if (sessionIssue && !keepingSavedPastSession) {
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
      }>(editing ? editEndpoint! : adminMode ? '/api/admin/courses' : '/api/teacher/courses', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(adminMode ? { teacherId: Number(teacherId) } : {}),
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
      // The server gives a teacher with an empty profile this subject's banner / avatar.
      const filled = res?.profile
      if (filled && (filled.bannerUrl || filled.avatarUrl)) {
        useAuthStore.setState((state) => (state.user ? { user: { ...state.user, ...filled } } : state))
      }
      if (res?.pending) {
        push(res.message || 'Course submitted for admin verification.')
      } else if (editing) {
        push(res?.status === 'pending' ? 'Course resubmitted for admin verification.' : 'Course updated.')
      } else {
        push(successMessage)
      }
      onCreated?.()
    } catch (err) {
      push(err instanceof Error ? err.message : editing ? 'Could not save the course' : 'Could not create course', 'err')
    } finally {
      setBusy(false)
    }
  }

  const input =
    'border-border bg-bg text-text mt-1 w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-accent'
  const label = 'font-ui block text-[11.5px] font-semibold text-muted'

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      {adminMode && (
        <label className={label}>
          Owner teacher
          <select
            required
            value={teacherId}
            onChange={(e) => setTeacherId(e.target.value)}
            className={input}
          >
            <option value="">Choose a teacher…</option>
            {(teacherOptions ?? []).map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.name}
                {teacher.email ? ` — ${teacher.email}` : ' (no login linked)'}
              </option>
            ))}
          </select>
        </label>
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
              bannerUrl ? 'cursor-zoom-in hover:border-accent' : 'cursor-default',
            )}
          >
            {bannerUrl ? (
              <>
                <img src={bannerUrl} alt="Course banner preview" className="h-full w-full object-cover" />
                {!uploadingBanner && (
                  <span className="font-ui absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[10.5px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100">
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
            Follows the subject you choose. If {adminMode ? "the teacher's" : 'your'} profile has no banner or photo yet, it
            gets this subject's too.
          </p>
        )}
        {bannerZoomOpen && bannerUrl && createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Course banner preview"
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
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
              // Choosing a default banner also selects its subject/board/level
              // so the two menus never disagree (e.g. 0620 -> Chemistry 0620).
              const match = SYLLABUS_SEEDS.find((s) => s.code === b.code && s.board === b.board)
              if (match && (CATALOGUE_BOARDS as string[]).includes(match.board)) {
                setForm((f) => ({
                  ...f,
                  board: match.board,
                  level: match.levelTag,
                  subjectCode: match.code,
                }))
              }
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

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Exam board
          <select
            value={form.board}
            onChange={(e) => changeBoard(e.target.value as Board)}
            className={input}
          >
            {CATALOGUE_BOARDS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Level
          <select
            value={form.level}
            onChange={(e) => changeLevel(e.target.value as LevelTag)}
            className={input}
          >
            {levels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className={label}>
        Subject
        <select
          required
          value={selectedSubject?.code ?? ''}
          onChange={(e) => setForm({ ...form, subjectCode: e.target.value })}
          className={input}
        >
          {subjects.length === 0 && <option value="">No subjects for this board/level</option>}
          {subjects.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name} — {s.code}
            </option>
          ))}
        </select>
        {selectedSubject && (
          <span className="font-ui text-muted mt-1 block text-[10.5px] font-normal">
            {selectedSubject.board} · {selectedSubject.levelTag} · {selectedSubject.code}
          </span>
        )}
        {!selectedSubject && subjects.length === 0 && (
          <span className="font-ui text-muted mt-1 block text-[10.5px] font-normal">
            No subjects for this board/level.
          </span>
        )}
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Exam session
          <select
            value={form.examSession}
            onChange={(e) => setForm({ ...form, examSession: e.target.value })}
            className={input}
          >
            {sessionOptions.map((session) => (
              <option key={session} value={session}>
                {session}
              </option>
            ))}
          </select>
          {sessionIssue && !keepingSavedPastSession && (
            <span className="font-ui text-[10.5px] font-medium text-red-600 dark:text-red-400">
              {sessionIssue.message}
            </span>
          )}
        </label>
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
            className={input}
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
                  className={`font-ui rounded-md px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${
                    splitMode === 'equal' ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-text'
                  }`}
                >
                  Equal split
                </button>
                <button
                  type="button"
                  onClick={chooseCustomSplit}
                  className={`font-ui rounded-md px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${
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
                    {customError ? ` · must equal ${Number(form.price).toLocaleString('en-EG')} EGP` : ' · matches the course price ✓'}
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
            <div className="font-ui mt-2 space-y-1 text-[11.5px] text-muted">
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
                    Installment {index + 1}: <strong className="text-text">{formatEgpMinor(minor)}</strong>{' '}
                    · {index === 0 ? 'due when the student enrolls' : `due ${form.installmentIntervalDays} days after the previous one`}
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

      <button
        type="submit"
        disabled={busy || uploadingBanner || !selectedSubject || (adminMode && !teacherId) || Boolean(scheduleError)}
        className="bg-accent hover:bg-accent-hover font-ui w-full rounded-lg py-2 text-[12.5px] font-semibold text-white disabled:opacity-60 dark:text-bg"
      >
        {busy ? (editing ? 'Saving…' : 'Creating…') : editing ? 'Save changes' : 'Create course'}
      </button>
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="font-ui text-muted hover:text-text w-full rounded-lg py-1.5 text-[12px] font-semibold cursor-pointer"
        >
          Cancel
        </button>
      )}
    </form>
  )
}
