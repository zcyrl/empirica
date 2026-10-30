export interface TeacherInfo {
  id: number
  name: string
  title: string | null
  subjects: string | null
}

export interface Course {
  id: number
  name: string
  subject: string
  level: string
  examSession: string | null
  price: number | null
  description: string | null
  lessonCount: number
  teacherId: number
  teacherName: string
  teacherTitle: string | null
  enrolled?: boolean
}

export interface EnrollmentCourse extends Course {
  enrolledAt: number
  lessonsDone: number
  lessonsTotal: number
  nextLesson: { id: number; title: string } | null
}

export interface LessonRow {
  id: number
  title: string
  description: string | null
  videoUrl: string | null
  position: number
  done?: boolean
}

export interface HomeworkItem {
  id: number
  courseId: number
  courseName: string
  teacherName: string
  title: string
  description: string | null
  dueAt: number | null
  createdAt: number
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
  lastName: string | null
  role: 'student' | 'teacher' | 'therapist'
  isAdmin: boolean
  createdAt: number
  lastActive: number | null
}

export interface Overview {
  lessonsFinished: number
  lessonsTotal: number
  coursesEnrolled: number
  masteryPct: number
  streakDays: number
  recent: HistoryRow[]
  continueWatching: EnrollmentCourse[]
}
