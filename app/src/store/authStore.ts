import { create } from 'zustand'
import { api } from '../lib/api'

export type AuthStatus = 'loading' | 'authed' | 'guest'

export interface AuthUser {
  id?: string
  email: string
  firstName?: string | null
  lastName?: string | null
  displayName?: string | null
  avatarUrl?: string | null
  createdAt?: number | string | null
  isAdmin?: boolean
  /** Stable pseudonym (e.g. "Student-7f3a2c") used for watermarks & privacy. */
  alias?: string
  /** 'student' | 'teacher' | 'therapist' — admins can do everything. */
  role?: 'student' | 'teacher' | 'therapist'
}

export const isTeacher = (u: AuthUser | null) => !!u && (u.role === 'teacher' || u.isAdmin === true)
export const isTherapist = (u: AuthUser | null) => !!u && (u.role === 'therapist' || u.isAdmin === true)

interface AuthState {
  user: AuthUser | null
  status: AuthStatus
  signup: (email: string, password: string, firstName: string, lastName: string) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  init: () => Promise<void>
  updateProfile: (patch: { firstName?: string; lastName?: string; displayName?: string }) => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  status: 'loading',

  signup: async (email, password, firstName, lastName) => {
    const user = await api<AuthUser>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, firstName, lastName }),
    })
    set({ user, status: 'authed' })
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
    set({ user })
  },
}))
