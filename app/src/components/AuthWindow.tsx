import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, X, Eye, EyeOff, Loader2, Mail, Check, ShieldCheck, Send } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'
import { safeRedirectPath } from '../lib/safeRedirect'
import Turnstile from './Turnstile'

export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset'
type SignupStep = 1 | 2 | 3 | 4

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
  const [whatsapp, setWhatsapp] = useState('')
  const [signupStep, setSignupStep] = useState<SignupStep>(1)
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
    setSignupStep(1)
    setMode(newMode)
  }

  const moveSignupStep = (step: SignupStep) => {
    setError('')
    setSignupStep(step)
  }

  const signupTotalSteps = verifyRequired ? 4 : 3
  const signupStepLabels = verifyRequired ? ['Name', 'Contact', 'Password', 'Verify'] : ['Name', 'Contact', 'Password']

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

    // ── Signup wizard steps 1–3 ──
    if (mode === 'signup') {
      if (signupStep === 1) {
        if (!firstName.trim()) {
          setError('Please enter your first name.')
          return
        }
        moveSignupStep(2)
        return
      }
      if (signupStep === 2) {
        const trimmedEmail = email.trim()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
          setError('Enter a valid email address.')
          return
        }
        moveSignupStep(3)
        return
      }
      if (signupStep === 4 && !emailVerified) {
        await handleVerifyCode()
        return
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.')
        return
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.')
        return
      }
      if (signupStep === 3 && verifyRequired) {
        moveSignupStep(4)
        return
      }
      if (verifyRequired && (!emailVerified || !verificationToken)) {
        setError('Please verify your email with the 6-digit code first.')
        return
      }
      if (!turnstileToken) {
        setError('Please complete the CAPTCHA challenge.')
        return
      }
    } else {
      // ── Login Flow ──
      if (!email.trim()) {
        setError('Please enter your email.')
        return
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.')
        return
      }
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
          whatsapp.trim() || undefined,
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
      if (mode === 'signup' && /6-digit code|verify your email|email verification/i.test(msg)) {
        setVerifyRequired(true)
        setSignupStep(4)
      }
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

  const signupVerifyStep = mode === 'signup' && signupStep === 4 && !emailVerified
  const primaryBusy = busy || (signupVerifyStep && verifyBusy)
  const primaryDisabled = primaryBusy || (signupVerifyStep && code.replace(/\D/g, '').length !== 6)

  return (
    <div className="relative w-full max-w-[460px] max-h-[92vh] overflow-y-auto rounded-3xl border border-border bg-surface p-6 sm:p-8 text-text shadow-2xl backdrop-blur-2xl transition-all duration-300">
      {/* Top Header Row: back inside the signup steps, close at the right */}
      <div className="flex items-center justify-between pb-3">
        {mode === 'signup' && signupStep > 1 ? (
          <button
            type="button"
            onClick={() => moveSignupStep((signupStep - 1) as SignupStep)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text transition-colors cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <span className="h-8 w-8" aria-hidden="true" />
        )}
        <button
          type="button"
          onClick={handleClose}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      {/* Signup progress indicator */}
      {mode === 'signup' && (
        <div className="mb-4">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold">
            <span className="text-muted">
              Step {signupStep} of {signupTotalSteps}
            </span>
            <span className="text-accent">{signupStepLabels[signupStep - 1] ?? 'Verify'}</span>
          </div>
          <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={signupTotalSteps} aria-valuenow={signupStep}>
            {signupStepLabels.map((label, index) => (
              <span
                key={label}
                className={cn(
                  'h-1.5 flex-1 rounded-full transition-colors duration-300',
                  index < signupStep ? 'bg-accent' : 'bg-border',
                )}
              />
            ))}
          </div>
        </div>
      )}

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
          {mode === 'signup' &&
            (signupStep === 1
              ? 'Tell us your name so we know what to call you.'
              : signupStep === 2
                ? 'Add your email and, optionally, a phone number.'
                : signupStep === 3
                  ? 'Choose a password with at least 8 characters.'
                  : 'Enter the 6-digit code to confirm your email.')}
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
        <div key={mode === 'signup' ? `signup-${signupStep}` : mode} className="space-y-3 animate-fade-in">
          {/* Signup step 1: name */}
          {mode === 'signup' && signupStep === 1 && (
            <div className="space-y-2.5">
              <input
                type="text"
                required
                autoComplete="given-name"
                enterKeyHint="next"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
              <input
                type="text"
                autoComplete="additional-name"
                enterKeyHint="next"
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
                placeholder="Middle name (optional)"
                className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
              <input
                type="text"
                autoComplete="family-name"
                enterKeyHint="next"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
            </div>
          )}

          {/* Signup step 2: contact info */}
          {mode === 'signup' && signupStep === 2 && (
            <div className="space-y-2.5">
              <input
                type="email"
                required
                autoComplete="email"
                enterKeyHint="next"
                value={email}
                onChange={(e) => handleEmailChange(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
              />
              <div>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  enterKeyHint="next"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="Phone number (optional)"
                  className="w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-[14px] text-text placeholder:text-muted/60 outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
                />
                <p className="mt-1.5 px-1 text-[11px] text-muted/70">
                  Include your country code. Used for WhatsApp contact.
                </p>
              </div>
            </div>
          )}

          {/* Email Input for login and forgot password */}
          {(mode === 'login' || mode === 'forgot') && (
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

          {/* Signup step 4: email verification */}
          {mode === 'signup' && signupStep === 4 && (
            <div className="rounded-2xl border border-accent/30 bg-accent/5 p-3.5">
              {emailVerified ? (
                <div className="flex items-center gap-2 text-[12.5px] text-emerald-400">
                  <ShieldCheck size={15} />
                  <span className="font-medium">Email verified — this address belongs to you.</span>
                </div>
              ) : (
                <>
                  <p className="text-[12px] leading-snug text-muted">
                    {codeSent ? (
                      <>
                        Enter the 6-digit code sent to <strong className="text-text">{email}</strong>. Check spam/junk too.
                      </>
                    ) : (
                      <>
                        We&apos;ll send a 6-digit code to <strong className="text-text">{email}</strong> to confirm it&apos;s yours.
                      </>
                    )}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      maxLength={6}
                      className="w-full min-w-0 flex-1 rounded-xl border border-border bg-surface-2 px-4 py-2.5 text-center text-[16px] font-bold tracking-[0.4em] text-text placeholder:text-muted/40 placeholder:tracking-normal placeholder:font-normal outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent/40"
                    />
                    <button
                      type="button"
                      onClick={handleSendCode}
                      disabled={codeBusy || resendCooldown > 0}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3.5 text-[12.5px] font-semibold text-accent hover:bg-accent/20 transition-colors disabled:opacity-50 cursor-pointer"
                      title="Send 6-digit verification code to this email"
                    >
                      {codeBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                      <span>
                        {codeSent && resendCooldown > 0 ? `${resendCooldown}s` : codeSent ? 'Resend' : 'Send code'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Password Input (hidden in forgot mode and before signup step 3) */}
          {mode !== 'forgot' && (mode !== 'signup' || signupStep === 3) && (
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

          {/* Confirm Password Input (signup step 3 or reset) */}
          {(mode === 'reset' || (mode === 'signup' && signupStep === 3)) && (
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

          {/* Cloudflare Turnstile — captcha on account creation / verification */}
          {mode === 'signup' && ((signupStep === 3 && !verifyRequired) || signupStep === 4) && (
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
        </div>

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
            disabled={primaryDisabled}
            className="w-full rounded-2xl bg-text hover:opacity-90 text-bg py-3.5 px-4 text-[14.5px] font-bold tracking-tight transition-all duration-200 cursor-pointer hover:shadow-lg disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {signupVerifyStep ? (
              verifyBusy ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Verifying…</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={16} />
                  <span>Verify email</span>
                </>
              )
            ) : primaryBusy ? (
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
                {mode === 'signup' && (signupStep === 3 ? 'Continue' : signupStep === 4 ? 'Create account' : 'Continue')}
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
              {mode === 'login' && emailDelivery && (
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

            {/* Checkbox: Email me new features and tips (signup step 3) */}
            {mode === 'signup' && signupStep === 3 && (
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
            )}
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
