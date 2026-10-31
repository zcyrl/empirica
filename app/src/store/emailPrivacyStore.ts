import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useAuthStore } from './authStore'

interface EmailPrivacyState {
  /** Per-user (by user id, or 'anon') preference for hiding email. */
  hiddenByUser: Record<string, boolean>
  setHidden: (key: string, value: boolean) => void
}

export const useEmailPrivacyStore = create<EmailPrivacyState>()(
  persist(
    (set) => ({
      hiddenByUser: {},
      setHidden: (key, value) =>
        set((s) => ({ hiddenByUser: { ...s.hiddenByUser, [key]: value } })),
    }),
    { name: 'empirica-email-privacy' },
  ),
)

/** Reactive hook returning the current user's hide-email preference + setter. */
export function useHideEmail() {
  const user = useAuthStore((s) => s.user)
  const key = user?.id || 'anon'
  const hideEmail = useEmailPrivacyStore((s) => !!s.hiddenByUser[key])
  const setHideEmail = (value: boolean) =>
    useEmailPrivacyStore.getState().setHidden(key, value)
  const toggleHideEmail = () => setHideEmail(!hideEmail)
  return { hideEmail, setHideEmail, toggleHideEmail }
}
