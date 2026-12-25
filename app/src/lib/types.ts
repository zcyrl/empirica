export interface TeacherInfo {
  id: number
  name: string
  title: string | null
  subjects: string | null
  avatarUrl?: string | null
}

export interface Course {
  id: number
  name: string
  subject: string
  subjectCode?: string | null
  board?: string | null
  level: string
  examSession: string | null
  price: number | null
  installments: number
  installmentIntervalDays: number
  installmentAmountsMinor: number[]
  description: string | null
  bannerUrl?: string | null
  lessonCount: number
  teacherId: number
  teacherName: string
  teacherTitle: string | null
  teacherAvatarUrl?: string | null
  paymentsReady?: boolean
  enrolled?: boolean
  /** Admin verification state (new teacher courses start pending). */
  status?: 'approved' | 'pending' | 'rejected' | string
  approvalNote?: string | null
  submittedAt?: number | null
  reviewedAt?: number | null
  teacherEmail?: string | null
}

export interface CoursePaymentAccess {
  allowed: boolean
  locked: boolean
  reason: string
  paymentId: number | null
}

export interface EnrollmentCourse extends Course {
  enrolledAt: number
  lessonsDone: number
  lessonsTotal: number
  nextLesson: { id: number; title: string } | null
  access?: CoursePaymentAccess
}

export interface StudentPayment {
  id: number
  installmentNo: number
  amountMinor: number
  amountEgp: string
  dueAt: number
  code: string
  status: string
  submittedAt: number | null
  confirmedAt: number | null
  rejectedAt: number | null
  rejectReason: string | null
  waivedAt: number | null
  updatedAt: number
}

export interface StudentPaymentPlan {
  planId: number
  enrollmentId: number
  courseId: number
  courseName: string
  bannerUrl: string | null
  teacherId: number
  teacherName: string
  totalMinor: number
  totalEgp: string
  installments: number
  intervalDays: number
  createdAt: number
  access: CoursePaymentAccess & { installmentNo?: number }
  payments: StudentPayment[]
}

export interface NotificationItem {
  id: number
  type: string
  title: string
  body: string | null
  link: string | null
  readAt: number | null
  createdAt: number
}

export interface LessonRow {
  id: number
  title: string
  description: string | null
  videoUrl: string | null
  position: number
  done?: boolean
}

export interface HomeworkFile {
  id: string
  name: string
  mime: string
  size: number
}

/** Set with the homework: a stored file, or a link when `url` is there. */
export interface HomeworkMaterial extends HomeworkFile {
  url: string | null
}

export interface HomeworkSubmission {
  status: 'draft' | 'submitted' | 'returned' | 'graded'
  answer: string | null
  submittedAt: number | null
  late: boolean
  mark: string | null
  feedback: string | null
  reviewedAt: number | null
  files: HomeworkFile[]
}

/** One student's row on the teacher's marking page. */
export interface HomeworkStudent {
  userId: string
  name: string
  code: string | null
  /** Who marked it: the teacher or one of their assistants. */
  reviewedBy: string | null
  submission: HomeworkSubmission | null
}

export interface HomeworkItem {
  id: number
  courseId: number
  courseName: string
  teacherName?: string
  title: string
  description: string | null
  dueAt: number | null
  createdAt: number
  materials?: HomeworkMaterial[]
  completed?: boolean
  completedAt?: number | null
  /** Student list only. */
  submission?: HomeworkSubmission | null
  /** Teacher list only. */
  studentCount?: number
  toMark?: number
  graded?: number
  bytes?: number
  /** Assistant list only: set by this assistant, so they may edit it. */
  mine?: boolean
}

export interface HistoryRow {
  id: number
  title: string
  courseName: string
  completedAt: number
}

export interface UserRow {
  id: string
  email: string
  displayName: string | null
  firstName: string | null
  middleName?: string | null
  lastName: string | null
  avatarUrl?: string | null
  bannerUrl?: string | null
  whatsapp?: string | null
  newsletterOptIn?: boolean
  role: 'student' | 'teacher' | 'therapist' | 'assistant'
  isAdmin: boolean
  banned?: boolean
  banReason?: string | null
  bannedAt?: number | null
  banDeleteAt?: number | null
  teacherRoom?: {
    id: number
    plan: string | null
    planStartedAt: number | null
    expiresAt: number | null
    roomStatus: string
    authorized: boolean
    unlimited: boolean
  } | null
  createdAt: number
  lastActive: number | null
}

export interface StudyActivityDay {
  date: string
  count: number
  lessons: number
  homework: number
  sessions: number
}

export interface Overview {
  lessonsFinished: number
  lessonsTotal: number
  coursesEnrolled: number
  masteryPct: number
  streakDays: number
  longestStreak?: number
  activityDays?: StudyActivityDay[]
  activityTotals?: {
    total: number
    lessons: number
    homework: number
    sessions: number
  }
  recent: HistoryRow[]
  continueWatching: EnrollmentCourse[]
}

export type FeedbackCategory = 'Feature' | 'Course' | 'Bug' | 'Question'

export interface FeedbackItem {
  id: string
  userId?: string
  targetType: 'platform' | 'teacher'
  targetTeacher?: string | null
  category: FeedbackCategory | string
  subject: string
  message: string
  contact?: string | null
  rating?: number | null
  upvotes: number
  status: string
  createdAt: number
  authorName?: string
  authorAvatar?: string | null
}

export interface AdminCourse extends Course {
  studentCount: number
  createdAt: number | null
}

export interface AdminTeacher {
  id: number
  name: string
  email: string | null
  plan: string | null
  planStartedAt: number | null
  roomStatus: string
  usage: { courses: number; lessons: number }
}

export interface Announcement {
  id: string
  subject: string
  banner_url?: string | null
  description: string
  action_text?: string | null
  action_url?: string | null
  recipient_count: number
  created_at: number
}
