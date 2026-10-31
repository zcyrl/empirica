import { useEffect, useRef } from 'react'

/** Public site key. Set VITE_TURNSTILE_SITE_KEY at build time (or edit the fallback). */
const SITE_KEY =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() ||
  '0x4AAAAAAFubs6VVIjlkqOn7'

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      action?: string
      theme?: 'auto' | 'light' | 'dark'
      callback?: (token: string) => void
      'expired-callback'?: () => void
      'error-callback'?: () => void
    },
  ) => string
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loader: Promise<void> | null = null

function loadTurnstile(): Promise<void> {
  if (typeof window !== 'undefined' && window.turnstile) return Promise.resolve()
  if (loader) return loader

  loader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-empirica-turnstile]')
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('Could not load CAPTCHA.')), {
        once: true,
      })
      return
    }

    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.dataset.empiricaTurnstile = 'true'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load CAPTCHA.'))
    document.head.appendChild(script)
  })

  return loader
}

interface TurnstileProps {
  action: 'signup' | 'feedback' | 'teacher_request'
  onToken: (token: string) => void
  /** Increment to force a fresh widget after a failed submit. */
  resetKey?: number
  className?: string
}

export default function Turnstile({ action, onToken, resetKey = 0, className }: TurnstileProps) {
  const holder = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const tokenCallback = useRef(onToken)
  tokenCallback.current = onToken

  useEffect(() => {
    let cancelled = false

    loadTurnstile()
      .then(() => {
        if (cancelled || !holder.current || !window.turnstile) return
        if (widgetId.current) {
          try {
            window.turnstile.remove(widgetId.current)
          } catch {
            /* widget already gone */
          }
        }
        widgetId.current = window.turnstile.render(holder.current, {
          sitekey: SITE_KEY,
          action,
          theme: 'auto',
          callback: (token) => tokenCallback.current(token),
          'expired-callback': () => tokenCallback.current(''),
          'error-callback': () => tokenCallback.current(''),
        })
      })
      .catch(() => tokenCallback.current(''))

    return () => {
      cancelled = true
      if (widgetId.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetId.current)
        } catch {
          /* widget already gone */
        }
      }
      widgetId.current = null
    }
  }, [action, resetKey])

  return <div ref={holder} className={className} />
}
