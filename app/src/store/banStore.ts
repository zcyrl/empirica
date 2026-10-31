import { create } from 'zustand'

interface BanState {
  banned: boolean
  reason: string | null
  contact: string
  deleteAt: number | null
  setBan: (reason: string | null, contact?: string, deleteAt?: number | null) => void
  clear: () => void
}

export const useBanStore = create<BanState>((set) => ({
  banned: false,
  reason: null,
  contact: 'contact@empirica-igcse.com',
  deleteAt: null,
  setBan: (reason, contact, deleteAt) =>
    set({
      banned: true,
      reason,
      contact: contact || 'contact@empirica-igcse.com',
      deleteAt: deleteAt ?? null,
    }),
  clear: () => set({ banned: false, reason: null, deleteAt: null }),
}))
