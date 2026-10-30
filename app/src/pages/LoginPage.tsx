import { FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Logo from '../components/Logo'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'

export default function LoginPage() {
  const login = useAuthStore((s) => s.login)
  const push = useToastStore((s) => s.push)
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(email, password)
      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
      push(err instanceof Error ? err.message : 'Login failed', 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-bg flex min-h-full items-center justify-center px-4 py-10">
      <div className="animate-fade-up w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo size={56} />
          <h1 className="text-[28px] font-semibold">Welcome back</h1>
          <p className="font-ui text-[13.5px] text-muted">Log in to continue learning.</p>
        </div>

        <form onSubmit={submit} className="rounded-card border border-border bg-surface p-6 shadow-sm">
          <label className="font-ui block text-[12.5px] font-semibold text-muted">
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
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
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
            {busy ? 'Logging in…' : 'Log in'}
          </button>

          <p className="font-ui mt-4 text-center text-[13px] text-muted">
            New to Empirica?{' '}
            <Link to="/signup" className="text-accent font-semibold hover:underline">
              Create an account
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
