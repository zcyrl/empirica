/**
 * Account security helpers shared by the API router and unit tests.
 * Plain ES module (no dependencies) so it runs in Workers and Node 20.
 */

export const DEVICE_COOKIE = 'empr_device'
export const DEVICE_TTL_SECONDS = 400 * 24 * 60 * 60
export const LAST_SEEN_WRITE_MS = 5 * 60 * 1000
export const LOGIN_HISTORY_KEEP = 20

/**
 * Normalize a user-entered WhatsApp number to E.164.
 * Empty input clears the number; Egyptian local mobiles get +20.
 * @param {unknown} input
 * @returns {{ ok: true, value: string | null } | { ok: false, error: string }}
 */
export function normalizeWhatsapp(input) {
  if (input === null || input === undefined) return { ok: true, value: null }
  if (typeof input !== 'string') {
    return { ok: false, error: 'Enter your WhatsApp number with the country code, e.g. +20 100 123 4567.' }
  }
  let digits = input.replace(/[\s\-.()]/g, '')
  if (!digits) return { ok: true, value: null }
  if (digits.startsWith('00')) digits = '+' + digits.slice(2)
  if (/^01[0125]\d{8}$/.test(digits)) digits = '+20' + digits.slice(1)
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) {
    return { ok: false, error: 'Enter your WhatsApp number with the country code, e.g. +20 100 123 4567.' }
  }
  if (digits.startsWith('+20') && !/^\+201[0125]\d{8}$/.test(digits)) {
    return { ok: false, error: "That doesn't look like an Egyptian mobile number." }
  }
  return { ok: true, value: digits }
}

/**
 * Human-readable browser/OS/device description from a User-Agent string.
 * @param {string | null | undefined} ua
 * @returns {{ browser: string, os: string, deviceType: string, label: string }}
 */
export function describeUserAgent(ua) {
  if (typeof ua !== 'string' || !ua.trim()) {
    return { browser: 'Unknown browser', os: 'Unknown OS', deviceType: 'unknown', label: 'Unknown device' }
  }
  let browser = 'Browser'
  if (/Edg\//.test(ua)) browser = 'Edge'
  else if (/OPR\//.test(ua)) browser = 'Opera'
  else if (/SamsungBrowser\//.test(ua)) browser = 'Samsung Internet'
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = 'Firefox'
  else if (/CriOS\/|Chrome\//.test(ua)) browser = 'Chrome'
  else if (/Safari\//.test(ua)) browser = 'Safari'

  let os = 'Unknown OS'
  if (/iPad/.test(ua)) os = 'iPadOS'
  else if (/iPhone|iPod/.test(ua)) os = 'iOS'
  else if (/Android/.test(ua)) os = 'Android'
  else if (/CrOS/.test(ua)) os = 'ChromeOS'
  else if (/Windows/.test(ua)) os = 'Windows'
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS'
  else if (/Linux|X11/.test(ua)) os = 'Linux'

  let deviceType = 'unknown'
  if (os === 'iPadOS') deviceType = 'tablet'
  else if (os === 'Android') deviceType = /Mobile/.test(ua) ? 'mobile' : 'tablet'
  else if (os === 'iOS') deviceType = 'mobile'
  else if (os === 'Windows' || os === 'macOS' || os === 'Linux' || os === 'ChromeOS') deviceType = 'desktop'

  return { browser, os, deviceType, label: `${browser} on ${os}` }
}

/**
 * Stable public key for a session row: never exposes the session id itself.
 * @param {string} sessionId
 * @returns {Promise<string>} first 24 hex chars of SHA-256('session-key:' + sessionId)
 */
export async function publicSessionKey(sessionId) {
  const data = new TextEncoder().encode('session-key:' + sessionId)
  const digest = await crypto.subtle.digest('SHA-256', data)
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return hex.slice(0, 24)
}

/**
 * Alert on a new sign-in only when the device is untrusted, the account has
 * signed in before, and it is not an anonymous account.
 * @param {{ trusted: boolean, hadPriorSignIn: boolean, isAnonymous: boolean }} p
 * @returns {boolean}
 */
export function shouldAlertNewSignIn({ trusted, hadPriorSignIn, isAnonymous }) {
  return !trusted && hadPriorSignIn && !isAnonymous
}

/**
 * Whether activity from a session may move `users.last_active`.
 * Sessions from an admin browser are invisible on the account holder's
 * account, so they never count as that holder's activity — except on an
 * admin's own account, where the sign-in/activity is the operator's own.
 * @param {{ adminDevice: boolean, isAdmin: boolean }} p
 * @returns {boolean}
 */
export function shouldTouchLastActive({ adminDevice, isAdmin }) {
  return !adminDevice || isAdmin
}

/**
 * First running session that is not the target one.
 * @param {Array<{ id: number | string, kind: string, title: string }>} activeRows
 * @param {number | string | null} targetId
 */
export function findSessionConflict(activeRows, targetId) {
  for (const row of activeRows || []) {
    if (Number(row.id) !== Number(targetId)) return row
  }
  return null
}

/**
 * Format a coarse sign-in place: "Cairo, EG", "EG", "Giza" or null.
 * @param {string | null | undefined} city
 * @param {string | null | undefined} country
 * @returns {string | null}
 */
export function formatSignInPlace(city, country) {
  const c = typeof city === 'string' ? city.trim() : ''
  const co = typeof country === 'string' ? country.trim() : ''
  if (c && co) return `${c}, ${co}`
  return c || co || null
}
