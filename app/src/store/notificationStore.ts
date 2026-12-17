import { create } from 'zustand'
import { api } from '../lib/api'
import type { NotificationItem } from '../lib/types'

interface NotificationState {
  items: NotificationItem[]
  unread: number
  loaded: boolean
  refresh: () => Promise<void>
  markRead: (ids: number[], all?: boolean) => Promise<void>
  reset: () => void
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  items: [],
  unread: 0,
  loaded: false,

  refresh: async () => {
    try {
      const data = await api<{ items: NotificationItem[]; unread: number }>('/api/notifications')
      set({ items: data.items || [], unread: data.unread || 0, loaded: true })
    } catch {
      // Signed out / offline: keep the last known state quietly.
    }
  },

  markRead: async (ids, all = false) => {
    if (!all && ids.length === 0) return
    await api('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify(all ? { all: true } : { ids }),
    })
    const now = Date.now()
    set((state) => {
      const items = all
        ? state.items.map((n) => ({ ...n, readAt: n.readAt ?? now }))
        : state.items.map((n) => (ids.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n))
      return { items, unread: all ? 0 : items.filter((n) => !n.readAt).length }
    })
  },

  reset: () => set({ items: [], unread: 0, loaded: false }),
}))

let started = false
let intervalId: number | null = null

/** One shared 5-minute poll for the whole app while the tab is visible; focusing or opening the tab refreshes at once. */
export function initNotifications(): void {
  if (started || typeof window === 'undefined') return
  started = true
  const refresh = () => {
    if (document.visibilityState === 'visible') void useNotificationStore.getState().refresh()
  }
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', refresh)
  intervalId = window.setInterval(refresh, 300_000)
  refresh()
}

export function stopNotifications(): void {
  if (intervalId !== null) window.clearInterval(intervalId)
  intervalId = null
  started = false
}
