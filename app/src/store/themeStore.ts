import { create } from 'zustand'

/** A concrete theme (what is painted). */
export type ThemeId = 'dark' | 'light' | 'sage' | 'rose' | 'midnight'
/** What the person chose: a theme, or follow the device's light/dark setting. */
export type ThemePref = ThemeId | 'auto'

export interface ThemeOption {
  id: ThemeId
  name: string
  mode: 'light' | 'dark'
  /** Real colours of the theme, used to draw the picker previews. */
  palette: { bg: string; surface: string; surface2: string; border: string; text: string; muted: string; accent: string }
  /** @deprecated kept for older callers; previews use `palette`. */
  swatch: string
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'light',
    name: 'Mocha Light',
    mode: 'light',
    palette: { bg: '#f4ede4', surface: '#fbf7f1', surface2: '#f2e9dc', border: '#e3d6c6', text: '#3b2a20', muted: '#755f4e', accent: '#8b5e3c' },
    swatch: 'linear-gradient(135deg, #fbf6ee 50%, #7b5336 50%)',
  },
  {
    id: 'sage',
    name: 'Sage',
    mode: 'light',
    palette: { bg: '#eef0e6', surface: '#f7f8f1', surface2: '#edf0e4', border: '#d9ddc9', text: '#2e3a2c', muted: '#64705c', accent: '#5f7a52' },
    swatch: 'linear-gradient(135deg, #edf1ea 50%, #597856 50%)',
  },
  {
    id: 'rose',
    name: 'Rose Sand',
    mode: 'light',
    palette: { bg: '#f6ebe7', surface: '#fcf5f2', surface2: '#f4e3dd', border: '#ead6d0', text: '#46302e', muted: '#83605a', accent: '#b0605a' },
    swatch: 'linear-gradient(135deg, #faedeb 50%, #b35d57 50%)',
  },
  {
    id: 'dark',
    name: 'Mocha Dark',
    mode: 'dark',
    palette: { bg: '#15110e', surface: '#1e1814', surface2: '#27201a', border: '#34291f', text: '#f3e9dd', muted: '#a8957f', accent: '#d4a27a' },
    swatch: 'linear-gradient(135deg, #1c1612 50%, #c8966e 50%)',
  },
  {
    id: 'midnight',
    name: 'Midnight Ink',
    mode: 'dark',
    palette: { bg: '#12161b', surface: '#1a2027', surface2: '#242c36', border: '#2a333c', text: '#e6ebf0', muted: '#8d9aa8', accent: '#8fb3d9' },
    swatch: 'linear-gradient(135deg, #12161f 50%, #8ba8dc 50%)',
  },
]

const THEME_IDS = THEME_OPTIONS.map((t) => t.id)
/** What "Auto" paints for a light / dark device. */
export const AUTO_LIGHT: ThemeId = 'light'
export const AUTO_DARK: ThemeId = 'dark'

export const themeOption = (id: ThemeId) => THEME_OPTIONS.find((t) => t.id === id) ?? THEME_OPTIONS[3]

interface ThemeState {
  /** The person's choice (may be 'auto'). */
  theme: ThemePref
  /** The theme actually painted. */
  resolvedTheme: ThemeId
  setTheme: (theme: ThemePref) => void
  toggleTheme: () => void
  initTheme: () => void
}

const darkQuery = () =>
  typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null

const resolve = (pref: ThemePref): ThemeId => (pref === 'auto' ? (darkQuery()?.matches ? AUTO_DARK : AUTO_LIGHT) : pref)

const applyTheme = (t: ThemeId) => {
  const opt = themeOption(t)
  document.documentElement.classList.toggle('dark', opt.mode === 'dark')
  document.documentElement.dataset.theme = t
  if (document.body) document.body.dataset.theme = t
  // Browser UI (mobile address bar, PWA title bar) follows the theme too.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', opt.palette.bg)
}

let unwatch: (() => void) | null = null

export const useThemeStore = create<ThemeState>((set, get) => {
  /** While on Auto, repaint when the device switches between light and dark. */
  const watchDevice = (pref: ThemePref) => {
    unwatch?.()
    unwatch = null
    const q = darkQuery()
    if (pref !== 'auto' || !q) return
    const onChange = () => {
      if (get().theme !== 'auto') return
      const t = resolve('auto')
      applyTheme(t)
      set({ resolvedTheme: t })
    }
    q.addEventListener('change', onChange)
    unwatch = () => q.removeEventListener('change', onChange)
  }

  return {
    theme: 'dark',
    resolvedTheme: 'dark',

    setTheme: (pref: ThemePref) => {
      try {
        localStorage.setItem('empirica-theme', pref)
        localStorage.setItem('theme', pref)
      } catch {
        /* private mode */
      }
      const t = resolve(pref)
      applyTheme(t)
      watchDevice(pref)
      set({ theme: pref, resolvedTheme: t })
    },

    toggleTheme: () => {
      const next: ThemeId = themeOption(get().resolvedTheme).mode === 'dark' ? AUTO_LIGHT : AUTO_DARK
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
      const pref: ThemePref =
        stored === 'auto' || (stored && (THEME_IDS as string[]).includes(stored)) ? (stored as ThemePref) : 'dark'
      const t = resolve(pref)
      applyTheme(t)
      watchDevice(pref)
      set({ theme: pref, resolvedTheme: t })
    },
  }
})
