import { create } from 'zustand'

export interface ToastMessage {
  id: number
  text: string
  kind: 'ok' | 'err'
}

interface ToastState {
  toasts: ToastMessage[]
  push: (text: string, kind?: 'ok' | 'err') => void
  dismiss: (id: number) => void
}

let nextId = 1

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (text, kind = 'ok') => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }))
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    }, 3400)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))
