import { create } from 'zustand'
import { api } from '../lib/api'

export type AuthStatus = 'loading' | 'authed' | 'guest'

export interface AuthUser {
  id?: string
  email: string
  firstName?: string | null
  middleName?: string | null
  lastName?: string | null
  displayName?: string | null
  /** Stable public ID shown in the profile and video watermark. */
  studentCode?: string | null
  avatarUrl?: string | null
  bannerUrl?: string | null
  newsletterOptIn?: boolean
  createdAt?: number | string | null
  isAdmin?: boolean
  isAnonymous?: boolean
  /** Stable pseudonym (e.g. "Student-7f3a2c") used for watermarks & privacy. */
  alias?: string
  /** Admins can do everything; an assistant helps a teacher with chosen courses. */
  role?: 'student' | 'teacher' | 'therapist' | 'assistant'
  /** Active teacher subscription plan tier when authorized, else null. */
  teacherPlan?: 'free' | 'monthly' | 'quarterly' | 'yearly' | null
  /** Whether the student guided onboarding tour was completed or skipped. */
  studentTourDone?: boolean
}

export interface ProfilePatch {
  firstName?: string
  middleName?: string
  lastName?: string
  displayName?: string
  avatarUrl?: string | null
  bannerUrl?: string | null
  newsletterOptIn?: boolean
}

export const isTeacher = (u: AuthUser | null) => !!u && (u.role === 'teacher' || u.isAdmin === true)
export const isTherapist = (u: AuthUser | null) => !!u && (u.role === 'therapist' || u.isAdmin === true)

interface AuthState {
  user: AuthUser | null
  status: AuthStatus
  signup: (
    email: string,
    password: string,
    firstName?: string,
    middleName?: string,
    lastName?: string,
    newsletterOptIn?: boolean,
    confirmPassword?: string,
    turnstileToken?: string,
    verificationToken?: string,
    whatsapp?: string,
  ) => Promise<string>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  init: () => Promise<void>
  updateProfile: (patch: ProfilePatch) => Promise<AuthUser>
  setTeacherPlan: (plan: AuthUser['teacherPlan']) => void
  markStudentTourDone: () => void
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  deleteAccount: (password: string) => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  status: 'loading',

  signup: async (
    email,
    password,
    firstName,
    middleName,
    lastName,
    newsletterOptIn = false,
    confirmPassword,
    turnstileToken,
    verificationToken,
    whatsapp,
  ) => {
    const data = await api<{ ok: boolean; message?: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        firstName,
        middleName,
        lastName,
        whatsapp,
        newsletterOptIn,
        confirmPassword,
        turnstileToken,
        verificationToken,
      }),
    })
    // Anti-enumeration: signup no longer auto-logs in. Caller redirects to login.
    return data.message || 'Account created. Please log in.'
  },

  login: async (email, password) => {
    const user = await api<AuthUser>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    set({ user, status: 'authed' })
  },

  logout: async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch {
      /* clear locally regardless */
    }
    set({ user: null, status: 'guest' })
  },

  init: async () => {
    try {
      const user = await api<AuthUser>('/api/auth/me')
      set({ user, status: 'authed' })
    } catch {
      set({ user: null, status: 'guest' })
    }
  },

  updateProfile: async (patch) => {
    const user = await api<AuthUser>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    })
    set((state) => ({ user: state.user ? { ...state.user, ...user } : user }))
    return user
  },

  setTeacherPlan: (plan) => {
    set((state) => (state.user ? { user: { ...state.user, teacherPlan: plan ?? null } } : state))
  },

  markStudentTourDone: () => {
    set((state) => (state.user ? { user: { ...state.user, studentTourDone: true } } : state))
  },

  changePassword: async (currentPassword, newPassword) => {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    })
  },

  deleteAccount: async (password) => {
    await api('/api/auth/delete-account', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
    set({ user: null, status: 'guest' })
  },
}))
