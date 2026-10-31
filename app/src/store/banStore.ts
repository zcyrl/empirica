import { create } from 'zustand'

interface BanState {
  banned: boolean
  reason: string | null
  contact: string
  setBan: (reason: string | null, contact?: string) => void
  clear: () => void
}

export const useBanStore = create<BanState>((set) => ({
  banned: false,
  reason: null,
  contact: 'contact@empirica-igcse.com',
  setBan: (reason, contact) =>
    set({ banned: true, reason, contact: contact || 'contact@empirica-igcse.com' }),
  clear: () => set({ banned: false, reason: null }),
}))
