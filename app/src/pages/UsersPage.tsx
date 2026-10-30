import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useToastStore } from '../store/toastStore'
import type { UserRow } from '../lib/types'
import Splash from '../components/Splash'

type Role = 'student' | 'teacher' | 'therapist'

export default function UsersPage() {
  const push = useToastStore((s) => s.push)
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [grantEmail, setGrantEmail] = useState('')
  const [grantRole, setGrantRole] = useState<Role>('teacher')
  const [busy, setBusy] = useState(false)

  const reload = () => {
    api<UserRow[]>('/api/admin/users')
      .then(setUsers)
      .catch((e) => push(e instanceof Error ? e.message : 'Failed to load users', 'err'))
  }
  useEffect(reload, [])

  const setRole = async (email: string, role: Role) => {
    setBusy(true)
    try {
      await api('/api/admin/users/role', { method: 'POST', body: JSON.stringify({ email, role }) })
      push(
        role === 'student'
          ? `${email} is now a student — portal rights removed.`
          : `${email} is now a ${role} — their portal tab appears on next login/refresh.`,
      )
      reload()
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to update role', 'err')
    } finally {
      setBusy(false)
    }
  }

  const revokeSession = async (email: string) => {
    setBusy(true)
    try {
      const res = await api<{ email: string }>('/api/admin/users/' + encodeURIComponent(email) + '/action', {
        method: 'POST',
        body: JSON.stringify({ action: 'revoke_session' }),
      })
      push(`${res.email} signed out everywhere — their device is kicked.`, 'ok')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Failed to revoke session', 'err')
    } finally {
      setBusy(false)
    }
  }

  if (!users) return <Splash />

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[36px] leading-tight font-semibold">Users</h1>
          <p className="font-ui mt-1 text-[13.5px] text-muted">
            Admin only — choose who gets portal rights, and revoke devices.
          </p>
        </div>
      </header>

      {/* Grant rights by email */}
      <div className="rounded-card mb-6 border border-accent/40 bg-accent/5 p-5">
        <h2 className="text-[17px] font-semibold">Grant portal rights by email</h2>
        <p className="font-ui mt-1 text-[12.5px] text-muted">
          The account must already exist — ask them to sign up first. Teachers get the Teacher
          Portal; therapists get the Therapy Portal (private sessions, encrypted Meet links).
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            value={grantEmail}
            onChange={(e) => setGrantEmail(e.target.value)}
            placeholder="name@example.com"
            className="border-border bg-bg min-w-[240px] flex-1 rounded-lg border px-3 py-2.5 text-[14px] outline-none placeholder:text-muted/50 focus:border-accent"
          />
          <select
            value={grantRole}
            onChange={(e) => setGrantRole(e.target.value as Role)}
            className="border-border bg-bg rounded-lg border px-3 py-2.5 text-[14px] outline-none focus:border-accent"
          >
            <option value="teacher">Teacher</option>
            <option value="therapist">Therapist</option>
          </select>
          <button
            type="button"
            disabled={busy || !grantEmail.trim()}
            onClick={() => setRole(grantEmail.trim().toLowerCase(), grantRole)}
            className="bg-accent hover:bg-accent-hover font-ui rounded-lg px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-60 dark:text-bg"
          >
            Grant {grantRole === 'teacher' ? 'Teacher' : 'Therapist'} rights
          </button>
        </div>
      </div>

      <div className="rounded-card border border-border bg-surface/80 divide-y divide-border/60">
        {users.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="bg-accent text-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
              {(u.firstName || u.email).slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold">
                {u.displayName || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]}
              </p>
              <p className="font-ui truncate text-[12px] text-muted">{u.email}</p>
            </div>
            <span
              className={
                'font-ui rounded-md border px-2 py-0.5 text-[11px] font-bold ' +
                (u.isAdmin
                  ? 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                  : u.role === 'teacher'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : u.role === 'therapist'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-border text-muted')
              }
            >
              {u.isAdmin ? 'Admin' : u.role === 'teacher' ? 'Teacher' : u.role === 'therapist' ? 'Therapist' : 'Student'}
            </span>
            {!u.isAdmin && (
              <>
                <select
                  value={u.role === 'teacher' || u.role === 'therapist' ? u.role : 'student'}
                  disabled={busy}
                  onChange={(e) => setRole(u.email, e.target.value as Role)}
                  className="border-border bg-bg font-ui rounded-lg border px-2.5 py-1.5 text-[12px] outline-none focus:border-accent"
                  title="Change role"
                >
                  <option value="student">Student</option>
                  <option value="teacher">Teacher</option>
                  <option value="therapist">Therapist</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => revokeSession(u.email)}
                  title="Sign this account out on all devices"
                  className="font-ui rounded-lg border border-border px-3 py-1.5 text-[12px] font-semibold text-muted transition-colors hover:border-danger hover:text-danger disabled:opacity-50"
                >
                  Revoke session
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
