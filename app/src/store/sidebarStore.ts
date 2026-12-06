import { create } from 'zustand'

const STORAGE_KEY = 'empirica.sidebar.compact'

function readInitialCompact(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

interface SidebarState {
  compact: boolean
  setCompact: (compact: boolean) => void
  toggleCompact: () => void
}

export const useSidebarStore = create<SidebarState>((set) => ({
  compact: typeof window !== 'undefined' ? readInitialCompact() : false,
  setCompact: (compact) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, compact ? '1' : '0')
    } catch {
      /* ignore storage errors */
    }
    set({ compact })
  },
  toggleCompact: () =>
    set((s) => {
      const next = !s.compact
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
      } catch {
        /* ignore storage errors */
      }
      return { compact: next }
    }),
}))
