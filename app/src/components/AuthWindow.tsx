import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { X, Eye, EyeOff, Loader2, Mail, Check, KeyRound } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'
import Turnstile from './Turnstile'

export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset'

interface AuthWindowProps {
  initialMode?: AuthMode
  resetToken?: string
  onClose?: () => void
}

export default function AuthWindow({ initialMode = 'login', resetToken, onClose }: AuthWindowProps) {
  const [searchParams] = useSearchParams()
  const tokenFromUrl = resetToken || searchParams.get('token') || ''
  const defaultMode: AuthMode = tokenFromUrl ? 'reset' : initialMode

  const [mode, setMode] = useState<AuthMode>(defaultMode)
  const navigate = useNavigate()
  const login = useAuthStore((s) => s.login)
  const signup = useAuthStore((s) => s.signup)
  const push = useToastStore((s) => s.push)

  // Form states
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [emailFeatures, setEmailFeatures] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileKey, setTurnstileKey] = useState(0)
  const [magicLinkSent, setMagicLinkSent] = useState(false)
  const [magicSandboxLink, setMagicSandboxLink] = useState('')
  const [forgotSent, setForgotSent] = useState(false)
  const [forgotSandboxLink, setForgotSandboxLink] = useState('')

  const handleClose = () => {
    if (onClose) {
      onClose()
      return
    }
    // The SPA lives under /app, so navigate('/') would land on the app root and
    // bounce straight back to /login while signed out. Leave the SPA entirely.
    window.location.assign('/')
  }

  const switchMode = (newMode: AuthMode) => {
    setError('')
    setForgotSent(false)
    setMagicLinkSent(false)
    setMagicSandboxLink('')
    setForgotSandboxLink('')
    setTurnstileToken('')
    setTurnstileKey((key) => key + 1)
    setMode(newMode)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    // ── Forgot Password Flow ──
    if (mode === 'forgot') {
      if (!email.trim() || !email.includes('@')) {
        setError('Please enter a valid email address.')
        return
      }
      setBusy(true)
      try {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to send reset link.')
        setForgotSent(true)
        /* direct reset link removed for security */
        push('Password reset link sent! Check your inbox.')
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to send reset link.'
        setError(msg)
      } finally {
        setBusy(false)
      }
      return
    }

    // ── Reset Password Flow ──
    if (mode === 'reset') {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.')
        return
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.')
        return
      }
      if (!tokenFromUrl) {
        setError('Missing or invalid reset token. Please request a new reset link.')
        return
      }

      setBusy(true)
      try {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: tokenFromUrl, password }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Password reset failed.')

        // If returned token/user, update store
        if (data.token) {
          localStorage.setItem('empirica_token', data.token)
        }
        if (data.user) {
          localStorage.setItem('empirica_user', JSON.stringify(data.user))
        }

        // Initialize store so the user is marked authed
        await useAuthStore.getState().init()

        push('Password reset successfully! Welcome back to Empirica 🎉')
        navigate('/dashboard')
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Password reset failed.'
        setError(msg)
      } finally {
        setBusy(false)
      }
      return
    }

    // ── Login / Signup Flow ──
    if (!email.trim()) {
      setError('Please enter your email.')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    if (mode === 'signup' && !turnstileToken) {
      setError('Please complete the CAPTCHA challenge.')
      return
    }

    setBusy(true)
    try {
      if (mode === 'signup') {
        await signup(
          email.trim(),
          password,
          firstName.trim(),
          lastName.trim(),
          emailFeatures,
          confirmPassword,
          turnstileToken,
        )
        push('Account created! Welcome to Empirica 🎉')
      } else {
        await login(email.trim(), password)
        push('Welcome back to Empirica!')
      }

      const redirect = searchParams.get('from') || '/dashboard'
      navigate(redirect)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.'
      setError(msg)
      push(msg, 'err')
      if (mode === 'signup') {
        setTurnstileToken('')
        setTurnstileKey((key) => key + 1)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleMagicLink = async () => {
    setError('')
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address first.')
      return
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send sign-in link.')
      setMagicLinkSent(true)
      push('A secure sign-in link has been sent to ' + email)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send sign-in link.'
      setError(msg)
      push(msg, 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative w-full max-w-[460px] rounded-3xl border border-border bg-surface p-6 sm:p-8 text-text shadow-2xl backdrop-blur-2xl transition-all duration-300">
      {/* Top Header Row with Only Close Button (No redundant Back button) */}
      <div className="flex items-center justify-end pb-3">
        <button
          type="button"
          onClick={handleClose}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      {/* Main Title & Subtitle */}
      <div className="pt-1 pb-5">
        <h2 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-text transition-all duration-300">
          {mode === 'login' && 'Sign in to continue'}
          {mode === 'signup' && 'Create account'}
          {mode === 'forgot' && 'Reset your password'}
          {mode === 'reset' && 'Set new password'}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted transition-all duration-300">
          {mode === 'login' && 'Sign in to access your courses and save progress.'}
          {mode === 'signup' && 'Join Empirica to learn with the best and track your IGCSE journey.'}
          {mode === 'forgot' && "Enter your account email and we'll send you a password reset link."}
          {mode === 'reset' && 'Choose a strong new password with at least 8 characters.'}
        </p>
      </div>

      {/* Error notification banner */}
      {error && (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[12.5px] text-red-400 animate-fade-in">
          {error}
        </div>
      )}

      {/* Forgot password confirmation banner with spam note */}
      {forgotSent && (
        <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-3 text-[12.5px] text-emerald-400 animate-fade-in">
          <div className="flex items-center gap-2 font-medium">
            <Mail size={16} />
            <span>Reset link sent!</span>
          </div>
          <p className="mt-1 pl-6 text-[11.5px] opacity-90">
            If an account exists for <strong className="text-text">{email}</strong>, check your inbox. Can&apos;t find it? Please check your spam or junk folder.
          </p>

        </div>
      )}

      {/* Magic link confirmation banner with spam hint */}
      {magicLinkSent && (
        <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-3 text-[12.5px] text-emerald-400 animate-fade-in">
          <div className="flex items-center gap-2 font-medium">
            <Mail size={16} />
            <span>Check your inbox for a quick sign-in link!</span>
          </div>
          <p className="mt-1 pl-6 text-[11.5px] opacity-90">
            Can&apos;t find the email? Please check your spam or junk folder.
          </p>
        </div>
      )}

      {/* Auth Form with smooth element transitions */}
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Name Fields (smooth slide down when creating account) */}
        <div
          className={cn(
            'grid grid-cols-2 gap-2.5 overflow-hidden transition-all duration-300 ease-in-out',
            mode === 'signup' ? 'max-h-24 opacity-100 mb-1' : 'max-h-0 opacity-0 mb-0 pointer-events-none',
          )}
        >
          <div>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
          </div>
          <div>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last name"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
          </div>
        </div>

        {/* Email Input (hidden in reset mode) */}
        {mode !== 'reset' && (
          <div>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
          </div>
        )}

        {/* Password Input (hidden in forgot mode) */}
        {mode !== 'forgot' && (
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'reset' ? 'New password (min. 8 chars)' : '••••••••••••'}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 pr-11 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40 tracking-wider"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              tabIndex={-1}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted hover:text-text transition-colors cursor-pointer"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        )}

        {/* Confirm Password Input (in signup or reset mode) */}
        {(mode === 'signup' || mode === 'reset') && (
          <div>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40 tracking-wider"
            />
          </div>
        )}

        {/* Cloudflare Turnstile — account creation only */}
        {mode === 'signup' && (
          <div className="rounded-2xl border border-border bg-surface-2/60 px-3 py-3">
            <Turnstile
              action="signup"
              resetKey={turnstileKey}
              onToken={setTurnstileToken}
              className="flex justify-center"
            />
            <p className="mt-1.5 text-center text-[10.5px] text-muted/70">
              Protected by Cloudflare Turnstile
            </p>
          </div>
        )}

        {/* Forgot password link in login mode */}
        {mode === 'login' && (
          <div className="flex justify-end pt-0.5">
            <button
              type="button"
              onClick={() => switchMode('forgot')}
              className="text-[12px] text-muted hover:text-accent transition-colors cursor-pointer font-medium"
            >
              Forgot password?
            </button>
          </div>
        )}

        {/* Primary Action Button */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-2xl bg-text hover:opacity-90 text-bg py-3.5 px-4 text-[14.5px] font-bold tracking-tight transition-all duration-200 cursor-pointer hover:shadow-lg disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>
                  {mode === 'login' && 'Signing in…'}
                  {mode === 'signup' && 'Creating account…'}
                  {mode === 'forgot' && 'Sending reset link…'}
                  {mode === 'reset' && 'Updating password…'}
                </span>
              </>
            ) : (
              <>
                {mode === 'login' && 'Sign in'}
                {mode === 'signup' && 'Create account'}
                {mode === 'forgot' && 'Send reset link'}
                {mode === 'reset' && 'Update password'}
              </>
            )}
          </button>
        </div>

        {/* Mode-specific secondary options */}
        {mode === 'forgot' && (
          <div className="space-y-1.5 pt-1 text-center text-[13px]">
            <p className="text-[11.5px] text-muted/70">
              Can&apos;t find the email? Check your spam or junk folder.
            </p>
            <div className="text-muted pt-1">
              Remember your password?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-accent underline underline-offset-2 hover:opacity-80 transition-opacity cursor-pointer ml-1"
              >
                Sign in
              </button>
            </div>
          </div>
        )}

        {mode === 'reset' && (
          <div className="pt-1 text-center text-[13px] text-muted">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="font-semibold text-accent underline underline-offset-2 hover:opacity-80 transition-opacity cursor-pointer"
            >
              Back to sign in
            </button>
          </div>
        )}

        {(mode === 'login' || mode === 'signup') && (
          <>
            <div className="space-y-1.5 pt-2 text-center text-[13px]">
              <div>
                <button
                  type="button"
                  onClick={handleMagicLink}
                  className="text-muted hover:text-text transition-colors cursor-pointer"
                >
                  Email me a sign-in link instead
                </button>
              </div>

              <p className="text-[11.5px] text-muted/70">
                Can&apos;t find the email? Check your spam or junk folder.
              </p>

              <div className="text-muted pt-1">
                {mode === 'signup' ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-semibold text-accent underline underline-offset-2 hover:opacity-80 transition-opacity cursor-pointer ml-1"
                    >
                      Sign in
                    </button>
                  </>
                ) : (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="font-semibold text-accent underline underline-offset-2 hover:opacity-80 transition-opacity cursor-pointer ml-1"
                    >
                      Create account
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Checkbox: Email me new features and tips */}
            <div className="pt-2 pb-1">
              <label className="flex items-center justify-center gap-2.5 cursor-pointer text-muted hover:text-text transition-colors select-none">
                <input
                  type="checkbox"
                  checked={emailFeatures}
                  onChange={(e) => setEmailFeatures(e.target.checked)}
                  className="sr-only"
                />
                <div
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                    emailFeatures
                      ? 'border-accent bg-accent text-on'
                      : 'border-border bg-surface-2 hover:border-muted',
                  )}
                >
                  {emailFeatures && <Check size={12} strokeWidth={3} />}
                </div>
                <span className="text-[12px] leading-tight">Email me new features and tips</span>
              </label>
            </div>
          </>
        )}

        {/* Terms footer */}
        <p className="text-center text-[11px] text-muted/60 pt-1">
          By continuing you agree to the{' '}
          <a href="/terms/" target="_blank" rel="noopener" className="underline hover:text-text">
            Terms
          </a>{' '}
          and{' '}
          <a href="/privacy/" target="_blank" rel="noopener" className="underline hover:text-text">
            Privacy Policy
          </a>
          .
        </p>
      </form>
    </div>
  )
}
