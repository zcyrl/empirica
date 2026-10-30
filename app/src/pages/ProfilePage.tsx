import { FormEvent, useState } from 'react'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'

export default function ProfilePage() {
  const user = useAuthStore((s) => s.user)
  const updateProfile = useAuthStore((s) => s.updateProfile)
  const push = useToastStore((s) => s.push)
  const [firstName, setFirstName] = useState(user?.firstName ?? '')
  const [lastName, setLastName] = useState(user?.lastName ?? '')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await updateProfile({
        firstName: firstName.trim() || undefined,
        lastName: lastName.trim() || undefined,
        displayName: displayName.trim() || undefined,
      })
      push('Profile saved.')
    } catch (err) {
      push(err instanceof Error ? err.message : 'Failed to save', 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-xl">
      <header className="mb-5">
        <h1 className="text-[36px] leading-tight font-semibold">Profile</h1>
        <p className="font-ui mt-1 text-[13.5px] text-muted">Your account details.</p>
      </header>

      <div className="rounded-card border border-border bg-surface/80 p-6">
        <div className="mb-5 flex items-center gap-4">
          <div className="bg-accent text-bg flex h-14 w-14 items-center justify-center rounded-full text-[20px] font-bold">
            {(user?.firstName || user?.email || '?').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <p className="text-[16px] font-semibold">{user?.displayName || user?.firstName || 'Student'}</p>
            <p className="font-ui text-[12.5px] text-muted">{user?.email}</p>
            <p className="font-ui mt-0.5 text-[11.5px] text-muted">
              Role: {user?.isAdmin ? 'Admin' : user?.role === 'teacher' ? 'Teacher' : 'Student'}
            </p>
          </div>
        </div>

        <form onSubmit={submit}>
          <div className="grid grid-cols-2 gap-3">
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              First name
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
              />
            </label>
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              Last name
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
              />
            </label>
          </div>
          <label className="font-ui mt-3 block text-[12.5px] font-semibold text-muted">
            Display name (optional)
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="How your teachers see you"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="bg-accent hover:bg-accent-hover font-ui mt-5 rounded-lg px-5 py-2.5 text-[13.5px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </form>
      </div>
    </div>
  )
}
