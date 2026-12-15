import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { X, Eye, EyeOff, Loader2, Mail, Check, ShieldCheck, Send } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'
import { safeRedirectPath } from '../lib/safeRedirect'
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
  const [middleName, setMiddleName] = useState('')
  const [lastName, setLastName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [emailFeatures, setEmailFeatures] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileKey, setTurnstileKey] = useState(0)
  const [magicLinkSent, setMagicLinkSent] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)

  // What the server offers. The email code is only needed once email can be
  // delivered (a verified sending domain); until then signup is one step.
  // Defaults: no code step, email links shown — corrected by the server below.
  const [verifyRequired, setVerifyRequired] = useState(false)
  const [emailDelivery, setEmailDelivery] = useState(true)
  useEffect(() => {
    let alive = true
    fetch('/api/auth/signup-config', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { emailVerification?: boolean; emailDelivery?: boolean } | null) => {
        if (!alive || !cfg) return
        setVerifyRequired(cfg.emailVerification === true)
        setEmailDelivery(cfg.emailDelivery !== false)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // Email verification (signup only): 6-digit code proves ownership.
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [emailVerified, setEmailVerified] = useState(false)
  const [verificationToken, setVerificationToken] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [verifyBusy, setVerifyBusy] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const t = setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(t)
  }, [resendCooldown])

  const handleEmailChange = (value: string) => {
    setEmail(value)
    // Changing the email invalidates any pending verification.
    if (emailVerified || verificationToken || codeSent) {
      setEmailVerified(false)
      setVerificationToken('')
      setCodeSent(false)
      setCode('')
    }
  }

  const handleSendCode = async () => {
    setError('')
    const trimmed = email.trim()
    if (!trimmed || !trimmed.includes('@')) {
      setError('Please enter a valid email address first.')
      return
    }
    if (!turnstileToken) {
      setError('Please complete the CAPTCHA challenge first.')
      return
    }
    setCodeBusy(true)
    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, turnstileToken }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send verification code.')
      setCodeSent(true)
      setResendCooldown(60)
      // Token was consumed by send-code verification; force a fresh widget for signup.
      setTurnstileToken('')
      setTurnstileKey((key) => key + 1)
      push('If this email is new, a 6-digit code was sent! Check your inbox (and spam folder).')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send verification code.'
      setError(msg)
    } finally {
      setCodeBusy(false)
    }
  }

  const handleVerifyCode = async () => {
    setError('')
    const digits = code.replace(/\D/g, '').slice(0, 6)
    if (!/^\d{6}$/.test(digits)) {
      setError('Enter the 6-digit code from your email.')
      return
    }
    setVerifyBusy(true)
    try {
      const res = await fetch('/api/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), code: digits }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Verification failed.')
      setEmailVerified(true)
      setVerificationToken(data.verificationToken || '')
      push('Email verified! You can now create your account.')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Verification failed.'
      setError(msg)
    } finally {
      setVerifyBusy(false)
    }
  }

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

        // Initialize store so the user is marked authed
        await useAuthStore.getState().init()

        push('Password reset successfully! Welcome back to Empirica 🎉')
        // Replace the history entry so the reset token is no longer reachable
        // via the Back button or browser history.
        navigate('/dashboard', { replace: true })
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

    if (mode === 'signup' && verifyRequired && (!emailVerified || !verificationToken)) {
      setError('Please verify your email with the 6-digit code first.')
      return
    }

    setBusy(true)
    try {
      if (mode === 'signup') {
        const msg = await signup(
          email.trim(),
          password,
          firstName.trim(),
          middleName.trim(),
          lastName.trim(),
          emailFeatures,
          confirmPassword,
          turnstileToken,
          verifyRequired ? verificationToken : undefined,
        )
        push(msg || 'If this email is new, your account has been created. Please log in.')
        // Anti-enumeration: signup no longer auto-logs in. Go to login.
        setTurnstileToken('')
        setTurnstileKey((key) => key + 1)
        switchMode('login')
        return
      } else {
        await login(email.trim(), password)
        push('Welcome back to Empirica!')
      }

      // Allow only same-origin paths to prevent open-redirect phishing.
      const redirect = safeRedirectPath(searchParams.get('from'), window.location.origin)
      navigate(redirect)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.'
      setError(msg)
      push(msg, 'err')
      // The server now wants the email code (e.g. a domain was just set up):
      // show the code step instead of leaving the person stuck.
      if (mode === 'signup' && /6-digit code|verify your email|email verification/i.test(msg)) setVerifyRequired(true)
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
    <div className="relative w-full max-w-[460px] max-h-[92vh] overflow-y-auto rounded-3xl border border-border bg-surface p-6 sm:p-8 text-text shadow-2xl backdrop-blur-2xl transition-all duration-300">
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
      <form onSubmit={handleSubmit} className="space-y-3">
        {/* Name fields — stacked vertically to fit inside the sign-in card */}
        <div
          className={cn(
            'overflow-hidden transition-all duration-300 ease-in-out',
            mode === 'signup' ? 'max-h-64 opacity-100 mb-1' : 'max-h-0 opacity-0 mb-0 pointer-events-none',
          )}
        >
          <div className="space-y-2">
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-2.5 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
            <input
              type="text"
              value={middleName}
              onChange={(e) => setMiddleName(e.target.value)}
              placeholder="Middle name (optional)"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-2.5 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last name"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-2.5 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
          </div>
        </div>

        {/* Email Input (hidden in reset mode) */}
        {mode !== 'reset' && (
          <div>
            <div className={cn(mode === 'signup' && verifyRequired && 'flex gap-2')}>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => (mode === 'signup' ? handleEmailChange(e.target.value) : setEmail(e.target.value))}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
              {mode === 'signup' && verifyRequired && (
                <button
                  type="button"
                  onClick={handleSendCode}
                  disabled={codeBusy || emailVerified || resendCooldown > 0}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl border border-accent/40 bg-accent/10 px-3.5 text-[12.5px] font-semibold text-accent hover:bg-accent/20 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Send 6-digit verification code to this email"
                >
                  {codeBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>{emailVerified ? 'Sent' : codeSent && resendCooldown > 0 ? `${resendCooldown}s` : codeSent ? 'Resend' : 'Send code'}</span>
                </button>
              )}
            </div>

            {/* 6-digit verification step (signup only) — always visible so
                there is a place to enter the code, even before first send */}
            {mode === 'signup' && verifyRequired && !emailVerified && (
              <div className="mt-2 rounded-2xl border border-accent/30 bg-accent/5 p-3">
                <p className="text-[12px] text-muted leading-snug">
                  {codeSent ? (
                    <>
                      Enter the 6-digit code sent to <strong className="text-text">{email}</strong>. Check spam/junk too.
                    </>
                  ) : (
                    <>
                      Press <strong className="text-text">Send code</strong> to get a 6-digit code at your email, then enter it here.
                    </>
                  )}
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    maxLength={6}
                    className="w-full rounded-xl border border-border bg-surface-2 px-4 py-2.5 text-center text-[16px] font-bold tracking-[0.4em] text-text placeholder:text-muted/40 placeholder:tracking-normal placeholder:font-normal outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyCode}
                    disabled={verifyBusy || code.replace(/\D/g, '').length !== 6}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 text-[13px] font-bold text-white hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
                  >
                    {verifyBusy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                    <span>Verify</span>
                  </button>
                </div>
              </div>
            )}
            {mode === 'signup' && verifyRequired && emailVerified && (
              <div className="mt-2 flex items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-[12.5px] text-emerald-400">
                <ShieldCheck size={15} />
                <span className="font-medium">Email verified — this address belongs to you.</span>
              </div>
            )}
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

        {/* Forgot password link in login mode (needs email delivery) */}
        {mode === 'login' && emailDelivery && (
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
        {mode === 'login' && !emailDelivery && (
          <p className="pt-0.5 text-center text-[11.5px] leading-relaxed text-muted">
            Forgot your password? Contact Empirica support to reset it.
          </p>
        )}

        {/* Terms notice in login mode */}
        {mode === 'login' && (
          <p className="text-center text-[11px] text-muted/60">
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
              {emailDelivery && (
                <>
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
                </>
              )}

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

        {/* Terms footer (login shows this notice above the submit button) */}
        {mode !== 'login' && (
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
        )}
      </form>
    </div>
  )
}
