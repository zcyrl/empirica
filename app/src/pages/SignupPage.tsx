import { FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Logo from '../components/Logo'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'

export default function SignupPage() {
  const signup = useAuthStore((s) => s.signup)
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setError('')
    setBusy(true)
    try {
      await signup(email, password, firstName, lastName)
      push('Welcome to Empirica! A confirmation email is on its way.')
      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed')
      push(err instanceof Error ? err.message : 'Signup failed', 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-bg flex min-h-full items-center justify-center px-4 py-10">
      <div className="animate-fade-up w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo size={56} />
          <h1 className="text-[28px] font-semibold">Create your account</h1>
          <p className="font-ui text-[13.5px] text-muted">Pick a teacher. Learn your way. Know where you stand.</p>
        </div>

        <form onSubmit={submit} className="rounded-card border border-border bg-surface p-6 shadow-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              First name
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First"
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] text-text outline-none placeholder:text-muted/50 focus:border-accent"
              />
            </label>
            <label className="font-ui block text-[12.5px] font-semibold text-muted">
              Last name
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last"
                className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] text-text outline-none placeholder:text-muted/50 focus:border-accent"
              />
            </label>
          </div>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] text-text outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>
          <label className="font-ui mt-4 block text-[12.5px] font-semibold text-muted">
            Password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="border-border bg-bg mt-1.5 w-full rounded-lg border px-3 py-2.5 text-[14px] text-text outline-none placeholder:text-muted/50 focus:border-accent"
            />
          </label>

          {error && (
            <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[13px] text-red-600 dark:text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="bg-accent hover:bg-accent-hover disabled:opacity-60 font-ui mt-5 w-full rounded-lg py-2.5 text-[14px] font-semibold text-white transition-colors dark:text-bg"
          >
            {busy ? 'Creating account…' : 'Sign up'}
          </button>

          <p className="font-ui mt-4 text-center text-[13px] text-muted">
            Already have an account?{' '}
            <Link to="/login" className="text-accent font-semibold hover:underline">
              Log in
            </Link>
          </p>
        </form>

        <p className="font-ui mt-6 text-center text-[12px] text-muted/70">
          <Link to="/" className="hover:text-accent">← Back to the Empirica home page</Link>
        </p>
      </div>
    </div>
  )
}
