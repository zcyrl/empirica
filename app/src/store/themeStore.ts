import { create } from 'zustand'

export type ThemeId = 'dark' | 'light' | 'sage' | 'rose' | 'midnight'

export interface ThemeOption {
  id: ThemeId
  name: string
  swatch: string
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'dark', name: 'Mocha Dark', swatch: 'linear-gradient(135deg, #1c1612 50%, #c8966e 50%)' },
  { id: 'light', name: 'Mocha Light', swatch: 'linear-gradient(135deg, #fbf6ee 50%, #7b5336 50%)' },
  { id: 'sage', name: 'Sage', swatch: 'linear-gradient(135deg, #edf1ea 50%, #597856 50%)' },
  { id: 'rose', name: 'Rose Sand', swatch: 'linear-gradient(135deg, #faedeb 50%, #b35d57 50%)' },
  { id: 'midnight', name: 'Midnight Ink', swatch: 'linear-gradient(135deg, #12161f 50%, #8ba8dc 50%)' },
]

interface ThemeState {
  theme: ThemeId
  resolvedTheme: ThemeId
  setTheme: (theme: ThemeId) => void
  toggleTheme: () => void
  initTheme: () => void
}

const applyTheme = (t: ThemeId) => {
  const isDark = t === 'dark' || t === 'midnight'
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.dataset.theme = t
  if (document.body) {
    document.body.dataset.theme = t
  }
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: 'dark',
  resolvedTheme: 'dark',

  setTheme: (t: ThemeId) => {
    try {
      localStorage.setItem('empirica-theme', t)
      localStorage.setItem('theme', t)
    } catch {
      /* private mode */
    }
    applyTheme(t)
    set({ theme: t, resolvedTheme: t })
  },

  toggleTheme: () => {
    const next: ThemeId = get().resolvedTheme === 'dark' ? 'light' : 'dark'
    get().setTheme(next)
  },

  initTheme: () => {
    let stored: string | null = null
    try {
      stored = localStorage.getItem('empirica-theme') || localStorage.getItem('theme')
    } catch {
      /* private mode */
    }
    if (stored === 'ink') stored = 'midnight'
    const valid: ThemeId =
      stored && ['dark', 'light', 'sage', 'rose', 'midnight'].includes(stored)
        ? (stored as ThemeId)
        : 'dark'
    applyTheme(valid)
    set({ theme: valid, resolvedTheme: valid })
  },
}))
