import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import MobileNav from './components/MobileNav'
import Toast from './components/Toast'
import BanOverlay from './components/BanOverlay'
import Splash from './components/Splash'
import TeacherInstapayGate from './components/InstapaySetup'
import { useAuthStore } from './store/authStore'
import { useThemeStore } from './store/themeStore'
import { Suspense, useEffect, type ReactNode } from 'react'
import { lazyPage } from './lib/lazyPage'

import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import Dashboard from './pages/Dashboard'

// Every page but sign-in and the dashboard is fetched when it is first opened.
const Courses = lazyPage(() => import('./pages/Courses'))
const ManageCourses = lazyPage(() => import('./pages/ManageCourses'))
const PayPage = lazyPage(() => import('./pages/Pay'))
const StudentLiveSessions = lazyPage(() => import('./pages/StudentLiveSessions'))
const Homework = lazyPage(() => import('./pages/Homework'))
const History = lazyPage(() => import('./pages/History'))
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'))
const FeedbackPage = lazyPage(() => import('./pages/FeedbackPage'))
const RequestsPage = lazyPage(() => import('./pages/RequestsPage'))
const TeacherRoom = lazyPage(() => import('./pages/teacher/Room'))
const TeacherRoomPay = lazyPage(() => import('./pages/teacher/RoomPay'))
const TeacherLiveSessions = lazyPage(() => import('./pages/teacher/LiveSessions'))
const NotePreview = lazyPage(() => import('./pages/teacher/NotePreview'))
const UsersPage = lazyPage(() => import('./pages/UsersPage'))
const TeacherOverview = lazyPage(() => import('./pages/teacher/Overview'))
const TeacherLessons = lazyPage(() => import('./pages/teacher/Lessons'))
const TeacherHomework = lazyPage(() => import('./pages/teacher/Homework'))
const TeacherStudents = lazyPage(() => import('./pages/teacher/Students'))
const TeacherPayments = lazyPage(() => import('./pages/teacher/Payments'))
const TeacherHistory = lazyPage(() => import('./pages/teacher/History'))
const AssistantHomework = lazyPage(() => import('./pages/assistant/Homework'))
const AssistantStudents = lazyPage(() => import('./pages/assistant/Students'))
const AssistantSessions = lazyPage(() => import('./pages/assistant/Sessions'))
const Therapy = lazyPage(() => import('./pages/Therapy'))
const TherapyOverview = lazyPage(() => import('./pages/therapy/Overview'))
const TherapyRequests = lazyPage(() => import('./pages/therapy/Requests'))
const TherapySessions = lazyPage(() => import('./pages/therapy/Sessions'))
const TherapyHistory = lazyPage(() => import('./pages/therapy/History'))
const LessonPlayer = lazyPage(() => import('./pages/LessonPlayer'))

// LiveKit is heavy; keep it out of the main bundle until someone opens a class.
const TeacherLiveRoom = lazyPage(() => import('./components/live/TeacherLiveRoom'))
const StudentLiveRoom = lazyPage(() => import('./components/live/StudentLiveRoom'))
// The writing board (and pdf.js, loaded on demand inside it) is its own chunk too.
const BoardRoom = lazyPage(() => import('./pages/BoardRoom'))
const ExternalClassRoom = lazyPage(() => import('./pages/ExternalClassRoom'))
// Admin money dashboard: its own chunk, only loaded by admins.
const MoneyPage = lazyPage(() => import('./pages/admin/Money'))

function GuestOnly({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  if (status === 'authed') return <Navigate to="/dashboard" replace />
  return children
}

function RequireAuth({ children }: { children: ReactNode }) {
  const status = useAuthStore((s) => s.status)
  const location = useLocation()
  if (status === 'loading') return <Splash />
  if (status === 'guest') {
    const from = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?from=${from}`} replace />
  }
  return children
}

function AdminOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  if (!user || !user.isAdmin) return <Navigate to="/dashboard" replace />
  return children
}

function TeacherOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  const teacher = !!user && (user.role === 'teacher' || user.isAdmin === true)
  if (!teacher) return <Navigate to="/dashboard" replace />
  return children
}

function AssistantOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  if (user?.role !== 'assistant') return <Navigate to="/dashboard" replace />
  return children
}

function StudentOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  if (!user || user.role !== 'student') return <Navigate to="/dashboard" replace />
  return children
}

function TherapistOnly({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user)
  const status = useAuthStore((s) => s.status)
  if (status === 'loading') return <Splash />
  const therapist = !!user && (user.role === 'therapist' || user.isAdmin === true)
  if (!therapist) return <Navigate to="/dashboard" replace />
  return children
}

function AppLayout() {
  return (
    <div className="bg-bg flex h-dvh flex-col overflow-x-hidden md:flex-row">
      <Sidebar />
      <MobileNav />
      <TeacherInstapayGate />
      <main className="w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5 py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 md:px-8 md:py-7 md:pb-8">
        <Suspense fallback={<Splash />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}

export default function App() {
  const init = useAuthStore((s) => s.init)
  const status = useAuthStore((s) => s.status)

  useEffect(() => {
    useThemeStore.getState().initTheme()
    void init()
  }, [init])

  if (status === 'loading') return <Splash />

  return (
    <>
    <BanOverlay />
    <Toast />
    <Routes>
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/courses" element={<Courses />} />
        <Route path="/manage-courses" element={<ManageCourses />} />
        <Route path="/pay/:paymentId" element={<PayPage />} />
        <Route path="/live-sessions" element={<StudentLiveSessions />} />
        <Route path="/homework" element={<Homework />} />
        <Route path="/history" element={<History />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/feedback" element={<FeedbackPage />} />
        <Route path="/therapy" element={<Therapy />} />
        <Route path="/lesson/:id" element={<LessonPlayer />} />
        <Route
          path="/therapy-portal"
          element={
            <TherapistOnly>
              <TherapyOverview />
            </TherapistOnly>
          }
        />
        <Route
          path="/therapy-portal/availability"
          element={<Navigate to="/therapy-portal/requests" replace />}
        />
        <Route
          path="/therapy-portal/requests"
          element={
            <TherapistOnly>
              <TherapyRequests />
            </TherapistOnly>
          }
        />
        <Route
          path="/therapy-portal/sessions"
          element={
            <TherapistOnly>
              <TherapySessions />
            </TherapistOnly>
          }
        />
        <Route
          path="/therapy-portal/history"
          element={
            <TherapistOnly>
              <TherapyHistory />
            </TherapistOnly>
          }
        />
        <Route
          path="/users"
          element={
            <AdminOnly>
              <UsersPage />
            </AdminOnly>
          }
        />
        <Route
          path="/admin/money"
          element={
            <AdminOnly>
              <Suspense fallback={<Splash />}>
                <MoneyPage />
              </Suspense>
            </AdminOnly>
          }
        />
        <Route
          path="/requests"
          element={
            <AdminOnly>
              <RequestsPage />
            </AdminOnly>
          }
        />
        <Route
          path="/assistant"
          element={
            <AssistantOnly>
              <AssistantHomework />
            </AssistantOnly>
          }
        />
        <Route
          path="/assistant/students"
          element={
            <AssistantOnly>
              <AssistantStudents />
            </AssistantOnly>
          }
        />
        <Route
          path="/assistant/sessions"
          element={
            <AssistantOnly>
              <AssistantSessions />
            </AssistantOnly>
          }
        />
        <Route
          path="/teacher"
          element={
            <TeacherOnly>
              <TeacherOverview />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/room"
          element={
            <TeacherOnly>
              <TeacherRoom />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/room/pay/:paymentId"
          element={
            <TeacherOnly>
              <TeacherRoomPay />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/live"
          element={
            <TeacherOnly>
              <TeacherLiveSessions />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/library/:noteId"
          element={
            <TeacherOnly>
              <NotePreview />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/lessons"
          element={
            <TeacherOnly>
              <TeacherLessons />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/homework"
          element={
            <TeacherOnly>
              <TeacherHomework />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/students"
          element={
            <TeacherOnly>
              <TeacherStudents />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/payments"
          element={
            <TeacherOnly>
              <TeacherPayments />
            </TeacherOnly>
          }
        />
        <Route
          path="/teacher/history"
          element={
            <TeacherOnly>
              <TeacherHistory />
            </TeacherOnly>
          }
        />
      </Route>

      {/* Full-screen live classroom routes: no sidebar, no app padding. */}
      <Route
        path="/live/teacher"
        element={
          <RequireAuth>
            <TeacherOnly>
              <Suspense fallback={<Splash />}>
                <TeacherLiveRoom />
              </Suspense>
            </TeacherOnly>
          </RequireAuth>
        }
      />
      <Route
        path="/live/student/:roomName"
        element={
          <RequireAuth>
            <StudentOnly>
              <Suspense fallback={<Splash />}>
                <StudentLiveRoom />
              </Suspense>
            </StudentOnly>
          </RequireAuth>
        }
      />
      <Route
        path="/live/external/:sessionId"
        element={
          <RequireAuth>
            <Suspense fallback={<Splash />}>
              <ExternalClassRoom />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/board/:id"
        element={
          <RequireAuth>
            <Suspense fallback={<Splash />}>
              <BoardRoom />
            </Suspense>
          </RequireAuth>
        }
      />

      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        path="/signup"
        element={
          <GuestOnly>
            <SignupPage />
          </GuestOnly>
        }
      />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
    </>
  )
}
