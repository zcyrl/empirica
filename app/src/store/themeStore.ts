import { create } from 'zustand'

type Theme = 'light' | 'dark'

interface ThemeState {
  theme: Theme
  resolvedTheme: Theme
  toggleTheme: () => void
  initTheme: () => void
}

const applyTheme = (t: Theme) => {
  document.documentElement.classList.toggle('dark', t === 'dark')
  document.documentElement.dataset.theme = t
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: 'dark',
  resolvedTheme: 'dark',

  toggleTheme: () => {
    const next: Theme = get().resolvedTheme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('empirica-theme', next)
    } catch {
      /* private mode */
    }
    applyTheme(next)
    set({ theme: next, resolvedTheme: next })
  },

  initTheme: () => {
    let stored: string | null = null
    try {
      stored = localStorage.getItem('empirica-theme')
    } catch {
      /* private mode */
    }
    const theme: Theme = stored === 'light' || stored === 'dark' ? stored : 'dark'
    applyTheme(theme)
    set({ theme, resolvedTheme: theme })
  },
}))
