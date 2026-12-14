/**
 * Browser-side failure reports (voice/camera errors, crashes). They go to
 * POST /api/diag, which only writes a log line — nothing is stored — so the
 * operator's session recorder can see what broke in a student's browser.
 * Throttled and de-duplicated so a broken page cannot flood the server.
 */
interface Diag {
  area: 'board' | 'app' | 'live'
  kind: string
  message: string
  detail?: string
  board?: number
}

const MAX_PER_PAGE = 15
let sent = 0
const seen = new Set<string>()

export function reportDiag(d: Diag) {
  try {
    const key = `${d.area}|${d.kind}|${d.message}`
    if (sent >= MAX_PER_PAGE || seen.has(key)) return
    seen.add(key)
    sent += 1
    const body = JSON.stringify({
      ...d,
      message: String(d.message || '').slice(0, 500),
      detail: d.detail ? String(d.detail).slice(0, 1500) : undefined,
      page: location.pathname,
    })
    if (navigator.sendBeacon?.('/api/diag', new Blob([body], { type: 'application/json' }))) return
    void fetch('/api/diag', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* reporting must never break the page */
  }
}

let installed = false
/** Report uncaught errors and promise rejections from anywhere in the app. */
export function installGlobalDiag() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (e) => {
    if (!e.message) return
    reportDiag({ area: 'app', kind: 'error', message: e.message, detail: `${e.filename || ''}:${e.lineno || 0}:${e.colno || 0}` })
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string; stack?: string } | string | undefined
    const message = typeof r === 'string' ? r : r?.message || 'Unhandled rejection'
    reportDiag({ area: 'app', kind: 'unhandledrejection', message, detail: typeof r === 'object' ? r?.stack : undefined })
  })
}
