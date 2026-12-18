import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import MobileNav from './components/MobileNav'
import Toast from './components/Toast'
import BanOverlay from './components/BanOverlay'
import Splash from './components/Splash'
import TeacherInstapayGate from './components/InstapaySetup'
import { useAuthStore } from './store/authStore'
import { useThemeStore } from './store/themeStore'
import { Suspense, lazy, useEffect, type ReactNode } from 'react'

import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import Dashboard from './pages/Dashboard'
import Courses from './pages/Courses'
import ManageCourses from './pages/ManageCourses'
import PayPage from './pages/Pay'
import StudentLiveSessions from './pages/StudentLiveSessions'
import Homework from './pages/Homework'
import History from './pages/History'
import ProfilePage from './pages/ProfilePage'
import FeedbackPage from './pages/FeedbackPage'
import RequestsPage from './pages/RequestsPage'
import TeacherRoom from './pages/teacher/Room'
import TeacherRoomPay from './pages/teacher/RoomPay'
import TeacherLiveSessions from './pages/teacher/LiveSessions'
import NotePreview from './pages/teacher/NotePreview'
import UsersPage from './pages/UsersPage'
import TeacherOverview from './pages/teacher/Overview'
import TeacherLessons from './pages/teacher/Lessons'
import TeacherHomework from './pages/teacher/Homework'
import TeacherStudents from './pages/teacher/Students'
import TeacherPayments from './pages/teacher/Payments'
import TeacherHistory from './pages/teacher/History'
import Therapy from './pages/Therapy'
import TherapyOverview from './pages/therapy/Overview'
import TherapyRequests from './pages/therapy/Requests'
import TherapySessions from './pages/therapy/Sessions'
import TherapyHistory from './pages/therapy/History'
import LessonPlayer from './pages/LessonPlayer'

// LiveKit is heavy; keep it out of the main bundle until someone opens a class.
const TeacherLiveRoom = lazy(() => import('./components/live/TeacherLiveRoom'))
const StudentLiveRoom = lazy(() => import('./components/live/StudentLiveRoom'))
// The writing board (and pdf.js, loaded on demand inside it) is its own chunk too.
const BoardRoom = lazy(() => import('./pages/BoardRoom'))
const ExternalClassRoom = lazy(() => import('./pages/ExternalClassRoom'))
// Admin money dashboard: its own chunk, only loaded by admins.
const MoneyPage = lazy(() => import('./pages/admin/Money'))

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
        <Outlet />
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
