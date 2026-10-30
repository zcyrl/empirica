import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, X, Eye, EyeOff, Loader2, Mail, Check } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { cn } from '../lib/cn'

interface AuthWindowProps {
  initialMode?: 'login' | 'signup'
  onClose?: () => void
}

export default function AuthWindow({ initialMode = 'login', onClose }: AuthWindowProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const login = useAuthStore((s) => s.login)
  const signup = useAuthStore((s) => s.signup)
  const push = useToastStore((s) => s.push)

  // Form states
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [emailFeatures, setEmailFeatures] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [magicLinkSent, setMagicLinkSent] = useState(false)

  const handleClose = () => {
    if (onClose) {
      onClose()
    } else {
      navigate('/')
    }
  }

  const switchMode = (newMode: 'login' | 'signup') => {
    setError('')
    setMode(newMode)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    if (!email.trim()) {
      setError('Please enter your email.')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }

    setBusy(true)
    try {
      if (mode === 'signup') {
        await signup(email.trim(), password, firstName.trim(), lastName.trim(), emailFeatures)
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
    } finally {
      setBusy(false)
    }
  }

  const handleMagicLink = () => {
    if (!email.trim()) {
      setError('Enter your email address first.')
      return
    }
    setMagicLinkSent(true)
    push('A secure sign-in link has been sent to ' + email)
  }

  return (
    <div className="relative w-full max-w-[460px] rounded-3xl border border-white/10 bg-[#1e1c24]/95 p-6 sm:p-8 text-white shadow-2xl backdrop-blur-2xl transition-all duration-300">
      {/* Top Header Row with Back and Close */}
      <div className="flex items-center justify-between pb-4">
        <button
          type="button"
          onClick={handleClose}
          className="group inline-flex items-center gap-1.5 text-[13px] font-medium text-white/60 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-0.5" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={handleClose}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X size={17} />
        </button>
      </div>

      {/* Main Title & Subtitle */}
      <div className="pt-2 pb-5">
        <h2 className="text-[22px] sm:text-[24px] font-bold tracking-tight text-white transition-all duration-300">
          {mode === 'login' ? 'Sign in to continue' : 'Create account'}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-white/60 transition-all duration-300">
          {mode === 'login'
            ? 'Sign in to access your courses and save progress.'
            : 'Join Empirica to learn with the best and track your IGCSE journey.'}
        </p>
      </div>

      {/* Error notification banner */}
      {error && (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[12.5px] text-red-300 animate-fade-in">
          {error}
        </div>
      )}

      {magicLinkSent && (
        <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[12.5px] text-emerald-300 animate-fade-in flex items-center gap-2">
          <Mail size={15} />
          <span>Check your inbox for a quick sign-in link.</span>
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
              className="w-full rounded-2xl border border-white/10 bg-[#16141a] px-4 py-3 text-[14px] text-white placeholder-white/40 outline-none transition-colors focus:border-amber-400/80 focus:ring-1 focus:ring-amber-400/50"
            />
          </div>
          <div>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last name"
              tabIndex={mode === 'signup' ? 0 : -1}
              className="w-full rounded-2xl border border-white/10 bg-[#16141a] px-4 py-3 text-[14px] text-white placeholder-white/40 outline-none transition-colors focus:border-amber-400/80 focus:ring-1 focus:ring-amber-400/50"
            />
          </div>
        </div>

        {/* Email Input */}
        <div>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="contact@empirica-igcse.com"
            className="w-full rounded-2xl border border-white/10 bg-[#16141a] px-4 py-3 text-[14px] text-white placeholder-white/40 outline-none transition-colors focus:border-amber-400/80 focus:ring-1 focus:ring-amber-400/50"
          />
        </div>

        {/* Password Input with Eye Icon */}
        <div className="relative">
          <input
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="w-full rounded-2xl border border-white/10 bg-[#16141a] px-4 py-3 pr-11 text-[14px] text-white placeholder-white/40 outline-none transition-colors focus:border-amber-400/80 focus:ring-1 focus:ring-amber-400/50 tracking-wider"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            tabIndex={-1}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/50 hover:text-white transition-colors cursor-pointer"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>

        {/* Primary Action Button (Sleek light high-contrast pill) */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-2xl bg-[#efeef5] hover:bg-white text-[#16141a] py-3.5 px-4 text-[14.5px] font-bold tracking-tight transition-all duration-200 cursor-pointer hover:shadow-lg disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{mode === 'login' ? 'Signing in…' : 'Creating account…'}</span>
              </>
            ) : mode === 'login' ? (
              'Sign in'
            ) : (
              'Create account'
            )}
          </button>
        </div>

        {/* Secondary options (Email me a link / Switch mode) */}
        <div className="space-y-2 pt-2 text-center text-[13px]">
          <div>
            <button
              type="button"
              onClick={handleMagicLink}
              className="text-white/60 hover:text-white transition-colors cursor-pointer"
            >
              Email me a sign-in link instead
            </button>
          </div>

          <div className="text-white/60">
            {mode === 'signup' ? (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-white underline underline-offset-2 hover:text-amber-300 transition-colors cursor-pointer ml-1"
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
                  className="font-semibold text-white underline underline-offset-2 hover:text-amber-300 transition-colors cursor-pointer ml-1"
                >
                  Create account
                </button>
              </>
            )}
          </div>
        </div>

        {/* Checkbox: Email me new features and tips */}
        <div className="pt-2 pb-1">
          <label className="flex items-center justify-center gap-2.5 cursor-pointer text-white/70 hover:text-white transition-colors select-none">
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
                  ? 'border-amber-400 bg-amber-400 text-[#16141a]'
                  : 'border-white/30 bg-white/5 hover:border-white/50',
              )}
            >
              {emailFeatures && <Check size={12} strokeWidth={3} />}
            </div>
            <span className="text-[12px] leading-tight">Email me new features and tips</span>
          </label>
        </div>

        {/* Terms footer */}
        <p className="text-center text-[11px] text-white/40 pt-1">
          By continuing you agree to the{' '}
          <a href="#terms" className="underline hover:text-white/70">
            Terms
          </a>{' '}
          and{' '}
          <a href="#privacy" className="underline hover:text-white/70">
            Privacy Policy
          </a>
          .
        </p>
      </form>
    </div>
  )
}
