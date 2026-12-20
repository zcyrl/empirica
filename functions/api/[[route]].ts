/**
 * Empirica — Cloudflare Pages Function (catch-all under /api/*)
 *
 * Auth: email + PBKDF2-hashed password, HttpOnly session cookies (SHA-256 at rest),
 * D1-backed rate limiting, same-origin check on mutating requests.
 * Data: teachers, courses, lessons, enrollments, progress, homework.
 *
 * Abuse controls: shared D1 rate limiting, Turnstile on account creation /
 * feedback / teacher-room applications, JSON body size limits and a LOCKDOWN
 * kill switch.
 */

import { HttpError, MAX_JSON_BYTES, readJson as readJsonBody, textField } from './_http.js'
import { checkRate, clientIp } from './_rate-limit.js'
import { levelSegment, retitleStudentCode, studentCodeForId } from './_student-id.js'
import { verifyTurnstile } from './_turnstile.js'
import { boardDoBytes, boardStub, handleBoardRoute, isBoardAssetUpload, isBoardMediaCall, isLiveMediaCall } from './_board'
import { fetchNote, handleNotesRoute } from './_notes'
import { handleLiveRoute, liveStub } from './_live'
import {
  BOARD_INVITE_TTL_MS,
  LIVE_GRANT_TTL_MS,
  LIVE_INVITE_TTL_MS,
  dropInvite,
  grantInvite,
  hasInviteGrant,
  inviteNonce,
  inviteSecret,
  resetInvite,
  shareSig,
  signInvite,
  verifyInvite,
} from './_invites.js'
import { handleAdminMoney, ledgerPlanPayment, ledgerTherapyPayment } from './_money'
import { recordLedger, setLedgerStatus, type LedgerStatus } from './_ledger'
import { accessibleCourseIds, accessToTeacher, courseAccess } from './_access'
import {
  CONFIRM_PAYMENT_SQL,
  PROOF_REPLACE_WINDOW_MS,
  SUBMIT_PROOF_IMAGE_SQL,
  SUBMIT_PROOF_STATUS_SQL,
  computeCourseAccess,
  formatEgpMinor,
  generatePaymentCode,
  maskInstapayLink,
  parseSeenProofAt,
  proofMatchesSeen,
  proofReplaceUntil,
  proofUploadState,
  splitInstallments,
  validateInstallmentAmounts,
  validateInstapayLink,
  validateSenderNumber,
} from './_payments.js'
import { scanPaymentReminders } from './_payment-reminders.js'
import { defaultBannerForCode, isDefaultBannerUrl } from './_default-banners.js'
import { examSessionError } from './_course-sessions.js'
import {
  DEVICE_COOKIE,
  DEVICE_TTL_SECONDS,
  LAST_SEEN_WRITE_MS,
  LOGIN_HISTORY_KEEP,
  describeUserAgent,
  findSessionConflict,
  formatSignInPlace,
  normalizeWhatsapp,
  publicSessionKey,
  shouldAlertNewSignIn,
  shouldTouchLastActive,
} from './_security.js'
import {
  CONFERENCE_MODES,
  PLANS as ROOM_PLANS,
  PLAN_ORDER,
  STUDENT_TIERS,
  STUDENT_TIER_ORDER,
  calculatePlanQuote,
  computePlanActivation,
  computePlanSavingsVsMonthly,
  getConferenceMatrix,
  getIgcseSessionWindow,
  getTierMatrix,
  normalizeConferenceMode,
  normalizeStudentTier,
} from './_room-plans.js'
import {
  effectivePlanExpiresAt,
  handleAdminRoomSubscriptionRoute,
  handleTeacherRoomSubscriptionRoute,
} from './_room-subscriptions'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  VIDEO?: R2Bucket
  RESEND_API_TOKEN?: string
  EMAIL_FROM?: string
  /** Inbox for new-course verification requests (Pages secret; unset = no email, queue still works). */
  COURSE_REVIEW_EMAIL?: string
  ADMIN_EMAIL?: string
  TOKEN_ENC_KEY?: string
  PLATFORM_INSTAPAY_LINK?: string
  PLATFORM_INSTAPAY_LINK_ENC?: string
  /* Turnstile secret (`wrangler pages secret put TURNSTILE_SECRET`) */
  TURNSTILE_SECRET?: string
  /* Canonical custom domain used to redirect *.pages.dev traffic */
  CANONICAL_HOST?: string
  /* "1" pauses signup, teacher requests and feedback with a 503 */
  LOCKDOWN?: string
  /* Optional PBKDF2 work factor override (50000–600000). Raise only after
     load-testing the Workers CPU budget. */
  PASSWORD_ITERATIONS?: string
  /* Signup email code: "1" on, "0" off, unset = automatic (on once EMAIL_FROM
     is a verified domain, not the Resend sandbox). */
  EMAIL_VERIFICATION?: string
  /* LiveKit (set with `wrangler secret put LIVEKIT_API_KEY`, etc.) */
  LIVEKIT_URL?: string
  LIVEKIT_API_KEY?: string
  LIVEKIT_API_SECRET?: string
  /* Google Meet auto-creation via Calendar API (see docs/google-meet.md) */
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_REFRESH_TOKEN?: string
  GOOGLE_CALENDAR_ID?: string
  GOOGLE_MEET_TIMEZONE?: string
  /* Board relay Durable Object (board-worker/, bound by script_name) */
  BOARD?: DurableObjectNamespace
  /* Saved course notes Durable Object (NotesRoom in the same worker). */
  NOTES?: DurableObjectNamespace
  /* Board voice/camera: "cloudflare" (Realtime SFU, default) or "livekit".
     The Realtime secrets live on the board worker, not here. */
  BOARD_MEDIA_PROVIDER?: string
  /* LiveRoom Durable Object (same worker as BOARD; live classes). */
  LIVE?: DurableObjectNamespace
  /* Live-class video: "livekit" (default until the Realtime decision tests
     pass) or "cloudflare". Falls back to the other if unconfigured. */
  LIVE_MEDIA_PROVIDER?: string
  /** Base URL used in payment emails. Defaults to https://empirica.pages.dev. */
  PAYMENTS_APP_URL?: string
}

/* ── Room plans (costed from Cloudflare R2/DO + LiveKit + 15% profit) ── */
export interface RoomPlan {
  key: 'free' | 'monthly' | 'quarterly' | 'yearly'
  conferenceMode?: 'empirica' | 'external'
  label: string
  badge: string | null
  priceEgp: number
  baseCostUsd: number
  baseCostEgp: number
  profitMarginPct: number
  days: number
  months?: number
  billingType: 'trial' | 'fixed' | 'igcse_session'
  studentTier?: string
  studentTierLabel?: string
  maxStudents: number
  maxCourses: number
  maxLessons: number
  maxStorageGb: number
  maxOnlineSessions: number | null
  maxBoardSessions: number
  maxVideoQuality: '720p' | '1080p'
  maxHeight: number
  maxBitrateBps: number
  maxSessionMinutes: number
  allowBoardCamera: boolean
  tagline: string
  perksHeader: string
  perks: string[]
}
export const PLANS: Record<RoomPlan['key'], RoomPlan> = ROOM_PLANS as Record<RoomPlan['key'], RoomPlan>

/* ───────────────────────────── helpers ───────────────────────────── */

const SESSION_COOKIE = 'empr_session'
/** Non-sensitive, JS-readable companion cookie so the static landing page can
 *  detect "logged in" (the real session cookie is HttpOnly and invisible to JS). */
const HINT_COOKIE = 'empr_hint'
const SESSION_TTL = 60 * 60 * 24 * 7 // 7 days, sliding
const PBKDF2_LEGACY_ITERATIONS = 25_000
/** Default for new hashes. 50k SHA-256 keeps logins inside the Workers free-plan
 *  CPU budget (100k measured ~144ms in Node and risks CPU-exceeded). Operators
 *  on a larger CPU budget can raise this via PASSWORD_ITERATIONS; the versioned
 *  hash format rehashes transparently on the next successful login. */
const PBKDF2_DEFAULT_ITERATIONS = 50_000
const PBKDF2_MIN_ITERATIONS = 50_000
const PBKDF2_MAX_ITERATIONS = 600_000
/** Version of /terms/ that is accepted by continuing to use the service. */
const TERMS_VERSION = '2026-12-15'
const BAN_RETENTION_DAYS = 90
const BAN_RETENTION_MS = BAN_RETENTION_DAYS * 24 * 60 * 60 * 1000
const ANONYMOUS_RETENTION_DAYS = 7
const TEACHER_REQUEST_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000
const MAX_PENDING_TEACHER_REQUESTS = 50
const MAX_FEEDBACK_CHARS = 1000
const encoder = new TextEncoder()

// The admin email is a Cloudflare secret (ADMIN_EMAIL), never committed.
// Without it, no account is promoted to admin at signup.
const PUBLIC_CONTACT_EMAIL = 'contact@empirica-igcse.com'
const getAdminEmail = (env: Env) => (env.ADMIN_EMAIL || '').trim().toLowerCase()

/** PBKDF2 work factor, clamped to a safe range. */
function passwordIterations(env: Env): number {
  const configured = Number(env.PASSWORD_ITERATIONS)
  if (!Number.isFinite(configured)) return PBKDF2_DEFAULT_ITERATIONS
  return Math.min(PBKDF2_MAX_ITERATIONS, Math.max(PBKDF2_MIN_ITERATIONS, Math.floor(configured)))
}

/**
 * Record the user's acceptance of the current Terms/Privacy version.
 * Best-effort: a missing migration or transient D1 error must never block
 * authentication. The timestamp is only rewritten when the version changes.
 */
async function recordTermsAcceptance(env: Env, userId: string): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE users
       SET terms_accepted_at = ?1, terms_version = ?2
       WHERE id = ?3 AND (terms_version IS NULL OR terms_version <> ?2)`,
    )
      .bind(Date.now(), TERMS_VERSION, userId)
      .run()
  } catch (err) {
    console.error('Could not record terms acceptance:', err)
  }
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Permitted-Cross-Domain-Policies': 'none',
  // API returns JSON only: lock down framing / plugins if a browser renders it.
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
}

const json = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
  setCookies: string[] = [],
) => {
  const h = new Headers({
    'content-type': 'application/json; charset=utf-8',
    // Authenticated API responses are never cacheable by default. The public
    // endpoints explicitly override this with their own cache-control header.
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  })
  for (const c of setCookies) h.append('Set-Cookie', c)
  return new Response(JSON.stringify(data), { status, headers: h })
}

async function pbkdf2(password: string, saltHex: string, iterations = PBKDF2_LEGACY_ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const salt = hexToBytes(saltHex)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
}

/** Versioned password hash: `v2$<iterations>$<saltHex>$<hashHex>`.
 *  Legacy v1 rows store raw hex in `password_hash` with salt in `salt`
 *  (25k iterations, no version prefix). */
async function hashPasswordV2(
  password: string,
  iterations = PBKDF2_DEFAULT_ITERATIONS,
): Promise<{ stored: string; salt: string }> {
  const salt = randomToken()
  const hash = await pbkdf2(password, salt, iterations)
  return { stored: `v2$${iterations}$${salt}$${hash}`, salt }
}

const parsePasswordHash = (stored: string, saltCol: string): { iterations: number; salt: string; hash: string; version: 1 | 2 } => {
  if (stored.startsWith('v2$')) {
    const parts = stored.split('$')
    const iterations = Number(parts[1])
    if (parts.length === 4 && Number.isFinite(iterations) && iterations > 0 && parts[2] && parts[3]) {
      return { iterations, salt: parts[2], hash: parts[3], version: 2 }
    }
  }
  return { iterations: PBKDF2_LEGACY_ITERATIONS, salt: saltCol, hash: stored, version: 1 }
}

async function verifyPassword(password: string, stored: string, saltCol: string): Promise<{ ok: boolean; parsed: ReturnType<typeof parsePasswordHash> }> {
  const parsed = parsePasswordHash(stored, saltCol)
  const hash = await pbkdf2(password, parsed.salt, parsed.iterations)
  return { ok: digestEquals(hash, parsed.hash), parsed }
}

/** A throwaway hash at the configured cost, made once per isolate. Login runs
 *  the same PBKDF2 work against it when the email is unknown, so the response
 *  time does not reveal whether an account exists. */
let dummyCredential: { iterations: number; value: Promise<{ stored: string; salt: string }> } | null = null
function dummyPasswordHash(env: Env): Promise<{ stored: string; salt: string }> {
  const iterations = passwordIterations(env)
  if (!dummyCredential || dummyCredential.iterations !== iterations) {
    const value = hashPasswordV2(randomToken(), iterations)
    dummyCredential = { iterations, value }
    // A failed hash must not be cached forever.
    value.catch(() => {
      if (dummyCredential?.value === value) dummyCredential = null
    })
  }
  return dummyCredential.value
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return bytesToHex(new Uint8Array(digest))
}

const bytesToHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const hexToBytes = (h: string) => new Uint8Array((h.match(/.{2}/g) ?? []).map((x) => parseInt(x, 16)))

function randomToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

function getCookie(request: Request, name: string): string | null {
  const cookies = request.headers.get('Cookie') ?? ''
  for (const part of cookies.split(/;\s*/)) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq) === name) return part.slice(eq + 1)
  }
  return null
}

const isPrivateRequest = (request: Request) =>
  request.url.startsWith('http://localhost') ||
  request.url.startsWith('http://127.0.0.1') ||
  request.url.startsWith('http://[::1]')

function sameOrigin(request: Request): boolean {
  if (isPrivateRequest(request)) return true
  const origin = request.headers.get('Origin')
  const fetchSite = request.headers.get('Sec-Fetch-Site')
  if (origin === 'null') {
    // Firefox sends `Origin: null` on a same-origin form POST when the page has
    // Referrer-Policy: no-referrer (the admin sign-in link page does). Trust it
    // only when the browser also says the request is same-origin.
    return fetchSite === 'same-origin'
  }
  if (origin) {
    try {
      return new URL(origin).host === new URL(request.url).host
    } catch {
      return false
    }
  }
  // Browsers send Sec-Fetch-Site on modern cross-site requests even when they
  // omit Origin (e.g. some form/navigation cases). Reject anything that is not
  // same-origin or a direct user navigation; non-browser clients send neither.
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  return true
}

const clean = (s: unknown, max = 120) =>
  typeof s === 'string' ? s.replace(/[<>]/g, '').trim().slice(0, max) : ''

/** Escape text for interpolation into HTML email templates. */
const escapeHtml = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** Allow only http(s) URLs for email links/images; otherwise drop them. */
const safeHttpUrl = (s: unknown) => {
  if (typeof s !== 'string') return null
  const t = s.trim()
  if (/^https?:\/\/[^\s"'<>]+$/i.test(t)) return t
  return null
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i

/* ── InstaPay payment proofs ─────────────────────────────────────── */

/** Compressed screenshots must be ≤ 1.5 MB after client-side resizing. */
const MAX_PROOF_DECODED_BYTES = 1_500_000
const MAX_PROOF_DATA_URL_CHARS = Math.ceil((MAX_PROOF_DECODED_BYTES * 4) / 3) + 512
const PAYMENT_PROOF_DATA_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/i

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const binary = atob(base64.replace(/\s+/g, ''))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

/** Magic-byte detection: the declared MIME is never enough. */
function paymentProofMime(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
    return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg'
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return 'image/webp'
  return null
}

function parsePaymentProof(
  value: unknown,
): { dataUrl: string; mime: string; size: number } | { error: string } {
  if (typeof value !== 'string') return { error: 'Upload a screenshot of the InstaPay transfer.' }
  const trimmed = value.trim()
  if (!trimmed) return { error: 'Upload a screenshot of the InstaPay transfer.' }
  if (trimmed.length > MAX_PROOF_DATA_URL_CHARS)
    return { error: 'Screenshot is too large. Please upload one under 1.5 MB.' }
  const match = PAYMENT_PROOF_DATA_RE.exec(trimmed)
  if (!match)
    return { error: 'Screenshot must be a PNG, JPEG or WebP image — SVG and other files are not accepted.' }
  const bytes = base64ToBytes(match[2])
  if (!bytes || bytes.length === 0) return { error: 'The screenshot is empty or corrupt.' }
  if (bytes.length > MAX_PROOF_DECODED_BYTES)
    return { error: 'Screenshot is too large. Please upload one under 1.5 MB.' }
  const mime = paymentProofMime(bytes)
  if (!mime) return { error: 'The screenshot is not a valid PNG, JPEG or WebP image.' }
  const declared = `image/${match[1].toLowerCase()}`
  if (declared !== mime) return { error: 'The screenshot content does not match its file type.' }
  return { dataUrl: trimmed, mime, size: bytes.length }
}

function proofBytesFromDataUrl(dataUrl: string, mime: string): { body: ArrayBuffer; ext: string } | null {
  const match = PAYMENT_PROOF_DATA_RE.exec(dataUrl)
  const bytes = match ? base64ToBytes(match[2]) : null
  if (!bytes) return null
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const body = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(body).set(bytes)
  return { body, ext }
}

const cairoDate = (ts: number) =>
  new Date(ts).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

async function createNotification(
  env: Env,
  userId: string,
  type: string,
  title: string,
  body: string | null,
  link: string | null,
  now = Date.now(),
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO notifications (user_id, type, title, body, link, read_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6)`,
  )
    .bind(userId, type, clean(title, 200), clean(body, 600) || null, clean(link, 300) || null, now)
    .run()
}


/** Validate an uploaded image data URL (raster only, never SVG) or https/local image path. */
function sanitizeImageUrl(
  value: unknown,
  maxBytes = 1_500_000,
  allowRemote = true,
): { value: string | null; error?: string } {
  if (value === null || value === '') return { value: null }
  if (typeof value !== 'string') return { value: null, error: 'Invalid image format.' }
  const trimmed = value.trim()
  if (!trimmed) return { value: null }
  if (trimmed.length > maxBytes) {
    return { value: null, error: 'Image is too large.' }
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return { value: trimmed }
  }
  if (allowRemote && trimmed.length <= 500 && /^https:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return { value: trimmed }
  }
  if (
    allowRemote &&
    trimmed.length <= 200 &&
    /^\/img\/[A-Za-z0-9._/-]+$/.test(trimmed) &&
    !trimmed.includes('..')
  ) {
    return { value: trimmed }
  }
  return {
    value: null,
    error: 'Image must be a PNG, JPEG, WebP, or GIF data URL or an https:// image URL.',
  }
}

/** Normalize pasted YouTube URLs to the privacy-enhanced nocookie embed host.
 *  Returns the nocookie URL for YouTube inputs, the cleaned https: URL for
 *  other videos, or '' when the value is not a usable video link. */
const normalizeVideoUrl = (s: unknown) => {
  if (typeof s !== 'string') return ''
  const t = s.replace(/[<>]/g, '').trim().slice(0, 500)
  const m = t.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,20})/)
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&modestbranding=1`
  if (/^https:\/\/[^\s"'<>]+$/i.test(t)) return t
  return ''
}

/** Typed wrapper around the shared body reader. */
async function readJson<T = Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BYTES,
): Promise<T> {
  return (await readJsonBody(request, maxBytes)) as T
}

/* ─────────────────────────── email (Resend) ──────────────────────── */

const getResendToken = (env: Env) =>
  (env.RESEND_API_TOKEN || (env as any).RESEND_API_KEY || (env as any).RESEND_KEY || '').trim()

/**
 * Can we email any address? Needs a Resend token and a verified sender domain.
 * Resend's sandbox sender (onboarding@resend.dev) only reaches the account owner.
 */
const emailDeliverable = (env: Env) => {
  const from = env.EMAIL_FROM?.trim() || ''
  return !!getResendToken(env) && !!from && !/onboarding@resend\.dev/i.test(from)
}

/**
 * Does signup need the 6-digit email code? EMAIL_VERIFICATION="1" forces it on,
 * "0" forces it off; otherwise it turns on by itself once email is deliverable
 * (a real domain verified in Resend and set as EMAIL_FROM).
 */
const emailVerificationRequired = (env: Env) => {
  const v = (env.EMAIL_VERIFICATION || '').trim().toLowerCase()
  if (v === '1' || v === 'on' || v === 'true') return true
  if (v === '0' || v === 'off' || v === 'false') return false
  return emailDeliverable(env)
}

/**
 * Payment notification email. Skipped gracefully until both a Resend token and
 * a verified EMAIL_FROM are configured — the owner wires Resend after buying
 * the domain. Every interpolated value must already be escaped by the caller.
 */
async function sendPaymentEmail(
  env: Env,
  to: string,
  subject: string,
  text: string,
  html: string,
): Promise<boolean> {
  const token = getResendToken(env)
  const from = env.EMAIL_FROM?.trim()
  if (!token || !from || /onboarding@resend\.dev/i.test(from) || !to) return false
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        html,
      }),
    })
    if (!res.ok) {
      console.error('Resend payment email error:', res.status, await res.text().catch(() => ''))
      return false
    }
    return true
  } catch (err) {
    console.error('Resend payment email failed:', err)
    return false
  }
}

/** Alert email for a sign-in from a device the user has not trusted yet. */
async function sendSecurityAlertEmail(
  env: Env,
  to: string,
  name: string,
  label: string,
  place: string | null,
  when: number,
): Promise<boolean> {
  const time = new Date(when).toLocaleString('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const where = place ? ` (${place})` : ''
  const link = 'https://empirica.pages.dev/app/profile?security=devices'
  const text =
    `Hi ${name},\n\n` +
    `We noticed a new sign-in to your Empirica account from ${label}${where} on ${time} (Cairo time).\n\n` +
    `If this was not you, change your password and sign out other devices from Profile → Security:\n${link}\n\n` +
    `If this was you, you can ignore this email or mark this device as trusted.`
  const html =
    `<p>Hi ${escapeHtml(name)},</p>` +
    `<p>We noticed a new sign-in to your Empirica account from <strong>${escapeHtml(label)}</strong>${place ? ` (${escapeHtml(place)})` : ''} on ${escapeHtml(time)} (Cairo time).</p>` +
    `<p>If this was not you, change your password and sign out other devices from Profile → Security.</p>` +
    `<p><a href="${link}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#d4a27a;color:#15110e;text-decoration:none;font-weight:600;">Review security</a></p>` +
    `<p style="color:#8a7a6a;font-size:12px;">If this was you, you can ignore this email or mark this device as trusted.</p>`
  return sendPaymentEmail(env, to, 'New sign-in to your Empirica account', text, html)
}


/**
 * Course verification request to the platform admin. Uses the configured Resend
 * sender when a verified domain is set; otherwise still tries Resend's sandbox
 * sender (which can reach the Resend account owner's inbox).
 */
async function sendAdminCourseRequestEmail(
  env: Env,
  subject: string,
  text: string,
  html: string,
): Promise<boolean> {
  const token = getResendToken(env)
  const to = env.COURSE_REVIEW_EMAIL?.trim()
  if (!token || !to) return false
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        html,
      }),
    })
    if (!res.ok) {
      console.error('Resend course-request email error:', res.status, await res.text().catch(() => ''))
      return false
    }
    return true
  } catch (err) {
    console.error('Resend course-request email failed:', err)
    return false
  }
}

async function sendWelcomeEmail(env: Env, to: string, name: string): Promise<void> {
  const token = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!token) return
  const safeName = escapeHtml(name)
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: 'Welcome to Empirica',
        text:
          `Hi ${name},\n\nWelcome to Empirica — your online home for IGCSE courses.\n\n` +
          `Browse the Courses tab to see every teacher's courses and prices, enroll, and start learning.\n\n` +
          `— The Empirica team`,
        html:
          `<div style="font-family:Inter,Segoe UI,sans-serif;max-width:540px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
          `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Welcome to Empirica, ${safeName} 👋</h2>` +
          `<p style="font-size:14.5px;line-height:1.6;color:#6e5b4e;">Pick a teacher, follow clear self-paced courses, and know exactly where you stand before exam day.</p>` +
          `<p style="font-size:14px;line-height:1.6;"><a href="https://empirica.pages.dev/app/courses" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Browse courses</a></p>` +
          `</div>`,
      }),
    })
  } catch (e) {
    console.error('sendWelcomeEmail failed:', e)
  }
}

async function sendPasswordResetEmail(
  env: Env,
  to: string,
  name: string,
  token: string,
): Promise<{ success: boolean; error?: string }> {
  const apiKey = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!apiKey) return { success: false, error: 'No Resend API key configured' }

  const resetUrl = `https://empirica.pages.dev/reset-password?token=${token}`

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your password</title>
</head>
<body style="margin:0;padding:24px 16px;background-color:#15110e;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f3e9dd;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background-color:#1e1814;border:1px solid #34291f;border-radius:24px;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,0.4);">
    <tr>
      <td style="padding:32px 32px 20px;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:Georgia,serif;font-size:24px;font-weight:700;color:#f3e9dd;">Empirica</h1>
        <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#d4a27a;font-weight:600;">Password Reset</div>
      </td>
    </tr>
    <tr>
      <td style="padding:0 32px 28px;text-align:left;">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#f3e9dd;">
          Hi ${escapeHtml(name)},
        </p>
        <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#a8957f;">
          We received a request to reset your password for your Empirica account. Click the button below to choose a new password:
        </p>
        <div style="text-align:center;margin:28px 0;">
          <a href="${resetUrl}" style="background-color:#d4a27a;color:#1a120c;font-size:15px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:14px;display:inline-block;letter-spacing:0.3px;">
            Reset Password
          </a>
        </div>
        <p style="margin:24px 0 8px;font-size:12px;line-height:1.5;color:#a8957f;">
          This link will expire in <strong>1 hour</strong>. If you didn't request a password reset, you can safely ignore this email — your account is completely secure.
        </p>
        <p style="margin:0;font-size:11.5px;line-height:1.5;color:#8a7868;word-break:break-all;">
          Or copy and paste this URL into your browser:<br>
          <a href="${resetUrl}" style="color:#d4a27a;text-decoration:underline;">${resetUrl}</a>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 32px 24px;border-top:1px solid #34291f;text-align:center;font-size:11px;color:#a8957f;">
        &copy; ${new Date().getFullYear()} Empirica &middot; IGCSE, National Curriculum &amp; Online Therapy
      </td>
    </tr>
  </table>
</body>
</html>
  `

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: 'Reset your Empirica password',
        text: `Hi ${name},\n\nWe received a request to reset your password. Use the following link within 1 hour:\n\n${resetUrl}\n\nIf you didn't request this, you can safely ignore this email.\n\n— The Empirica Team`,
        html,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      console.error('Resend password reset email error:', res.status, errBody)
      return { success: false, error: errBody }
    }
    return { success: true }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error'
    console.error('Resend request failed:', err)
    return { success: false, error: msg }
  }
}

async function sendMagicLinkEmail(
  env: Env,
  to: string,
  name: string,
  token: string,
): Promise<{ success: boolean; error?: string }> {
  const apiKey = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!apiKey) return { success: false, error: 'No Resend API key configured' }

  const loginUrl = `https://empirica.pages.dev/api/auth/magic-verify?token=${token}`

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sign in to Empirica</title>
</head>
<body style="margin:0;padding:24px 16px;background-color:#15110e;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f3e9dd;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background-color:#1e1814;border:1px solid #34291f;border-radius:24px;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,0.4);">
    <tr>
      <td style="padding:32px 32px 20px;text-align:center;">
        <h1 style="margin:0 0 8px;font-family:Georgia,serif;font-size:24px;font-weight:700;color:#f3e9dd;">Empirica</h1>
        <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#d4a27a;font-weight:600;">Instant Sign In</div>
      </td>
    </tr>
    <tr>
      <td style="padding:0 32px 28px;text-align:left;">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#f3e9dd;">
          Hi ${escapeHtml(name)},
        </p>
        <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#a8957f;">
          Click the button below to sign in to your Empirica account instantly — no password required:
        </p>
        <div style="text-align:center;margin:28px 0;">
          <a href="${loginUrl}" style="background-color:#d4a27a;color:#1a120c;font-size:15px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:14px;display:inline-block;letter-spacing:0.3px;">
            Sign In to Empirica
          </a>
        </div>
        <p style="margin:24px 0 8px;font-size:12px;line-height:1.5;color:#a8957f;">
          This link will expire in <strong>15 minutes</strong> and can only be used once. If you didn't request this sign-in link, you can safely ignore this email.
        </p>
        <p style="margin:0;font-size:11.5px;line-height:1.5;color:#8a7868;word-break:break-all;">
          Or copy and paste this URL into your browser:<br>
          <a href="${loginUrl}" style="color:#d4a27a;text-decoration:underline;">${loginUrl}</a>
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 32px 24px;border-top:1px solid #34291f;text-align:center;font-size:11px;color:#a8957f;">
        &copy; ${new Date().getFullYear()} Empirica &middot; IGCSE, National Curriculum &amp; Online Therapy
      </td>
    </tr>
  </table>
</body>
</html>
  `

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: 'Sign in to Empirica',
        text: `Hi ${name},\n\nClick the link below to sign in to Empirica:\n\n${loginUrl}\n\nThis link will expire in 15 minutes.\n\n— The Empirica Team`,
        html,
      }),
    })

    if (!res.ok) {
      const errBody = await res.text()
      console.error('Resend magic link email error:', res.status, errBody)
      return { success: false, error: errBody }
    }
    return { success: true }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error'
    console.error('Resend magic link request failed:', err)
    return { success: false, error: msg }
  }
}

async function sendVerificationCodeEmail(
  env: Env,
  to: string,
  code: string,
): Promise<{ success: boolean; error?: string }> {
  const apiKey = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!apiKey) return { success: false, error: 'No Resend API key configured' }

  const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px 16px;background-color:#15110e;font-family:Inter,-apple-system,'Segoe UI',Roboto,sans-serif;color:#f3e9dd;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background-color:#1e1814;border:1px solid #34291f;border-radius:24px;overflow:hidden;">
    <tr><td style="padding:32px 32px 8px;text-align:center;">
      <h1 style="margin:0;font-family:Georgia,serif;font-size:24px;font-weight:700;">Empirica</h1>
      <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#d4a27a;font-weight:600;margin-top:4px;">Verify your email</div>
    </td></tr>
    <tr><td style="padding:16px 32px 28px;text-align:center;">
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#a8957f;">Enter this 6-digit code to verify that this email belongs to you. It expires in <strong>10 minutes</strong>.</p>
      <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#f3e9dd;background:#15110e;border:1px dashed #d4a27a;border-radius:14px;padding:14px 8px 14px 18px;margin:8px 0 16px;">${code}</div>
      <p style="margin:0;font-size:12px;color:#8a7868;">Didn't request this? You can safely ignore this email.</p>
    </td></tr>
  </table>
</body>
</html>`

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `Your Empirica verification code: ${code}`,
        text: `Your Empirica verification code is: ${code}\n\nIt expires in 10 minutes. If you didn't request this, you can safely ignore this email.\n\n— The Empirica Team`,
        html,
      }),
    })
    if (!res.ok) {
      const errBody = await res.text()
      console.error('Resend verification code error:', res.status, errBody)
      return { success: false, error: errBody }
    }
    return { success: true }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error'
    console.error('Resend verification code failed:', err)
    return { success: false, error: msg }
  }
}

/** Tell the owner (only) that their address is already registered.
 *  Never revealed to the requester — both cases return the same generic 200. */
async function sendAccountExistsEmail(env: Env, to: string): Promise<void> {
  const apiKey = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!apiKey) return
  const loginUrl = 'https://empirica.pages.dev/app/login'
  const resetUrl = 'https://empirica.pages.dev/app/login'
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: 'You already have an Empirica account',
        text: `Hi there,\n\nSomeone tried to create a new Empirica account with this email, but it is already registered.\n\nLog in here: ${loginUrl}\nForgot your password? Request a reset from the login page.\n\nIf this was you, you can safely ignore any verification code talk — just log in.\n\n— The Empirica Team`,
        html:
          `<div style="font-family:Inter,sans-serif;max-width:520px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
          `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">You already have an account</h2>` +
          `<p style="font-size:14px;line-height:1.6;">Someone tried to register this email again. Just log in instead — no new account was created.</p>` +
          `<p style="font-size:14px;"><a href="${loginUrl}" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Log in to Empirica</a></p>` +
          `<p style="font-size:12px;color:#8a7868;">Forgot your password? Use "Forgot password?" on the <a href="${resetUrl}">login page</a>.</p>` +
          `</div>`,
      }),
    })
  } catch (e) {
    console.error('sendAccountExistsEmail failed:', e)
  }
}

async function sendResendBroadcast(
  env: Env,
  recipients: string[],
  subject: string,
  bannerUrl: string | null,
  description: string,
  actionText?: string | null,
  actionUrl?: string | null,
): Promise<{ sent: number; errors: number }> {
  const token = getResendToken(env)
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!token || recipients.length === 0) return { sent: 0, errors: 0 }

  let sent = 0
  let errors = 0

  const safeSubject = escapeHtml(subject)
  const safeDescription = escapeHtml(description)
  const safeBanner = safeHttpUrl(bannerUrl)
  const safeActionUrl = safeHttpUrl(actionUrl)
  const safeActionText = actionText ? escapeHtml(actionText) : null

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#0d0c0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f3efe9;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0d0c0a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#1a1714;border:1px solid rgba(255,255,255,0.08);border-radius:18px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.4);">
          ${safeBanner ? `
          <tr>
            <td style="padding:0;overflow:hidden;">
              <img src="${safeBanner}" alt="Announcement Banner" style="width:100%;max-height:280px;object-fit:cover;display:block;border-bottom:1px solid rgba(255,255,255,0.08);" />
            </td>
          </tr>` : ''}
          <tr>
            <td style="padding:32px 28px 24px 28px;">
              <table cellpadding="0" cellspacing="0" style="margin-bottom:20px;">
                <tr>
                  <td style="background-color:#e49b5c;width:28px;height:28px;border-radius:7px;text-align:center;vertical-align:middle;color:#0d0c0a;font-weight:bold;font-size:16px;">E</td>
                  <td style="padding-left:10px;font-size:16px;font-weight:700;color:#f3efe9;letter-spacing:-0.2px;">Empirica</td>
                  <td style="padding-left:8px;"><span style="background:rgba(228,155,92,0.18);color:#e49b5c;font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:12px;text-transform:uppercase;letter-spacing:0.5px;">Announcement</span></td>
                </tr>
              </table>
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.35;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">${safeSubject}</h1>
              <div style="font-size:15px;line-height:1.65;color:#c9c0b5;margin-bottom:28px;white-space:pre-line;">
                ${safeDescription}
              </div>
              ${safeActionUrl && safeActionText ? `
              <table cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
                <tr>
                  <td style="border-radius:10px;background-color:#e49b5c;">
                    <a href="${safeActionUrl}" target="_blank" style="display:inline-block;padding:12px 26px;color:#0d0c0a;font-size:14.5px;font-weight:700;text-decoration:none;border-radius:10px;letter-spacing:-0.1px;">
                      ${safeActionText} &rarr;
                    </a>
                  </td>
                </tr>
              </table>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px;background-color:#141210;border-top:1px solid rgba(255,255,255,0.06);font-size:12px;line-height:1.5;color:#857c72;">
              <p style="margin:0 0 6px 0;">You received this email because you opted into new features and updates on Empirica.</p>
              <p style="margin:0;">To manage your email preferences, visit your <a href="https://empirica.pages.dev/profile" style="color:#e49b5c;text-decoration:underline;">Profile Settings</a>.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `

  const batchSize = 50
  for (let i = 0; i < recipients.length; i += batchSize) {
    const chunk = recipients.slice(i, i + batchSize)
    const emailPayloads = chunk.map((to) => ({
      from,
      to: [to],
      subject,
      html: htmlContent,
      text: `${subject}\n\n${description}\n\n${actionUrl ? `${actionText || 'Visit'}: ${actionUrl}\n\n` : ''}Manage preferences: https://empirica.pages.dev/profile`,
    }))

    try {
      const res = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(emailPayloads),
      })
      if (res.ok) {
        sent += chunk.length
      } else {
        // Individual delivery fallback
        for (const payload of emailPayloads) {
          try {
            const single = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
              body: JSON.stringify(payload),
            })
            if (single.ok) sent++
            else errors++
          } catch {
            errors++
          }
        }
      }
    } catch {
      errors += chunk.length
    }
  }

  return { sent, errors }
}

/* ───────────────────────────── sessions ──────────────────────────── */

interface UserRow {
  id: string
  email: string
  password_hash: string
  salt: string
  first_name: string | null
  middle_name: string | null
  last_name: string | null
  display_name: string | null
  student_code: string | null
  avatar_url: string | null
  banner_url: string | null
  whatsapp: string | null
  newsletter_opt_in: number
  role: string
  is_admin: number
  active_session: string | null
  banned: number
  ban_reason: string | null
  banned_at: number | null
  is_anonymous: number
  email_verified: number
  terms_accepted_at: number | null
  terms_version: string | null
  created_at: number
  last_active: number | null
}

interface TherapyRequestRow {
  id: number
  therapist_id: number
  user_id: string
  status: string
  reason: string
  goals: string | null
  preferred_times: string | null
  contact_note: string | null
  starts_at: number | null
  ends_at: number | null
  price_egp: number | null
  payment_note: string | null
  payment_reference: string | null
  decline_reason: string | null
  paid_at: number | null
  payment_confirmed_at: number | null
  meet_uri_enc: string | null
  google_event_id: string | null
  meet_ended: number
  created_at: number
  updated_at: number
}

const sessionCookie = (token: string, secure: boolean, maxAge = SESSION_TTL) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

const hintCookie = (secure: boolean, maxAge = SESSION_TTL) =>
  `${HINT_COOKIE}=1; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

const deviceCookie = (token: string, secure: boolean) =>
  `${DEVICE_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DEVICE_TTL_SECONDS}${secure ? '; Secure' : ''}`

const DEVICE_TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/

/** Issues a fresh session. Students get exactly ONE active device: any prior
 *  session row is deleted immediately and the active session hash is stored on
 *  the user record (admins may keep multiple devices). */
async function createSession(
  env: Env,
  user: {
    id: string
    role: string
    is_admin: number
    is_anonymous?: number
    email?: string
    first_name?: string | null
  },
  request: Request,
  opts?: {
    method?: 'password' | 'magic_link' | 'reset' | 'admin_link'
    background?: (p: Promise<unknown>) => void
    /** Device cookie to use (set by the admin sign-in link before calling). */
    deviceToken?: string
  },
): Promise<string[]> {
  const token = randomToken()
  const id = await sha256Hex(token)
  const now = Date.now()
  const singleDevice = user.role === 'student' && user.is_admin !== 1

  const existingDevice = opts?.deviceToken ?? getCookie(request, DEVICE_COOKIE)
  const deviceToken = existingDevice && DEVICE_TOKEN_RE.test(existingDevice) ? existingDevice : randomToken()
  const deviceId = await sha256Hex(deviceToken)
  const ua = (request.headers.get('user-agent') || '').slice(0, 300) || null
  const cf = (request as unknown as { cf?: { city?: string; country?: string } }).cf
  const city = clean(cf?.city, 80) || null
  const country = clean(cf?.country, 2) || null
  const secure = !isPrivateRequest(request)
  const cookies = [sessionCookie(token, secure), hintCookie(secure), deviceCookie(deviceToken, secure)]

  // Admin browser (the owner's own containers): sign in invisibly. No device
  // kick, no alert, no user-visible history; logged privately in the audit log.
  if (await isAdminDevice(env, deviceId)) {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND expires_at < ?2').bind(user.id, now).run()
    await env.DB.prepare(
      `INSERT INTO sessions (id, user_id, expires_at, created_at, last_seen_at, user_agent, device_id, city, country)
       VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8)`,
    )
      .bind(id, user.id, now + SESSION_TTL * 1000, now, ua, deviceId, city, country)
      .run()
    try {
      const stmts = [
        env.DB.prepare('UPDATE admin_devices SET last_used_at = ?1 WHERE device_id = ?2').bind(now, deviceId),
        env.DB.prepare(
          'INSERT INTO admin_audit_log (actor_id, action, target, detail, created_at) VALUES (NULL, ?1, ?2, ?3, ?4)',
        ).bind(
          'admin_browser.signin',
          user.id,
          `${user.email ?? ''} via ${opts?.method ?? 'password'} · ${describeUserAgent(ua).label}`.trim(),
          now,
        ),
      ]
      // Invisible on a holder's account, but an admin signing into their OWN
      // account still counts as activity (no active_session change: admins
      // may keep several devices, and this must not disturb the others).
      if (shouldTouchLastActive({ adminDevice: true, isAdmin: user.is_admin === 1 })) {
        stmts.push(
          env.DB.prepare('UPDATE users SET last_active = ?1 WHERE id = ?2 AND (last_active IS NULL OR last_active < ?1)').bind(now, user.id),
        )
      }
      await env.DB.batch(stmts)
    } catch (err) {
      console.error('admin_browser.audit', err)
    }
    return cookies
  }

  if (singleDevice) {
    // device kick: invalidate every prior session now (the owner's admin browsers stay)
    await env.DB.prepare(
      'DELETE FROM sessions WHERE user_id = ?1 AND (device_id IS NULL OR device_id NOT IN (SELECT device_id FROM admin_devices))',
    )
      .bind(user.id)
      .run()
  } else {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND expires_at < ?2')
      .bind(user.id, now)
      .run()
  }

  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, created_at, last_seen_at, user_agent, device_id, city, country)
     VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8)`,
  )
    .bind(id, user.id, now + SESSION_TTL * 1000, now, ua, deviceId, city, country)
    .run()
  await env.DB.prepare('UPDATE users SET active_session = ?1, last_active = ?2 WHERE id = ?3')
    .bind(id, now, user.id)
    .run()

  try {
    const trustedRow = await env.DB.prepare(
      'SELECT id FROM trusted_devices WHERE user_id = ?1 AND device_id = ?2',
    )
      .bind(user.id, deviceId)
      .first<{ id: number }>()
    const trusted = Boolean(trustedRow)
    if (trustedRow) {
      await env.DB.prepare('UPDATE trusted_devices SET last_used_at = ?1 WHERE id = ?2')
        .bind(now, trustedRow.id)
        .run()
    }
    const priorRow = await env.DB.prepare('SELECT 1 AS ok FROM login_events WHERE user_id = ?1 LIMIT 1')
      .bind(user.id)
      .first<{ ok: number }>()
    const hadPriorSignIn = Boolean(priorRow)
    await env.DB.prepare(
      `INSERT INTO login_events (user_id, device_id, user_agent, city, country, method, trusted, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
      .bind(user.id, deviceId, ua, city, country, opts?.method ?? 'password', trusted ? 1 : 0, now)
      .run()
    await env.DB.prepare(
      `DELETE FROM login_events WHERE user_id = ?1 AND id NOT IN (
         SELECT id FROM login_events WHERE user_id = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2
       )`,
    )
      .bind(user.id, LOGIN_HISTORY_KEEP)
      .run()
    if (
      shouldAlertNewSignIn({
        trusted,
        hadPriorSignIn,
        isAnonymous: user.is_anonymous === 1,
      })
    ) {
      const info = describeUserAgent(ua)
      const place = formatSignInPlace(city, country)
      const body = `${info.label}${place ? ' · ' + place : ''}. Not you? Change your password and sign out other devices.`
      await createNotification(
        env,
        user.id,
        'security',
        'New sign-in to your account',
        body,
        '/profile?security=devices',
      )
      let to = user.email
      let firstName = user.first_name ?? null
      if (!to) {
        const account = await env.DB.prepare('SELECT email, first_name FROM users WHERE id = ?1')
          .bind(user.id)
          .first<{ email: string; first_name: string | null }>()
        to = account?.email
        if (firstName == null) firstName = account?.first_name ?? null
      }
      if (to) {
        const p = sendSecurityAlertEmail(env, to, firstName || 'there', info.label, place, now)
        if (opts?.background) opts.background(p)
        else await p.catch(() => {})
      }
    }
  } catch (err) {
    console.error('session.security', err)
  }

  return cookies
}

/** Is this device one of the owner's admin browsers? (Fails closed to "no".) */
async function isAdminDevice(env: Env, deviceId: string | null | undefined): Promise<boolean> {
  if (!deviceId) return false
  try {
    const row = await env.DB.prepare('SELECT 1 AS ok FROM admin_devices WHERE device_id = ?1')
      .bind(deviceId)
      .first<{ ok: number }>()
    return Boolean(row)
  } catch {
    return false
  }
}

/**
 * Who made each request, for the operator's session recorder (`ev: 'req.user'`
 * log line in `onRequest`). Filled by `userFromRequest`; costs no extra query.
 */
const requestUsers = new WeakMap<Request, { id: string; role: string | null }>()

async function userFromRequest(env: Env, request: Request): Promise<UserRow | null> {
  const row = await resolveUser(env, request)
  if (row) requestUsers.set(request, { id: row.id, role: row.is_admin === 1 ? 'admin' : row.role })
  return row
}

async function resolveUser(env: Env, request: Request): Promise<UserRow | null> {
  const token = getCookie(request, SESSION_COOKIE)
  if (!token) return null
  const id = await sha256Hex(token)
  const row = await env.DB.prepare(
    `SELECT u.*, s.id AS session_id, s.expires_at AS session_expires_at,
            s.last_seen_at AS session_last_seen_at, s.device_id AS session_device_id
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ?1 AND s.expires_at > ?2`,
  )
    .bind(id, Date.now())
    .first<
      UserRow & {
        session_id: string
        session_expires_at: number
        session_last_seen_at: number | null
        session_device_id: string | null
      }
    >()
  if (!row) return null

  // Expired bans are removed lazily even if the account still has a session.
  if (row.banned === 1 && row.banned_at && row.banned_at < Date.now() - BAN_RETENTION_MS) {
    await deleteUserPermanently(env, row)
    return null
  }

  // One-active-device enforcement for students: a newer login invalidates this one.
  // The owner's admin browsers sit beside the student's own device (never kicked, never kick).
  if (
    row.role === 'student' &&
    row.is_admin !== 1 &&
    row.active_session &&
    row.active_session !== row.session_id &&
    !(await isAdminDevice(env, row.session_device_id))
  )
    return null

  // Sliding expiry: bump the deadline when the session is more than 1 day old.
  // Also record "last seen" at most every 5 minutes, in the same single UPDATE.
  const now = Date.now()
  const msLeft = row.session_expires_at - now
  const bumpExpiry = msLeft < SESSION_TTL * 1000 - 24 * 60 * 60 * 1000
  const bumpSeen = !row.session_last_seen_at || now - row.session_last_seen_at > LAST_SEEN_WRITE_MS
  if (bumpExpiry && bumpSeen) {
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ?1, expires_at = ?2 WHERE id = ?3')
      .bind(now, now + SESSION_TTL * 1000, row.session_id)
      .run()
  } else if (bumpExpiry) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ?1 WHERE id = ?2')
      .bind(now + SESSION_TTL * 1000, row.session_id)
      .run()
  } else if (bumpSeen) {
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ?1 WHERE id = ?2')
      .bind(now, row.session_id)
      .run()
  }

  // "Last active" tracks activity, not just fresh sign-ins: move it with the
  // same throttled bump as last_seen_at. Invisible admin-browser sessions on
  // a holder's account never count (see shouldTouchLastActive); an admin's
  // own account does. Without this a signed-in user who never re-enters
  // their password looks inactive since their last interactive login.
  if (
    bumpSeen &&
    shouldTouchLastActive({
      adminDevice: await isAdminDevice(env, row.session_device_id),
      isAdmin: row.is_admin === 1,
    })
  ) {
    await env.DB.prepare('UPDATE users SET last_active = ?1 WHERE id = ?2 AND (last_active IS NULL OR last_active < ?1)')
      .bind(now, row.id)
      .run()
  }

  return row
}

/** Who may show a profile banner: teachers, therapists and admins (not students). */
const canHaveBanner = (u: { role?: string | null; is_admin?: number | null }) =>
  u.is_admin === 1 || u.role === 'teacher' || u.role === 'therapist'

const publicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  firstName: u.first_name,
  middleName: (u as { middle_name?: string | null }).middle_name ?? null,
  lastName: u.last_name,
  displayName: u.display_name,
  /** Stable public ID used for support lookup and the video watermark. */
  studentCode: u.student_code ?? null,
  avatarUrl: u.avatar_url,
  bannerUrl: canHaveBanner(u) ? u.banner_url : null,
  newsletterOptIn: u.newsletter_opt_in === 1,
  role: u.role,
  isAdmin: u.is_admin === 1,
  /** Anonymous accounts are read-only (feedback/teacher requests are blocked). */
  isAnonymous: u.is_anonymous === 1,
  emailVerified: u.email_verified !== 0,
  /** Stable pseudonym shown in watermarks & staff views instead of the real name. */
  alias: aliasFor(u.id),
  banned: u.banned === 1,
  banReason: u.ban_reason,
  bannedAt: u.banned_at,
  banDeleteAt: u.banned_at ? u.banned_at + BAN_RETENTION_MS : null,
  studentTourDone: Boolean((u as { student_tour_done_at?: number | null }).student_tour_done_at),
  createdAt: u.created_at,
})

type TeacherPlanTier = 'free' | 'monthly' | 'quarterly' | 'yearly'

async function resolveTeacherPlan(env: Env, u: UserRow): Promise<TeacherPlanTier | null> {
  if (u.role !== 'teacher' && u.is_admin !== 1) return null
  try {
    const t = await env.DB.prepare(
      'SELECT plan, plan_started_at, plan_expires_at, room_status FROM teachers WHERE user_id = ?1 LIMIT 1',
    )
      .bind(u.id)
      .first<{
        plan: string | null
        plan_started_at: number | null
        plan_expires_at: number | null
        room_status: string | null
      }>()
    if (!t || !t.plan || t.room_status !== 'active') return null
    if (!['free', 'monthly', 'quarterly', 'yearly'].includes(t.plan)) return null
    const expiresAt = effectivePlanExpiresAt(t.plan, t.plan_started_at, t.plan_expires_at)
    if (expiresAt && expiresAt <= Date.now()) return null
    return t.plan as TeacherPlanTier
  } catch {
    return null
  }
}

async function publicUserWithPlan(env: Env, u: UserRow) {
  return {
    ...publicUser(u),
    teacherPlan: await resolveTeacherPlan(env, u),
  }
}

/**
 * Assign the stable public User ID on first use and persist it, and rewrite
 * its level segment when the account's level has moved on. The ID suffix is
 * derived from the user's UUID, so it is deterministic; the unique index is
 * the final guard. A missing migration must not block authentication.
 */
async function ensureStudentCode(env: Env, user: UserRow): Promise<string> {
  const segment = levelSegment(user.role, user.is_admin)
  if (user.student_code) {
    const retitled = retitleStudentCode(user.student_code, segment)
    if (retitled === user.student_code) return user.student_code
    const previous = user.student_code
    user.student_code = retitled
    try {
      await env.DB.prepare(
        'UPDATE users SET student_code = ?1 WHERE id = ?2 AND student_code = ?3',
      )
        .bind(retitled, user.id, previous)
        .run()
    } catch (err) {
      console.error('Could not persist student code:', err)
    }
    return retitled
  }
  const code = await studentCodeForId(user.id, segment)
  user.student_code = code
  try {
    await env.DB.prepare(
      'UPDATE users SET student_code = ?1 WHERE id = ?2 AND student_code IS NULL',
    )
      .bind(code, user.id)
      .run()
  } catch (err) {
    console.error('Could not persist student code:', err)
  }
  return code
}

/** Best-effort audit write. A missing migration must not block the admin action. */
async function auditAdmin(
  env: Env,
  actorId: string,
  action: string,
  target?: string | null,
  detail?: string | null,
): Promise<void> {
  try {
    await env.DB.prepare(
      'INSERT INTO admin_audit_log (actor_id, action, target, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5)',
    )
      .bind(actorId, action, target ?? null, detail ?? null, Date.now())
      .run()
  } catch (err) {
    console.error('Could not write admin audit log:', err)
  }
}

/** 403 that the app turns into a "suspended account" notice with the admin contact. */
const bannedResponse = (env: Env, u: UserRow) => {
  const deleteAt = u.banned_at ? u.banned_at + BAN_RETENTION_MS : null
  const reasonNote = u.ban_reason ? ` Reason: ${u.ban_reason}.` : ''
  const deleteNote = deleteAt
    ? ` This account will be permanently deleted on ${new Date(deleteAt).toLocaleDateString('en-GB', {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })} unless the ban is lifted.`
    : ''
  return json(
    {
      error: `Your account has been suspended.${reasonNote}${deleteNote}`,
      banned: true,
      reason: u.ban_reason,
      bannedAt: u.banned_at,
      deleteAt,
      contact: PUBLIC_CONTACT_EMAIL,
    },
    403,
  )
}

/** Anonymous/unverified accounts may read public data but must not write
 *  feedback or apply for a teacher room. Existing password accounts are
 *  treated as verified (the migration defaults email_verified to 1). */
const isAnonymousAccount = (u: UserRow) => u.is_anonymous === 1 || u.email_verified === 0

const requireVerifiedAccount = (u: UserRow): Response | null =>
  isAnonymousAccount(u)
    ? json(
        {
          error:
            'Please verify your email or create a full account before posting feedback or requesting a teacher room.',
        },
        403,
      )
    : null

const lockdownResponse = () =>
  json(
    {
      error:
        'New submissions are temporarily paused while we catch up. Please try again later.',
    },
    503,
  )

const isLockdown = (env: Env) => (env.LOCKDOWN || '').trim() === '1'

/** Permanently remove an account and its login artefacts. Teacher/therapist
 *  rooms and courses are kept but unlinked so they can be reassigned. */
async function deleteUserPermanently(env: Env, user: { id: string; email: string }): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM magic_links WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM email_verification_codes WHERE email = ?1').bind(user.email.toLowerCase()),
    env.DB.prepare('DELETE FROM enrollments WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM lesson_progress WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM watch_positions WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM feedback WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM notifications WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM live_join_requests WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM therapy_requests WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('UPDATE therapy_slots SET booked_by = NULL WHERE booked_by = ?1').bind(user.id),
    env.DB.prepare('UPDATE teachers SET user_id = NULL WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('UPDATE therapists SET user_id = NULL WHERE user_id = ?1').bind(user.id),
    env.DB.prepare('UPDATE homework SET teacher_id = NULL WHERE teacher_id = ?1').bind(user.id),
    env.DB.prepare('UPDATE announcements SET sent_by = NULL WHERE sent_by = ?1').bind(user.id),
    env.DB.prepare('DELETE FROM rate_limits WHERE key = ?1').bind(`login:em:${user.email.toLowerCase()}`),
    env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(user.id),
  ])
  await env.DB.prepare('DELETE FROM session_invite_grants WHERE user_id = ?1').bind(user.id).run().catch(() => {})
  await env.DB.prepare('DELETE FROM trusted_devices WHERE user_id = ?1').bind(user.id).run().catch(() => {})
  await env.DB.prepare('DELETE FROM login_events WHERE user_id = ?1').bind(user.id).run().catch(() => {})
}

/** Lazy cleanup: called when the admin user list loads. */
async function purgeExpiredBans(env: Env): Promise<number> {
  const cutoff = Date.now() - BAN_RETENTION_MS
  const { results } = await env.DB.prepare(
    'SELECT id, email FROM users WHERE banned = 1 AND is_admin = 0 AND banned_at IS NOT NULL AND banned_at < ?1',
  )
    .bind(cutoff)
    .all<{ id: string; email: string }>()
  for (const row of results || []) {
    await deleteUserPermanently(env, row)
  }
  return (results || []).length
}

/* ─────────────────── email verification (6-digit code) ────────── */

const VERIFY_CODE_TTL_MS = 10 * 60 * 1000 // 10 minutes
const VERIFY_TOKEN_TTL_MS = 30 * 60 * 1000 // 30 minutes to finish signup
const VERIFY_MAX_ATTEMPTS = 5

function randomSixDigitCode(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  const n = new DataView(bytes.buffer).getUint32(0, false) % 900000
  return String(100000 + n)
}

/** Throws on failure; deletes/consumes the token on success. */
async function consumeVerificationToken(env: Env, email: string, token: string): Promise<void> {
  const tokenHash = await sha256Hex(token)
  const row = await env.DB.prepare(
    `SELECT id FROM email_verification_codes
     WHERE email = ?1 AND verification_token = ?2 AND verified = 1 AND expires_at > ?3
     ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(email.toLowerCase(), tokenHash, Date.now())
    .first<{ id: string }>()
  if (!row) throw new Error('Email verification expired or invalid. Please verify your email again.')
  await env.DB.prepare('DELETE FROM email_verification_codes WHERE email = ?1').bind(email.toLowerCase()).run()
}

async function handleSendVerificationCode(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  if (isLockdown(env)) return lockdownResponse()
  if (!emailVerificationRequired(env))
    return json({ error: 'No email code is needed right now — just create your account.', code: 'verification_off' }, 409)
  const ip = clientIp(request)
  if (
    !(await checkRate(env, `verify:ip:${ip}`, 10, 60 * 60 * 1000)) ||
    !(await checkRate(env, `verify:ip:min:${ip}`, 3, 5 * 60 * 1000))
  ) {
    return json({ error: 'Too many verification requests. Please try again later.' }, 429)
  }

  const body = await readJson<{ email?: string; turnstileToken?: string; 'cf-turnstile-response'?: string }>(request, 4_000)
  const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
  const email = clean(rawEmail, 254).toLowerCase()
  if (rawEmail.length > 254) return json({ error: 'Email address is too long.' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Enter a valid email address.' }, 400)
  }
  // CAPTCHA before any account lookup / email send (same widget as signup).
  const turnstileToken =
    typeof body.turnstileToken === 'string'
      ? body.turnstileToken
      : typeof body['cf-turnstile-response'] === 'string'
        ? body['cf-turnstile-response']
        : ''
  const captcha = await verifyTurnstile(request, env, turnstileToken, 'signup')
  if (!captcha.success) return json({ error: captcha.error }, 403)
  if (!(await checkRate(env, `verify:em:${email}`, 5, 60 * 60 * 1000))) {
    return json({ error: 'Too many codes sent to this email. Try again in an hour.' }, 429)
  }

  // Anti-enumeration: identical 200 whether or not the address is registered.
  // Existing owners get a private "already have an account" email instead.
  const genericOk = () =>
    json({ ok: true, message: 'If this email is new, a 6-digit verification code has been sent. Check your inbox (and spam folder).' })
  const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first()
  if (exists) {
    background(sendAccountExistsEmail(env, email))
    return genericOk()
  }

  const code = randomSixDigitCode()
  const codeHash = await sha256Hex(code)
  const now = Date.now()

  // Invalidate older pending codes for this email, then store the new one.
  await env.DB.prepare('DELETE FROM email_verification_codes WHERE email = ?1').bind(email).run()
  await env.DB.prepare(
    `INSERT INTO email_verification_codes (id, email, code_hash, verified, attempts, expires_at, created_at)
     VALUES (?1, ?2, ?3, 0, 0, ?4, ?5)`,
  )
    .bind(crypto.randomUUID(), email, codeHash, now + VERIFY_CODE_TTL_MS, now)
    .run()

  const result = await sendVerificationCodeEmail(env, email, code)
  if (!result.success) {
    console.error('Verification code email failed:', result.error)
    return json({ error: 'Could not send the verification email. Please try again later.' }, 502)
  }
  return genericOk()
}

async function handleVerifyCode(request: Request, env: Env): Promise<Response> {
  // Cap cross-email guessing; per-code attempts are separately limited to 5.
  if (!(await checkRate(env, `verify:check:ip:${clientIp(request)}`, 20, 15 * 60 * 1000))) {
    return json({ error: 'Too many verification attempts. Please try again later.' }, 429)
  }

  const body = await readJson<{ email?: string; code?: string }>(request, 4_000)
  const email = clean(body.email, 254).toLowerCase()
  const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '').slice(0, 6) : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Enter a valid email address.' }, 400)
  }
  if (!/^\d{6}$/.test(code)) {
    return json({ error: 'Enter the 6-digit code from your email.' }, 400)
  }

  const row = await env.DB.prepare(
    `SELECT * FROM email_verification_codes WHERE email = ?1 ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(email)
    .first<{
      id: string
      code_hash: string
      verified: number
      verification_token: string | null
      attempts: number
      expires_at: number
    }>()
  // Generic message: do not reveal whether a pending code exists for an email.
  if (!row) return json({ error: 'Invalid or expired code. Please send a new code.' }, 400)
  if (row.verified === 1 && row.verification_token) {
    return json({ error: 'This email is already verified. Please continue creating your account.' }, 400)
  }
  if (Date.now() > row.expires_at) {
    await env.DB.prepare('DELETE FROM email_verification_codes WHERE id = ?1').bind(row.id).run()
    return json({ error: 'This code has expired. Please send a new code.' }, 400)
  }
  if (row.attempts >= VERIFY_MAX_ATTEMPTS) {
    await env.DB.prepare('DELETE FROM email_verification_codes WHERE id = ?1').bind(row.id).run()
    return json({ error: 'Too many wrong attempts. Please send a new code.' }, 429)
  }

  const hash = await sha256Hex(code)
  if (!digestEquals(hash, row.code_hash)) {
    await env.DB.prepare('UPDATE email_verification_codes SET attempts = attempts + 1 WHERE id = ?1')
      .bind(row.id)
      .run()
    const left = VERIFY_MAX_ATTEMPTS - row.attempts - 1
    return json({ error: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` }, 400)
  }

  const token = randomToken()
  const tokenHash = await sha256Hex(token)
  await env.DB.prepare(
    'UPDATE email_verification_codes SET verified = 1, verification_token = ?1, attempts = 0, expires_at = ?2 WHERE id = ?3',
  )
    .bind(tokenHash, Date.now() + VERIFY_TOKEN_TTL_MS, row.id)
    .run()
  return json({ ok: true, verificationToken: token })
}

/* ──────────────────────────── auth handlers ──────────────────────── */

async function handleSignup(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  if (isLockdown(env)) return lockdownResponse()

  const body = await readJson<{
    email?: string
    password?: string
    confirmPassword?: string
    firstName?: string
    middleName?: string
    lastName?: string
    whatsapp?: unknown
    newsletterOptIn?: boolean
    turnstileToken?: string
    verificationToken?: string
    'cf-turnstile-response'?: string
  }>(request, 16_000)

  const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
  const email = clean(rawEmail, 254).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : ''
  const firstNameField = textField(body.firstName, 60, 'First name')
  const middleNameField = textField(body.middleName, 60, 'Middle name')
  const lastNameField = textField(body.lastName, 60, 'Last name')
  const firstName = firstNameField.value
  const middleName = middleNameField.value
  const lastName = lastNameField.value
  const whatsappResult = normalizeWhatsapp(body.whatsapp)
  // Marketing consent must be explicit; do not opt anyone in by default.
  const newsletterOptIn = body.newsletterOptIn === true ? 1 : 0
  const turnstileToken =
    typeof body.turnstileToken === 'string'
      ? body.turnstileToken
      : typeof body['cf-turnstile-response'] === 'string'
        ? body['cf-turnstile-response']
        : ''

  if (firstNameField.error) return json({ error: firstNameField.error }, 400)
  if (middleNameField.error) return json({ error: middleNameField.error }, 400)
  if (lastNameField.error) return json({ error: lastNameField.error }, 400)
  if ('error' in whatsappResult) return json({ error: whatsappResult.error }, 400)
  if (rawEmail.length > 254) return json({ error: 'Email address is too long.' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters.' }, 400)
  if (password.length > 200) return json({ error: 'Password must be 200 characters or fewer.' }, 400)
  if (confirmPassword && confirmPassword !== password) return json({ error: 'Passwords do not match.' }, 400)

  // Email ownership proof: the 6-digit code must have been verified first —
  // only while email can actually be delivered (see emailVerificationRequired).
  const needsCode = emailVerificationRequired(env)
  const verificationToken = typeof body.verificationToken === 'string' ? body.verificationToken.trim() : ''
  if (needsCode && !verificationToken) {
    return json({ error: 'Please verify your email with the 6-digit code first.', code: 'verification_required' }, 400)
  }

  // CAPTCHA before any account lookup / write. Consume the verified email
  // token only after this check, so a failed CAPTCHA does not burn the code.
  const captcha = await verifyTurnstile(request, env, turnstileToken, 'signup')
  if (!captcha.success) return json({ error: captcha.error }, 403)

  const ip = clientIp(request)
  if (
    !(await checkRate(env, `signup:ip:${ip}:hour`, 5, 60 * 60 * 1000)) ||
    !(await checkRate(env, `signup:ip:${ip}:day`, 5, 24 * 60 * 60 * 1000))
  ) {
    return json({ error: 'Too many accounts created from this connection today. Try again tomorrow.' }, 429)
  }

  // Still prove email ownership before the existence check, so this response
  // cannot be used as an account-existence oracle.
  if (needsCode) {
    try {
      await consumeVerificationToken(env, email, verificationToken)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Email verification required.'
      return json({ error: msg, code: 'verification_required' }, 403)
    }
  }

  const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first()
  // Anti-enumeration: identical 200 whether the address is new or registered.
  const genericSignupOk = () =>
    json({ ok: true, message: 'If this email is new, your account has been created. Please log in to continue.' })
  if (exists) {
    background(sendAccountExistsEmail(env, email))
    return genericSignupOk()
  }

  const id = crypto.randomUUID()
  const adminEmail = getAdminEmail(env)
  const isAdmin = adminEmail && email === adminEmail ? 1 : 0
  const studentCode = await studentCodeForId(id, levelSegment('student', isAdmin))
  const { stored: passwordHash, salt } = await hashPasswordV2(password, passwordIterations(env))

  await env.DB.prepare(
    `INSERT INTO users (id, email, password_hash, salt, first_name, middle_name, last_name, display_name, whatsapp, student_code, role, is_admin, newsletter_opt_in, email_verified, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'student', ?11, ?12, 1, ?13)`,
  )
    .bind(
      id,
      email,
      passwordHash,
      salt,
      firstName || null,
      middleName || null,
      lastName || null,
      firstName ? `${firstName}${middleName ? ' ' + middleName : ''}${lastName ? ' ' + lastName : ''}` : null,
      whatsappResult.value,
      studentCode,
      isAdmin,
      newsletterOptIn,
      Date.now(),
    )
    .run()

  // Creating the account and continuing to use the service is acceptance of
  // the current Terms/Privacy version (mirrors the notice on the login form).
  await recordTermsAcceptance(env, id)

  // New accounts created with a teacher email pattern do nothing special; role upgrades are admin-driven.
  background(sendWelcomeEmail(env, email, firstName || 'there'))
  // No auto-login: requester must log in, so new vs existing are indistinguishable.
  return genericSignupOk()
}

async function handleLogin(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  const body = await readJson<{ email?: string; password?: string }>(request)
  const email = clean(body.email, 200).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)

  // Rate-limit per IP, per email+IP, and per email. The per-email cap is higher
  // than the per-email+IP cap so one host cannot lock the real owner out while
  // still leaving a hard ceiling against distributed brute force.
  const ip = clientIp(request)
  if (
    !(await checkRate(env, `login:ip:${ip}`, 20, 15 * 60 * 1000)) ||
    !(await checkRate(env, `login:emip:${email}:${ip}`, 10, 15 * 60 * 1000)) ||
    !(await checkRate(env, `login:em:${email || 'blank'}`, 30, 15 * 60 * 1000))
  )
    return json({ error: 'Too many login attempts. Try again later.' }, 429)

  const row = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first<UserRow>()
  if (!row) {
    // Same PBKDF2 cost as a real check, so timing is no account-existence oracle.
    try {
      const dummy = await dummyPasswordHash(env)
      await verifyPassword(password, dummy.stored, dummy.salt)
    } catch {
      /* the answer is the same either way */
    }
    return json({ error: 'Wrong email or password.' }, 401)
  }

  const { ok, parsed } = await verifyPassword(password, row.password_hash, row.salt)
  if (!ok) return json({ error: 'Wrong email or password.' }, 401)

  if (row.banned === 1) {
    if (row.banned_at && row.banned_at < Date.now() - BAN_RETENTION_MS) {
      await deleteUserPermanently(env, row)
      return json({ error: 'Wrong email or password.' }, 401)
    }
    return bannedResponse(env, row)
  }

  await ensureStudentCode(env, row)

  // Transparent upgrade: legacy v1 or any stale iteration count → current cost.
  // Verification accepts any stored iteration count, so older hashes are
  // brought up to the configured work factor on the next successful login.
  const iterations = passwordIterations(env)
  if (parsed.version === 1 || parsed.iterations !== iterations) {
    try {
      const { stored, salt } = await hashPasswordV2(password, iterations)
      await env.DB.prepare('UPDATE users SET password_hash = ?1, salt = ?2 WHERE id = ?3')
        .bind(stored, salt, row.id)
        .run()
    } catch {
      /* best-effort: login still succeeds on the existing hash */
    }
  }

  // "By continuing you agree…" — record consent for this Terms version.
  await recordTermsAcceptance(env, row.id)

  return json(
    await publicUserWithPlan(env, row),
    200,
    {},
    await createSession(env, row, request, { method: 'password', background }),
  )
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  const token = getCookie(request, SESSION_COOKIE)
  const secure = !isPrivateRequest(request)
  if (token) {
    const id = await sha256Hex(token)
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?1').bind(id).run()
  }
  return json({ ok: true }, 200, {}, [
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
    `${HINT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
  ])
}

async function handleForgotPassword(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  const ip = clientIp(request)
  const allowed = await checkRate(env, `forgot:${ip}`, 5, 15 * 60 * 1000)
  if (!allowed) return json({ error: 'Too many reset requests. Please wait a few minutes.' }, 429)

  const body = await readJson<{ email?: string }>(request)
  const email = clean(body.email, 200).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Please enter a valid email address.' }, 400)
  }
  if (!(await checkRate(env, `forgot:em:${email}`, 3, 60 * 60 * 1000))) {
    return json({ error: 'Too many reset requests. Please wait a few minutes.' }, 429)
  }

  const user = await env.DB.prepare(
    'SELECT id, email, first_name, display_name FROM users WHERE email = ?1 COLLATE NOCASE',
  )
    .bind(email)
    .first<{ id: string; email: string; first_name: string | null; display_name: string | null }>()

  if (user) {
    // Everything that only happens for a real account runs after the response,
    // so the reply takes the same time whether or not the email is registered.
    background(
      (async () => {
        const token = randomToken()
        const id = await sha256Hex(token)
        const expiresAt = Date.now() + 60 * 60 * 1000 // 1 hour
        const now = Date.now()

        // One statement batch: the old link is never removed without the new one.
        await env.DB.batch([
          env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?1').bind(user.id),
          env.DB.prepare(
            'INSERT INTO password_resets (id, user_id, token, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)',
          )
            // Never store the raw reset secret: id is already SHA-256(token) and is
            // all the lookup needs. The token column is kept for schema compat but
            // holds only the hash.
            .bind(id, user.id, id, expiresAt, now),
        ])

        const name = user.display_name || user.first_name || 'there'
        const resendResult = await sendPasswordResetEmail(env, user.email, name, token)
        if (!resendResult.success) {
          console.error('Password reset email failed:', resendResult.error)
        }
      })().catch((err) => {
        console.error('Password reset request failed:', err)
      }),
    )
  }

  return json({
    ok: true,
    message: 'If an account exists with that email, a password reset link has been sent.',
  })
}

async function handleResetPassword(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  const ip = clientIp(request)
  const allowed = await checkRate(env, `reset:${ip}`, 10, 15 * 60 * 1000)
  if (!allowed) return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429)

  const body = await readJson<{ token?: string; password?: string }>(request)
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''

  if (!token) return json({ error: 'Reset token is required.' }, 400)
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters long.' }, 400)
  if (password.length > 200) return json({ error: 'Password must be 200 characters or fewer.' }, 400)

  const id = await sha256Hex(token)
  const row = await env.DB.prepare('SELECT * FROM password_resets WHERE id = ?1')
    .bind(id)
    .first<{ id: string; user_id: string; expires_at: number }>()

  if (!row) {
    return json({ error: 'This reset link is invalid or has already been used.' }, 400)
  }

  if (Date.now() > row.expires_at) {
    await env.DB.prepare('DELETE FROM password_resets WHERE id = ?1').bind(id).run()
    return json({ error: 'This reset link has expired. Please request a new one.' }, 400)
  }

  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(row.user_id).first<UserRow>()
  if (!user) {
    return json({ error: 'User account not found.' }, 404)
  }
  // A suspended account must not obtain a session through a reset link.
  if (user.banned === 1) return bannedResponse(env, user)

  await ensureStudentCode(env, user)

  const { stored: passwordHash, salt } = await hashPasswordV2(password, passwordIterations(env))

  await env.DB.prepare(
    'UPDATE users SET password_hash = ?1, salt = ?2, email_verified = 1, is_anonymous = 0 WHERE id = ?3',
  )
    .bind(passwordHash, salt, user.id)
    .run()

  // Clean up used token and any pending resets for this user
  await env.DB.prepare('DELETE FROM password_resets WHERE id = ?1 OR user_id = ?2').bind(id, user.id).run()
  // Invalidate old sessions
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id).run()

  await recordTermsAcceptance(env, user.id)

  // Create new session
  const cookies = await createSession(env, user, request, { method: 'reset', background })
  return json({ ok: true, user: await publicUserWithPlan(env, user) }, 200, {}, cookies)
}

async function handleMagicLinkRequest(request: Request, env: Env): Promise<Response> {
  const ip = clientIp(request)
  // 2-minute delay between requests from the same IP
  const delayOk = await checkRate(env, `magic:delay:${ip}`, 1, 2 * 60 * 1000)
  if (!delayOk) return json({ error: 'Please wait 2 minutes before requesting another sign-in link.' }, 429)
  // 3 requests per 24 hours per IP
  const dailyOk = await checkRate(env, `magic:daily:${ip}`, 3, 24 * 60 * 60 * 1000)
  if (!dailyOk) return json({ error: 'You have reached the limit of 3 sign-in links per 24 hours.' }, 429)

  const body = await readJson<{ email?: string }>(request)
  const email = clean(body.email, 200).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'Please enter a valid email address.' }, 400)
  }
  if (!(await checkRate(env, `magic:em:${email}`, 3, 60 * 60 * 1000))) {
    return json({ error: 'You have reached the limit of 3 sign-in links per hour for this email.' }, 429)
  }

  let user = await env.DB.prepare(
    'SELECT id, email, first_name, display_name FROM users WHERE email = ?1 COLLATE NOCASE',
  )
    .bind(email)
    .first<{ id: string; email: string; first_name: string | null; display_name: string | null }>()

  // Auto-create student user if they don't exist yet so magic link signs them up seamlessly.
  // Apply the same per-IP account-creation cap as the signup form.
  if (!user) {
    // Magic links must not bypass LOCKDOWN's account-creation freeze. Keep the
    // response generic so this does not become an account-existence oracle.
    if (isLockdown(env)) {
      return json({
        ok: true,
        message: 'A secure sign-in link has been sent to your email address.',
      })
    }
    if (!(await checkRate(env, `signup:ip:${ip}:day`, 5, 24 * 60 * 60 * 1000))) {
      return json({ error: 'Too many accounts created from this connection today. Try again tomorrow.' }, 429)
    }
    const id = crypto.randomUUID()
    const studentCode = await studentCodeForId(id)
    const now = Date.now()
    const { stored: dummyHash, salt: dummySalt } = await hashPasswordV2(randomToken())
    await env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, salt, first_name, student_code, role, newsletter_opt_in, email_verified, created_at, last_active)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'student', 0, 0, ?7, ?8)`,
    )
      .bind(id, email, dummyHash, dummySalt, email.split('@')[0], studentCode, now, now)
      .run()
    user = { id, email, first_name: email.split('@')[0], display_name: email.split('@')[0] }
  }

  const token = randomToken()
  const id = await sha256Hex(token)
  const expiresAt = Date.now() + 15 * 60 * 1000 // 15 minutes
  const now = Date.now()

  await env.DB.prepare('DELETE FROM magic_links WHERE user_id = ?1').bind(user.id).run()
  await env.DB.prepare(
    'INSERT INTO magic_links (id, user_id, token, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)',
  )
    // Same as password resets: id is SHA-256(token); never persist the raw secret.
    .bind(id, user.id, id, expiresAt, now)
    .run()

  const name = user.display_name || user.first_name || 'there'
  const resendResult = await sendMagicLinkEmail(env, user.email, name, token)

  if (!resendResult.success) {
    console.error('Magic link email failed:', resendResult.error)
    return json({ error: 'Could not send the sign-in email. Please try again later.' }, 502)
  }

  return json({
    ok: true,
    message: 'A secure sign-in link has been sent to your email address.',
  })
}

async function handleMagicVerify(
  request: Request,
  env: Env,
  background: (promise: Promise<unknown>) => void = (promise) => {
    void promise
  },
): Promise<Response> {
  const url = new URL(request.url)
  const token = url.searchParams.get('token')?.trim() || ''
  const htmlHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    // The expired-link page uses style attributes for its minimal styling.
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  }

  if (!token) {
    return new Response('Invalid or missing magic link token.', {
      status: 400,
      headers: { ...htmlHeaders, 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  const id = await sha256Hex(token)
  const row = await env.DB.prepare('SELECT * FROM magic_links WHERE id = ?1')
    .bind(id)
    .first<{ id: string; user_id: string; expires_at: number }>()

  if (!row || Date.now() > row.expires_at) {
    if (row) await env.DB.prepare('DELETE FROM magic_links WHERE id = ?1').bind(id).run()
    return new Response(
      `<!DOCTYPE html><html><body style="font-family:sans-serif;text-align:center;padding:50px;background:#15110e;color:#f3e9dd;">
       <h2>Sign-in Link Expired</h2>
       <p style="color:#a8957f;">This sign-in link is invalid or has expired. Please request a new one.</p>
       <a href="/login" style="color:#d4a27a;">Return to Login</a></body></html>`,
      { status: 400, headers: htmlHeaders },
    )
  }

  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(row.user_id).first<UserRow>()
  if (!user) {
    return new Response('User account not found.', {
      status: 404,
      headers: { ...htmlHeaders, 'content-type': 'text/plain; charset=utf-8' },
    })
  }
  // A suspended account must not obtain a session through a magic link.
  if (user.banned === 1) return bannedResponse(env, user)

  await ensureStudentCode(env, user)

  // Delete used magic link
  await env.DB.prepare('DELETE FROM magic_links WHERE id = ?1').bind(id).run()
  await env.DB.prepare(
    'UPDATE users SET email_verified = 1, is_anonymous = 0 WHERE id = ?1 AND (email_verified = 0 OR is_anonymous = 1)',
  )
    .bind(user.id)
    .run()

  await recordTermsAcceptance(env, user.id)

  // Create session cookies
  const cookies = await createSession(env, user, request, { method: 'magic_link', background })

  // Redirect to /app/dashboard
  const h = new Headers({
    Location: '/app/dashboard',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  for (const c of cookies) h.append('Set-Cookie', c)
  return new Response(null, { status: 302, headers: h })
}

/**
 * Owner-only sign-in link made by the local ops console (`empirica-admin`, key `l`):
 * single use, 30 minutes, for one account. Opening it in a browser container marks
 * that container as an admin browser (see `isAdminDevice`) and signs it into the
 * account invisibly. GET only shows a Continue button so link previews/prefetchers
 * cannot burn the token; POST does the work.
 */
async function handleAdminSignInLink(request: Request, env: Env): Promise<Response> {
  const htmlHeaders = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex',
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  }
  const page = (title: string, body: string, status = 200) =>
    new Response(
      `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>` +
        `<body style="font-family:sans-serif;text-align:center;padding:50px 20px;background:#15110e;color:#f3e9dd;">` +
        `<h2>${escapeHtml(title)}</h2>${body}</body></html>`,
      { status, headers: htmlHeaders },
    )
  const failed = () =>
    page(
      'Link expired',
      '<p style="color:#a8957f;">This admin sign-in link is invalid, expired or already used. Make a new one in the ops console.</p>',
      400,
    )

  const url = new URL(request.url)
  const token = url.searchParams.get('token')?.trim() || ''
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return failed()
  if (!(await checkRate(env, `admin-link:${clientIp(request)}`, 20, 15 * 60 * 1000)))
    return page('Too many attempts', '<p style="color:#a8957f;">Wait a few minutes and try again.</p>', 429)

  const id = await sha256Hex(token)
  const now = Date.now()
  const link = await env.DB.prepare(
    `SELECT l.user_id, l.expires_at, l.used_at, u.email
     FROM admin_signin_links l JOIN users u ON u.id = l.user_id WHERE l.id = ?1`,
  )
    .bind(id)
    .first<{ user_id: string; expires_at: number; used_at: number | null; email: string }>()
  if (!link || link.used_at || link.expires_at <= now) return failed()

  if (request.method === 'GET') {
    return page(
      'Admin sign-in',
      `<p style="color:#a8957f;">Sign this browser into <b style="color:#f3e9dd;">${escapeHtml(link.email)}</b> as an admin browser.<br>` +
        `The account holder gets no alert and will not see this session. The sign-in is written to the admin audit log.</p>` +
        `<form method="POST"><button type="submit" style="margin-top:12px;padding:10px 22px;border-radius:10px;border:0;background:#d4a27a;color:#15110e;font-weight:600;font-size:15px;cursor:pointer;">Continue</button></form>`,
    )
  }

  // Single use: only the request that flips used_at may continue.
  const claimed = await env.DB.prepare(
    'UPDATE admin_signin_links SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL AND expires_at > ?1',
  )
    .bind(now, id)
    .run()
  if (Number(claimed.meta.changes ?? 0) !== 1) return failed()

  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(link.user_id).first<UserRow>()
  if (!user) return failed()
  if (user.banned === 1) return page('Account suspended', '<p style="color:#a8957f;">This account is banned.</p>', 403)
  await ensureStudentCode(env, user)

  // Mark this browser container as an admin browser (keeps its device cookie if it has one).
  const existingDevice = getCookie(request, DEVICE_COOKIE)
  const deviceToken = existingDevice && DEVICE_TOKEN_RE.test(existingDevice) ? existingDevice : randomToken()
  const deviceId = await sha256Hex(deviceToken)
  const label = describeUserAgent(request.headers.get('user-agent')).label
  await env.DB.prepare('INSERT OR IGNORE INTO admin_devices (device_id, label, created_at) VALUES (?1, ?2, ?3)')
    .bind(deviceId, label, now)
    .run()

  // End whatever account this container was signed into before.
  const previous = getCookie(request, SESSION_COOKIE)
  if (previous) await env.DB.prepare('DELETE FROM sessions WHERE id = ?1').bind(await sha256Hex(previous)).run()

  const cookies = await createSession(env, user, request, { method: 'admin_link', deviceToken })
  const h = new Headers({ Location: '/app/dashboard', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  for (const c of cookies) h.append('Set-Cookie', c)
  return new Response(null, { status: 303, headers: h })
}

function digestEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/* ─────────────────────────── course queries ──────────────────────── */

/* ── crypto: AES-GCM at-rest encryption (Meet links etc.) ──────────── */

async function tokenEncKey(env: Env): Promise<CryptoKey | null> {
  const hex = env.TOKEN_ENC_KEY?.trim()
  if (!hex || hex.length !== 64) return null // 32 bytes expected
  const raw = hexToBytes(hex)
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

/** Returns "iv.hex:ciphertext.hex" or null when no key is configured. */
async function encryptAtRest(env: Env, plaintext: string): Promise<string | null> {
  const key = await tokenEncKey(env)
  if (!key) return null
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plaintext))
  return bytesToHex(iv) + ':' + bytesToHex(new Uint8Array(ct))
}

async function decryptAtRest(env: Env, blob: string): Promise<string | null> {
  try {
    const [ivHex, ctHex] = blob.split(':')
    const key = await tokenEncKey(env)
    if (!key || !ivHex || !ctHex) return null
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBytes(ivHex) },
      key,
      hexToBytes(ctHex),
    )
    return new TextDecoder().decode(pt)
  } catch {
    return null
  }
}

/** Stable pseudonym so staff see aliases, never raw identities. */
const aliasFor = (userId: string) => {
  let h = 0
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0
  return 'Student-' + h.toString(16).slice(0, 6)
}

/* ── External conference links (Google Meet + Zoom) & 15m host auto-stop ─ */

const HOST_ABSENT_AUTO_END_MS = 15 * 60 * 1000

const isGoogleMeetUrl = (value: string): boolean => {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && u.hostname === 'meet.google.com' && u.pathname !== '/' && !u.username && !u.password
  } catch {
    return false
  }
}

const isZoomUrl = (value: string): boolean => {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password) return false
    const host = u.hostname.toLowerCase()
    const validHost =
      host === 'zoom.us' ||
      host.endsWith('.zoom.us') ||
      host === 'zoom.com' ||
      host.endsWith('.zoom.com')
    if (!validHost) return false
    return /^\/(j|wc|my)\/[A-Za-z0-9._-]+/i.test(u.pathname)
  } catch {
    return false
  }
}

function parseExternalMeetingUrl(value: string): {
  provider: 'google_meet' | 'zoom'
  url: string
  embedUrl: string
} | null {
  const raw = value.trim()
  if (!raw || raw.length > 500) return null
  if (isGoogleMeetUrl(raw)) {
    const u = new URL(raw)
    return { provider: 'google_meet', url: u.toString(), embedUrl: u.toString() }
  }
  if (isZoomUrl(raw)) {
    const u = new URL(raw)
    // Zoom Web Client embeds reliably at /wc/join/{meetingId} while preserving pwd query parameter.
    let embedUrl = u.toString()
    const jMatch = u.pathname.match(/^\/j\/(\d+)/i)
    if (jMatch) {
      const eu = new URL(u.toString())
      eu.pathname = `/wc/${jMatch[1]}/join`
      embedUrl = eu.toString()
    }
    return { provider: 'zoom', url: u.toString(), embedUrl }
  }
  return null
}

/** Auto-stop any live/board session where the host (teacher) has been away > 15 minutes. */
async function reapAbandonedSessions(env: Env, teacherId?: number): Promise<void> {
  const now = Date.now()
  const cutoff = now - HOST_ABSENT_AUTO_END_MS
  try {
    const query = teacherId
      ? `SELECT ts.id, ts.teacher_id, ts.kind, ts.provider, ts.started_at, ts.host_last_seen_at, ts.host_left_at,
                t.user_id AS teacher_user_id
         FROM teacher_sessions ts
         JOIN teachers t ON t.id = ts.teacher_id
         WHERE ts.teacher_id = ?1 AND ts.started_at IS NOT NULL AND ts.ended_at IS NULL`
      : `SELECT ts.id, ts.teacher_id, ts.kind, ts.provider, ts.started_at, ts.host_last_seen_at, ts.host_left_at,
                t.user_id AS teacher_user_id
         FROM teacher_sessions ts
         JOIN teachers t ON t.id = ts.teacher_id
         WHERE ts.started_at IS NOT NULL AND ts.ended_at IS NULL
         LIMIT 50`

    const { results } = await (teacherId
      ? env.DB.prepare(query).bind(teacherId)
      : env.DB.prepare(query)
    ).all<{
      id: number
      teacher_id: number
      kind: string | null
      provider: string | null
      started_at: number
      host_last_seen_at: number | null
      host_left_at: number | null
      teacher_user_id: string | null
    }>()

    for (const s of results || []) {
      const anchor = s.host_left_at ?? s.host_last_seen_at ?? s.started_at
      if (!anchor || anchor > cutoff) continue

      if (s.kind === 'board' && env.BOARD) {
        try {
          const infoRes = await boardStub(env, s.id).fetch('https://board/info')
          if (infoRes.ok) {
            const info = (await infoRes.json()) as {
              teacher?: boolean
              ended?: boolean
              hostLeftAt?: number | null
              endedReason?: string | null
            }
            if (info.teacher) {
              await env.DB.prepare(
                'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2',
              )
                .bind(now, s.id)
                .run()
              continue
            }
            if (!info.ended) {
              await boardStub(env, s.id).fetch('https://board/end?reason=host_absent', { method: 'POST' })
            }
          }
        } catch {
          /* DO unavailable */
        }
      } else if (s.kind !== 'board' && s.provider !== 'google_meet' && s.provider !== 'zoom') {
        const roomName = liveRoomName(s.teacher_id)
        // Cloudflare Realtime rooms: presence/end live in the LiveRoom DO.
        let liveDoHandled = false
        if (env.LIVE) {
          try {
            const infoRes = await liveStub(env, s.teacher_id).fetch('https://live/info')
            if (infoRes.ok) {
              const info = (await infoRes.json()) as { teacher?: boolean }
              liveDoHandled = true
              if (info.teacher) {
                await env.DB.prepare(
                  'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2',
                )
                  .bind(now, s.id)
                  .run()
                continue
              }
              await liveStub(env, s.teacher_id).fetch('https://live/end', { method: 'POST' }).catch(() => {})
            }
          } catch {
            /* DO unavailable: fall through to the LiveKit checks */
          }
        }
        if (!liveDoHandled && s.teacher_user_id && (await isTeacherInRoom(env, roomName, s.teacher_user_id))) {
          await env.DB.prepare(
            'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2',
          )
            .bind(now, s.id)
            .run()
          continue
        }
        if (!liveDoHandled && liveKitConfig(env)) {
          await livekitRoomApi(env, 'DeleteRoom', { room: roomName }, { room: roomName, roomAdmin: true }).catch(() => {})
          const speakerRoom = liveSpeakerRoomName(s.teacher_id)
          await livekitRoomApi(env, 'DeleteRoom', { room: speakerRoom }, { room: speakerRoom, roomAdmin: true }).catch(() => {})
        }
      }

      const endedAt = Math.min(now, anchor + HOST_ABSENT_AUTO_END_MS)
      await env.DB.prepare(
        "UPDATE teacher_sessions SET ended_at = ?1, ended_reason = 'host_absent' WHERE id = ?2 AND ended_at IS NULL",
      )
        .bind(endedAt, s.id)
        .run()
    }
  } catch {
    /* Non-blocking safety sweep on older schemas without host_* columns */
  }
}

/** Running teacher sessions (live class or board) for the one-at-a-time rule. */
async function runningTeacherSessions(env: Env, teacherId: number) {
  const { results } = await env.DB.prepare(
    "SELECT id, COALESCE(kind, 'live') AS kind, COALESCE(title, 'Session') AS title FROM teacher_sessions WHERE teacher_id = ?1 AND started_at IS NOT NULL AND ended_at IS NULL ORDER BY started_at DESC",
  )
    .bind(teacherId)
    .all<{ id: number; kind: string; title: string }>()
  return results || []
}

const sessionConflictResponse = (c: { id: number | string; kind: string; title: string }) =>
  json(
    {
      error: `"${c.title}" is still running (maybe on another device). End it before starting another session.`,
      code: 'session_conflict',
      activeSession: { id: Number(c.id), kind: c.kind, title: c.title },
    },
    409,
  )

const googleMeetConfigured = (env: Env): boolean =>
  Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
      env.GOOGLE_CLIENT_SECRET?.trim() &&
      env.GOOGLE_REFRESH_TOKEN?.trim(),
  )

async function googleAccessToken(env: Env): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!.trim(),
      client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      refresh_token: env.GOOGLE_REFRESH_TOKEN!.trim(),
      grant_type: 'refresh_token',
    }),
  })
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string
    error?: string
    error_description?: string
  }
  if (!res.ok || !data.access_token) {
    console.error('Google OAuth token error:', res.status, data)
    if (data.error === 'invalid_grant')
      throw new Error(
        'Google Meet authorization expired or was revoked. Re-authorize the Google account and update GOOGLE_REFRESH_TOKEN.',
      )
    throw new Error(data.error_description || data.error || 'Google authorization failed.')
  }
  return data.access_token
}

interface GoogleMeetEvent {
  eventId: string
  meetUrl: string
}

async function createGoogleMeetEvent(
  env: Env,
  input: { summary: string; description: string; startsAt: number; endsAt: number },
): Promise<GoogleMeetEvent> {
  const token = await googleAccessToken(env)
  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID?.trim() || 'primary')
  const timeZone = env.GOOGLE_MEET_TIMEZONE?.trim() || 'Africa/Cairo'
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?conferenceDataVersion=1&sendUpdates=none`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        summary: input.summary,
        description: input.description,
        visibility: 'private',
        start: { dateTime: new Date(input.startsAt).toISOString(), timeZone },
        end: { dateTime: new Date(input.endsAt).toISOString(), timeZone },
        conferenceData: {
          createRequest: {
            requestId: crypto.randomUUID(),
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      }),
    },
  )
  const data = (await res.json().catch(() => ({}))) as {
    id?: string
    hangoutLink?: string
    conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> }
    error?: { message?: string }
  }
  if (!res.ok) {
    console.error('Google Calendar create event error:', res.status, data)
    throw new Error(data.error?.message || 'Google Calendar could not create the event.')
  }
  const meetUrl =
    data.hangoutLink ||
    data.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri ||
    ''
  if (!data.id || !meetUrl) {
    console.error('Google Calendar returned no Meet link:', data)
    throw new Error('Google Calendar did not return a Meet link.')
  }
  return { eventId: data.id, meetUrl }
}

/** Best-effort cleanup so deleting a slot does not leave a stale calendar event. */
async function deleteGoogleMeetEvent(env: Env, eventId: string): Promise<void> {
  if (!googleMeetConfigured(env)) return
  try {
    const token = await googleAccessToken(env)
    const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID?.trim() || 'primary')
    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(eventId)}?sendUpdates=none`,
      { method: 'DELETE', headers: { authorization: `Bearer ${token}` } },
    )
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      console.error('Google Calendar delete event error:', res.status, await res.text().catch(() => ''))
    }
  } catch (e) {
    console.error('Google Calendar delete event failed:', e)
  }
}

/** The login's linked teacher room (null when the user has no room). */
async function myTeacherRow(
  env: Env,
  userId: string,
): Promise<{
  id: number
  name: string
  title: string | null
  bio: string | null
  subjects: string | null
  plan: string | null
  conference_mode: string | null
  student_tier: string | null
  plan_started_at: number | null
  plan_expires_at: number | null
  room_status: string
  override_unlimited: number
  override_max_courses: number | null
  override_max_lessons: number | null
  override_max_sessions: number | null
  instapay_link_enc: string | null
  instapay_updated_at: number | null
  instapay_configured: number
  external_meet_url_enc: string | null
  external_provider: string | null
} | null> {
  return env.DB.prepare(
    `SELECT id, name, title, bio, subjects, plan, COALESCE(conference_mode, 'empirica') AS conference_mode,
            student_tier, plan_started_at, plan_expires_at, room_status,
            override_unlimited, override_max_courses, override_max_lessons, override_max_sessions,
            instapay_link_enc, instapay_updated_at,
            (instapay_link_enc IS NOT NULL) AS instapay_configured,
            external_meet_url_enc, external_provider
     FROM teachers WHERE user_id = ?1`,
  )
    .bind(userId)
    .first()
}

/** Non-blocking usage & quality enforcement event logger. */
export async function logRoomUsage(
  env: Env,
  entry: {
    teacherId: number
    sessionId?: number | null
    kind: string
    roomName?: string | null
    durationSec?: number
    participants?: number
    bytesEstimated?: number
    quality?: string | null
    note?: string | null
  },
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO room_usage_logs
         (teacher_id, session_id, kind, room_name, duration_sec, participants, bytes_estimated, quality, note, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    )
      .bind(
        entry.teacherId,
        entry.sessionId ?? null,
        entry.kind,
        entry.roomName ?? null,
        Math.max(0, Math.round(entry.durationSec ?? 0)),
        Math.max(0, Math.round(entry.participants ?? 0)),
        Math.max(0, Math.round(entry.bytesEstimated ?? 0)),
        entry.quality ?? null,
        entry.note ? entry.note.slice(0, 300) : null,
        Date.now(),
      )
      .run()
  } catch {
    // Telemetry must never break classroom or enrollment flow.
  }
}

/** Check enrolled distinct students against a teacher's plan student tier limit. */
async function teacherStudentCapacity(env: Env, teacherId: number): Promise<{
  enrolled: number
  maxStudents: number | null
  unlimited: boolean
  studentTier: string
  planKey: string
}> {
  const row = await env.DB.prepare(
    'SELECT plan, student_tier, override_unlimited FROM teachers WHERE id = ?1',
  )
    .bind(teacherId)
    .first<{ plan: string | null; student_tier: string | null; override_unlimited: number | null }>()
  const enrolledRow = await env.DB.prepare(
    'SELECT COUNT(DISTINCT e.user_id) AS n FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?1',
  )
    .bind(teacherId)
    .first<{ n: number }>()
  const unlimited = row?.override_unlimited === 1
  const planKey = row?.plan || 'free'
  const studentTier = planKey === 'free' ? 'free' : normalizeStudentTier(row?.student_tier)
  const quote = calculatePlanQuote(
    PLAN_ORDER.includes(planKey) ? planKey : 'free',
    studentTier === 'free' ? 's15' : studentTier,
  )
  return {
    enrolled: enrolledRow?.n ?? 0,
    maxStudents: unlimited ? null : quote.maxStudents,
    unlimited,
    studentTier,
    planKey,
  }
}

/* ─────────────────────────── LiveKit ─────────────────────────────── */

/**
 * Live classroom security model
 * ────────────────────────────
 * Students join with a subscribe-only, `hidden: true` token. LiveKit's own
 * documentation is explicit: a hidden participant is not visible to *any*
 * other participant, including a host. That is the property that gives us the
 * "blind classroom" — no participant list, no counts, no peer connections.
 *
 * Because the teacher's browser cannot see hidden students, the Attendees
 * drawer is powered by the server-side RoomService `ListParticipants` API,
 * which does see them. This is deliberately not `useParticipants()`: using
 * that hook would show an empty list and tempt a "fix" that stops hiding
 * students.
 */
const LIVEKIT_TOKEN_TTL = 2 * 60 * 60 // 2 hours; reconnect by refreshing the page
const LIVEKIT_SPEAKER_TOKEN_TTL = 10 * 60 // short-lived, only to enter the side room
const LIVEKIT_CONTROL_TOPIC = 'empirica-control'

const liveRoomName = (teacherId: number) => `empirica-teacher-${teacherId}`
/**
 * The audience room is permanently blind: every student is `hidden` and
 * cannot publish. A hidden participant's published track cannot be heard by
 * the host (the host's client has no participant object to attach it to), so
 * approved speaking happens in this separate side room instead.
 *
 * Only ONE student is allowed in the side room at a time. The teacher joins as
 * a hidden, subscribe-only listener. That gives us:
 *   - teacher hears the approved student;
 *   - the approved student sees only the (hidden) teacher;
 *   - no student ever sees another student.
 */
const liveSpeakerRoomName = (teacherId: number) => `${liveRoomName(teacherId)}-speaker`
const liveTeacherRoomId = (roomName: string): number | null => {
  const match = /^empirica-teacher-(\d+)$/.exec(roomName)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

const displayNameFor = (u: UserRow) =>
  u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || aliasFor(u.id)

/** Opaque, stable LiveKit identities. Raw database IDs never enter the SFU. */
const liveIdentity = async (role: 'teacher' | 'student', userId: string) => {
  const prefix = role === 'teacher' ? 't' : 's'
  return `${prefix}_${(await sha256Hex(`${role}:${userId}`)).slice(0, 24)}`
}

/** Hidden, subscribe-only teacher listener in the side room. */
const liveSpeakerListenerIdentity = async (userId: string) =>
  `tl_${(await sha256Hex(`teacher-speaker:${userId}`)).slice(0, 24)}`

/** Separate visible participant that carries an RTMP/ReplayKit screen feed. */
const liveTeacherScreenIdentity = async (userId: string) =>
  `tx_${(await sha256Hex(`teacher-screen:${userId}`)).slice(0, 24)}`

/** Minimal teacher-room lookup used by the live endpoints. Keeping this query
 *  narrow means live classes do not depend on unrelated admin/usage columns. */
interface LiveTeacherRow {
  id: number
  name: string
  plan: string | null
  conference_mode: string | null
  student_tier: string | null
  override_unlimited: number | null
  plan_started_at: number | null
  plan_expires_at: number | null
  room_status: string
}
async function liveTeacherRow(env: Env, userId: string): Promise<LiveTeacherRow | null> {
  return env.DB.prepare(
    "SELECT id, name, plan, COALESCE(conference_mode, 'empirica') AS conference_mode, student_tier, override_unlimited, plan_started_at, plan_expires_at, room_status FROM teachers WHERE user_id = ?1",
  )
    .bind(userId)
    .first<LiveTeacherRow>()
}

const base64 = (input: string | Uint8Array): string => {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const base64url = (input: string | Uint8Array): string =>
  base64(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

interface LiveKitConfig {
  wsUrl: string
  httpUrl: string
  apiKey: string
  apiSecret: string
}

const cleanEnvValue = (value: string | undefined): string =>
  (value || '').trim().replace(/^["']+|["']+$/g, '').trim()

export const liveKitConfig = (env: Env): LiveKitConfig | null => {
  const url = cleanEnvValue(env.LIVEKIT_URL).replace(/\/+$/, '')
  const apiKey = cleanEnvValue(env.LIVEKIT_API_KEY)
  const apiSecret = cleanEnvValue(env.LIVEKIT_API_SECRET)
  if (!url || !apiKey || !apiSecret) return null
  return {
    wsUrl: url.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:'),
    httpUrl: url.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:'),
    apiKey,
    apiSecret,
  }
}

interface LiveKitTokenOptions {
  name?: string
  metadata?: string
  ttlSeconds?: number
}

/** LiveKit access tokens are plain HS256 JWTs; WebCrypto keeps this compatible
 *  with Cloudflare Workers (no Node-only SDK dependency needed here). */
async function signLiveKitJwt(
  env: Env,
  identity: string,
  video: Record<string, unknown>,
  options: LiveKitTokenOptions = {},
): Promise<string> {
  const cfg = liveKitConfig(env)
  if (!cfg) throw new Error('LiveKit is not configured on this server.')

  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = base64url(
    JSON.stringify({
      iss: cfg.apiKey,
      sub: identity,
      nbf: now - 5,
      exp: now + (options.ttlSeconds ?? LIVEKIT_TOKEN_TTL),
      ...(options.name ? { name: options.name } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      video,
    }),
  )
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(cfg.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${payload}`))
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`
}

/** Teacher's private listener connection for the single-speaker side room. */
async function teacherSpeakerToken(env: Env, teacherId: number, user: UserRow): Promise<string> {
  const identity = await liveSpeakerListenerIdentity(user.id)
  return signLiveKitJwt(
    env,
    identity,
    {
      room: liveSpeakerRoomName(teacherId),
      roomJoin: true,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
      // Hidden so the approved student never sees a second participant.
      hidden: true,
    },
    {
      name: `${displayNameFor(user)} (audio)`,
      metadata: JSON.stringify({ role: 'teacher-speaker-listener' }),
      ttlSeconds: LIVEKIT_TOKEN_TTL,
    },
  )
}

/** Call LiveKit's RoomService (Twirp) API from the Worker. The short-lived
 *  server token never reaches the browser. */
async function livekitTwirp<T>(
  env: Env,
  service: string,
  method: string,
  body: Record<string, unknown>,
  grant: Record<string, unknown>,
): Promise<T> {
  const cfg = liveKitConfig(env)
  if (!cfg) throw new Error('LiveKit is not configured on this server.')
  const token = await signLiveKitJwt(env, 'empirica-server', grant, { ttlSeconds: 60 })

  const response = await fetch(`${cfg.httpUrl}/twirp/livekit.${service}/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(body),
  })

  const text = await response.text()
  let data: unknown = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    /* keep the HTTP status as the source of truth */
  }

  if (!response.ok) {
    const detail = data as { msg?: string; message?: string; code?: string }
    const message = detail?.msg || detail?.message || `LiveKit ${method} failed (${response.status})`
    throw new Error(message)
  }
  return data as T
}

export async function livekitRoomApi<T>(
  env: Env,
  method: string,
  body: Record<string, unknown>,
  grant: Record<string, unknown> = { roomAdmin: true },
): Promise<T> {
  return livekitTwirp<T>(env, 'RoomService', method, body, grant)
}

interface LiveIngressInfo {
  ingressId?: string
  ingress_id?: string
  url?: string
  streamKey?: string
  stream_key?: string
  participantIdentity?: string
  participant_identity?: string
  enabled?: boolean
}

const ingressIdOf = (ingress: LiveIngressInfo) => ingress.ingressId || ingress.ingress_id || ''
const ingressIdentityOf = (ingress: LiveIngressInfo) =>
  ingress.participantIdentity || ingress.participant_identity || ''

async function listRoomIngress(env: Env, roomName: string): Promise<LiveIngressInfo[]> {
  const data = await livekitTwirp<{ items?: LiveIngressInfo[] }>(
    env,
    'Ingress',
    'ListIngress',
    { roomName },
    { ingressAdmin: true },
  )
  return data.items || []
}

/** RTMP/ReplayKit fallback for iPads, where browser getDisplayMedia is absent. */
async function createTeacherScreenIngress(
  env: Env,
  teacherId: number,
  user: UserRow,
  maxHeight = 720,
): Promise<{ ingressId: string; url: string; streamKey: string; participantIdentity: string; maxHeight: number }> {
  const roomName = liveRoomName(teacherId)
  const participantIdentity = await liveTeacherScreenIdentity(user.id)
  const existing = (await listRoomIngress(env, roomName)).find(
    (ingress) => ingressIdentityOf(ingress) === participantIdentity,
  )
  // Always recreate existing Ingress if quality tier changed or to enforce current plan preset cleanly.
  if (existing) {
    const existingId = ingressIdOf(existing)
    if (existingId)
      await livekitTwirp(env, 'Ingress', 'DeleteIngress', { ingressId: existingId }, { ingressAdmin: true })
  }

  const videoPreset = maxHeight <= 720 ? 'H264_720P_30FPS_3_LAYERS' : 'H264_1080P_30FPS_3_LAYERS'
  const info = await livekitTwirp<LiveIngressInfo>(
    env,
    'Ingress',
    'CreateIngress',
    {
      inputType: 'RTMP_INPUT',
      name: 'Empirica iPad screen',
      roomName,
      participantIdentity,
      participantName: `${displayNameFor(user)} (screen)`,
      participantMetadata: JSON.stringify({
        role: 'teacher-screen',
        teacherIdentity: await liveIdentity('teacher', user.id),
      }),
      enableTranscoding: true,
      enabled: true,
      video: { source: 'SCREEN_SHARE', name: 'screen', preset: videoPreset },
      audio: { source: 'SCREEN_SHARE_AUDIO', name: 'screen-audio' },
    },
    { ingressAdmin: true },
  )
  const url = info.url || ''
  const streamKey = info.streamKey || info.stream_key || ''
  const ingressId = ingressIdOf(info)
  if (!url || !streamKey || !ingressId)
    throw new Error('LiveKit did not return an RTMP URL and stream key.')
  return { ingressId, url, streamKey, participantIdentity, maxHeight }
}

async function deleteTeacherScreenIngress(env: Env, teacherId: number, userId: string): Promise<void> {
  const roomName = liveRoomName(teacherId)
  const participantIdentity = await liveTeacherScreenIdentity(userId)
  const ingress = (await listRoomIngress(env, roomName)).find(
    (item) => ingressIdentityOf(item) === participantIdentity,
  )
  const ingressId = ingress ? ingressIdOf(ingress) : ''
  if (ingressId)
    await livekitTwirp(env, 'Ingress', 'DeleteIngress', { ingressId }, { ingressAdmin: true })
}

async function deleteAllRoomIngress(env: Env, roomName: string): Promise<void> {
  const ingress = await listRoomIngress(env, roomName)
  for (const item of ingress) {
    const ingressId = ingressIdOf(item)
    if (ingressId)
      await livekitTwirp(env, 'Ingress', 'DeleteIngress', { ingressId }, { ingressAdmin: true }).catch(
        () => undefined,
      )
  }
}

interface LiveKitTrackInfo {
  sid?: string
  type?: string | number
  source?: string | number
  muted?: boolean
  name?: string
}

interface LiveKitParticipantInfo {
  identity?: string
  name?: string
  state?: string | number
  joinedAt?: number | string
  joined_at?: number | string
  tracks?: LiveKitTrackInfo[]
  metadata?: string
  permission?: Record<string, unknown>
  permissions?: Record<string, unknown>
  isPublisher?: boolean
  is_publisher?: boolean
}

const normalizeEnum = (value: unknown): string => String(value ?? '').toUpperCase()
const isMicTrack = (track: LiveKitTrackInfo) => {
  const source = normalizeEnum(track.source)
  const type = normalizeEnum(track.type)
  return source === 'MICROPHONE' || (type === 'AUDIO' && !source)
}
const isCameraTrack = (track: LiveKitTrackInfo) => normalizeEnum(track.source) === 'CAMERA'
const isScreenTrack = (track: LiveKitTrackInfo) => normalizeEnum(track.source) === 'SCREEN_SHARE'

const parseLiveMetadata = (raw: string | undefined): Record<string, unknown> => {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

const livekitAttendee = (participant: LiveKitParticipantInfo, now: number, speaking = false) => {
  const metadata = parseLiveMetadata(participant.metadata)
  const permission = (participant.permission || participant.permissions || {}) as Record<string, unknown>
  const canPublish = permission.canPublish === true || permission.can_publish === true
  const rawSources = permission.canPublishSources ?? permission.can_publish_sources
  const sources = Array.isArray(rawSources) ? rawSources : []
  const micAllowed =
    metadata.micAllowed === true ||
    (canPublish &&
      (sources.length === 0 ||
        sources.some((source) => normalizeEnum(source) === 'MICROPHONE' || Number(source) === 2)))

  const tracks = Array.isArray(participant.tracks) ? participant.tracks : []
  const rawState = normalizeEnum(participant.state)
  const numericState = typeof participant.state === 'number' ? participant.state : null
  const stateName =
    rawState === 'ACTIVE' || numericState === 2
      ? 'ACTIVE'
      : rawState === 'JOINED' || numericState === 1
        ? 'JOINED'
        : rawState === 'JOINING' || numericState === 0
          ? 'JOINING'
          : rawState === 'DISCONNECTED' || numericState === 3
            ? 'DISCONNECTED'
            : 'UNKNOWN'
  const status =
    stateName === 'ACTIVE' || stateName === 'JOINED'
      ? 'live'
      : stateName === 'JOINING'
        ? 'joining'
        : stateName === 'DISCONNECTED'
          ? 'left'
          : 'unknown'
  const rawJoined = Number(participant.joinedAt ?? participant.joined_at ?? 0)
  const joinedAt = rawJoined > 0 && rawJoined < 1_000_000_000_000 ? rawJoined * 1000 : rawJoined

  return {
    identity: String(participant.identity || ''),
    name: String(participant.name || metadata.alias || 'Student'),
    alias: typeof metadata.alias === 'string' ? metadata.alias : null,
    state: stateName,
    status,
    joinedAt: joinedAt || null,
    isPublisher: participant.isPublisher === true || participant.is_publisher === true,
    // Students never publish in the audience room. "Mic on" reflects their
    // current side-room audio, not their hidden main-room state.
    micEnabled: speaking,
    cameraEnabled: tracks.some((track) => isCameraTrack(track) && track.muted !== true),
    screenShareEnabled: tracks.some((track) => isScreenTrack(track) && track.muted !== true),
    micAllowed,
    hidden: permission.hidden === true,
    handRaised: metadata.handRaised === true,
    handRaisedAt: typeof metadata.handRaisedAt === 'number' ? metadata.handRaisedAt : null,
    lastSeen: now,
  }
}

interface StudentRoomAccess {
  roomName: string
  teacherId: number
  teacherUserId: string
  teacherName: string
  maxVideoQuality: '720p' | '1080p'
  maxHeight: number
  maxBitrateBps: number
  maxSessionMinutes: number
  maxStudents: number | null
}

/** Parses the room name and checks the student's enrollment server-side.
 *  Never trust a client-supplied room name or role. */
async function studentRoomAccess(env: Env, userId: string, roomName: string): Promise<StudentRoomAccess | null> {
  const teacherId = liveTeacherRoomId(roomName)
  if (!teacherId) return null
  const teacher = await env.DB.prepare(
    "SELECT id, user_id, name, room_status, plan, COALESCE(conference_mode, 'empirica') AS conference_mode, student_tier, override_unlimited FROM teachers WHERE id = ?1",
  )
    .bind(teacherId)
    .first<{
      id: number
      user_id: string | null
      name: string
      room_status: string
      plan: string | null
      conference_mode: string | null
      student_tier: string | null
      override_unlimited: number | null
    }>()
  if (!teacher || !teacher.user_id || teacher.room_status !== 'active') return null

  // Enrolled with this teacher, or holding a live invite for this room.
  const guest = !(await accessToTeacher(env, userId, teacher.id))
  if (guest && !(await hasInviteGrant(env, `live:${teacher.id}`, userId))) return null

  const unlimited = teacher.override_unlimited === 1
  const quote = calculatePlanQuote(
    PLAN_ORDER.includes(teacher.plan || '') ? teacher.plan! : 'free',
    normalizeStudentTier(teacher.student_tier),
    normalizeConferenceMode(teacher.conference_mode),
  )

  return {
    roomName,
    teacherId: teacher.id,
    teacherUserId: teacher.user_id,
    teacherName: teacher.name,
    maxVideoQuality: unlimited ? '1080p' : quote.maxVideoQuality,
    maxHeight: unlimited ? 1080 : quote.maxHeight,
    maxBitrateBps: unlimited ? 2_000_000 : quote.maxBitrateBps,
    maxSessionMinutes: unlimited ? 120 : quote.maxSessionMinutes,
    maxStudents: unlimited ? null : quote.maxStudents,
  }
}

async function updateLiveMetadata(
  env: Env,
  room: string,
  identity: string,
  currentMetadata: string | undefined,
  patch: Record<string, unknown>,
): Promise<void> {
  const next = JSON.stringify({ ...parseLiveMetadata(currentMetadata), ...patch })
  await livekitRoomApi(env, 'UpdateParticipant', { room, identity, metadata: next }, { room, roomAdmin: true })
}

async function revokeStudentMicPublish(env: Env, room: string, identity: string): Promise<void> {
  // The audience room is subscribe-only at all times. Keep `hidden: true` in
  // every update: LiveKit replaces the permission object atomically, so
  // omitting it would make the student visible.
  await livekitRoomApi(env, 'UpdateParticipant', {
    room,
    identity,
    permission: {
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
      canPublishSources: [],
      hidden: true,
    },
  }, { room, roomAdmin: true })
}

async function sendLiveControl(
  env: Env,
  room: string,
  payload: Record<string, unknown>,
  destinations: string[],
): Promise<void> {
  await livekitRoomApi(env, 'SendData', {
    room,
    data: base64(JSON.stringify(payload)),
    kind: 'RELIABLE',
    topic: LIVEKIT_CONTROL_TOPIC,
    destinationIdentities: destinations,
  }, { room, roomAdmin: true })
}

async function removeSpeakerParticipant(env: Env, teacherId: number, identity: string): Promise<void> {
  const room = liveSpeakerRoomName(teacherId)
  try {
    await livekitRoomApi(env, 'RemoveParticipant', { room, identity }, { room, roomAdmin: true })
  } catch {
    /* participant may not have connected to the side room yet */
  }
}

/* ── waiting room ─────────────────────────────────────────────────── */

const LIVE_JOIN_PENDING_TTL = 15 * 60 * 1000
const LIVE_JOIN_DECLINED_TTL = 5 * 60 * 1000
const LIVE_JOIN_APPROVED_TTL = LIVEKIT_TOKEN_TTL * 1000

const teacherPresenceCache = new Map<string, { present: boolean; expiresAt: number }>()

/** Authoritative teacher presence for the waiting screen. */
async function isTeacherInRoom(env: Env, roomName: string, teacherUserId: string): Promise<boolean> {
  const now = Date.now()
  const cached = teacherPresenceCache.get(roomName)
  if (cached && cached.expiresAt > now) return cached.present

  let present = false
  try {
    const data = await livekitRoomApi<{ participants?: LiveKitParticipantInfo[] }>(
      env,
      'ListParticipants',
      { room: roomName },
      { room: roomName, roomAdmin: true },
    )
    const identity = await liveIdentity('teacher', teacherUserId)
    present = (data.participants || []).some((participant) => participant.identity === identity)
  } catch {
    present = false
  }
  teacherPresenceCache.set(roomName, { present, expiresAt: now + 4000 })
  return present
}

interface StudentTokenResponse {
  token: string
  wsUrl: string
  roomName: string
  identity: string
  role: 'student'
  teacherIdentity: string
  teacherName: string
  speakerRoomName: string
  maxVideoQuality: '720p' | '1080p'
  maxHeight: number
  maxBitrateBps: number
  expiresIn: number
}

async function issueStudentLiveToken(
  env: Env,
  user: UserRow,
  access: StudentRoomAccess,
): Promise<StudentTokenResponse> {
  const cfg = liveKitConfig(env)
  if (!cfg) throw new Error('LiveKit is not configured on this server.')
  const identity = await liveIdentity('student', user.id)
  const teacherIdentity = await liveIdentity('teacher', access.teacherUserId)
  const ttlSeconds = Math.min(LIVEKIT_TOKEN_TTL, access.maxSessionMinutes * 60)
  const token = await signLiveKitJwt(
    env,
    identity,
    {
      room: access.roomName,
      roomJoin: true,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
      hidden: true,
    },
    {
      name: displayNameFor(user),
      metadata: JSON.stringify({
        role: 'student',
        alias: aliasFor(user.id),
        handRaised: false,
      }),
      ttlSeconds,
    },
  )
  return {
    token,
    wsUrl: cfg.wsUrl,
    roomName: access.roomName,
    identity,
    role: 'student',
    teacherIdentity,
    teacherName: access.teacherName,
    speakerRoomName: liveSpeakerRoomName(access.teacherId),
    maxVideoQuality: access.maxVideoQuality,
    maxHeight: access.maxHeight,
    maxBitrateBps: access.maxBitrateBps,
    expiresIn: ttlSeconds,
  }
}

/**
 * Effective room state. "Authorized" means the teacher has a room AND an active
 * plan; only authorized rooms may upload lessons or run live sessions.
 * Admin overrides replace plan limits (unlimited wins).
 */
async function roomState(env: Env, row: NonNullable<Awaited<ReturnType<typeof myTeacherRow>>>) {
  const planKey = row.plan && PLAN_ORDER.includes(row.plan) ? row.plan : null
  const conferenceMode = normalizeConferenceMode(row.conference_mode)
  const studentTier = planKey === 'free' ? 'free' : normalizeStudentTier(row.student_tier)
  const plan = planKey
    ? (calculatePlanQuote(planKey, studentTier === 'free' ? 's15' : studentTier, conferenceMode) as RoomPlan)
    : null
  const startedAt = row.plan_started_at
  const expiresAt = effectivePlanExpiresAt(row.plan, startedAt, row.plan_expires_at)
  const unlimited = row.override_unlimited === 1
  const active = !!plan && row.room_status === 'active' && (!expiresAt || expiresAt > Date.now())
  const authorized = active
  let externalMeetUrl: string | null = null
  if (row.external_meet_url_enc) {
    externalMeetUrl = await decryptAtRest(env, row.external_meet_url_enc).catch(() => null)
  }
  const courses = await env.DB.prepare('SELECT COUNT(*) AS n FROM courses WHERE teacher_id = ?1')
    .bind(row.id)
    .first<{ n: number }>()
  const lessons = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.teacher_id = ?1',
  )
    .bind(row.id)
    .first<{ n: number }>()
  let storageBytes = 0
  try {
    const sbRow = await env.DB.prepare(
      'SELECT COALESCE(SUM(l.size_bytes), 0) AS bytes FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.teacher_id = ?1',
    )
      .bind(row.id)
      .first<{ bytes: number }>()
    storageBytes = sbRow?.bytes ?? 0
  } catch {
    storageBytes = 0
  }
  const students = await env.DB.prepare(
    'SELECT COUNT(DISTINCT e.user_id) AS n FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?1',
  )
    .bind(row.id)
    .first<{ n: number }>()
  const liveSessions = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM teacher_sessions WHERE teacher_id = ?1 AND starts_at >= ?2 AND COALESCE(kind, 'live') != 'board'",
  )
    .bind(row.id, startedAt ?? 0)
    .first<{ n: number }>()
  const boardSessions = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM teacher_sessions WHERE teacher_id = ?1 AND starts_at >= ?2 AND kind = 'board'",
  )
    .bind(row.id, startedAt ?? 0)
    .first<{ n: number }>()

  const maxCourses = unlimited ? null : (row.override_max_courses ?? plan?.maxCourses ?? 0)
  const maxLessons = unlimited ? null : (row.override_max_lessons ?? plan?.maxLessons ?? 0)
  const maxSessions =
    unlimited || conferenceMode === 'external'
      ? null
      : (row.override_max_sessions ?? plan?.maxOnlineSessions ?? 0)
  const maxBoardSessions = unlimited ? null : (row.override_max_sessions ?? plan?.maxBoardSessions ?? 0)
  const maxStudents = unlimited ? null : (plan?.maxStudents ?? 0)
  let welcomeSeenStartedAt: number | null = null
  try {
    const wr = await env.DB.prepare('SELECT welcome_seen_started_at FROM teachers WHERE id = ?1')
      .bind(row.id)
      .first<{ welcome_seen_started_at: number | null }>()
    welcomeSeenStartedAt = wr?.welcome_seen_started_at ?? null
  } catch {
    welcomeSeenStartedAt = null
  }
  const welcomePending = authorized && !!startedAt && welcomeSeenStartedAt !== startedAt
  const usage = {
    courses: courses?.n ?? 0,
    lessons: lessons?.n ?? 0,
    students: students?.n ?? 0,
    sessions: liveSessions?.n ?? 0,
    boardSessions: boardSessions?.n ?? 0,
    storageBytes,
    storageGb: Number((storageBytes / (1024 * 1024 * 1024)).toFixed(3)),
  }

  return {
    room: { id: row.id, name: row.name, status: row.room_status },
    instapay: {
      configured: row.instapay_configured === 1,
      updatedAt: row.instapay_updated_at ?? null,
    },
    externalMeeting: {
      configured: Boolean(externalMeetUrl),
      provider: (row.external_provider as 'google_meet' | 'zoom' | null) ?? null,
      url: externalMeetUrl,
    },
    conferenceMode,
    authorized,
    unlimited,
    trialUsed: !!startedAt,
    welcomePending,
    studentTier: row.student_tier || 's15',
    plan: plan
      ? {
          ...plan,
          conferenceMode,
          startedAt,
          expiresAt,
          active,
          maxStudents,
          maxCourses,
          maxLessons,
          maxOnlineSessions: maxSessions,
          maxBoardSessions,
          maxVideoQuality: unlimited ? '1080p' : plan.maxVideoQuality,
          maxHeight: unlimited ? 1080 : plan.maxHeight,
          maxBitrateBps: unlimited ? 2_000_000 : plan.maxBitrateBps,
          maxSessionMinutes: unlimited ? 120 : plan.maxSessionMinutes,
          allowBoardCamera: unlimited ? true : plan.allowBoardCamera,
          usage,
        }
      : {
          key: null,
          conferenceMode,
          label: 'No plan',
          badge: null,
          priceEgp: 0,
          baseCostUsd: 0,
          baseCostEgp: 0,
          profitMarginPct: 15,
          days: 0,
          billingType: 'fixed',
          studentTier: 's15',
          studentTierLabel: '1–15 Students',
          maxStudents: 0,
          maxCourses: 0,
          maxLessons: 0,
          maxStorageGb: 0,
          maxOnlineSessions: conferenceMode === 'external' ? null : 0,
          maxBoardSessions: 0,
          maxVideoQuality: '720p' as const,
          maxHeight: 720,
          maxBitrateBps: 900_000,
          maxSessionMinutes: 60,
          allowBoardCamera: false,
          tagline: '',
          perksHeader: '',
          perks: [],
          startedAt: null,
          expiresAt: null,
          active: false,
          usage,
        },
    overrides: {
      unlimited,
      maxCourses: row.override_max_courses,
      maxLessons: row.override_max_lessons,
      maxSessions: row.override_max_sessions,
    },
  }
}

/** Throws-free ownership check: does this course belong to the given room? */
async function ownsCourse(env: Env, teacherId: number, courseId: number) {
  const c = await env.DB.prepare('SELECT id FROM courses WHERE id = ?1 AND teacher_id = ?2')
    .bind(courseId, teacherId)
    .first()
  return !!c
}

interface CourseRow {
  id: number
  name: string
  subject: string
  subject_code: string | null
  board: string | null
  level: string
  exam_session: string | null
  price: number | null
  description: string | null
  banner_url: string | null
  installments: number
  installment_interval_days: number
  installment_amounts_minor: string | null
  status: string | null
  approval_note: string | null
  submitted_at: number | null
  reviewed_at: number | null
  teacher_id: number
  teacher_name: string
  teacher_email: string | null
  teacher_title: string | null
  teacher_avatar_url: string | null
  lesson_count: number
  instapay_configured: number
}

const COURSE_COLS = `
  c.id, c.name, c.subject, c.subject_code, c.board, c.level, c.exam_session, c.price, c.description,
  c.banner_url, c.installments, c.installment_interval_days, c.installment_amounts_minor,
  COALESCE(c.status, 'approved') AS status, c.approval_note, c.submitted_at, c.reviewed_at,
  t.id AS teacher_id, t.name AS teacher_name, u.email AS teacher_email, t.title AS teacher_title,
  (t.instapay_link_enc IS NOT NULL) AS instapay_configured,
  COALESCE(u.avatar_url, t.avatar_url, CASE t.id WHEN 1 THEN '/img/t1.svg' WHEN 2 THEN '/img/t2.svg' ELSE '/img/t3.svg' END) AS teacher_avatar_url,
  (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count`
const COURSE_SELECT = `SELECT ${COURSE_COLS} FROM courses c JOIN teachers t ON t.id = c.teacher_id LEFT JOIN users u ON u.id = t.user_id`

/** New teacher courses wait for admin verification unless the account is exempt. */
const COURSE_AUTO_APPROVE_EMAILS = new Set(['adel@empirica.edu'])

/* ───────────── course edit / delete (Teacher Portal and Admin Center) ───────────── */

interface CourseEditBody {
  name?: string
  subject?: string
  subjectCode?: string
  board?: string
  level?: string
  examSession?: string
  price?: number
  installments?: number
  installmentIntervalDays?: number
  installmentAmounts?: unknown
  description?: string
  /** undefined = keep, null = remove, data URL or default banner path = replace */
  bannerUrl?: string | null
}

/**
 * A course cover from a request body: an uploaded image (data URL, ≤1.5 MB) or
 * one of our own default subject banners (exact allow-listed path).
 * Returns undefined when the value is neither.
 */
function parseCourseBanner(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const b = value.trim()
  if (isDefaultBannerUrl(b)) return b
  if (b.length <= 1_500_000 && SAFE_DATA_IMAGE_RE.test(b)) return b
  return undefined
}

/**
 * Cover for a new course: what the teacher chose, or — when the request does
 * not mention a banner at all — the default banner for the subject code.
 * An explicit null keeps the course without a cover.
 */
function newCourseBanner(value: unknown, subjectCode: string | null): string | null {
  if (value === undefined) return defaultBannerForCode(subjectCode)?.banner ?? null
  return parseCourseBanner(value) ?? null
}

/**
 * After a course is created, give its teacher the subject's default banner and
 * avatar where their profile has none yet. Never overwrites anything they set:
 * the empty checks are in the UPDATE itself. Returns what was filled.
 */
async function fillTeacherProfileDefaults(
  env: Env,
  teacherId: number,
  subjectCode: string | null,
): Promise<{ bannerUrl?: string; avatarUrl?: string }> {
  const defaults = defaultBannerForCode(subjectCode)
  if (!defaults) return {}
  const row = await env.DB.prepare(
    `SELECT t.user_id, t.avatar_url AS teacher_avatar, u.avatar_url AS user_avatar, u.banner_url, u.role, u.is_admin
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ?1`,
  )
    .bind(teacherId)
    .first<{
      user_id: string | null
      teacher_avatar: string | null
      user_avatar: string | null
      banner_url: string | null
      role: string | null
      is_admin: number | null
    }>()
  if (!row) return {}
  const filled: { bannerUrl?: string; avatarUrl?: string } = {}
  const hasUser = row.user_id !== null && row.role !== null
  if (hasUser && !row.banner_url && canHaveBanner(row)) {
    const res = await env.DB.prepare(
      "UPDATE users SET banner_url = ?1 WHERE id = ?2 AND (banner_url IS NULL OR banner_url = '')",
    )
      .bind(defaults.banner, row.user_id)
      .run()
    if (res.meta.changes) filled.bannerUrl = defaults.banner
  }
  // The course card shows COALESCE(user avatar, teacher avatar): only fill when both are empty.
  if (!row.user_avatar && !row.teacher_avatar) {
    if (hasUser) {
      const res = await env.DB.prepare(
        "UPDATE users SET avatar_url = ?1 WHERE id = ?2 AND (avatar_url IS NULL OR avatar_url = '')",
      )
        .bind(defaults.avatar, row.user_id)
        .run()
      if (res.meta.changes) filled.avatarUrl = defaults.avatar
    }
    const res = await env.DB.prepare(
      "UPDATE teachers SET avatar_url = ?1 WHERE id = ?2 AND (avatar_url IS NULL OR avatar_url = '')",
    )
      .bind(defaults.avatar, teacherId)
      .run()
    if (!hasUser && res.meta.changes) filled.avatarUrl = defaults.avatar
  }
  return filled
}

/**
 * Apply an edit to an existing course with the same validation as creation.
 * Price/installment changes apply to new enrolments only: existing payment
 * plans keep the amounts they were created with.
 */
async function saveCourseEdits(
  env: Env,
  courseId: number,
  body: CourseEditBody,
  teacher: { name: string; hasInstapay: boolean },
): Promise<{ ok: true } | { ok: false; status: number; error: string; instapayRequired?: boolean }> {
  const name = clean(body.name, 120)
  const subject = clean(body.subject, 60)
  const level = clean(body.level, 60)
  if (!name || !subject || !level) return { ok: false, status: 400, error: 'Name, subject and level are required.' }
  const examSession = clean(body.examSession, 40) || null
  // Legacy courses may carry labels the new guard rejects ("Oct/Nov 26",
  // "Jan 2027" on Cambridge from the old form). Keeping the saved session and
  // board unchanged must not block other edits; only a changed value is checked.
  const saved = await env.DB.prepare('SELECT exam_session, board FROM courses WHERE id = ?1')
    .bind(courseId)
    .first<{ exam_session: string | null; board: string | null }>()
  const sessionUnchanged =
    !!saved && (saved.exam_session ?? null) === examSession && (saved.board ?? '') === (clean(body.board, 40) || '')
  const sessionError = sessionUnchanged ? null : examSessionError(body.board, examSession)
  if (sessionError) return { ok: false, status: 400, error: sessionError }
  const terms = parseCoursePaymentTerms(body.price, body.installments, body.installmentIntervalDays, body.installmentAmounts)
  if (terms.error) return { ok: false, status: 400, error: terms.error }
  if (terms.price && !teacher.hasInstapay)
    return {
      ok: false,
      status: 409,
      error: `${teacher.name} has not saved an InstaPay payment link yet, so the course cannot be paid.`,
      instapayRequired: true,
    }
  let bannerSql = ''
  const params: unknown[] = [
    name,
    subject,
    clean(body.subjectCode, 30) || null,
    clean(body.board, 40) || null,
    level,
    examSession,
    terms.price,
    terms.installments,
    terms.intervalDays,
    terms.installments > 1 ? JSON.stringify(terms.amountsMinor) : null,
    clean(body.description, 1000) || null,
  ]
  if (body.bannerUrl === null) {
    bannerSql = ', banner_url = NULL'
  } else if (typeof body.bannerUrl === 'string') {
    const b = parseCourseBanner(body.bannerUrl)
    if (!b)
      return { ok: false, status: 400, error: 'The cover photo must be a PNG, JPEG or WebP image under 1.5 MB.' }
    bannerSql = `, banner_url = ?${params.length + 1}`
    params.push(b)
  }
  params.push(courseId)
  await env.DB.prepare(
    `UPDATE courses SET name = ?1, subject = ?2, subject_code = ?3, board = ?4, level = ?5, exam_session = ?6,
       price = ?7, installments = ?8, installment_interval_days = ?9, installment_amounts_minor = ?10,
       description = ?11${bannerSql} WHERE id = ?${params.length}`,
  )
    .bind(...params)
    .run()
  return { ok: true }
}

/**
 * Delete a course and its content. Refused while anyone is enrolled or any
 * payment exists, so student access and money records are never lost.
 */
async function deleteCourseSafely(
  env: Env,
  courseId: number,
): Promise<{ ok: true; name: string } | { ok: false; status: number; error: string }> {
  const course = await env.DB.prepare('SELECT id, name FROM courses WHERE id = ?1')
    .bind(courseId)
    .first<{ id: number; name: string }>()
  if (!course) return { ok: false, status: 404, error: 'Course not found.' }
  const enrolled = await env.DB.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE course_id = ?1')
    .bind(courseId)
    .first<{ n: number }>()
  if ((enrolled?.n ?? 0) > 0)
    return {
      ok: false,
      status: 409,
      error: `${enrolled!.n} student(s) are enrolled. Remove their enrolments first, or keep the course.`,
    }
  const paid = await env.DB.prepare(
    'SELECT (SELECT COUNT(*) FROM course_payment_plans WHERE course_id = ?1) + (SELECT COUNT(*) FROM course_payments WHERE course_id = ?1) AS n',
  )
    .bind(courseId)
    .first<{ n: number }>()
    .catch(() => ({ n: 0 }))
  if ((paid?.n ?? 0) > 0)
    return { ok: false, status: 409, error: 'This course has payment records, which must be kept. It cannot be deleted.' }
  const lessons = await env.DB.prepare('SELECT storage_path FROM lessons WHERE course_id = ?1 AND storage_path IS NOT NULL')
    .bind(courseId)
    .all<{ storage_path: string }>()
  // Created lazily by the homework feature, so it may not exist yet.
  await env.DB.prepare('DELETE FROM homework_completions WHERE homework_id IN (SELECT id FROM homework WHERE course_id = ?1)')
    .bind(courseId)
    .run()
    .catch(() => {})
  await env.DB.batch([
    env.DB.prepare('DELETE FROM homework WHERE course_id = ?1').bind(courseId),
    env.DB.prepare('DELETE FROM lesson_progress WHERE lesson_id IN (SELECT id FROM lessons WHERE course_id = ?1)').bind(courseId),
    env.DB.prepare('DELETE FROM watch_positions WHERE lesson_id IN (SELECT id FROM lessons WHERE course_id = ?1)').bind(courseId),
    env.DB.prepare('DELETE FROM lessons WHERE course_id = ?1').bind(courseId),
    env.DB.prepare('DELETE FROM courses WHERE id = ?1').bind(courseId),
  ])
  // Hosted videos (R2), if that feature is enabled. Best effort.
  if (env.VIDEO) {
    for (const l of lessons.results || []) {
      try {
        let cursor: string | undefined
        do {
          const page = await env.VIDEO.list({ prefix: `${l.storage_path.replace(/\/+$/, '')}/`, cursor })
          if (page.objects.length) await env.VIDEO.delete(page.objects.map((o) => o.key))
          cursor = page.truncated ? page.cursor : undefined
        } while (cursor)
      } catch {
        /* storage cleanup is not critical */
      }
    }
  }
  return { ok: true, name: course.name }
}

async function isEnrolled(env: Env, userId: string, courseId: number, isAdmin = false): Promise<boolean> {
  if (isAdmin) return true
  const r = await env.DB.prepare('SELECT 1 FROM enrollments WHERE user_id = ?1 AND course_id = ?2')
    .bind(userId, courseId)
    .first()
  return !!r
}

function storedInstallmentAmounts(
  raw: unknown,
  priceMinor: number,
  count: number,
): number[] | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    const validated = validateInstallmentAmounts(parsed, priceMinor, count)
    return validated.ok ? validated.amounts : null
  } catch {
    return null
  }
}

function installmentAmountsFor(
  r: Pick<CourseRow, 'price' | 'installments' | 'installment_amounts_minor'>,
): number[] {
  const priceMinor = Math.round(Number(r.price ?? 0)) * 100
  if (priceMinor <= 0) return []
  const count = Math.min(3, Math.max(1, Math.round(Number(r.installments ?? 1))))
  const stored = storedInstallmentAmounts(r.installment_amounts_minor, priceMinor, count)
  if (stored) return stored
  try {
    return splitInstallments(priceMinor, count)
  } catch {
    return [priceMinor]
  }
}

function parseCoursePaymentTerms(
  priceInput: unknown,
  installmentsInput: unknown,
  intervalInput: unknown,
  amountsInput?: unknown,
): {
  price: number | null
  installments: number
  intervalDays: number
  amountsMinor: number[]
  error?: string
} {
  const rawPrice = Number(priceInput)
  const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : null
  if (price !== null && (!Number.isSafeInteger(price) || price > 100_000_000))
    return {
      price: null,
      installments: 1,
      intervalDays: 30,
      amountsMinor: [],
      error: 'Enter a valid course price.',
    }

  const installments = Number(installmentsInput ?? 1)
  if (!Number.isInteger(installments) || installments < 1 || installments > 3)
    return {
      price: null,
      installments: 1,
      intervalDays: 30,
      amountsMinor: [],
      error: 'Installments must be 1, 2 or 3.',
    }

  const intervalDays = Number(intervalInput ?? 30)
  if (![14, 30, 60].includes(intervalDays))
    return {
      price: null,
      installments: 1,
      intervalDays: 30,
      amountsMinor: [],
      error: 'The installment interval must be 14, 30 or 60 days.',
    }

  if (price === null)
    return { price, installments: 1, intervalDays, amountsMinor: [] }

  // One payment is always the full price.
  if (installments === 1)
    return { price, installments, intervalDays, amountsMinor: [price * 100] }

  if (amountsInput == null) {
    try {
      return {
        price,
        installments,
        intervalDays,
        amountsMinor: splitInstallments(price * 100, installments),
      }
    } catch (err) {
      return {
        price: null,
        installments: 1,
        intervalDays,
        amountsMinor: [],
        error: err instanceof Error ? err.message : 'The installment split is invalid.',
      }
    }
  }

  if (!Array.isArray(amountsInput) || amountsInput.length !== installments) {
    return {
      price: null,
      installments: 1,
      intervalDays,
      amountsMinor: [],
      error: `Enter exactly ${installments} installment amounts.`,
    }
  }
  const customAmountsMinor: number[] = []
  for (const value of amountsInput) {
    const egp = Number(value)
    if (!Number.isSafeInteger(egp) || egp < 1) {
      return {
        price: null,
        installments: 1,
        intervalDays,
        amountsMinor: [],
        error: 'Each installment must be a whole number of EGP, at least 1 EGP.',
      }
    }
    customAmountsMinor.push(egp * 100)
  }
  const validated = validateInstallmentAmounts(customAmountsMinor, price * 100, installments)
  if (!validated.ok)
    return {
      price: null,
      installments: 1,
      intervalDays,
      amountsMinor: [],
      error: validated.error,
    }
  return { price, installments, intervalDays, amountsMinor: validated.amounts }
}

/** `withEmail` only for admin-only routes: the teacher's login email is private. */
function mapCourse(r: CourseRow, enrolled?: boolean, withEmail = false) {
  return {
    id: r.id,
    name: r.name,
    subject: r.subject,
    subjectCode: r.subject_code ?? null,
    board: r.board ?? null,
    level: r.level,
    examSession: r.exam_session,
    price: r.price,
    installments: Math.min(3, Math.max(1, Number(r.installments ?? 1))),
    installmentIntervalDays: Number(r.installment_interval_days ?? 30),
    installmentAmountsMinor: installmentAmountsFor(r),
    description: r.description,
    bannerUrl: r.banner_url ?? null,
    status: r.status || 'approved',
    approvalNote: r.approval_note ?? null,
    submittedAt: r.submitted_at ?? null,
    reviewedAt: r.reviewed_at ?? null,
    teacherId: r.teacher_id,
    teacherName: r.teacher_name,
    teacherEmail: withEmail ? (r.teacher_email ?? null) : null,
    teacherTitle: r.teacher_title,
    teacherAvatarUrl: r.teacher_avatar_url || (r.teacher_id === 1 ? '/img/t1.svg' : r.teacher_id === 2 ? '/img/t2.svg' : '/img/t3.svg'),
    lessonCount: r.lesson_count,
    paymentsReady: Number(r.price ?? 0) <= 0 || Number(r.instapay_configured ?? 0) === 1,
    ...(enrolled !== undefined ? { enrolled } : {}),
  }
}

/* ───────────────────── payment rows & helpers ───────────────────── */

interface PaymentRow {
  id: number
  plan_id: number
  user_id: string
  course_id: number
  teacher_id: number
  installment_no: number
  amount_minor: number
  due_at: number
  code: string
  status: string
  submitted_at: number | null
  confirmed_at: number | null
  rejected_at: number | null
  reject_reason: string | null
  waived_at: number | null
  waive_reason: string | null
  ledger_ref: string | null
  created_at: number
  updated_at: number
  installments: number
  total_minor: number
  interval_days: number
  enrollment_id: number
  course_name: string
  teacher_name: string
  teacher_user_id: string | null
  student_display_name: string | null
  student_first_name: string | null
  student_last_name: string | null
  student_email: string | null
  student_code: string | null
}

const paymentSelect = `
  SELECT cp.*, pl.installments, pl.total_minor, pl.interval_days, pl.enrollment_id,
         c.name AS course_name, t.name AS teacher_name, t.user_id AS teacher_user_id,
         u.display_name AS student_display_name, u.first_name AS student_first_name,
         u.last_name AS student_last_name, u.email AS student_email, u.student_code AS student_code
  FROM course_payments cp
  JOIN course_payment_plans pl ON pl.id = cp.plan_id
  JOIN courses c ON c.id = cp.course_id
  JOIN teachers t ON t.id = cp.teacher_id
  LEFT JOIN users u ON u.id = cp.user_id`

const studentNameOf = (row: {
  student_display_name?: string | null
  student_first_name?: string | null
  student_last_name?: string | null
  student_email?: string | null
}) =>
  row.student_display_name ||
  [row.student_first_name, row.student_last_name].filter(Boolean).join(' ') ||
  (row.student_email || '').split('@')[0] ||
  'Student'

const paymentJson = (row: PaymentRow, includePlan = false) => ({
  id: row.id,
  planId: row.plan_id,
  courseId: row.course_id,
  courseName: row.course_name,
  teacherId: row.teacher_id,
  teacherName: row.teacher_name,
  installmentNo: row.installment_no,
  installments: row.installments,
  amountMinor: row.amount_minor,
  amountEgp: formatEgpMinor(row.amount_minor),
  dueAt: row.due_at,
  code: row.code,
  status: row.status,
  submittedAt: row.submitted_at,
  confirmedAt: row.confirmed_at,
  rejectedAt: row.rejected_at,
  rejectReason: row.reject_reason,
  waivedAt: row.waived_at,
  waiveReason: row.waive_reason,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  studentName: studentNameOf(row),
  studentCode: row.student_code,
  ...(includePlan
    ? {
        plan: {
          id: row.plan_id,
          totalMinor: row.total_minor,
          totalEgp: formatEgpMinor(row.total_minor),
          installments: row.installments,
          intervalDays: row.interval_days,
          enrollmentId: row.enrollment_id,
        },
      }
    : {}),
})

/**
 * Load a payment only when the viewer may see it: the paying student, the
 * course's teacher, or an admin. Anything else returns null (→ 404), never 403,
 * so payment IDs cannot be probed.
 */
async function paymentForViewer(
  env: Env,
  user: UserRow,
  paymentId: number,
): Promise<{ row: PaymentRow; role: 'student' | 'teacher' | 'admin' } | null> {
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) return null
  const row = await env.DB.prepare(`${paymentSelect} WHERE cp.id = ?1`)
    .bind(paymentId)
    .first<PaymentRow>()
  if (!row) return null
  if (user.is_admin === 1) return { row, role: 'admin' }
  if (row.user_id === user.id) return { row, role: 'student' }
  if (row.teacher_user_id === user.id) return { row, role: 'teacher' }
  const owns = await env.DB.prepare('SELECT 1 FROM teachers WHERE id = ?1 AND user_id = ?2')
    .bind(row.teacher_id, user.id)
    .first()
  return owns ? { row, role: 'teacher' } : null
}

async function setPaymentLedgerStatus(
  env: Env,
  row: PaymentRow,
  status: LedgerStatus,
  actorId: string,
  note?: string,
): Promise<void> {
  if (!row.ledger_ref) return
  const entry = await env.DB.prepare('SELECT id FROM ledger_entries WHERE ref = ?1')
    .bind(row.ledger_ref)
    .first<{ id: number }>()
  if (!entry) throw new Error('The payment ledger entry is missing; refusing to change the payment.')
  const result = await setLedgerStatus(env, { id: entry.id }, status, actorId, note ?? null)
  if (result.ok === false) throw new Error(result.error)
}

function appBaseUrl(env: Env): string {
  return (env.PAYMENTS_APP_URL || 'https://empirica.pages.dev').replace(/\/+$/, '')
}

function buildRoomSubDeps(
  request: Request,
  env: Env,
  path: string,
  method: string,
  user: UserRow,
) {
  return {
    request,
    env,
    path,
    method,
    user,
    json,
    readJson,
    clean,
    checkRate,
    parsePaymentProof,
    proofBytesFromDataUrl,
    createNotification,
    auditAdmin,
    decryptAtRest,
    appBaseUrl,
    escapeHtml,
    getResendToken,
    securityHeaders: SECURITY_HEADERS,
  }
}

function courseAccessDenied(access: Awaited<ReturnType<typeof courseAccess>>): Response | null {
  if (access.allowed) return null
  if (!access.enrolled) return json({ error: 'Enroll in this course first.' }, 403)
  if (access.locked)
    return json(
      {
        error:
          'This course is locked because an installment is more than 14 days overdue. Pay it to restore access.',
        locked: true,
        paymentId: access.paymentId,
        reason: access.reason,
      },
      403,
    )
  return json(
    {
      error:
        'Your course access opens after your teacher confirms your first payment. Open the payment page to finish checkout.',
      locked: false,
      paymentId: access.paymentId,
      reason: access.reason,
    },
    403,
  )
}


/* ─────────────────────────── main handler ────────────────────────── */

async function routeRequest(context: Parameters<PagesFunction<Env>>[0]): Promise<Response> {
  const { request, env } = context
  /** Keep background emails alive after the response is sent. */
  const background = (promise: Promise<unknown>) => context.waitUntil(promise)
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/api'
  const method = request.method
  const mutating = method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH'

  if (mutating) {
    // CSRF defence: mutating requests must come from this origin
    if (!sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)

    // Reject absurd bodies before parsing or touching D1.
    const declared = Number(request.headers.get('content-length') || 0)
    if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) {
      return json({ error: 'Request body is too large.' }, 413)
    }

    // Kill switch for the abuse-prone public write paths. This covers both
    // general feedback and teacher-room applications (same endpoint).
    if (isLockdown(env) && (path === '/api/auth/signup' || path === '/api/feedback')) {
      return lockdownResponse()
    }

    // Shared flood guard for every mutating endpoint. Per-action limits below
    // are stricter for expensive or spam-prone operations. Board page images
    // (one per PDF page) have their own, larger budget after authentication.
    if (!isBoardAssetUpload(path, method) && !(await checkRate(env, `write:ip:${clientIp(request)}`, 120, 60 * 1000))) {
      return json({ error: 'Too many requests from this connection. Please slow down.' }, 429)
    }
  }

  /* ---------- public / auth ---------- */
  if (path === '/api/auth/signup' && method === 'POST') return handleSignup(request, env, background)
  // Browser-side failures (voice/camera, crashes) that never reach the server
  // otherwise. Written to the Workers log only — the operator's session
  // recorder picks them up. Nothing is stored. Signed-in users only.
  if (path === '/api/diag' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return new Response(null, { status: 204 })
    let body: Record<string, unknown> = {}
    try {
      body = await readJson<Record<string, unknown>>(request, 8_000)
    } catch {
      return new Response(null, { status: 204 })
    }
    const str = (v: unknown, n: number) =>
      typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').slice(0, n) : undefined
    console.log(
      JSON.stringify({
        ev: 'client.diag',
        area: str(body.area, 20),
        board: typeof body.board === 'number' && Number.isSafeInteger(body.board) ? body.board : undefined,
        kind: str(body.kind, 40),
        message: str(body.message, 500),
        detail: str(body.detail, 1500),
        page: str(body.page, 200),
        ua: request.headers.get('user-agent')?.slice(0, 160),
        user: user.id.slice(0, 8),
        role: user.role,
        at: Date.now(),
      }),
    )
    return new Response(null, { status: 204 })
  }

  // Public: what the sign-up / sign-in screen should offer. No personal data.
  if (path === '/api/auth/signup-config' && method === 'GET')
    return json({ emailVerification: emailVerificationRequired(env), emailDelivery: emailDeliverable(env) })
  if (path === '/api/auth/send-code' && method === 'POST') return handleSendVerificationCode(request, env, background)
  if (path === '/api/auth/verify-code' && method === 'POST') return handleVerifyCode(request, env)
  if (path === '/api/auth/login' && method === 'POST') return handleLogin(request, env, background)
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env)
  if (path === '/api/auth/forgot-password' && method === 'POST') return handleForgotPassword(request, env, background)
  if (path === '/api/auth/reset-password' && method === 'POST') return handleResetPassword(request, env, background)
  if (path === '/api/auth/magic-link' && method === 'POST') return handleMagicLinkRequest(request, env)
  if (path === '/api/auth/magic-verify' && method === 'GET') return handleMagicVerify(request, env, background)
  if (path === '/api/auth/admin-link' && (method === 'GET' || method === 'POST'))
    return handleAdminSignInLink(request, env)

  if (path === '/api/teachers/list' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.name, t.title, t.subjects,
              COALESCE(u.avatar_url, t.avatar_url, CASE t.id WHEN 1 THEN '/img/t1.svg' WHEN 2 THEN '/img/t2.svg' ELSE '/img/t3.svg' END) AS avatar_url
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id LIMIT 200`,
    ).all()
    return json(
      (results || []).map((r: Record<string, unknown>) => ({
        id: r.id,
        name: r.name,
        title: r.title,
        subjects: r.subjects,
        avatarUrl: r.avatar_url,
      })),
      200,
      { 'cache-control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' },
    )
  }

  if (path === '/api/auth/me') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    await ensureStudentCode(env, user)
    return json(await publicUserWithPlan(env, user))
  }

  if (path === '/api/auth/profile' && method === 'PUT') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    const body = await readJson<{
      firstName?: string
      middleName?: string
      lastName?: string
      displayName?: string
      avatarUrl?: string | null
      bannerUrl?: string | null
      newsletterOptIn?: boolean
    }>(request)
    const firstName = body.firstName !== undefined ? clean(body.firstName, 60) : user.first_name
    const middleName =
      body.middleName !== undefined
        ? clean(body.middleName, 60)
        : ((user as unknown as { middle_name?: string | null }).middle_name ?? null)
    const lastName = body.lastName !== undefined ? clean(body.lastName, 60) : user.last_name
    const displayName = body.displayName !== undefined ? clean(body.displayName, 80) : user.display_name
    let avatarUrl = user.avatar_url
    if (body.avatarUrl !== undefined) {
      const avatarCheck = sanitizeImageUrl(body.avatarUrl, 1_500_000, true)
      if (avatarCheck.error) return json({ error: `Avatar: ${avatarCheck.error}` }, 400)
      avatarUrl = avatarCheck.value
    }
    // Profile banners are for teachers, therapists and admins only.
    const mayBanner = canHaveBanner(user)
    let bannerUrl = mayBanner ? user.banner_url : null
    if (body.bannerUrl !== undefined && mayBanner) {
      const bannerCheck = sanitizeImageUrl(body.bannerUrl, 1_800_000, true)
      if (bannerCheck.error) return json({ error: `Banner: ${bannerCheck.error}` }, 400)
      bannerUrl = bannerCheck.value
    }
    const newsletterOptIn =
      body.newsletterOptIn !== undefined ? (body.newsletterOptIn ? 1 : 0) : user.newsletter_opt_in

    await env.DB.prepare(
      'UPDATE users SET first_name = ?1, middle_name = ?2, last_name = ?3, display_name = ?4, avatar_url = ?5, banner_url = ?6, newsletter_opt_in = ?7 WHERE id = ?8',
    )
      .bind(
        firstName || null,
        middleName || null,
        lastName || null,
        displayName || null,
        avatarUrl || null,
        bannerUrl || null,
        newsletterOptIn,
        user.id,
      )
      .run()

    // If teacher, keep teacher's avatar in sync
    if (user.role === 'teacher') {
      await env.DB.prepare('UPDATE teachers SET avatar_url = ?1 WHERE user_id = ?2')
        .bind(avatarUrl || null, user.id)
        .run()
    }

    const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(user.id).first<UserRow>()
    await ensureStudentCode(env, row!)
    return json(await publicUserWithPlan(env, row!))
  }

  if (path === '/api/auth/change-password' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (!(await checkRate(env, `change-pw:${user.id}`, 10, 15 * 60 * 1000))) {
      return json({ error: 'Too many password change attempts. Please wait a few minutes.' }, 429)
    }
    const body = await readJson<{ currentPassword?: string; newPassword?: string }>(request)
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (!currentPassword || !newPassword) return json({ error: 'Both current and new password are required.' }, 400)
    if (newPassword.length < 8) return json({ error: 'New password must be at least 8 characters long.' }, 400)
    if (newPassword.length > 200) return json({ error: 'New password must be 200 characters or fewer.' }, 400)
    if (newPassword === currentPassword) {
      return json({ error: 'Choose a new password that is different from the current one.' }, 400)
    }

    const { ok } = await verifyPassword(currentPassword, user.password_hash, user.salt)
    if (!ok) return json({ error: 'Current password is incorrect.' }, 401)

    const { stored: newHash, salt: newSalt } = await hashPasswordV2(newPassword, passwordIterations(env))
    await env.DB.prepare('UPDATE users SET password_hash = ?1, salt = ?2 WHERE id = ?3')
      .bind(newHash, newSalt, user.id)
      .run()
    // Invalidate all other devices, keep the current session that made the change.
    const currentToken = getCookie(request, SESSION_COOKIE)
    const currentId = currentToken ? await sha256Hex(currentToken) : null
    let signedOut = 0
    if (currentId) {
      const res = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND id != ?2')
        .bind(user.id, currentId)
        .run()
      signedOut = Number(res.meta.changes ?? 0)
    } else {
      const res = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id).run()
      signedOut = Number(res.meta.changes ?? 0)
    }
    try {
      await createNotification(
        env,
        user.id,
        'security',
        'Your password was changed',
        'If this was not you, reset your password now from the sign-in page.',
        '/profile?security=devices',
      )
    } catch (err) {
      console.error('password change notification', err)
    }
    return json({ ok: true, signedOut })
  }

  if (path === '/api/auth/security' && method === 'GET') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)

    const now = Date.now()
    const sessionToken = getCookie(request, SESSION_COOKIE)
    const currentSessionId = sessionToken ? await sha256Hex(sessionToken) : null
    const sessionRows =
      (
        await env.DB.prepare(
          `SELECT id, created_at, last_seen_at, user_agent, device_id, city, country,
                  CASE WHEN device_id IN (SELECT device_id FROM admin_devices) THEN 1 ELSE 0 END AS admin_device
           FROM sessions WHERE user_id = ?1 AND expires_at > ?2`,
        )
          .bind(user.id, now)
          .all<{
            id: string
            created_at: number | null
            last_seen_at: number | null
            user_agent: string | null
            device_id: string | null
            city: string | null
            country: string | null
            admin_device: number
          }>()
      ).results || []
    const currentSessionRow = sessionRows.find((r) => r.id === currentSessionId) || null

    const rawDevice = getCookie(request, DEVICE_COOKIE)
    let currentDeviceId: string | null =
      rawDevice && DEVICE_TOKEN_RE.test(rawDevice) ? await sha256Hex(rawDevice) : null
    if (!currentDeviceId) currentDeviceId = currentSessionRow?.device_id ?? null

    const trustedList =
      (
        await env.DB.prepare(
          `SELECT id, device_id, label, created_at, last_used_at FROM trusted_devices
           WHERE user_id = ?1 ORDER BY COALESCE(last_used_at, created_at) DESC`,
        )
          .bind(user.id)
          .all<{
            id: number
            device_id: string
            label: string | null
            created_at: number
            last_used_at: number | null
          }>()
      ).results || []
    const trustedSet = new Set(trustedList.map((t) => t.device_id))

    // The owner's admin-browser sessions are never shown to the account holder.
    const adminBrowser = currentSessionRow?.admin_device === 1
    const ordered = sessionRows.filter((r) => r.admin_device !== 1).sort((a, b) => {
      const ac = a.id === currentSessionId ? 1 : 0
      const bc = b.id === currentSessionId ? 1 : 0
      if (ac !== bc) return bc - ac
      return (b.last_seen_at ?? b.created_at ?? 0) - (a.last_seen_at ?? a.created_at ?? 0)
    })
    const sessions = await Promise.all(
      ordered.map(async (r) => {
        const d = describeUserAgent(r.user_agent)
        return {
          key: await publicSessionKey(r.id),
          current: r.id === currentSessionId,
          label: d.label,
          browser: d.browser,
          os: d.os,
          deviceType: d.deviceType,
          place: formatSignInPlace(r.city, r.country),
          createdAt: r.created_at ?? null,
          lastSeenAt: r.last_seen_at ?? null,
          trusted: Boolean(r.device_id && trustedSet.has(r.device_id)),
        }
      }),
    )

    const currentInfo = describeUserAgent(currentSessionRow?.user_agent ?? request.headers.get('user-agent'))

    const signInRows =
      (
        await env.DB.prepare(
          `SELECT device_id, user_agent, city, country, method, trusted, created_at
           FROM login_events WHERE user_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 10`,
        )
          .bind(user.id)
          .all<{
            device_id: string | null
            user_agent: string | null
            city: string | null
            country: string | null
            method: string
            trusted: number
            created_at: number
          }>()
      ).results || []

    return json({
      whatsapp: user.whatsapp ?? null,
      /** True only on the owner's admin browsers: this session is hidden from the account holder. */
      adminBrowser,
      policy: {
        singleDevice: user.role === 'student' && user.is_admin !== 1,
        oneLiveSession: user.role === 'teacher',
      },
      currentDevice: {
        trusted: Boolean(currentDeviceId && trustedSet.has(currentDeviceId)),
        label: currentInfo.label,
        deviceType: currentInfo.deviceType,
      },
      sessions,
      trustedDevices: trustedList.map((t) => ({
        id: t.id,
        label: t.label ?? null,
        createdAt: t.created_at,
        lastUsedAt: t.last_used_at ?? null,
        current: Boolean(currentDeviceId && t.device_id === currentDeviceId),
      })),
      recentSignIns: signInRows.map((r) => {
        const d = describeUserAgent(r.user_agent)
        return {
          at: r.created_at,
          label: d.label,
          deviceType: d.deviceType,
          place: formatSignInPlace(r.city, r.country),
          method: r.method,
          trusted: r.trusted === 1,
          current: Boolean(currentDeviceId && r.device_id === currentDeviceId),
        }
      }),
    })
  }

  if (path === '/api/auth/whatsapp' && method === 'PUT') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (user.is_anonymous === 1) return json({ error: 'Guest accounts cannot add contact details.' }, 403)
    if (!(await checkRate(env, `whatsapp:${user.id}`, 20, 15 * 60 * 1000))) {
      return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429)
    }
    const body = await readJson<{ whatsapp?: unknown }>(request)
    const result = normalizeWhatsapp(body.whatsapp)
    if ('error' in result) return json({ error: result.error }, 400)
    await env.DB.prepare('UPDATE users SET whatsapp = ?1 WHERE id = ?2')
      .bind(result.value, user.id)
      .run()
    return json({ whatsapp: result.value })
  }

  if (path === '/api/auth/sessions/revoke' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (!(await checkRate(env, `session-revoke:${user.id}`, 30, 15 * 60 * 1000))) {
      return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429)
    }
    const body = await readJson<{ key?: unknown }>(request)
    const key = typeof body.key === 'string' ? body.key.trim() : ''
    if (!key) return json({ error: 'Session not found.' }, 404)
    const sessionRows =
      (await env.DB.prepare('SELECT id FROM sessions WHERE user_id = ?1').bind(user.id).all<{ id: string }>()).results ||
      []
    let targetId: string | null = null
    for (const row of sessionRows) {
      if ((await publicSessionKey(row.id)) === key) {
        targetId = row.id
        break
      }
    }
    if (!targetId) return json({ error: 'Session not found.' }, 404)
    const currentToken = getCookie(request, SESSION_COOKIE)
    const currentId = currentToken ? await sha256Hex(currentToken) : null
    if (targetId === currentId) return json({ error: 'Use Sign out to end this session.' }, 400)
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?1 AND user_id = ?2').bind(targetId, user.id).run()
    return json({ ok: true })
  }

  if (path === '/api/auth/sessions/revoke-others' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (!(await checkRate(env, `session-revoke-others:${user.id}`, 30, 15 * 60 * 1000))) {
      return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429)
    }
    const currentToken = getCookie(request, SESSION_COOKIE)
    const currentId = currentToken ? await sha256Hex(currentToken) : null
    const res = currentId
      ? await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND id != ?2').bind(user.id, currentId).run()
      : await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id).run()
    return json({ ok: true, revoked: Number(res.meta.changes ?? 0) })
  }

  if (path === '/api/auth/devices/trust' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    // Never leave a trace of an admin browser in someone else's trusted list.
    if (await isAdminDevice(env, (user as unknown as { session_device_id?: string | null }).session_device_id))
      return json({ error: 'This is an admin browser; it cannot be trusted on this account.' }, 409)

    const now = Date.now()
    const sessionToken = getCookie(request, SESSION_COOKIE)
    const currentSessionId = sessionToken ? await sha256Hex(sessionToken) : null
    const existingDevice = getCookie(request, DEVICE_COOKIE)
    let deviceToken: string | null = null
    let deviceId: string
    if (existingDevice && DEVICE_TOKEN_RE.test(existingDevice)) {
      deviceId = await sha256Hex(existingDevice)
    } else {
      deviceToken = randomToken()
      deviceId = await sha256Hex(deviceToken)
    }

    const existingTrust = await env.DB.prepare(
      'SELECT id FROM trusted_devices WHERE user_id = ?1 AND device_id = ?2',
    )
      .bind(user.id, deviceId)
      .first<{ id: number }>()
    if (!existingTrust) {
      const countRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM trusted_devices WHERE user_id = ?1')
        .bind(user.id)
        .first<{ n: number }>()
      if ((countRow?.n ?? 0) >= 10) {
        return json({ error: 'You can trust up to 10 devices. Remove one first.' }, 409)
      }
    }
    if (deviceToken && currentSessionId) {
      await env.DB.prepare('UPDATE sessions SET device_id = ?1 WHERE id = ?2 AND user_id = ?3')
        .bind(deviceId, currentSessionId, user.id)
        .run()
    }

    const ua = (request.headers.get('user-agent') || '').slice(0, 300) || null
    let labelUa = ua
    if (!labelUa && currentSessionId) {
      const s = await env.DB.prepare('SELECT user_agent FROM sessions WHERE id = ?1')
        .bind(currentSessionId)
        .first<{ user_agent: string | null }>()
      labelUa = s?.user_agent ?? null
    }
    const label = describeUserAgent(labelUa).label
    await env.DB.prepare(
      `INSERT OR IGNORE INTO trusted_devices (user_id, device_id, label, user_agent, created_at, last_used_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?5)`,
    )
      .bind(user.id, deviceId, label, labelUa ?? null, now)
      .run()

    const secure = !isPrivateRequest(request)
    const cookies = deviceToken ? [deviceCookie(deviceToken, secure)] : []
    return json({ ok: true }, 200, {}, cookies)
  }

  const deviceDeleteMatch = path.match(/^\/api\/auth\/devices\/(\d+)$/)
  if (deviceDeleteMatch && method === 'DELETE') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    const row = await env.DB.prepare(
      'SELECT id, device_id FROM trusted_devices WHERE id = ?1 AND user_id = ?2',
    )
      .bind(Number(deviceDeleteMatch[1]), user.id)
      .first<{ id: number; device_id: string }>()
    if (!row) return json({ error: 'Device not found.' }, 404)

    const sessionToken = getCookie(request, SESSION_COOKIE)
    const currentSessionId = sessionToken ? await sha256Hex(sessionToken) : null
    const rawDevice = getCookie(request, DEVICE_COOKIE)
    let currentDeviceId: string | null =
      rawDevice && DEVICE_TOKEN_RE.test(rawDevice) ? await sha256Hex(rawDevice) : null
    if (!currentDeviceId && currentSessionId) {
      const s = await env.DB.prepare('SELECT device_id FROM sessions WHERE id = ?1')
        .bind(currentSessionId)
        .first<{ device_id: string | null }>()
      currentDeviceId = s?.device_id ?? null
    }

    await env.DB.prepare('DELETE FROM trusted_devices WHERE id = ?1 AND user_id = ?2')
      .bind(row.id, user.id)
      .run()
    let signedOut = 0
    if (row.device_id !== currentDeviceId) {
      const res = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND device_id = ?2')
        .bind(user.id, row.device_id)
        .run()
      signedOut = Number(res.meta.changes ?? 0)
    }
    return json({ ok: true, signedOut })
  }

  if (path === '/api/auth/delete-account' && method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (user.is_admin === 1) return json({ error: 'Admin accounts cannot be deleted.' }, 403)
    if (!(await checkRate(env, `delete-account:${user.id}`, 5, 15 * 60 * 1000))) {
      return json({ error: 'Too many attempts. Please wait a few minutes.' }, 429)
    }
    const body = await readJson<{ password?: string }>(request)
    const password = typeof body.password === 'string' ? body.password : ''

    const { ok } = await verifyPassword(password, user.password_hash, user.salt)
    if (!ok) return json({ error: 'Incorrect password.' }, 401)

    await deleteUserPermanently(env, user)

    const secure = !isPrivateRequest(request)
    return json({ ok: true }, 200, {}, [
      `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
      `${HINT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
    ])
  }

  if (path === '/api/auth/export-data' && method === 'GET') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)

    const enrollments = (
      await env.DB.prepare(
        'SELECT e.*, c.name AS course_name FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = ?1',
      )
        .bind(user.id)
        .all()
    ).results

    const progress = (
      await env.DB.prepare(
        'SELECT p.*, l.title AS lesson_title FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id WHERE p.user_id = ?1',
      )
        .bind(user.id)
        .all()
    ).results

    const feedback = (
      await env.DB.prepare(
        `SELECT id, type, target_type, target_teacher, category, subject, message, contact, rating,
                status, review_note, created_at, reviewed_at
         FROM feedback WHERE user_id = ?1 ORDER BY created_at DESC`,
      )
        .bind(user.id)
        .all()
    ).results

    const therapyRequests = (
      await env.DB.prepare(
        `SELECT id, therapist_id, status, reason, goals, preferred_times, contact_note,
                starts_at, ends_at, price_egp, payment_note, payment_reference, decline_reason,
                paid_at, payment_confirmed_at, created_at, updated_at
         FROM therapy_requests WHERE user_id = ?1 ORDER BY created_at DESC`,
      )
        .bind(user.id)
        .all()
    ).results

    await ensureStudentCode(env, user)

    return json({
      exportedAt: new Date().toISOString(),
      user: {
        ...publicUser(user),
        whatsapp: user.whatsapp ?? null,
        termsAcceptedAt: user.terms_accepted_at ?? null,
        termsVersion: user.terms_version ?? null,
      },
      enrollments: enrollments || [],
      lessonProgress: progress || [],
      feedback: feedback || [],
      therapyRequests: therapyRequests || [],
    })
  }

  /* ---------- admin ---------- */
  if (path.startsWith('/api/admin')) {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.banned === 1) return bannedResponse(env, user)
    if (user.is_admin !== 1) return json({ error: 'Forbidden — admin only.' }, 403)

    // Money dashboard: admin + password step-up (see functions/api/_money.ts).
    if (path === '/api/admin/money' || path.startsWith('/api/admin/money/')) {
      return handleAdminMoney({
        request,
        env,
        path,
        method,
        user: user as typeof user & { session_id: string },
        json,
        readJson: (r) => readJson(r),
        checkRate,
        verifyPassword: (pw, stored, salt) => verifyPassword(pw, stored, salt),
        audit: (action, target, detail) => auditAdmin(env, user.id, action, target, detail),
        proofBytesFromDataUrl,
        plans: PLANS,
      })
    }

    if (path === '/api/admin/users' && method === 'GET') {
      await purgeExpiredBans(env)
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.display_name, u.student_code, u.role, u.is_admin,
                u.banned, u.ban_reason, u.banned_at, u.created_at, u.last_active, u.avatar_url, u.banner_url,
                u.newsletter_opt_in, u.whatsapp,
                t.id AS teacher_id, t.plan, t.plan_started_at, t.plan_expires_at, t.room_status, t.override_unlimited
         FROM users u LEFT JOIN teachers t ON t.user_id = u.id
         ORDER BY u.created_at DESC LIMIT 1000`,
      ).all<Record<string, unknown>>()
      return json(
        (results || []).map((u) => {
          const planDef = u.plan && PLANS[u.plan as RoomPlan['key']] ? PLANS[u.plan as RoomPlan['key']] : null
          const startedAt = (u.plan_started_at as number | null) ?? null
          const expiresAt = effectivePlanExpiresAt(
            u.plan as string | null,
            startedAt,
            (u.plan_expires_at as number | null) ?? null,
          )
          const authorized =
            !!planDef && u.room_status === 'active' && (!expiresAt || expiresAt > Date.now())
          return {
            ...publicUser(u as unknown as UserRow),
            whatsapp: (u.whatsapp as string | null) ?? null,
            teacherRoom: u.teacher_id
              ? {
                  id: u.teacher_id,
                  plan: u.plan,
                  planStartedAt: startedAt,
                  expiresAt,
                  roomStatus: u.room_status,
                  authorized,
                  unlimited: u.override_unlimited === 1,
                }
              : null,
          }
        }),
      )
    }

    if (path === '/api/admin/users/role' && method === 'POST') {
      const body = await readJson<{ email?: string; role?: string }>(request)
      const email = clean(body.email, 200).toLowerCase()
      const role = ['student', 'teacher', 'therapist'].includes(body.role ?? '') ? body.role! : 'student'
      if (!email) return json({ error: 'Enter the email address to update.' }, 400)

      const target = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first<UserRow>()
      if (!target)
        return json({ error: 'No account with that email — ask them to sign up first.' }, 404)

      await env.DB.prepare('UPDATE users SET role = ?1 WHERE id = ?2').bind(role, target.id).run()
      target.role = role
      await ensureStudentCode(env, target)
      await auditAdmin(env, user.id, 'user.role', target.id, `${target.role} -> ${role}`)

      const name =
        target.display_name ||
        [target.first_name, (target as { middle_name?: string | null }).middle_name, target.last_name]
          .filter(Boolean)
          .join(' ') ||
        email.split('@')[0]

      // keep the teachers/therapists tables in sync so each portal has an identity
      if (role === 'teacher') {
        const t = await env.DB.prepare('SELECT id FROM teachers WHERE user_id = ?1').bind(target.id).first()
        if (!t)
          await env.DB.prepare('INSERT INTO teachers (user_id, name, title) VALUES (?1, ?2, ?3)')
            .bind(target.id, name, 'Teacher')
            .run()
      }
      if (role === 'therapist') {
        const t = await env.DB.prepare('SELECT id FROM therapists WHERE user_id = ?1').bind(target.id).first()
        if (!t)
          await env.DB.prepare('INSERT INTO therapists (user_id, name, title) VALUES (?1, ?2, ?3)')
            .bind(target.id, name, 'Psychotherapist')
            .run()
      }
      return json({ ok: true, email, role })
    }

    // admin actions on a user: revoke_session kicks the device immediately
    const userAction = path.match(/^\/api\/admin\/users\/([^/]+)\/action$/)
    if (userAction && method === 'POST') {
      const body = await readJson<{ action?: string; reason?: string; confirmEmail?: string; password?: string }>(request)
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?1 OR email = ?1')
        .bind(decodeURIComponent(userAction[1]).toLowerCase())
        .first<UserRow>()
      if (!target) return json({ error: 'User not found.' }, 404)

      if (body.action === 'revoke_session') {
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(target.id).run()
        await env.DB.prepare('UPDATE users SET active_session = NULL WHERE id = ?1').bind(target.id).run()
        await auditAdmin(env, user.id, 'user.revoke_session', target.id)
        return json({ ok: true, action: 'revoke_session', email: target.email })
      }

      // Until email works (no verified domain) this is how a forgotten password
      // is recovered: the admin sets a password for them — either one they type
      // here, or a generated one-time temporary password to pass on.
      if (body.action === 'reset_password') {
        if (target.is_admin === 1)
          return json({ error: 'Admins change their own password from their profile.' }, 403)
        if (!(await checkRate(env, `admin-reset:${user.id}`, 20, 60 * 60 * 1000)))
          return json({ error: 'Too many password resets. Try again later.' }, 429)
        const chosen = typeof body.password === 'string' ? body.password.trim() : ''
        if (chosen && chosen.length < 8)
          return json({ error: 'The new password must be at least 8 characters.' }, 400)
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
        const bytes = crypto.getRandomValues(new Uint8Array(12))
        const tempPassword = chosen || Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
        const { stored, salt } = await hashPasswordV2(tempPassword, passwordIterations(env))
        await env.DB.batch([
          env.DB.prepare('UPDATE users SET password_hash = ?1, salt = ?2, active_session = NULL WHERE id = ?3').bind(
            stored,
            salt,
            target.id,
          ),
          env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(target.id),
          env.DB.prepare('DELETE FROM password_resets WHERE user_id = ?1').bind(target.id),
          env.DB.prepare('DELETE FROM magic_links WHERE user_id = ?1').bind(target.id),
        ])
        await auditAdmin(env, user.id, 'user.reset_password', target.id)
        return json({ ok: true, action: 'reset_password', email: target.email, tempPassword })
      }

      if (body.action === 'ban') {
        if (target.is_admin === 1) return json({ error: 'Admins cannot be banned.' }, 403)
        const reason = clean(body.reason, 500)
        if (!reason) return json({ error: 'A ban reason is required — the user will see it.' }, 400)
        await env.DB.prepare('UPDATE users SET banned = 1, ban_reason = ?1, banned_at = ?2 WHERE id = ?3')
          .bind(reason, Date.now(), target.id)
          .run()
        // kick every device immediately
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(target.id).run()
        await env.DB.prepare('UPDATE users SET active_session = NULL WHERE id = ?1').bind(target.id).run()
        await auditAdmin(env, user.id, 'user.ban', target.id, reason)
        return json({ ok: true, action: 'ban', email: target.email })
      }

      if (body.action === 'unban') {
        await env.DB.prepare('UPDATE users SET banned = 0, ban_reason = NULL, banned_at = NULL WHERE id = ?1')
          .bind(target.id)
          .run()
        await auditAdmin(env, user.id, 'user.unban', target.id)
        return json({ ok: true, action: 'unban', email: target.email })
      }

      if (body.action === 'delete') {
        if (target.is_admin === 1) return json({ error: 'Admin accounts cannot be deleted.' }, 403)
        if (target.banned !== 1)
          return json({ error: 'Only banned accounts can be permanently deleted.' }, 403)
        if ((body.confirmEmail ?? '').trim().toLowerCase() !== target.email.toLowerCase())
          return json({ error: 'Type the account email to confirm permanent deletion.' }, 400)
        await deleteUserPermanently(env, target)
        await auditAdmin(env, user.id, 'user.delete', target.email)
        return json({ ok: true, action: 'delete', email: target.email })
      }

      return json({ error: 'Unknown action.' }, 400)
    }

    // grant a student access to a course (comp / manual payment)
    const grantEnroll = path.match(/^\/api\/admin\/users\/([^/]+)\/enroll$/)
    if (grantEnroll && method === 'POST') {
      const body = await readJson<{ courseId?: number }>(request)
      const courseId = Number(body.courseId)
      if (!courseId) return json({ error: 'Missing courseId.' }, 400)
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?1 OR email = ?1')
        .bind(decodeURIComponent(grantEnroll[1]).toLowerCase())
        .first<UserRow>()
      if (!target) return json({ error: 'User not found.' }, 404)
      const courseRow = await env.DB.prepare('SELECT teacher_id FROM courses WHERE id = ?1')
        .bind(courseId)
        .first<{ teacher_id: number }>()
      if (!courseRow) return json({ error: 'Course not found.' }, 404)

      if (target.is_admin !== 1) {
        const alreadyWithTeacher = await env.DB.prepare(
          'SELECT 1 AS ok FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?1 AND e.user_id = ?2 LIMIT 1',
        )
          .bind(courseRow.teacher_id, target.id)
          .first<{ ok: number }>()
        if (!alreadyWithTeacher) {
          const cap = await teacherStudentCapacity(env, courseRow.teacher_id)
          if (!cap.unlimited && cap.maxStudents !== null && cap.enrolled >= cap.maxStudents) {
            await logRoomUsage(env, {
              teacherId: courseRow.teacher_id,
              kind: 'limit_block',
              note: `Admin enroll blocked at ${cap.enrolled}/${cap.maxStudents} student cap`,
            })
            return json(
              {
                error: `This teacher has reached their plan student limit (${cap.maxStudents}). Upgrade student range first.`,
              },
              409,
            )
          }
        }
      }

      try {
        await env.DB.prepare('INSERT INTO enrollments (user_id, course_id, price_paid, created_at) VALUES (?1, ?2, 0, ?3)')
          .bind(target.id, courseId, Date.now())
          .run()
        await auditAdmin(env, user.id, 'user.enroll', target.id, String(courseId))
      } catch {
        return json({ error: 'Already enrolled.' }, 409)
      }
      return json({ ok: true })
    }

    // feedback & room-request moderation
    if (path === '/api/admin/feedback' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT f.*, u.email AS user_email, u.display_name AS user_name
         FROM feedback f JOIN users u ON u.id = f.user_id
         ORDER BY (f.status = 'pending') DESC, f.created_at DESC LIMIT 200`,
      ).all<Record<string, unknown>>()
      return json(
        (results || []).map((r) => ({
          id: r.id,
          type: r.type,
          message: r.message,
          teacherName: r.teacher_name,
          headline: r.headline,
          subjects: r.subjects,
          experience: r.experience,
          bio: r.bio,
          avatarUrl: r.avatar_url,
          status: r.status,
          reviewNote: r.review_note,
          createdAt: r.created_at,
          userEmail: r.user_email,
          userName: r.user_name,
        })),
      )
    }

    const reviewMatch = path.match(/^\/api\/admin\/feedback\/(\d+)\/review$/)
    if (reviewMatch && method === 'POST') {
      const body = await readJson<{ action?: string; note?: string }>(request)
      const fb = await env.DB.prepare('SELECT * FROM feedback WHERE id = ?1')
        .bind(Number(reviewMatch[1]))
        .first<{ id: number; user_id: string; type: string; status: string; teacher_name: string | null }>()
      if (!fb) return json({ error: 'Feedback not found.' }, 404)
      if (fb.status !== 'pending') return json({ error: 'Already reviewed.' }, 409)

      if (body.action === 'reject') {
        await env.DB.prepare('UPDATE feedback SET status = ?1, review_note = ?2, reviewed_at = ?3 WHERE id = ?4')
          .bind('rejected', clean(body.note, 500) || null, Date.now(), fb.id)
          .run()
        await auditAdmin(env, user.id, 'feedback.reject', String(fb.id), clean(body.note, 500) || null)
        return json({ ok: true, status: 'rejected' })
      }
      if (body.action === 'approve' && fb.type === 'room_request') {
        // create/refresh the teacher room + grant the role
        const existing = await env.DB.prepare('SELECT id FROM teachers WHERE user_id = ?1').bind(fb.user_id).first()
        if (!existing)
          await env.DB.prepare('INSERT INTO teachers (user_id, name, title, bio, subjects) VALUES (?1, ?2, ?3, ?4, ?5)')
            .bind(fb.user_id, fb.teacher_name || 'Teacher', clean(body.note, 160) || 'Teacher', null, null)
            .run()
        await env.DB.prepare("UPDATE users SET role = 'teacher' WHERE id = ?1").bind(fb.user_id).run()
        await env.DB.prepare('UPDATE feedback SET status = ?1, review_note = ?2, reviewed_at = ?3 WHERE id = ?4')
          .bind('approved', clean(body.note, 500) || null, Date.now(), fb.id)
          .run()
        await auditAdmin(env, user.id, 'feedback.approve_room', String(fb.id), fb.user_id)
        return json({ ok: true, status: 'approved' })
      }
      if (body.action === 'approve') {
        await env.DB.prepare('UPDATE feedback SET status = ?1, review_note = ?2, reviewed_at = ?3 WHERE id = ?4')
          .bind('approved', clean(body.note, 500) || null, Date.now(), fb.id)
          .run()
        await auditAdmin(env, user.id, 'feedback.approve', String(fb.id))
        return json({ ok: true, status: 'approved' })
      }
      return json({ error: 'Unknown action.' }, 400)
    }

    // Courses waiting for admin verification (new teacher course requests).
    if (path === '/api/admin/course-requests' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `${COURSE_SELECT} WHERE COALESCE(c.status, 'approved') = 'pending'
         ORDER BY COALESCE(c.submitted_at, c.created_at) ASC, c.id ASC LIMIT 200`,
      ).all<CourseRow>()
      return json((results || []).map((r) => mapCourse(r, undefined, true)))
    }

    const reviewCourseMatch = path.match(/^\/api\/admin\/courses\/(\d+)\/review$/)
    if (reviewCourseMatch && method === 'POST') {
      const courseId = Number(reviewCourseMatch[1])
      const body = await readJson<{ action?: string; note?: string }>(request)
      const action = body.action === 'approve' || body.action === 'reject' ? body.action : null
      if (!action) return json({ error: 'Action must be approve or reject.' }, 400)
      const row = await env.DB.prepare(
        `SELECT c.id, c.name, COALESCE(c.status, 'approved') AS status, t.user_id AS teacher_user_id
         FROM courses c JOIN teachers t ON t.id = c.teacher_id WHERE c.id = ?1`,
      )
        .bind(courseId)
        .first<{ id: number; name: string; status: string; teacher_user_id: string | null }>()
      if (!row) return json({ error: 'Course not found.' }, 404)
      if (row.status !== 'pending') return json({ error: 'This course is not waiting for review.' }, 409)
      const note = clean(body.note, 500) || null
      const nextStatus = action === 'approve' ? 'approved' : 'rejected'
      const now = Date.now()
      await env.DB.prepare(
        'UPDATE courses SET status = ?1, approval_note = ?2, reviewed_at = ?3, reviewed_by = ?4 WHERE id = ?5',
      )
        .bind(nextStatus, note, now, user.id, courseId)
        .run()
      await auditAdmin(env, user.id, action === 'approve' ? 'course.approve' : 'course.reject', String(courseId), note)
      if (row.teacher_user_id) {
        await createNotification(
          env,
          row.teacher_user_id,
          'course_review',
          nextStatus === 'approved' ? `Course approved: ${row.name}` : `Course needs changes: ${row.name}`,
          nextStatus === 'approved'
            ? 'Your course is now published and visible to students.'
            : note || 'The admin rejected this course. Edit it in Overview to resubmit.',
          '/teacher',
          now,
        ).catch(() => {})
      }
      return json({ ok: true, status: nextStatus })
    }

    // All courses with their current teacher — used by the admin assignment UI.
    if (path === '/api/admin/courses' && method === 'GET') {
      const { results } = await env.DB.prepare(`${COURSE_SELECT} ORDER BY c.created_at DESC, c.id DESC`).all<CourseRow>()
      const { results: counts } = await env.DB.prepare(
        'SELECT course_id, COUNT(*) AS n FROM enrollments GROUP BY course_id',
      ).all<{ course_id: number; n: number }>()
      const students = new Map((counts || []).map((r) => [r.course_id, r.n]))
      const { results: created } = await env.DB.prepare('SELECT id, created_at FROM courses').all<{ id: number; created_at: number }>()
      const createdAt = new Map((created || []).map((r) => [r.id, r.created_at]))
      return json(
        (results || []).map((r) => ({
          ...mapCourse(r, undefined, true),
          studentCount: students.get(r.id) ?? 0,
          createdAt: createdAt.get(r.id) ?? null,
        })),
      )
    }

    // Create a course from the Admin Center. Admins bypass room plan limits, but
    // the course still belongs to a real teacher room so it shows up everywhere.
    if (path === '/api/admin/courses' && method === 'POST') {
      const body = await readJson<{
        teacherId?: unknown
        name?: string
        subject?: string
        subjectCode?: string
        board?: string
        level?: string
        examSession?: string
        price?: number
        installments?: number
        installmentIntervalDays?: number
        installmentAmounts?: unknown
        description?: string
        bannerUrl?: string | null
      }>(request)
      const teacherId = Number(body.teacherId)
      if (!Number.isSafeInteger(teacherId) || teacherId <= 0)
        return json({ error: 'Choose a valid teacher.' }, 400)

      const teacher = await env.DB.prepare(
        'SELECT id, name, instapay_link_enc FROM teachers WHERE id = ?1',
      )
        .bind(teacherId)
        .first<{ id: number; name: string; instapay_link_enc: string | null }>()
      if (!teacher) return json({ error: 'Teacher room not found.' }, 404)

      const name = clean(body.name, 120)
      const subject = clean(body.subject, 60)
      const subjectCode = clean(body.subjectCode, 30)
      const board = clean(body.board, 40)
      const level = clean(body.level, 60)
      if (!name || !subject || !level)
        return json({ error: 'Name, subject and level are required.' }, 400)
      const examSession = clean(body.examSession, 40) || null
      const sessionError = examSessionError(board, examSession)
      if (sessionError) return json({ error: sessionError }, 400)
      const terms = parseCoursePaymentTerms(
        body.price,
        body.installments,
        body.installmentIntervalDays,
        body.installmentAmounts,
      )
      if (terms.error) return json({ error: terms.error }, 400)
      if (terms.price && !teacher.instapay_link_enc)
        return json(
          {
            error: `${teacher.name} has not saved an InstaPay payment link yet, so a paid course cannot be published.`,
            instapayRequired: true,
          },
          409,
        )

      const bannerUrl = newCourseBanner(body.bannerUrl, subjectCode || null)
      const now = Date.now()
      const res = await env.DB.prepare(
        `INSERT INTO courses
           (teacher_id, name, subject, subject_code, board, level, exam_session, price, installments,
            installment_interval_days, installment_amounts_minor, description, banner_url, status,
            submitted_at, reviewed_at, reviewed_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'approved', ?14, ?14, ?15, ?14)`,
      )
        .bind(
          teacherId,
          name,
          subject,
          subjectCode || null,
          board || null,
          level,
          examSession,
          terms.price,
          terms.installments,
          terms.intervalDays,
          terms.installments > 1 ? JSON.stringify(terms.amountsMinor) : null,
          clean(body.description, 1000) || null,
          bannerUrl,
          now,
          user.id,
        )
        .run()
      await auditAdmin(env, user.id, 'course.create', String(res.meta.last_row_id), String(teacherId))
      await fillTeacherProfileDefaults(env, teacherId, subjectCode || null).catch((err) => {
        console.error('Default profile banner failed:', err)
      })
      return json({ ok: true, id: res.meta.last_row_id, teacherId, teacherName: teacher.name })
    }

    // Assign one or many courses to a teacher. Courses keep their lessons and
    // enrollments; only the owning teacher room changes.
    const adminCourse = path.match(/^\/api\/admin\/courses\/(\d+)$/)
    if (adminCourse && (method === 'PUT' || method === 'DELETE')) {
      const courseId = Number(adminCourse[1])
      const row = await env.DB.prepare(
        'SELECT c.id, t.name AS teacher_name, t.instapay_link_enc FROM courses c JOIN teachers t ON t.id = c.teacher_id WHERE c.id = ?1',
      )
        .bind(courseId)
        .first<{ id: number; teacher_name: string; instapay_link_enc: string | null }>()
      if (!row) return json({ error: 'Course not found.' }, 404)
      if (method === 'PUT') {
        const res = await saveCourseEdits(env, courseId, await readJson<CourseEditBody>(request), {
          name: row.teacher_name,
          hasInstapay: !!row.instapay_link_enc,
        })
        if ('error' in res) return json({ error: res.error, instapayRequired: res.instapayRequired }, res.status)
        await auditAdmin(env, user.id, 'course.update', String(courseId))
        return json({ ok: true })
      }
      const res = await deleteCourseSafely(env, courseId)
      if ('error' in res) return json({ error: res.error }, res.status)
      await auditAdmin(env, user.id, 'course.delete', String(courseId), 'name' in res ? res.name : null)
      return json({ ok: true })
    }

    if (path === '/api/admin/courses/assign' && method === 'POST') {
      const body = await readJson<{ courseIds?: unknown; teacherId?: unknown }>(request)
      const teacherId = Number(body.teacherId)
      const courseIds = Array.isArray(body.courseIds)
        ? [...new Set(body.courseIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
        : []
      if (!Number.isSafeInteger(teacherId) || teacherId <= 0)
        return json({ error: 'Choose a valid teacher.' }, 400)
      if (courseIds.length === 0 || courseIds.length > 200)
        return json({ error: 'Choose at least one course.' }, 400)

      const teacher = await env.DB.prepare('SELECT id, name FROM teachers WHERE id = ?1')
        .bind(teacherId)
        .first<{ id: number; name: string }>()
      if (!teacher) return json({ error: 'Teacher room not found.' }, 404)

      const placeholders = courseIds.map((_, index) => `?${index + 1}`).join(', ')
      const { results } = await env.DB.prepare(`SELECT id FROM courses WHERE id IN (${placeholders})`)
        .bind(...courseIds)
        .all<{ id: number }>()
      const found = new Set((results || []).map((row) => row.id))
      const missing = courseIds.filter((id) => !found.has(id))
      if (missing.length) return json({ error: `Course not found: ${missing.join(', ')}` }, 404)

      await env.DB.batch(
        courseIds.map((id) =>
          env.DB.prepare('UPDATE courses SET teacher_id = ?1 WHERE id = ?2').bind(teacherId, id),
        ),
      )
      await auditAdmin(env, user.id, 'course.assign', courseIds.join(','), String(teacherId))
      return json({
        ok: true,
        teacherId,
        teacherName: teacher.name,
        updated: courseIds.length,
        courseIds,
      })
    }

    // rooms overview: teacher rows + plan + usage
    if (path === '/api/admin/teachers' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT t.id, t.name, t.plan, t.plan_started_at, t.room_status, u.email AS user_email,
                (SELECT COUNT(*) FROM courses c WHERE c.teacher_id = t.id) AS courses,
                (SELECT COUNT(*) FROM lessons l JOIN courses c2 ON c2.id = l.course_id WHERE c2.teacher_id = t.id) AS lessons
         FROM teachers t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id`,
      ).all<Record<string, unknown>>()
      return json(
        (results || []).map((r) => ({
          id: r.id,
          name: r.name,
          email: r.user_email,
          plan: r.plan,
          planStartedAt: r.plan_started_at,
          roomStatus: r.room_status,
          usage: { courses: r.courses, lessons: r.lessons },
        })),
      )
    }

    const teacherPlan = path.match(/^\/api\/admin\/teachers\/(\d+)\/plan$/)
    if (teacherPlan && method === 'POST') {
      const body = await readJson<{
        plan?: string
        roomStatus?: string
        conferenceMode?: string
        studentTier?: string
      }>(request)
      const teacherId = Number(teacherPlan[1])
      if (body.plan !== undefined) {
        if (!PLANS[body.plan as RoomPlan['key']]) return json({ error: 'Unknown plan.' }, 400)
        const existing = await env.DB.prepare(
          "SELECT plan, COALESCE(conference_mode, 'empirica') AS conference_mode, student_tier, plan_started_at, plan_expires_at, room_status FROM teachers WHERE id = ?1",
        )
          .bind(teacherId)
          .first<{
            plan: string | null
            conference_mode: string | null
            student_tier: string | null
            plan_started_at: number | null
            plan_expires_at: number | null
            room_status: string
          }>()
        const now = Date.now()
        const targetMode = normalizeConferenceMode(body.conferenceMode ?? existing?.conference_mode)
        const targetTier = normalizeStudentTier(body.studentTier ?? existing?.student_tier)
        const activation = computePlanActivation({
          planKey: body.plan,
          studentTier: targetTier,
          conferenceMode: targetMode,
          now,
          currentPlanKey: existing?.plan ?? null,
          currentExpiresAt: effectivePlanExpiresAt(
            existing?.plan,
            existing?.plan_started_at,
            existing?.plan_expires_at,
          ),
          currentRoomStatus: existing?.room_status ?? null,
        })
        await env.DB.prepare(
          'UPDATE teachers SET plan = ?1, conference_mode = ?2, student_tier = ?3, plan_started_at = ?4, plan_expires_at = ?5 WHERE id = ?6',
        )
          .bind(body.plan, targetMode, targetTier, now, activation.targetExpiresAt, teacherId)
          .run()
        await env.DB.prepare(
          'INSERT INTO teacher_plan_history (teacher_id, plan, conference_mode, student_tier, started_at, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
        )
          .bind(teacherId, body.plan, targetMode, targetTier, now, activation.targetExpiresAt, now)
          .run()
      } else if (body.conferenceMode !== undefined) {
        const targetMode = normalizeConferenceMode(body.conferenceMode)
        await env.DB.prepare('UPDATE teachers SET conference_mode = ?1 WHERE id = ?2')
          .bind(targetMode, teacherId)
          .run()
      }
      if (body.roomStatus !== undefined) {
        if (!['active', 'suspended'].includes(body.roomStatus)) return json({ error: 'Bad status.' }, 400)
        await env.DB.prepare('UPDATE teachers SET room_status = ?1 WHERE id = ?2')
          .bind(body.roomStatus, teacherId)
          .run()
      }
      // An active paid plan is money received by the platform.
      await ledgerPlanPayment(env, teacherId, PLANS, user.id)
      await auditAdmin(
        env,
        user.id,
        'teacher.plan',
        String(teacherId),
        [body.plan ? `plan=${body.plan}` : '', body.roomStatus ? `status=${body.roomStatus}` : '']
          .filter(Boolean)
          .join(' '),
      )
      return json({ ok: true })
    }

    // full teacher/room detail for the admin drawer
    const teacherDetail = path.match(/^\/api\/admin\/teachers\/(\d+)$/)
    if (teacherDetail && method === 'GET') {
      const t = await env.DB.prepare(
        `SELECT t.*, u.email AS user_email, u.display_name AS user_name, u.avatar_url,
                u.first_name, u.last_name
         FROM teachers t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ?1`,
      )
        .bind(Number(teacherDetail[1]))
        .first<Record<string, unknown>>()
      if (!t) return json({ error: 'Teacher room not found.' }, 404)

      const unlimited = t.override_unlimited === 1
      const confMode = normalizeConferenceMode(t.conference_mode as string | null)
      const tierKey = normalizeStudentTier(t.student_tier as string | null)
      const planDef =
        t.plan && PLAN_ORDER.includes(String(t.plan))
          ? calculatePlanQuote(String(t.plan), tierKey, confMode)
          : null
      const startedAt = (t.plan_started_at as number | null) ?? null
      const expiresAt = effectivePlanExpiresAt(
        t.plan as string | null,
        startedAt,
        (t.plan_expires_at as number | null) ?? null,
      )
      const authorized =
        !!planDef && t.room_status === 'active' && (!expiresAt || expiresAt > Date.now())

      const courses = await env.DB.prepare(
        `SELECT c.id, c.name, c.subject, c.level, c.price, c.created_at,
                (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS student_count
         FROM courses c WHERE c.teacher_id = ?1 ORDER BY c.created_at DESC`,
      )
        .bind(Number(teacherDetail[1]))
        .all<Record<string, unknown>>()
      const courseRows = (courses.results || []).map((r) => ({
        id: r.id,
        name: r.name,
        subject: r.subject,
        level: r.level,
        price: r.price,
        lessonCount: r.lesson_count,
        studentCount: r.student_count,
        createdAt: r.created_at,
      }))

      const videoRows = await env.DB.prepare(
        `SELECT l.id, l.title, c.name AS course_name,
                (l.storage_path IS NOT NULL) AS hosted
         FROM lessons l JOIN courses c ON c.id = l.course_id
         WHERE c.teacher_id = ?1 ORDER BY l.created_at DESC LIMIT 200`,
      )
        .bind(Number(teacherDetail[1]))
        .all<Record<string, unknown>>()

      const sessionRows = await env.DB.prepare(
        'SELECT id, title, starts_at, ends_at FROM teacher_sessions WHERE teacher_id = ?1 ORDER BY starts_at DESC LIMIT 100',
      )
        .bind(Number(teacherDetail[1]))
        .all<Record<string, unknown>>()

      const history = await env.DB.prepare(
        'SELECT plan, started_at, created_at FROM teacher_plan_history WHERE teacher_id = ?1 ORDER BY created_at DESC LIMIT 50',
      )
        .bind(Number(teacherDetail[1]))
        .all<Record<string, unknown>>()

      const lessonCount = (videoRows.results || []).length
      const hostedCount = (videoRows.results || []).filter((v) => v.hosted === 1).length
      const maxCourses = unlimited ? null : ((t.override_max_courses as number | null) ?? planDef?.maxCourses ?? 0)
      const maxLessons = unlimited ? null : ((t.override_max_lessons as number | null) ?? planDef?.maxLessons ?? 0)
      const maxSessions =
        unlimited || confMode === 'external'
          ? null
          : ((t.override_max_sessions as number | null) ?? planDef?.maxOnlineSessions ?? 0)
      const maxStudents = unlimited ? null : (planDef?.maxStudents ?? 0)

      return json({
        id: t.id,
        name: t.name,
        title: t.title,
        bio: t.bio,
        subjects: t.subjects,
        email: t.user_email,
        userName: t.user_name,
        avatarUrl: t.avatar_url,
        roomStatus: t.room_status,
        conferenceMode: confMode,
        studentTier: t.student_tier || 's15',
        authorized,
        unlimited,
        plan: planDef
          ? {
              key: planDef.key,
              conferenceMode: confMode,
              label: planDef.label,
              studentTier: planDef.studentTier,
              studentTierLabel: planDef.studentTierLabel,
              maxStudents: planDef.maxStudents,
              maxVideoQuality: unlimited ? '1080p' : planDef.maxVideoQuality,
              priceEgp: planDef.priceEgp,
              days: planDef.days,
              startedAt,
              expiresAt,
              active: authorized,
            }
          : null,
        limits: { maxStudents, maxCourses, maxLessons, maxOnlineSessions: maxSessions },
        overrides: {
          unlimited,
          maxCourses: t.override_max_courses,
          maxLessons: t.override_max_lessons,
          maxSessions: t.override_max_sessions,
        },
        usage: {
          courses: courseRows.length,
          lessons: lessonCount,
          hostedVideos: hostedCount,
          sessions: (sessionRows.results || []).length,
        },
        courses: courseRows,
        videos: (videoRows.results || []).map((v) => ({
          id: v.id,
          title: v.title,
          courseName: v.course_name,
          hosted: v.hosted === 1,
        })),
        sessions: (sessionRows.results || []).map((r) => ({
          id: r.id,
          title: r.title,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
        })),
        planHistory: (history.results || []).map((r: Record<string, unknown>) => ({
          plan: r.plan,
          startedAt: r.started_at,
          createdAt: r.created_at,
        })),
      })
    }

    // admin overrides: unlimited, or custom limits (null clears an override)
    const teacherLimits = path.match(/^\/api\/admin\/teachers\/(\d+)\/limits$/)
    if (teacherLimits && method === 'POST') {
      const body = await readJson<{
        unlimited?: boolean
        maxCourses?: number | null
        maxLessons?: number | null
        maxSessions?: number | null
      }>(request)
      const id = Number(teacherLimits[1])
      const normalize = (v: number | null | undefined) => {
        if (v === null || v === undefined) return null
        const n = Math.floor(Number(v))
        if (!Number.isFinite(n) || n < 0) return null
        return n
      }
      await env.DB.prepare(
        `UPDATE teachers SET override_unlimited = ?1, override_max_courses = ?2,
                override_max_lessons = ?3, override_max_sessions = ?4 WHERE id = ?5`,
      )
        .bind(
          body.unlimited ? 1 : 0,
          normalize(body.maxCourses),
          normalize(body.maxLessons),
          normalize(body.maxSessions),
          id,
        )
        .run()
      await auditAdmin(env, user.id, 'teacher.limits', String(id), JSON.stringify(body))
      return json({ ok: true })
    }

    // register an encoded HLS video on a lesson (admin runs the ingest pipeline)
    const lessonVideo = path.match(/^\/api\/admin\/lessons\/(\d+)\/video$/)
    if (lessonVideo && method === 'POST') {
      const lessonIdNum = Number(lessonVideo[1])
      const body = await readJson<{
        storagePath?: string
        keyHex?: string
        sourceHeight?: number
        maxHeight?: number
        sizeBytes?: number
      }>(request)
      const storagePath = clean(body.storagePath, 300)
      const keyHex = (body.keyHex ?? '').trim()
      if (!storagePath || !/^[0-9a-fA-F]{32}$/.test(keyHex))
        return json({ error: 'storagePath and a 32-char hex AES-128 key are required.' }, 400)
      const lessonOwner = await env.DB.prepare(
        `SELECT t.id AS teacher_id, t.plan, t.student_tier, t.override_unlimited
         FROM lessons l
         JOIN courses c ON c.id = l.course_id
         JOIN teachers t ON t.id = c.teacher_id
         WHERE l.id = ?1`,
      )
        .bind(lessonIdNum)
        .first<{ teacher_id: number; plan: string | null; student_tier: string | null; override_unlimited: number | null }>()
      if (!lessonOwner) return json({ error: 'Lesson not found.' }, 404)

      const keyEnc = await encryptAtRest(env, keyHex.toLowerCase())
      if (!keyEnc) return json({ error: 'TOKEN_ENC_KEY secret is not configured.' }, 500)

      const unlimited = lessonOwner.override_unlimited === 1
      const planQuote = calculatePlanQuote(
        PLAN_ORDER.includes(lessonOwner.plan || '') ? lessonOwner.plan! : 'free',
        normalizeStudentTier(lessonOwner.student_tier),
      )
      const sourceHeight = Number.isFinite(Number(body.sourceHeight)) && Number(body.sourceHeight) > 0
        ? Math.round(Number(body.sourceHeight))
        : null
      const reqMaxHeight = Number.isFinite(Number(body.maxHeight)) && Number(body.maxHeight) > 0
        ? Math.round(Number(body.maxHeight))
        : planQuote.maxHeight
      const enforcedMaxHeight = unlimited ? (sourceHeight || reqMaxHeight) : Math.min(reqMaxHeight, planQuote.maxHeight)
      const sizeBytes = Number.isFinite(Number(body.sizeBytes)) && Number(body.sizeBytes) > 0
        ? Math.round(Number(body.sizeBytes))
        : null

      await env.DB.prepare(
        'UPDATE lessons SET storage_path = ?1, video_key_enc = ?2, max_height = ?3, source_height = ?4, size_bytes = ?5 WHERE id = ?6',
      )
        .bind(storagePath, keyEnc, enforcedMaxHeight, sourceHeight, sizeBytes, lessonIdNum)
        .run()

      if (sizeBytes) {
        await logRoomUsage(env, {
          teacherId: lessonOwner.teacher_id,
          kind: 'r2_upload',
          bytesEstimated: sizeBytes,
          quality: `${enforcedMaxHeight}p`,
          note: `HLS upload ${storagePath}`,
        })
      }
      if (sourceHeight && sourceHeight > enforcedMaxHeight) {
        await logRoomUsage(env, {
          teacherId: lessonOwner.teacher_id,
          kind: 'downscale_lesson',
          quality: `${enforcedMaxHeight}p`,
          note: `Admin HLS cap: ${sourceHeight}p → ${enforcedMaxHeight}p`,
        })
      }

      await auditAdmin(env, user.id, 'lesson.video', String(lessonIdNum), storagePath)
      return json({
        ok: true,
        maxHeight: enforcedMaxHeight,
        sourceHeight,
        downscaled: !!(sourceHeight && sourceHeight > enforcedMaxHeight),
      })
    }

    // announcements / email broadcast via Resend
    if (path === '/api/admin/announcements/subscribers-count' && method === 'GET') {
      const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE newsletter_opt_in = 1').first<{ count: number }>()
      return json({ count: row?.count ?? 0 })
    }

    if (path === '/api/admin/announcements' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50').all()
      return json(results || [])
    }

    if (path === '/api/admin/announcements/broadcast' && method === 'POST') {
      const body = await readJson<{
        subject?: string
        bannerUrl?: string
        description?: string
        actionText?: string
        actionUrl?: string
      }>(request)

      const subject = clean(body.subject, 200)
      const description = typeof body.description === 'string' ? body.description.trim() : ''
      const bannerUrl = typeof body.bannerUrl === 'string' ? body.bannerUrl.trim() : null
      const actionText = body.actionText ? clean(body.actionText, 60) : null
      const actionUrl = body.actionUrl ? clean(body.actionUrl, 500) : null

      if (!subject || !description) {
        return json({ error: 'Subject and description are required.' }, 400)
      }

      // Fetch subscribed user emails. Cap the blast size so one request cannot
      // trigger an unbounded number of outbound emails.
      const { results: users } = await env.DB.prepare(
        'SELECT email FROM users WHERE newsletter_opt_in = 1 ORDER BY created_at DESC LIMIT 5000',
      ).all<{ email: string }>()

      const emails = (users || []).map((u) => u.email).filter(Boolean)
      const broadcastResult = await sendResendBroadcast(
        env,
        emails,
        subject,
        bannerUrl,
        description,
        actionText,
        actionUrl,
      )

      const announcementId = 'ann-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)
      await env.DB.prepare(
        `INSERT INTO announcements (id, subject, banner_url, description, action_text, action_url, recipient_count, sent_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
        .bind(
          announcementId,
          subject,
          bannerUrl,
          description,
          actionText,
          actionUrl,
          emails.length,
          user.id,
          Date.now(),
        )
        .run()
      await auditAdmin(
        env,
        user.id,
        'announcement.broadcast',
        announcementId,
        `${emails.length} recipients`,
      )

      return json({
        ok: true,
        announcementId,
        recipientCount: emails.length,
        delivered: broadcastResult.sent,
        errors: broadcastResult.errors,
      })
    }

    if (path.startsWith('/api/admin/room-payments')) {
      const handled = await handleAdminRoomSubscriptionRoute(
        buildRoomSubDeps(request, env, path, method, user),
      )
      if (handled) return handled
    }

      return json({ error: 'Not found' }, 404)
  }

  /* ---------- everything below needs a login ---------- */
  const user = await userFromRequest(env, request)
  if (!user) return json({ error: 'Unauthorized' }, 401)
  if (user.banned === 1) return bannedResponse(env, user)
  if (
    mutating &&
    !isBoardAssetUpload(path, method) &&
    !isBoardMediaCall(path, method) &&
    !isLiveMediaCall(path, method) &&
    !(await checkRate(env, `write:user:${user.id}`, 90, 60 * 1000))
  ) {
    return json({ error: 'You are sending requests too quickly. Please slow down.' }, 429)
  }
  const teacher = user.role === 'teacher' || user.is_admin === 1

  /* ---------- invite links (any signed-in account may ask to join one session) ---------- */
  if (path === '/api/invites/redeem' && method === 'POST') {
    const secret = inviteSecret(env)
    if (!secret) return json({ error: 'Invite links are not available on this server.' }, 503)
    const body = await readJson<{ kind?: string; id?: unknown; room?: string; token?: string }>(request, 4_000)
    let scope: string | null = null
    let path_: string | null = null
    if (body.kind === 'board') {
      const id = Number(body.id)
      if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'This invite link is not valid.' }, 400)
      const b = await env.DB.prepare(
        `SELECT ts.id, t.user_id AS teacher_user_id, t.room_status FROM teacher_sessions ts
         JOIN teachers t ON t.id = ts.teacher_id WHERE ts.id = ?1 AND ts.kind = 'board'`,
      )
        .bind(id)
        .first<{ id: number; teacher_user_id: string | null; room_status: string }>()
      if (!b || b.room_status !== 'active') return json({ error: 'This session is no longer available.' }, 404)
      path_ = `/board/${id}`
      if (b.teacher_user_id === user.id) return json({ ok: true, path: path_ })
      scope = `board:${id}`
    } else if (body.kind === 'live') {
      const teacherId = Number(body.id) || liveTeacherRoomId(typeof body.room === 'string' ? body.room : '') || 0
      const t = await env.DB.prepare('SELECT id, user_id, room_status FROM teachers WHERE id = ?1')
        .bind(teacherId)
        .first<{ id: number; user_id: string | null; room_status: string }>()
      if (!t || t.room_status !== 'active') return json({ error: 'This class is no longer available.' }, 404)
      path_ = `/live/student/${liveRoomName(t.id)}`
      if (t.user_id === user.id) return json({ ok: true, path: '/live/teacher' })
      scope = `live:${t.id}`
    } else return json({ error: 'This invite link is not valid.' }, 400)

    const current = await env.DB.prepare('SELECT nonce FROM session_invites WHERE scope = ?1')
      .bind(scope)
      .first<{ nonce: string }>()
      .catch(() => null)
    const check = current
      ? await verifyInvite(secret, scope, current.nonce, String(body.token || ''))
      : ({ ok: false, reason: 'invalid' } as const)
    if (!('expMs' in check)) {
      const reason = 'reason' in check ? check.reason : 'invalid'
      // Failed attempts are limited per account (tokens are 256-bit; this just stops noise).
      if (!(await checkRate(env, `invite-fail:user:${user.id}`, 20, 60 * 60 * 1000)))
        return json({ error: 'Too many invalid invite links. Try again later.' }, 429)
      return json(
        {
          error:
            reason === 'expired'
              ? 'This invite link has expired. Ask your teacher for a new one.'
              : 'This invite link is not valid any more. Ask your teacher for a new one.',
          code: `invite_${reason}`,
        },
        403,
      )
    }
    await grantInvite(env, scope, user.id, current!.nonce, body.kind === 'live' ? Date.now() + LIVE_GRANT_TTL_MS : null)
    await auditAdmin(env, user.id, 'invite.redeem', scope)
    return json({ ok: true, path: path_ })
  }

  /* ---------- board sessions (realtime teacher writing board) ---------- */
  if (path.startsWith('/api/boards/')) {
    const lk = liveKitConfig(env)
    return handleBoardRoute({
      request,
      env,
      path,
      method,
      user,
      json,
      checkRate,
      sameOrigin,
      livekit: {
        wsUrl: lk ? lk.wsUrl : null,
        sign: (identity, grant, opts) => signLiveKitJwt(env, identity, grant, opts),
        roomApi: (m, body, grant) => livekitRoomApi(env, m, body, grant),
      },
    })
  }

  /* ---------- live classroom (provider-neutral; Cloudflare Realtime) ---------- */
  if (path.startsWith('/api/live/')) {
    return handleLiveRoute({
      request,
      env,
      path,
      method,
      url,
      user,
      teacher,
      json,
      checkRate,
      sameOrigin,
      clean,
      readJson,
      aliasFor,
      liveTeacherRow: (userId) => liveTeacherRow(env, userId),
      studentRoomAccess: (userId, roomName) => studentRoomAccess(env, userId, roomName),
      liveIdentity,
      liveRoomName,
      isTeacherInRoom: (roomName, teacherUserId) => isTeacherInRoom(env, roomName, teacherUserId),
      logRoomUsage: (entry) => logRoomUsage(env, entry),
      auditAdmin: (actorId, action, target) => auditAdmin(env, actorId, action, target),
      reapAbandonedSessions: (teacherId) => reapAbandonedSessions(env, teacherId),
      effectivePlanExpiresAt,
      livekitReady: !!liveKitConfig(env),
    })
  }

  /* ---------- live classroom (LiveKit) ---------- */
  /** Teacher-only diagnostic. Never returns the URL path, key, or secret. */
  if (path === '/api/livekit/diagnose' && method === 'GET') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const cfg = liveKitConfig(env)
    if (!cfg) {
      const missing = [
        !cleanEnvValue(env.LIVEKIT_URL) && 'LIVEKIT_URL',
        !cleanEnvValue(env.LIVEKIT_API_KEY) && 'LIVEKIT_API_KEY',
        !cleanEnvValue(env.LIVEKIT_API_SECRET) && 'LIVEKIT_API_SECRET',
      ].filter(Boolean)
      return json({ configured: false, missing }, 503)
    }

    try {
      const host = new URL(cfg.httpUrl).host
      const serverToken = await signLiveKitJwt(env, 'empirica-diagnose', { roomList: true }, { ttlSeconds: 60 })
      const response = await fetch(`${cfg.httpUrl}/twirp/livekit.RoomService/ListRooms`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${serverToken}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: '{}',
      })
      const detail = (await response.text()).slice(0, 240)
      return json({
        configured: true,
        host,
        status: response.status,
        livekit: response.ok ? 'ok' : 'rejected',
        detail: response.ok ? undefined : detail,
      })
    } catch (err) {
      return json(
        {
          configured: true,
          host: (() => {
            try {
              return new URL(cfg.httpUrl).host
            } catch {
              return null
            }
          })(),
          livekit: 'unreachable',
          error: err instanceof Error ? err.message : 'Could not reach LiveKit.',
        },
        502,
      )
    }
  }

  /** Student: ask the teacher to let me into the room. No LiveKit token is
   *  issued here; the student polls /join-status until the teacher accepts. */
  if (path === '/api/livekit/join-request' && method === 'POST') {
    if (teacher) return json({ error: 'Teachers do not need to request access.' }, 403)
    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
    if (!(await checkRate(env, `livekit-join:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many join requests. Wait a moment.' }, 429)

    const body = await readJson<{ roomName?: string }>(request)
    const roomName = clean(body.roomName, 80)
    const access = await studentRoomAccess(env, user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)

    const now = Date.now()
    const existing = await env.DB.prepare(
      'SELECT status, expires_at FROM live_join_requests WHERE room_name = ?1 AND user_id = ?2',
    )
      .bind(roomName, user.id)
      .first<{ status: string; expires_at: number }>()
    const teacherPresent = await isTeacherInRoom(env, roomName, access.teacherUserId)

    if (existing?.status === 'approved' && existing.expires_at > now) {
      return json({
        status: 'approved',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
        requestedAt: now,
      })
    }
    if (existing?.status === 'pending' && existing.expires_at > now) {
      return json({
        status: 'pending',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
        requestedAt: now,
      })
    }

    const identity = await liveIdentity('student', user.id)
    await env.DB.prepare(
      `INSERT INTO live_join_requests
         (room_name, user_id, identity, teacher_id, status, requested_at, decided_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, 'pending', ?5, NULL, ?6)
       ON CONFLICT(room_name, user_id) DO UPDATE SET
         identity = excluded.identity,
         teacher_id = excluded.teacher_id,
         status = 'pending',
         requested_at = excluded.requested_at,
         decided_at = NULL,
         expires_at = excluded.expires_at`,
    )
      .bind(roomName, user.id, identity, access.teacherId, now, now + LIVE_JOIN_PENDING_TTL)
      .run()

    try {
      const dayKey = new Date(now).toISOString().slice(0, 10)
      await env.DB.prepare(
        `INSERT INTO student_session_attendance (user_id, session_key, kind, title, attended_at)
         VALUES (?1, ?2, 'live', ?3, ?4)
         ON CONFLICT (user_id, session_key) DO NOTHING`,
      )
        .bind(user.id, `lk-${roomName}-${dayKey}`, access.teacherName, now)
        .run()
    } catch {
      /* non-fatal */
    }

    return json({
      status: 'pending',
      teacherPresent,
      roomName,
      teacherName: access.teacherName,
      requestedAt: now,
    })
  }

  /** Student: poll the waiting room. Approved + teacher present returns a token. */
  if (path === '/api/livekit/join-status' && method === 'GET') {
    if (teacher) return json({ error: 'Forbidden — students only.' }, 403)
    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)

    const roomName = clean(url.searchParams.get('roomName'), 80)
    const access = await studentRoomAccess(env, user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)

    const now = Date.now()
    const row = await env.DB.prepare(
      'SELECT status, requested_at, expires_at FROM live_join_requests WHERE room_name = ?1 AND user_id = ?2',
    )
      .bind(roomName, user.id)
      .first<{ status: string; requested_at: number; expires_at: number }>()
    const teacherPresent = await isTeacherInRoom(env, roomName, access.teacherUserId)

    if (!row)
      return json({
        status: 'none',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
      })
    if (row.expires_at <= now) {
      return json({
        status: 'expired',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
      })
    }
    if (row.status === 'declined') {
      return json({
        status: 'declined',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
      })
    }
    if (row.status !== 'approved') {
      return json({
        status: 'pending',
        teacherPresent,
        roomName,
        teacherName: access.teacherName,
        requestedAt: row.requested_at,
      })
    }
    if (!teacherPresent) {
      return json({
        status: 'approved',
        teacherPresent: false,
        roomName,
        teacherName: access.teacherName,
      })
    }

    return json({
      status: 'approved',
      teacherPresent: true,
      ...(await issueStudentLiveToken(env, user, access)),
    })
  }

  if (path === '/api/livekit/token' && method === 'POST') {
    const cfg = liveKitConfig(env)
    if (!cfg) {
      const missing = [
        !(env.LIVEKIT_URL || '').trim() && 'LIVEKIT_URL',
        !(env.LIVEKIT_API_KEY || '').trim() && 'LIVEKIT_API_KEY',
        !(env.LIVEKIT_API_SECRET || '').trim() && 'LIVEKIT_API_SECRET',
      ].filter(Boolean)
      return json(
        { error: `Live classroom is not configured. Missing: ${missing.join(', ')}.` },
        503,
      )
    }
    if (!(await checkRate(env, `livekit-token:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many token requests. Wait a minute and try again.' }, 429)

    const body = await readJson<{ roomName?: string; identity?: string; role?: string }>(request)
    const requestedRole = body.role === 'teacher' ? 'teacher' : body.role === 'student' ? 'student' : null
    if (!requestedRole) return json({ error: 'role must be either "teacher" or "student".' }, 400)
    if (requestedRole === 'teacher' && !teacher) return json({ error: 'Forbidden — teacher account required.' }, 403)
    if (requestedRole === 'student' && user.role !== 'student')
      return json({ error: 'Forbidden — student account required.' }, 403)

    try {
      if (requestedRole === 'teacher') {
        const room = await liveTeacherRow(env, user.id)
        if (!room) return json({ error: 'Open your Teacher Room before starting a class.' }, 403)
        await reapAbandonedSessions(env, room.id)
        // Check plan validity without running the usage-count query: a live
        // session should not depend on unrelated reporting tables.
        const unlimited = room.override_unlimited === 1
        const conferenceMode = normalizeConferenceMode(room.conference_mode)
        if (conferenceMode === 'external' && !unlimited) {
          return json(
            {
              error:
                'Your room uses External Conference (Google Meet / Zoom). Start and embed your class from Live Sessions instead.',
              externalConference: true,
            },
            409,
          )
        }
        const plan =
          room.plan && PLAN_ORDER.includes(room.plan)
            ? calculatePlanQuote(room.plan, normalizeStudentTier(room.student_tier), conferenceMode)
            : null
        const startedAt = room.plan_started_at
        const expiresAt = effectivePlanExpiresAt(room.plan, startedAt, room.plan_expires_at)
        const authorized =
          !!plan && room.room_status === 'active' && (!expiresAt || expiresAt > Date.now())
        if (!authorized) return json({ error: 'Your room plan is not active.' }, 403)

        const roomName = liveRoomName(room.id)
        if (body.roomName && clean(body.roomName, 80) !== roomName)
          return json({ error: 'This room does not belong to you.' }, 403)

        const identity = await liveIdentity('teacher', user.id)
        if (body.identity && clean(body.identity, 120) !== identity)
          return json({ error: 'Identity must match the signed-in user.' }, 403)

        const now = Date.now()
        const ttlSeconds = unlimited
          ? LIVEKIT_TOKEN_TTL
          : Math.min(LIVEKIT_TOKEN_TTL, plan!.maxSessionMinutes * 60)

        // Ensure an active or instant teacher_sessions row exists for History & 15m auto-stop
        // One running class or board at a time: a running board blocks a new live class.
        {
          const running = await runningTeacherSessions(env, room.id)
          if (running.length > 0 && !running.some((r) => r.kind === 'live')) {
            return sessionConflictResponse(running[0])
          }
        }
        let sessionId: number | null = null
        try {
          const activeRow = await env.DB.prepare(
            "SELECT id FROM teacher_sessions WHERE teacher_id = ?1 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
          )
            .bind(room.id)
            .first<{ id: number }>()
          if (activeRow) {
            sessionId = activeRow.id
            await env.DB.prepare(
              'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2',
            )
              .bind(now, sessionId)
              .run()
          } else {
            const scheduled = await env.DB.prepare(
              "SELECT id FROM teacher_sessions WHERE teacher_id = ?1 AND COALESCE(kind, 'live') = 'live' AND started_at IS NULL AND ended_at IS NULL AND starts_at <= ?2 AND ends_at >= ?3 ORDER BY starts_at ASC LIMIT 1",
            )
              .bind(room.id, now + 15 * 60_000, now)
              .first<{ id: number }>()
            if (scheduled) {
              sessionId = scheduled.id
              await env.DB.prepare(
                "UPDATE teacher_sessions SET started_at = ?1, host_last_seen_at = ?1, host_left_at = NULL, ended_at = NULL, ended_reason = NULL WHERE id = ?2",
              )
                .bind(now, sessionId)
                .run()
            } else {
              if (!unlimited && plan!.maxOnlineSessions !== null) {
                const usedRow = await env.DB.prepare(
                  "SELECT COUNT(*) AS n FROM teacher_sessions WHERE teacher_id = ?1 AND starts_at >= ?2 AND COALESCE(kind, 'live') != 'board'",
                )
                  .bind(room.id, startedAt ?? 0)
                  .first<{ n: number }>()
                if ((usedRow?.n ?? 0) >= plan!.maxOnlineSessions) {
                  return json(
                    {
                      error: `Your plan allows ${plan!.maxOnlineSessions} live online sessions. Upgrade or renew to add more.`,
                    },
                    403,
                  )
                }
              }
              const endsAt = now + ttlSeconds * 1000
              const inserted = await env.DB.prepare(
                "INSERT INTO teacher_sessions (teacher_id, title, starts_at, ends_at, created_at, kind, provider, started_at, host_last_seen_at) VALUES (?1, 'Live class', ?2, ?3, ?2, 'live', 'empirica', ?2, ?2)",
              )
                .bind(room.id, now, endsAt)
                .run()
              sessionId = Number(inserted.meta.last_row_id) || null
            }
          }
        } catch {
          sessionId = null
        }

        const token = await signLiveKitJwt(
          env,
          identity,
          {
            room: roomName,
            roomJoin: true,
            roomAdmin: true,
            canPublish: true,
            canPublishSources: ['camera', 'microphone', 'screen_share', 'screen_share_audio'],
            canSubscribe: true,
            canPublishData: true,
          },
          {
            name: displayNameFor(user),
            metadata: JSON.stringify({ role: 'teacher' }),
            ttlSeconds,
          },
        )

        return json({
          token,
          wsUrl: cfg.wsUrl,
          roomName,
          teacherId: room.id,
          sessionId,
          identity,
          role: 'teacher',
          teacherIdentity: identity,
          teacherName: displayNameFor(user),
          speakerRoomName: liveSpeakerRoomName(room.id),
          speakerToken: await teacherSpeakerToken(env, room.id, user),
          studentTier: plan!.studentTier,
          maxStudents: unlimited ? null : plan!.maxStudents,
          maxVideoQuality: unlimited ? '1080p' : plan!.maxVideoQuality,
          maxHeight: unlimited ? 1080 : plan!.maxHeight,
          maxBitrateBps: unlimited ? 2_000_000 : plan!.maxBitrateBps,
          maxSessionMinutes: unlimited ? 120 : plan!.maxSessionMinutes,
          expiresIn: ttlSeconds,
        })
      }

      const roomName = clean(body.roomName, 80)
      if (!roomName) return json({ error: 'roomName is required.' }, 400)
      const access = await studentRoomAccess(env, user.id, roomName)
      if (!access)
        return json({ error: 'You are not enrolled in this teacher’s class.' }, 403)

      const identity = await liveIdentity('student', user.id)
      if (body.identity && clean(body.identity, 120) !== identity)
        return json({ error: 'Identity must match the signed-in user.' }, 403)

      // Token issuance is also gated here. A student who calls /token directly
      // must still have an accepted waiting-room request.
      const approved = await env.DB.prepare(
        `SELECT 1 AS ok FROM live_join_requests
         WHERE room_name = ?1 AND user_id = ?2 AND status = 'approved' AND expires_at > ?3`,
      )
        .bind(roomName, user.id, Date.now())
        .first<{ ok: number }>()
      if (!approved)
        return json({ error: 'The teacher has not accepted your request yet.' }, 403)
      if (!(await isTeacherInRoom(env, roomName, access.teacherUserId)))
        return json({ error: 'The teacher has not joined the classroom yet.' }, 409)

      return json(await issueStudentLiveToken(env, user, access))
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not create a classroom token.' }, 502)
    }
  }

  /** Teacher only: the authoritative list of hidden students. */
  if (path === '/api/livekit/participants' && method === 'GET') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const roomName = liveRoomName(room.id)
    if (liveKitConfig(env) === null) return json({ error: 'Live classroom is not configured.' }, 503)

    try {
      // If the classroom does not exist yet, still return the waiting room.
      let data: { participants?: LiveKitParticipantInfo[] } = {}
      try {
        data = await livekitRoomApi<{ participants?: LiveKitParticipantInfo[] }>(
          env,
          'ListParticipants',
          { room: roomName },
          { room: roomName, roomAdmin: true },
        )
      } catch (error) {
        const message = error instanceof Error ? error.message.toLowerCase() : ''
        if (!message.includes('does not exist') && !message.includes('not found')) throw error
      }

      // The side room tells us whether the approved student is actually
      // speaking. A missing room simply means nobody has been approved yet.
      const speaking = new Set<string>()
      try {
        const speakerData = await livekitRoomApi<{ participants?: LiveKitParticipantInfo[] }>(
          env,
          'ListParticipants',
          { room: liveSpeakerRoomName(room.id) },
          { room: liveSpeakerRoomName(room.id), roomAdmin: true },
        )
        for (const participant of speakerData.participants || []) {
          if (!participant.identity) continue
          const hasLiveMic = (participant.tracks || []).some(
            (track) => isMicTrack(track) && track.muted !== true,
          )
          if (hasLiveMic) speaking.add(participant.identity)
        }
      } catch {
        /* no side room yet */
      }

      const teacherIdentity = await liveIdentity('teacher', user.id)
      const now = Date.now()
      const attendees = (data.participants || [])
        .filter(
          (participant) =>
            participant.identity &&
            participant.identity !== teacherIdentity &&
            !participant.identity.startsWith('tx_') &&
            !participant.identity.startsWith('tl_'),
        )
        .map((participant) => livekitAttendee(participant, now, speaking.has(participant.identity || '')))
        .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))

      let waiting: {
        identity: string
        name: string
        alias: string
        requestedAt: number
      }[] = []
      try {
        const rows = await env.DB.prepare(
          `SELECT r.identity, r.user_id, r.requested_at,
                  u.display_name, u.first_name, u.last_name,
                  NOT EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id = e.course_id
                              WHERE e.user_id = r.user_id AND c.teacher_id = ?3) AS guest
           FROM live_join_requests r JOIN users u ON u.id = r.user_id
           WHERE r.room_name = ?1 AND r.status = 'pending' AND r.expires_at > ?2
           ORDER BY r.requested_at ASC`,
        )
          .bind(roomName, now, room.id)
          .all<{
            identity: string
            user_id: string
            requested_at: number
            display_name: string | null
            first_name: string | null
            last_name: string | null
            guest: number
          }>()
        waiting = (rows.results || []).map((row) => ({
          identity: row.identity,
          // Invited guests are not enrolled with this teacher; say so before they are accepted.
          name:
            (row.display_name ||
              [row.first_name, row.last_name].filter(Boolean).join(' ') ||
              aliasFor(row.user_id)) + (row.guest ? ' · Guest' : ''),
          alias: aliasFor(row.user_id),
          requestedAt: row.requested_at,
        }))
      } catch {
        /* waiting-room table may not exist on an older deployment */
      }

      return json({
        roomName,
        attendees,
        waiting,
        speakerRoomName: liveSpeakerRoomName(room.id),
        serverTime: now,
      })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not list attendees.' }, 502)
    }
  }

  /** Teacher only: approve a waiting student. The student's next poll receives
   *  a token once the teacher is present in the room. */
  if (path === '/api/livekit/waiting/accept' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await readJson<{ identity?: string }>(request)
    const identity = clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)

    const unlimited = room.override_unlimited === 1
    const plan = calculatePlanQuote(
      PLAN_ORDER.includes(room.plan || '') ? room.plan! : 'free',
      normalizeStudentTier(room.student_tier),
      normalizeConferenceMode(room.conference_mode),
    )
    const now = Date.now()
    const roomName = liveRoomName(room.id)
    if (!unlimited) {
      const approvedRow = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM live_join_requests
         WHERE room_name = ?1 AND status = 'approved' AND expires_at > ?2`,
      )
        .bind(roomName, now)
        .first<{ n: number }>()
      if ((approvedRow?.n ?? 0) >= plan.maxStudents) {
        await logRoomUsage(env, {
          teacherId: room.id,
          kind: 'limit_block',
          roomName,
          note: `Live waiting/accept blocked at ${approvedRow?.n ?? 0}/${plan.maxStudents} student cap`,
        })
        return json(
          {
            error: `Live classroom capacity (${plan.maxStudents} students on ${plan.studentTierLabel}) is full. Upgrade your student tier to admit more.`,
          },
          403,
        )
      }
    }

    const result = await env.DB.prepare(
      `UPDATE live_join_requests
       SET status = 'approved', decided_at = ?1, expires_at = ?2
       WHERE room_name = ?3 AND identity = ?4 AND status = 'pending' AND expires_at > ?5`,
    )
      .bind(now, now + LIVE_JOIN_APPROVED_TTL, roomName, identity, now)
      .run()
    if (!result.meta.changes)
      return json({ error: 'That request has expired or was already handled.' }, 404)
    return json({ ok: true, status: 'approved' })
  }

  /** Teacher only: decline a waiting student. */
  if (path === '/api/livekit/waiting/decline' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await readJson<{ identity?: string }>(request)
    const identity = clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)

    const now = Date.now()
    const result = await env.DB.prepare(
      `UPDATE live_join_requests
       SET status = 'declined', decided_at = ?1, expires_at = ?2
       WHERE room_name = ?3 AND identity = ?4 AND status = 'pending' AND expires_at > ?5`,
    )
      .bind(now, now + LIVE_JOIN_DECLINED_TTL, liveRoomName(room.id), identity, now)
      .run()
    if (!result.meta.changes)
      return json({ error: 'That request has expired or was already handled.' }, 404)
    return json({ ok: true, status: 'declined' })
  }

  /** Teacher only: remotely mute a student and revoke their mic permission. */
  if (path === '/api/livekit/participants/mute' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const roomName = liveRoomName(room.id)
    const body = await readJson<{ identity?: string }>(request)
    const identity = clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)

    try {
      const participant = await livekitRoomApi<LiveKitParticipantInfo>(
        env,
        'GetParticipant',
        { room: roomName, identity },
        { room: roomName, roomAdmin: true },
      )
      const micTracks = (participant.tracks || []).filter((track) => isMicTrack(track) && !track.muted)
      for (const track of micTracks) {
        if (!track.sid) continue
        await livekitRoomApi(
          env,
          'MutePublishedTrack',
          { room: roomName, identity, trackSid: track.sid, muted: true },
          { room: roomName, roomAdmin: true },
        )
      }
      await revokeStudentMicPublish(env, roomName, identity)
      await removeSpeakerParticipant(env, room.id, identity)
      await updateLiveMetadata(env, roomName, identity, participant.metadata, {
        micAllowed: false,
        micAllowedAt: null,
        handRaised: false,
        handRaisedAt: null,
      })
      await sendLiveControl(env, roomName, { type: 'mic-revoked', reason: 'teacher' }, [identity])
      return json({ ok: true, mutedTracks: micTracks.length })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not mute this student.' }, 502)
    }
  }

  /** Teacher only: grant or revoke a student's microphone publish permission. */
  if (path === '/api/livekit/participants/permission' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const roomName = liveRoomName(room.id)
    const body = await readJson<{ identity?: string; allowMic?: boolean }>(request)
    const identity = clean(body.identity, 80)
    const allowMic = body.allowMic === true
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)

    try {
      const list = await livekitRoomApi<{ participants?: LiveKitParticipantInfo[] }>(
        env,
        'ListParticipants',
        { room: roomName },
        { room: roomName, roomAdmin: true },
      )
      const participant = (list.participants || []).find((item) => item.identity === identity)
      if (!participant) return json({ error: 'That student is no longer in the room.' }, 404)

      if (allowMic) {
        const anotherSpeaker = (list.participants || []).find(
          (item) =>
            item.identity !== identity && parseLiveMetadata(item.metadata).micAllowed === true,
        )
        if (anotherSpeaker)
          return json(
            { error: 'Another student is already speaking. Revoke their mic first.' },
            409,
          )
        // Clear any stale speaker-room connection left behind by a student who
        // closed the tab without the teacher revoking first.
        try {
          const speakerList = await livekitRoomApi<{ participants?: LiveKitParticipantInfo[] }>(
            env,
            'ListParticipants',
            { room: liveSpeakerRoomName(room.id) },
            { room: liveSpeakerRoomName(room.id), roomAdmin: true },
          )
          for (const item of speakerList.participants || []) {
            if (item.identity?.startsWith('s_') && item.identity !== identity)
              await removeSpeakerParticipant(env, room.id, item.identity)
          }
        } catch {
          /* side room does not exist yet */
        }
      }

      // The audience room stays subscribe-only in BOTH directions of the
      // grant. Approval is signalled via metadata/control packets; it never
      // gives the student a publishable main-room token.
      await revokeStudentMicPublish(env, roomName, identity)
      if (!allowMic) {
        for (const track of participant.tracks || []) {
          if (!isMicTrack(track) || track.muted || !track.sid) continue
          await livekitRoomApi(
            env,
            'MutePublishedTrack',
            { room: roomName, identity, trackSid: track.sid, muted: true },
            { room: roomName, roomAdmin: true },
          )
        }
        await removeSpeakerParticipant(env, room.id, identity)
      }

      await updateLiveMetadata(env, roomName, identity, participant.metadata, {
        micAllowed: allowMic,
        micAllowedAt: allowMic ? Date.now() : null,
        handRaised: false,
        handRaisedAt: null,
      })
      await sendLiveControl(
        env,
        roomName,
        {
          type: 'mic-permission',
          allowed: allowMic,
          speakerRoom: liveSpeakerRoomName(room.id),
        },
        [identity],
      )
      return json({ ok: true, allowMic, speakerRoomName: liveSpeakerRoomName(room.id) })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not update microphone access.' }, 502)
    }
  }

  /** A granted student (or the teacher listener) enters the single-speaker room.
   *  Students never receive a publishable token for the audience room. */
  if (path === '/api/livekit/speaker-token' && method === 'POST') {
    if (!(await checkRate(env, `livekit-speaker:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many speaker token requests. Wait a moment.' }, 429)
    const cfg = liveKitConfig(env)
    if (!cfg) {
      const missing = [
        !(env.LIVEKIT_URL || '').trim() && 'LIVEKIT_URL',
        !(env.LIVEKIT_API_KEY || '').trim() && 'LIVEKIT_API_KEY',
        !(env.LIVEKIT_API_SECRET || '').trim() && 'LIVEKIT_API_SECRET',
      ].filter(Boolean)
      return json({ error: `Live classroom is not configured. Missing: ${missing.join(', ')}.` }, 503)
    }
    const body = await readJson<{ roomName?: string }>(request)
    const roomName = clean(body.roomName, 80)

    if (teacher) {
      const room = await liveTeacherRow(env, user.id)
      if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
      const speakerRoom = liveSpeakerRoomName(room.id)
      const identity = await liveSpeakerListenerIdentity(user.id)
      return json({
        token: await teacherSpeakerToken(env, room.id, user),
        wsUrl: cfg.wsUrl,
        roomName: speakerRoom,
        identity,
        role: 'teacher',
        expiresIn: LIVEKIT_TOKEN_TTL,
      })
    }

    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
    const access = await studentRoomAccess(env, user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)

    try {
      const identity = await liveIdentity('student', user.id)
      const participant = await livekitRoomApi<LiveKitParticipantInfo>(
        env,
        'GetParticipant',
        { room: roomName, identity },
        { room: roomName, roomAdmin: true },
      )
      if (parseLiveMetadata(participant.metadata).micAllowed !== true)
        return json({ error: 'Your teacher has not granted you microphone access.' }, 403)

      const speakerRoom = liveSpeakerRoomName(access.teacherId)
      const token = await signLiveKitJwt(
        env,
        identity,
        {
          room: speakerRoom,
          roomJoin: true,
          canPublish: true,
          canPublishSources: ['microphone'],
          canSubscribe: false,
          canPublishData: false,
          hidden: false,
        },
        {
          name: displayNameFor(user),
          metadata: JSON.stringify({ role: 'student-speaker', alias: aliasFor(user.id) }),
          ttlSeconds: LIVEKIT_SPEAKER_TOKEN_TTL,
        },
      )
      return json({
        token,
        wsUrl: cfg.wsUrl,
        roomName: speakerRoom,
        identity,
        role: 'student',
        expiresIn: LIVEKIT_SPEAKER_TOKEN_TTL,
      })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not join the speaker room.' }, 502)
    }
  }

  /** Teacher only: create/reuse an RTMP ingress for iPad screen broadcast. */
  if (path === '/api/livekit/ingress' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    if (!liveKitConfig(env)) return json({ error: 'Live classroom is not configured.' }, 503)
    if (!(await checkRate(env, `livekit-ingress:${user.id}`, 15, 60_000)))
      return json({ error: 'Too many screen-share requests. Wait a moment.' }, 429)

    try {
      const unlimited = room.override_unlimited === 1
      const plan = calculatePlanQuote(
        PLAN_ORDER.includes(room.plan || '') ? room.plan! : 'free',
        normalizeStudentTier(room.student_tier),
      )
      const ingress = await createTeacherScreenIngress(
        env,
        room.id,
        user,
        unlimited ? 1080 : plan.maxHeight,
      )
      return json({ ok: true, ...ingress, roomName: liveRoomName(room.id) })
    } catch (err) {
      return json(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Could not create the iPad screen-share ingress. Is Ingress enabled on your LiveKit project?',
        },
        502,
      )
    }
  }

  /** Teacher only: stop the iPad screen-share ingress. */
  if (path === '/api/livekit/ingress/stop' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    try {
      await deleteTeacherScreenIngress(env, room.id, user.id)
      return json({ ok: true })
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Could not stop the screen-share ingress.' },
        502,
      )
    }
  }

  /** Student: raise/lower hand. Stored in participant metadata (server-side)
   *  so the teacher's attendee poll sees it even if a data packet is missed. */
  if (path === '/api/livekit/hand-raise' && method === 'POST') {
    if (teacher) return json({ error: 'Only students raise hands.' }, 403)
    if (!(await checkRate(env, `livekit-hand:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many hand-raise requests. Wait a moment.' }, 429)
    const body = await readJson<{ roomName?: string; raised?: boolean }>(request)
    const roomName = clean(body.roomName, 80)
    const raised = body.raised !== false
    const access = await studentRoomAccess(env, user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)

    try {
      const identity = await liveIdentity('student', user.id)
      const participant = await livekitRoomApi<LiveKitParticipantInfo>(
        env,
        'GetParticipant',
        { room: roomName, identity },
        { room: roomName, roomAdmin: true },
      )
      await updateLiveMetadata(env, roomName, identity, participant.metadata, {
        handRaised: raised,
        handRaisedAt: raised ? Date.now() : null,
      })
      const teacherIdentity = await liveIdentity('teacher', access.teacherUserId)
      await sendLiveControl(
        env,
        roomName,
        {
          type: 'hand-raise',
          identity,
          name: displayNameFor(user),
          alias: aliasFor(user.id),
          raised,
        },
        [teacherIdentity],
      ).catch(() => {
        /* Polling is the source of truth; an instant toast is best-effort. */
      })
      return json({ ok: true, handRaised: raised })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not update your hand.' }, 502)
    }
  }

  /** Teacher: signal temporary exit from live room (starts 15-min host-absence auto-stop clock). */
  if (path === '/api/livekit/room/leave' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    await env.DB.prepare(
      "UPDATE teacher_sessions SET host_left_at = ?1 WHERE teacher_id = ?2 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL AND host_left_at IS NULL",
    )
      .bind(Date.now(), room.id)
      .run()
      .catch(() => {})
    return json({ ok: true })
  }

  /** Teacher: end the class for everyone. */
  // The teacher records the class on their own device; students must be told.
  if (path === '/api/livekit/recording' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    if (!liveKitConfig(env)) return json({ error: 'Live classes are not configured.' }, 503)
    const body = await readJson<{ on?: boolean }>(request, 1_000)
    const on = body.on === true
    const roomName = liveRoomName(room.id)
    try {
      // Metadata: students who join later still see it. Data: everyone now.
      await livekitRoomApi(env, 'UpdateRoomMetadata', { room: roomName, metadata: JSON.stringify({ recording: on }) }, { room: roomName, roomAdmin: true })
      await sendLiveControl(env, roomName, { type: 'recording', on }, [])
    } catch {
      return json({ error: 'Could not tell students about the recording. Try again.' }, 502)
    }
    await auditAdmin(env, user.id, on ? 'live.recording_start' : 'live.recording_stop', roomName)
    return json({ ok: true })
  }

  if (path === '/api/livekit/room/end' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const roomName = liveRoomName(room.id)
    try {
      await livekitRoomApi(
        env,
        'DeleteRoom',
        { room: roomName },
        { room: roomName, roomAdmin: true, roomCreate: true },
      )
      const speakerRoom = liveSpeakerRoomName(room.id)
      await livekitRoomApi(
        env,
        'DeleteRoom',
        { room: speakerRoom },
        { room: speakerRoom, roomAdmin: true, roomCreate: true },
      ).catch(() => {
        /* side room may not exist */
      })
      await env.DB.prepare('DELETE FROM live_join_requests WHERE room_name = ?1')
        .bind(roomName)
        .run()
        .catch(() => {
          /* waiting-room table may not exist on an older deployment */
        })
      await env.DB.prepare(
        "UPDATE teacher_sessions SET ended_at = ?1, ended_reason = COALESCE(ended_reason, 'manual'), host_left_at = NULL WHERE teacher_id = ?2 AND started_at IS NOT NULL AND ended_at IS NULL",
      )
        .bind(Date.now(), room.id)
        .run()
        .catch(() => {
          /* session table may not have started_at on an older deployment */
        })
      await deleteAllRoomIngress(env, roomName).catch(() => {
        /* ingress may be disabled on the project */
      })
      return json({ ok: true })
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not end the class.' }, 502)
    }
  }

  /* ---------- courses (browse & enroll) ---------- */
  if (path === '/api/courses' && method === 'GET') {
    try {
      const where = user.is_admin === 1 ? '' : "WHERE COALESCE(c.status, 'approved') = 'approved'"
      const { results } = await env.DB.prepare(
        `${COURSE_SELECT} ${where} ORDER BY c.id LIMIT 500`,
      ).all<CourseRow>()
      const rows = results || []
      if (user.role === 'student' || !teacher) {
        const enrolled = new Set(
          (
            await env.DB.prepare('SELECT course_id FROM enrollments WHERE user_id = ?1')
              .bind(user.id)
              .all<{ course_id: number }>()
          ).results?.map((r) => r.course_id) ?? [],
        )
        return json(rows.map((r) => mapCourse(r, enrolled.has(r.id))))
      }
      return json(rows.map((r) => mapCourse(r)))
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 500)
    }
  }

  if (path === '/api/livekit/usage-ping' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await readJson<{
      roomName?: string
      durationSec?: number
      participants?: number
      bytesEstimated?: number
      quality?: string
      downscaledFromHeight?: number
      sourceLabel?: string
    }>(request)
    const durationSec = Math.max(0, Math.min(180, Math.round(Number(body.durationSec ?? 30))))
    const participants = Math.max(1, Math.min(1000, Math.round(Number(body.participants ?? 1))))
    const bytesEstimated = Math.max(0, Math.round(Number(body.bytesEstimated ?? 0)))
    const plan = calculatePlanQuote(
      PLAN_ORDER.includes(room.plan || '') ? room.plan! : 'free',
      normalizeStudentTier(room.student_tier),
      normalizeConferenceMode(room.conference_mode),
    )
    const roomName = clean(body.roomName, 80) || liveRoomName(room.id)
    const quality = body.quality === '1080p' ? '1080p' : plan.maxVideoQuality

    await env.DB.prepare(
      "UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE teacher_id = ?2 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL",
    )
      .bind(Date.now(), room.id)
      .run()
      .catch(() => {})

    await logRoomUsage(env, {
      teacherId: room.id,
      kind: 'live_ping',
      roomName,
      durationSec,
      participants,
      bytesEstimated,
      quality,
    })

    if (
      body.downscaledFromHeight &&
      Number(body.downscaledFromHeight) > plan.maxHeight &&
      room.override_unlimited !== 1
    ) {
      await logRoomUsage(env, {
        teacherId: room.id,
        kind: 'downscale_live',
        roomName,
        quality: `${plan.maxHeight}p`,
        note: `${clean(body.sourceLabel, 40) || 'stream'} ${Math.round(Number(body.downscaledFromHeight))}p → ${plan.maxHeight}p`,
      })
    }
    return json({ ok: true })
  }

  if (path === '/api/teacher/room/usage-ping' && method === 'POST') {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await liveTeacherRow(env, user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await readJson<{
      sessionId?: number
      kind?: string
      durationSec?: number
      participants?: number
      bytesEstimated?: number
      quality?: string
      note?: string
    }>(request)
    // board_rt_ping / live_rt_ping: Cloudflare Realtime (egress-billed);
    // board_ping: board voice on the LiveKit fallback.
    const kind =
      body.kind === 'downscale_live'
        ? 'downscale_live'
        : body.kind === 'board_rt_ping'
          ? 'board_rt_ping'
          : body.kind === 'live_rt_ping'
            ? 'live_rt_ping'
            : 'board_ping'
    if (body.sessionId) {
      await env.DB.prepare(
        'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2 AND teacher_id = ?3 AND ended_at IS NULL',
      )
        .bind(Date.now(), Number(body.sessionId), room.id)
        .run()
        .catch(() => {})
    }
    await logRoomUsage(env, {
      teacherId: room.id,
      sessionId: body.sessionId ? Number(body.sessionId) : null,
      kind,
      roomName: body.sessionId ? `board-${Number(body.sessionId)}` : null,
      durationSec: Math.max(0, Math.min(180, Math.round(Number(body.durationSec ?? 30)))),
      participants: Math.max(1, Math.min(1000, Math.round(Number(body.participants ?? 1)))),
      bytesEstimated: Math.max(0, Math.round(Number(body.bytesEstimated ?? 0))),
      quality: clean(body.quality, 24) || 'audio',
      note: clean(body.note, 200) || null,
    })
    return json({ ok: true })
  }

  if (path === '/api/courses/enroll' && method === 'POST') {
    const body = await readJson<{ courseId?: number; installments?: number }>(request)
    const courseId = Number(body.courseId)
    if (!courseId) return json({ error: 'Missing courseId.' }, 400)
    const course = await env.DB.prepare(
      `SELECT c.id, c.price, c.name, c.installments, c.installment_interval_days,
              c.installment_amounts_minor, COALESCE(c.status, 'approved') AS status,
              t.id AS teacher_id, t.name AS teacher_name, t.user_id AS teacher_user_id,
              t.instapay_link_enc
       FROM courses c JOIN teachers t ON t.id = c.teacher_id
       WHERE c.id = ?1`,
    )
      .bind(courseId)
      .first<{
        id: number
        price: number | null
        name: string
        installments: number
        installment_interval_days: number
        installment_amounts_minor: string | null
        status: string
        teacher_id: number
        teacher_name: string
        teacher_user_id: string | null
        instapay_link_enc: string | null
      }>()
    if (!course) return json({ error: 'Course not found.' }, 404)
    if (course.status !== 'approved' && user.is_admin !== 1)
      return json(
        {
          error:
            course.status === 'pending'
              ? 'This course is awaiting admin verification and is not open for enrollment yet.'
              : 'This course is not currently open for enrollment.',
        },
        403,
      )

    const priceEgp = Math.round(Number(course.price ?? 0))
    const free = priceEgp <= 0
    const isAdmin = user.is_admin === 1

    if (!isAdmin) {
      const alreadyWithTeacher = await env.DB.prepare(
        'SELECT 1 AS ok FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ?1 AND e.user_id = ?2 LIMIT 1',
      )
        .bind(course.teacher_id, user.id)
        .first<{ ok: number }>()
      if (!alreadyWithTeacher) {
        const cap = await teacherStudentCapacity(env, course.teacher_id)
        if (!cap.unlimited && cap.maxStudents !== null && cap.enrolled >= cap.maxStudents) {
          await logRoomUsage(env, {
            teacherId: course.teacher_id,
            kind: 'limit_block',
            note: `Course ${courseId} enroll blocked at ${cap.enrolled}/${cap.maxStudents} student cap`,
          })
          return json(
            {
              error: `${course.teacher_name}'s room has reached its plan capacity (${cap.maxStudents} students).`,
            },
            403,
          )
        }
      }
    }

    // Free courses and admin previews enroll immediately, exactly as before.
    if (free || isAdmin) {
      try {
        await env.DB.prepare(
          'INSERT INTO enrollments (user_id, course_id, price_paid, created_at) VALUES (?1, ?2, ?3, ?4)',
        )
          .bind(user.id, courseId, 0, Date.now())
          .run()
      } catch {
        return json({ error: 'You are already enrolled in this course.' }, 409)
      }
      return json({ ok: true, free: true })
    }

    if (user.role !== 'student')
      return json({ error: 'Only student accounts can pay for courses.' }, 403)
    if (!course.instapay_link_enc)
      return json(
        {
          error:
            'This teacher has not set up InstaPay payments yet. Please try again later or contact your teacher.',
          instapayRequired: true,
        },
        409,
      )
    if (!(await checkRate(env, `payment:create:user:${user.id}`, 20, 60 * 60 * 1000)))
      return json({ error: 'Too many payment plans created. Please try again later.' }, 429)

    const courseInstallments = [1, 2, 3].includes(Number(course.installments))
      ? Number(course.installments)
      : 1
    const allowed = courseInstallments === 1 ? [1] : [1, courseInstallments]
    const installments = body.installments == null ? 1 : Number(body.installments)
    if (!allowed.includes(installments))
      return json(
        {
          error:
            courseInstallments > 1
              ? `Choose pay in full or ${courseInstallments} installments for this course.`
              : 'This course only accepts payment in full.',
        },
        400,
      )

    const amounts =
      installments === 1 ? [priceEgp * 100] : installmentAmountsFor(course)
    const validatedAmounts = validateInstallmentAmounts(
      amounts,
      priceEgp * 100,
      installments,
    )
    if (!validatedAmounts.ok)
      return json({ error: validatedAmounts.error }, 400)

    const existing = await env.DB.prepare(
      'SELECT id FROM enrollments WHERE user_id = ?1 AND course_id = ?2',
    )
      .bind(user.id, courseId)
      .first<{ id: number }>()
    if (existing) return json({ error: 'You are already enrolled in this course.' }, 409)

    const now = Date.now()
    let enrollmentId: number
    try {
      const enrollment = await env.DB.prepare(
        'INSERT INTO enrollments (user_id, course_id, price_paid, created_at) VALUES (?1, ?2, 0, ?3)',
      )
        .bind(user.id, courseId, now)
        .run()
      enrollmentId = Number(enrollment.meta.last_row_id)
    } catch {
      return json({ error: 'You are already enrolled in this course.' }, 409)
    }

    try {
      const plan = await env.DB.prepare(
        `INSERT INTO course_payment_plans
           (enrollment_id, user_id, course_id, teacher_id, total_minor, installments, interval_days, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
        .bind(
          enrollmentId,
          user.id,
          courseId,
          course.teacher_id,
          priceEgp * 100,
          installments,
          course.installment_interval_days,
          now,
        )
        .run()
      const planId = Number(plan.meta.last_row_id)

      let firstPaymentId = 0
      for (let i = 0; i < installments; i++) {
        const installmentNo = i + 1
        const dueAt = now + i * Number(course.installment_interval_days) * 86400000
        let inserted = false
        let lastError: unknown = null
        for (let attempt = 0; attempt < 6 && !inserted; attempt++) {
          const code = generatePaymentCode()
          try {
            const payment = await env.DB.prepare(
              `INSERT INTO course_payments
                 (plan_id, user_id, course_id, teacher_id, installment_no, amount_minor, due_at,
                  code, status, created_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'awaiting_payment', ?9, ?9)`,
            )
              .bind(
                planId,
                user.id,
                courseId,
                course.teacher_id,
                installmentNo,
                amounts[i],
                dueAt,
                code,
                now,
              )
              .run()
            if (installmentNo === 1) firstPaymentId = Number(payment.meta.last_row_id)
            inserted = true
          } catch (err) {
            lastError = err
            const message = err instanceof Error ? err.message : String(err)
            if (!/UNIQUE/i.test(message)) throw err
            // Transaction code collision: generate another one.
          }
        }
        if (!inserted) throw lastError instanceof Error ? lastError : new Error('Could not create the installment.')
      }

      return json({
        ok: true,
        paymentId: firstPaymentId,
        planId,
        enrollmentId,
        installments,
        totalMinor: priceEgp * 100,
        firstPayment: {
          id: firstPaymentId,
          amountMinor: amounts[0],
          dueAt: now,
        },
      })
    } catch (err) {
      // Never leave a half-created plan/checkout behind.
      await env.DB.batch([
        env.DB.prepare(
          'DELETE FROM course_payments WHERE plan_id IN (SELECT id FROM course_payment_plans WHERE enrollment_id = ?1)',
        ).bind(enrollmentId),
        env.DB.prepare('DELETE FROM course_payment_plans WHERE enrollment_id = ?1').bind(enrollmentId),
        env.DB.prepare('DELETE FROM enrollments WHERE id = ?1').bind(enrollmentId),
      ]).catch(() => {})
      console.error('Could not create the course payment plan:', err)
      return json({ error: 'Could not create the payment plan. Please try again.' }, 500)
    }
  }

  /* ---------- room plans ---------- */
  if (path === '/api/plans' && method === 'GET') {
    const now = Date.now()
    const studentTier = normalizeStudentTier(url.searchParams.get('studentTier'))
    const conferenceMode = normalizeConferenceMode(url.searchParams.get('conferenceMode'))
    const igcse = getIgcseSessionWindow(now)
    return json(
      PLAN_ORDER.map((k) => {
        const plan = calculatePlanQuote(k, studentTier, conferenceMode)
        const savings = computePlanSavingsVsMonthly(plan.key, now, studentTier, conferenceMode)
        return {
          ...plan,
          ...savings,
          ...(plan.billingType === 'igcse_session'
            ? { igcseSessionLabel: igcse.label, igcseSessionEndsAt: igcse.endMs }
            : {}),
        }
      }),
    )
  }

  if (path === '/api/plans/matrix' && method === 'GET') {
    const now = Date.now()
    const igcse = getIgcseSessionWindow(now)
    const conferenceModes = getConferenceMatrix(now)
    return json({
      conferenceModes: CONFERENCE_MODES,
      studentTiers: STUDENT_TIER_ORDER.map((k) => STUDENT_TIERS[k as keyof typeof STUDENT_TIERS]),
      matrix: conferenceModes.empirica,
      matrices: conferenceModes,
      igcseSessionLabel: igcse.label,
      igcseSessionEndsAt: igcse.endMs,
    })
  }

  /* ---------- student/teacher external conference room details ---------- */
  const extSessionMatch = path.match(/^\/api\/sessions\/(\d+)\/external$/)
  if (extSessionMatch && method === 'GET') {
    const sessionId = Number(extSessionMatch[1])
    const s = await env.DB.prepare(
      `SELECT ts.id, ts.title, ts.starts_at, ts.ends_at, ts.started_at, ts.ended_at, ts.ended_reason,
              ts.kind, ts.provider, ts.meet_url_enc, t.id AS teacher_id, t.name AS teacher_name,
              t.user_id AS teacher_user_id, t.room_status, t.external_meet_url_enc
       FROM teacher_sessions ts
       JOIN teachers t ON t.id = ts.teacher_id
       WHERE ts.id = ?1`,
    )
      .bind(sessionId)
      .first<{
        id: number
        title: string
        starts_at: number
        ends_at: number
        started_at: number | null
        ended_at: number | null
        ended_reason: string | null
        kind: string | null
        provider: string | null
        meet_url_enc: string | null
        teacher_id: number
        teacher_name: string
        teacher_user_id: string | null
        room_status: string
        external_meet_url_enc: string | null
      }>()
    if (!s) return json({ error: 'Session not found.' }, 404)
    await reapAbandonedSessions(env, s.teacher_id)
    const fresh = await env.DB.prepare(
      'SELECT started_at, ended_at, ended_reason FROM teacher_sessions WHERE id = ?1',
    )
      .bind(sessionId)
      .first<{ started_at: number | null; ended_at: number | null; ended_reason: string | null }>()
    const startedAt = fresh ? fresh.started_at : s.started_at
    const endedAt = fresh ? fresh.ended_at : s.ended_at
    const endedReason = fresh ? fresh.ended_reason : s.ended_reason

    const isHost = s.teacher_user_id === user.id || user.is_admin === 1
    if (!isHost) {
      if (user.role !== 'student' || s.room_status !== 'active' || !(await accessToTeacher(env, user.id, s.teacher_id))) {
        return json({ error: 'You do not have access to this class.' }, 403)
      }
    }

    const now = Date.now()
    const revealable = isHost || (startedAt !== null && endedAt === null) || (now >= s.starts_at - 10 * 60_000 && now <= s.ends_at && !endedAt)
    const enc = s.meet_url_enc || s.external_meet_url_enc
    const rawUrl = revealable && enc ? await decryptAtRest(env, enc) : null
    const parsed = rawUrl ? parseExternalMeetingUrl(rawUrl) : null

    if (!isHost && startedAt !== null && endedAt === null) {
      try {
        await env.DB.prepare(
          `INSERT INTO student_session_attendance (user_id, session_key, kind, title, attended_at)
           VALUES (?1, ?2, 'live', ?3, ?4)
           ON CONFLICT (user_id, session_key) DO NOTHING`,
        )
          .bind(user.id, `ext-${s.id}`, s.title, now)
          .run()
      } catch {
        /* non-fatal */
      }
    }

    return json({
      id: s.id,
      title: s.title,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      startedAt,
      endedAt,
      endedReason,
      teacherId: s.teacher_id,
      teacherName: s.teacher_name,
      isHost,
      status: endedAt ? 'ended' : startedAt ? 'live' : 'waiting',
      provider: parsed?.provider ?? (s.provider === 'zoom' || s.provider === 'google_meet' ? s.provider : 'google_meet'),
      meetUrl: parsed?.url ?? null,
      embedUrl: parsed?.embedUrl ?? null,
    })
  }

  /* ---------- student live sessions (scheduled by their teachers) ---------- */
  if (path === '/api/me/live-sessions' && method === 'GET') {
    await reapAbandonedSessions(env)
    const now = Date.now()
    let allowedTeachers: Set<number> | null = null
    if (user.is_admin !== 1) {
      const allowedCourses = await accessibleCourseIds(env, user.id)
      allowedTeachers = new Set()
      const ids = [...allowedCourses]
      if (ids.length > 0) {
        const placeholders = ids.map((_, index) => `?${index + 1}`).join(', ')
        const { results: courseRows } = await env.DB.prepare(
          `SELECT DISTINCT teacher_id FROM courses WHERE id IN (${placeholders})`,
        )
          .bind(...ids)
          .all<{ teacher_id: number }>()
        for (const row of courseRows || []) allowedTeachers.add(row.teacher_id)
      }
    }
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT ts.id, ts.title, ts.starts_at, ts.ends_at, ts.started_at, ts.ended_at,
              ts.meet_url_enc, ts.kind, COALESCE(ts.provider, 'empirica') AS provider,
              t.id AS teacher_id, t.name AS teacher_name,
              COALESCE(t.conference_mode, 'empirica') AS conference_mode,
              t.external_meet_url_enc
       FROM teacher_sessions ts
       JOIN teachers t ON t.id = ts.teacher_id
       JOIN courses c ON c.teacher_id = t.id
       JOIN enrollments e ON e.course_id = c.id AND e.user_id = ?1
       WHERE t.room_status = 'active'
         AND ts.ended_at IS NULL
         AND ts.ends_at >= ?2
       ORDER BY ts.starts_at ASC
       LIMIT 100`,
    )
      .bind(user.id, now - 12 * 3600000)
      .all<{
        id: number
        title: string
        starts_at: number
        ends_at: number
        started_at: number | null
        ended_at: number | null
        meet_url_enc: string | null
        kind: string | null
        provider: string
        teacher_id: number
        teacher_name: string
        conference_mode: string
        external_meet_url_enc: string | null
      }>()
    const out = []
    for (const r of results || []) {
      if (allowedTeachers && !allowedTeachers.has(r.teacher_id)) continue
      const isLive = r.started_at !== null && r.ended_at === null
      const revealable = isLive || (now >= r.starts_at - 10 * 60 * 1000 && now <= r.ends_at)
      const enc = r.meet_url_enc || (r.conference_mode === 'external' && r.kind !== 'board' ? r.external_meet_url_enc : null)
      const rawUrl = revealable && enc ? await decryptAtRest(env, enc) : null
      const parsed = rawUrl ? parseExternalMeetingUrl(rawUrl) : null
      out.push({
        id: r.id,
        title: r.title,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        meetUrl: parsed?.url ?? rawUrl,
        embedUrl: parsed?.embedUrl ?? null,
        provider: parsed?.provider ?? (r.kind === 'board' ? 'board' : r.provider),
        conferenceMode: normalizeConferenceMode(r.conference_mode),
        teacherId: r.teacher_id,
        teacherName: r.teacher_name,
        roomName: liveRoomName(r.teacher_id),
        kind: r.kind === 'board' ? 'board' : 'live',
      })
    }
    return json(out)
  }

  /* ---------- student data ---------- */
  if (path === '/api/me/courses' && method === 'GET') {
    const sqlMain = `SELECT ${COURSE_COLS}, e.created_at AS enrolled_at
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN teachers t ON t.id = c.teacher_id
       LEFT JOIN users u ON u.id = t.user_id
       WHERE e.user_id = ? ORDER BY e.created_at DESC`
    let results
    ;({ results } = await env.DB.prepare(sqlMain).bind(user.id).all<CourseRow & { enrolled_at: number }>())
    const out = []
    for (const r of results || []) {
      const total = r.lesson_count
      const doneRow = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
         WHERE p.user_id = ?1 AND l.course_id = ?2`,
      )
        .bind(user.id, r.id)
        .first<{ n: number }>()
      const next = await env.DB.prepare(
        `SELECT l.id, l.title FROM lessons l
         LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?1
         WHERE l.course_id = ?2 AND p.id IS NULL
         ORDER BY l.position LIMIT 1`,
      )
        .bind(user.id, r.id)
        .first<{ id: number; title: string }>()
      const access = await courseAccess(env, user.id, r.id, user.is_admin === 1)
      out.push({
        ...mapCourse(r, true),
        enrolledAt: r.enrolled_at,
        lessonsDone: doneRow?.n ?? 0,
        lessonsTotal: total,
        nextLesson: next,
        access: {
          allowed: access.allowed,
          locked: access.locked,
          reason: access.reason,
          paymentId: access.paymentId,
        },
      })
    }
    return json(out)
  }

  const meCourseLessons = path.match(/^\/api\/me\/courses\/(\d+)\/lessons$/)
  if (meCourseLessons && method === 'GET') {
    const courseId = Number(meCourseLessons[1])
    const access = await courseAccess(env, user.id, courseId, user.is_admin === 1)
    const denied = courseAccessDenied(access)
    if (denied) return denied
    const { results } = await env.DB.prepare(
      `SELECT l.id, l.title, l.description, l.video_url, l.position,
        (p.id IS NOT NULL) AS done
       FROM lessons l
       LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?1
       WHERE l.course_id = ?2 ORDER BY l.position`,
    )
      .bind(user.id, courseId)
      .all<{
        id: number
        title: string
        description: string | null
        video_url: string | null
        position: number
        done: number
      }>()
    return json(
      (results || []).map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        videoUrl: r.video_url,
        position: r.position,
        done: r.done === 1,
      })),
    )
  }

  const meLesson = path.match(/^\/api\/me\/lessons\/(\d+)$/)
  if (meLesson && method === 'GET') {
    const lessonId = Number(meLesson[1])
    let lesson: {
      id: number
      title: string
      description: string | null
      video_url: string | null
      storage_path: string | null
      max_height: number | null
      source_height: number | null
      position: number
      course_id: number
      course_name: string
      teacher_plan: string | null
      teacher_student_tier: string | null
      override_unlimited: number | null
    } | null = null
    try {
      lesson = await env.DB.prepare(
        `SELECT l.id, l.title, l.description, l.video_url, l.storage_path,
                l.max_height, l.source_height, l.position, l.course_id, c.name AS course_name,
                t.plan AS teacher_plan, t.student_tier AS teacher_student_tier, t.override_unlimited
         FROM lessons l
         JOIN courses c ON c.id = l.course_id
         JOIN teachers t ON t.id = c.teacher_id
         WHERE l.id = ?1`,
      )
        .bind(lessonId)
        .first()
    } catch {
      const legacy = await env.DB.prepare(
        `SELECT l.id, l.title, l.description, l.video_url, l.storage_path, l.position, l.course_id, c.name AS course_name
         FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?1`,
      )
        .bind(lessonId)
        .first<{
          id: number
          title: string
          description: string | null
          video_url: string | null
          storage_path: string | null
          position: number
          course_id: number
          course_name: string
        }>()
      if (legacy) {
        lesson = {
          ...legacy,
          max_height: null,
          source_height: null,
          teacher_plan: 'free',
          teacher_student_tier: 's15',
          override_unlimited: 0,
        }
      }
    }
    if (!lesson) return json({ error: 'Lesson not found.' }, 404)
    const access = await courseAccess(env, user.id, lesson.course_id, user.is_admin === 1)
    const denied = courseAccessDenied(access)
    if (denied) return denied
    const unlimited = lesson.override_unlimited === 1
    const planQuote = calculatePlanQuote(
      PLAN_ORDER.includes(lesson.teacher_plan || '') ? lesson.teacher_plan! : 'free',
      normalizeStudentTier(lesson.teacher_student_tier),
    )
    const planHeight = unlimited ? 4320 : planQuote.maxHeight
    const effectiveMaxHeight = lesson.max_height
      ? Math.min(lesson.max_height, planHeight)
      : Math.min(planHeight, 1080)
    const maxVideoQuality = effectiveMaxHeight <= 720 ? '720p' : '1080p'
    let servedVideoUrl = lesson.video_url
    if (
      servedVideoUrl &&
      servedVideoUrl.includes('youtube-nocookie.com/embed/') &&
      effectiveMaxHeight <= 720 &&
      !servedVideoUrl.includes('vq=')
    ) {
      servedVideoUrl += `${servedVideoUrl.includes('?') ? '&' : '?'}vq=hd720`
    }

    const prog = await env.DB.prepare(
      'SELECT completed_at FROM lesson_progress WHERE user_id = ?1 AND lesson_id = ?2',
    )
      .bind(user.id, lessonId)
      .first<{ completed_at: number }>()
    const watch = await env.DB.prepare(
      'SELECT position_sec FROM watch_positions WHERE user_id = ?1 AND lesson_id = ?2',
    )
      .bind(user.id, lessonId)
      .first<{ position_sec: number }>()
    const siblings = await env.DB.prepare(
      'SELECT id, title, position FROM lessons WHERE course_id = ?1 ORDER BY position',
    )
      .bind(lesson.course_id)
      .all<{ id: number; title: string; position: number }>()
    return json({
      id: lesson.id,
      title: lesson.title,
      description: lesson.description,
      videoUrl: servedVideoUrl,
      storagePath: lesson.storage_path,
      maxHeight: effectiveMaxHeight,
      maxVideoQuality,
      sourceHeight: lesson.source_height,
      downscaled: !!(lesson.source_height && lesson.source_height > effectiveMaxHeight),
      position: lesson.position,
      courseId: lesson.course_id,
      courseName: lesson.course_name,
      done: !!prog?.completed_at,
      positionSec: watch?.position_sec ?? 0,
      lessons: (siblings.results || []).map((r) => ({ id: r.id, title: r.title, position: r.position })),
    })
  }

  if (path === '/api/progress' && method === 'POST') {
    const body = await readJson<{ lessonId?: number; done?: boolean; positionSec?: number }>(request)
    const lessonId = Number(body.lessonId)
    if (!lessonId) return json({ error: 'Missing lessonId.' }, 400)
    const lesson = await env.DB.prepare('SELECT id, course_id FROM lessons WHERE id = ?1')
      .bind(lessonId)
      .first<{ id: number; course_id: number }>()
    if (!lesson) return json({ error: 'Lesson not found.' }, 404)
    const access = await courseAccess(env, user.id, lesson.course_id, user.is_admin === 1)
    const denied = courseAccessDenied(access)
    if (denied) return denied

    if (body.done === false) {
      await env.DB.prepare('DELETE FROM lesson_progress WHERE user_id = ?1 AND lesson_id = ?2')
        .bind(user.id, lessonId)
        .run()
      return json({ ok: true })
    }
    const posSec = Number.isFinite(body.positionSec) ? Math.max(0, Math.floor(body.positionSec!)) : null
    if (body.done) {
      await env.DB.prepare(
        `INSERT INTO lesson_progress (user_id, lesson_id, completed_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (user_id, lesson_id) DO NOTHING`,
      )
        .bind(user.id, lessonId, Date.now())
        .run()
    }
    if (posSec !== null) {
      await env.DB.prepare(
        `INSERT INTO watch_positions (user_id, lesson_id, position_sec, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (user_id, lesson_id) DO UPDATE SET position_sec = ?3, updated_at = ?4`,
      )
        .bind(user.id, lessonId, posSec, Date.now())
        .run()
    }
    if (!body.done && posSec === null) return json({ error: 'Nothing to save.' }, 400)
    return json({ ok: true })
  }

  if (path === '/api/me/history' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT p.id, l.title, c.name AS course_name, p.completed_at
       FROM lesson_progress p
       JOIN lessons l ON l.id = p.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE p.user_id = ?1 ORDER BY p.completed_at DESC LIMIT 200`,
    )
      .bind(user.id)
      .all<{ id: number; title: string; course_name: string; completed_at: number }>()
    return json(
      (results || []).map((r) => ({ id: r.id, title: r.title, courseName: r.course_name, completedAt: r.completed_at })),
    )
  }

  if (path === '/api/me/homework' && method === 'GET') {
    const allowedCourses =
      user.is_admin === 1 ? null : await accessibleCourseIds(env, user.id)
    let completedMap = new Map<number, number>()
    try {
      const { results: compRows } = await env.DB.prepare(
        'SELECT homework_id, completed_at FROM homework_completions WHERE user_id = ?1',
      )
        .bind(user.id)
        .all<{ homework_id: number; completed_at: number }>()
      for (const c of compRows || []) completedMap.set(c.homework_id, c.completed_at)
    } catch {
      /* table may not exist yet */
    }
    const { results } = await env.DB.prepare(
      `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.course_id,
              c.name AS course_name, t.name AS teacher_name
       FROM homework h
       JOIN courses c ON c.id = h.course_id
       JOIN teachers t ON t.id = c.teacher_id
       WHERE h.course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?1)
       ORDER BY COALESCE(h.due_at, h.created_at) ASC`,
    )
      .bind(user.id)
      .all<{
        id: number
        title: string
        description: string | null
        due_at: number | null
        created_at: number
        course_id: number
        course_name: string
        teacher_name: string
      }>()
    return json(
      (results || [])
        .filter((r) => !allowedCourses || allowedCourses.has(r.course_id))
        .map((r) => {
          const completedAt = completedMap.get(r.id) ?? null
          return {
            id: r.id,
            title: r.title,
            description: r.description,
            dueAt: r.due_at,
            createdAt: r.created_at,
            courseId: r.course_id,
            courseName: r.course_name,
            teacherName: r.teacher_name,
            completed: completedAt !== null,
            completedAt,
          }
        }),
    )
  }

  const hwToggleMatch = path.match(/^\/api\/me\/homework\/(\d+)\/toggle$/)
  if (hwToggleMatch && method === 'POST') {
    const homeworkId = Number(hwToggleMatch[1])
    const hw = await env.DB.prepare(
      `SELECT h.id, h.course_id FROM homework h
       WHERE h.id = ?1 AND h.course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?2)`,
    )
      .bind(homeworkId, user.id)
      .first<{ id: number; course_id: number }>()
    if (!hw) return json({ error: 'Homework not found.' }, 404)
    const body = await readJson<{ done?: boolean }>(request)
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS homework_completions (
         user_id TEXT NOT NULL,
         homework_id INTEGER NOT NULL,
         completed_at INTEGER NOT NULL,
         PRIMARY KEY (user_id, homework_id)
       )`,
    ).run()
    const now = Date.now()
    if (body.done === false) {
      await env.DB.prepare(
        'DELETE FROM homework_completions WHERE user_id = ?1 AND homework_id = ?2',
      )
        .bind(user.id, homeworkId)
        .run()
      return json({ ok: true, completed: false, completedAt: null })
    }
    await env.DB.prepare(
      `INSERT INTO homework_completions (user_id, homework_id, completed_at)
       VALUES (?1, ?2, ?3)
       ON CONFLICT (user_id, homework_id) DO UPDATE SET completed_at = ?3`,
    )
      .bind(user.id, homeworkId, now)
      .run()
    return json({ ok: true, completed: true, completedAt: now })
  }

  if (path === '/api/me/tour-done' && method === 'POST') {
    const now = Date.now()
    try {
      await env.DB.prepare('UPDATE users SET student_tour_done_at = ?1 WHERE id = ?2')
        .bind(now, user.id)
        .run()
    } catch {
      // Safe fallback if migration has not run yet
    }
    return json({ ok: true, completedAt: now })
  }

  if (path === '/api/me/overview' && method === 'GET') {
    if (user.role === 'student') {
      background(scanPaymentReminders(env, { userId: user.id }).catch((err) => {
        console.error('Payment reminder scan failed:', err)
      }))
    }
    const enrolled = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ?1',
    )
      .bind(user.id)
      .first<{ n: number }>()
    const done = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM lesson_progress p
       JOIN lessons l ON l.id = p.lesson_id
       WHERE p.user_id = ?1 AND l.course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?1)`,
    )
      .bind(user.id)
      .first<{ n: number }>()
    const total = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM lessons
       WHERE course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?1)`,
    )
      .bind(user.id)
      .first<{ n: number }>()

    const { results: recent } = await env.DB.prepare(
      `SELECT p.id, l.title, c.name AS course_name, p.completed_at
       FROM lesson_progress p
       JOIN lessons l ON l.id = p.lesson_id
       JOIN courses c ON c.id = l.course_id
       WHERE p.user_id = ?1 ORDER BY p.completed_at DESC LIMIT 8`,
    )
      .bind(user.id)
      .all<{ id: number; title: string; course_name: string; completed_at: number }>()

    // continue watching: enrolled courses with a next lesson
    const { results: contRows } = await env.DB.prepare(
      `SELECT ${COURSE_COLS}, e.created_at AS enrolled_at
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN teachers t ON t.id = c.teacher_id
       LEFT JOIN users u ON u.id = t.user_id
       WHERE e.user_id = ?1 ORDER BY e.created_at DESC LIMIT 4`,
    )
      .bind(user.id)
      .all<CourseRow & { enrolled_at: number }>()

    const continueWatching = []
    const allowedCourses =
      user.is_admin === 1 ? null : await accessibleCourseIds(env, user.id)
    for (const r of contRows || []) {
      if (allowedCourses && !allowedCourses.has(r.id)) continue
      const doneRow = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
         WHERE p.user_id = ?1 AND l.course_id = ?2`,
      )
        .bind(user.id, r.id)
        .first<{ n: number }>()
      const next = await env.DB.prepare(
        `SELECT l.id, l.title FROM lessons l
         LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?1
         WHERE l.course_id = ?2 AND p.id IS NULL
         ORDER BY l.position LIMIT 1`,
      )
        .bind(user.id, r.id)
        .first<{ id: number; title: string }>()
      continueWatching.push({
        ...mapCourse(r, true),
        enrolledAt: r.enrolled_at,
        lessonsDone: doneRow?.n ?? 0,
        lessonsTotal: r.lesson_count,
        nextLesson: next,
      })
    }

    // Study activity grid & streak across lessons, homework, and live/board sessions
    const byDate = new Map<string, { lessons: number; homework: number; sessions: number }>()
    const bumpDate = (d: string | null | undefined, field: 'lessons' | 'homework' | 'sessions', n: number) => {
      if (!d || n <= 0) return
      const cur = byDate.get(d) ?? { lessons: 0, homework: 0, sessions: 0 }
      cur[field] += n
      byDate.set(d, cur)
    }

    const { results: lessonDayRows } = await env.DB.prepare(
      `SELECT DATE(completed_at / 1000, 'unixepoch') AS d, COUNT(*) AS n
       FROM lesson_progress WHERE user_id = ?1 AND completed_at IS NOT NULL GROUP BY d`,
    )
      .bind(user.id)
      .all<{ d: string; n: number }>()
    for (const r of lessonDayRows || []) bumpDate(r.d, 'lessons', Number(r.n) || 0)

    try {
      const { results: hwDayRows } = await env.DB.prepare(
        `SELECT DATE(completed_at / 1000, 'unixepoch') AS d, COUNT(*) AS n
         FROM homework_completions WHERE user_id = ?1 GROUP BY d`,
      )
        .bind(user.id)
        .all<{ d: string; n: number }>()
      for (const r of hwDayRows || []) bumpDate(r.d, 'homework', Number(r.n) || 0)
    } catch {
      /* homework_completions table optional */
    }

    const sessionDayMap = new Map<string, number>()
    try {
      const { results: attRows } = await env.DB.prepare(
        `SELECT DATE(attended_at / 1000, 'unixepoch') AS d, COUNT(*) AS n
         FROM student_session_attendance WHERE user_id = ?1 GROUP BY d`,
      )
        .bind(user.id)
        .all<{ d: string; n: number }>()
      for (const r of attRows || []) {
        if (r.d) sessionDayMap.set(r.d, (sessionDayMap.get(r.d) ?? 0) + (Number(r.n) || 0))
      }
    } catch {
      /* student_session_attendance table optional */
    }
    try {
      const { results: joinRows } = await env.DB.prepare(
        `SELECT DATE(requested_at / 1000, 'unixepoch') AS d, COUNT(*) AS n
         FROM live_join_requests WHERE user_id = ?1 GROUP BY d`,
      )
        .bind(user.id)
        .all<{ d: string; n: number }>()
      for (const r of joinRows || []) {
        if (r.d) sessionDayMap.set(r.d, Math.max(sessionDayMap.get(r.d) ?? 0, Number(r.n) || 0))
      }
    } catch {
      /* live_join_requests optional */
    }
    for (const [d, n] of sessionDayMap.entries()) bumpDate(d, 'sessions', n)

    // Current streak (counting today, or continuing from yesterday if today has 0 so far)
    let streak = 0
    const cursor = new Date()
    const todayIso = cursor.toISOString().slice(0, 10)
    if (!byDate.has(todayIso)) {
      const y = new Date(cursor.getTime() - 86_400_000)
      const yIso = y.toISOString().slice(0, 10)
      if (byDate.has(yIso)) {
        cursor.setUTCDate(cursor.getUTCDate() - 1)
      }
    }
    for (;;) {
      const iso = cursor.toISOString().slice(0, 10)
      const entry = byDate.get(iso)
      if (entry && entry.lessons + entry.homework + entry.sessions > 0) {
        streak++
        cursor.setUTCDate(cursor.getUTCDate() - 1)
      } else {
        break
      }
    }

    // Best streak & activityDays array
    const sortedDates = [...byDate.keys()].sort()
    let longestStreak = streak
    let run = 0
    let prevMs: number | null = null
    let lessonsYear = 0
    let homeworkYear = 0
    let sessionsYear = 0
    const yearCutoffIso = new Date(Date.now() - 371 * 86_400_000).toISOString().slice(0, 10)
    const activityDays: Array<{
      date: string
      count: number
      lessons: number
      homework: number
      sessions: number
    }> = []

    for (const d of sortedDates) {
      const item = byDate.get(d)!
      const count = item.lessons + item.homework + item.sessions
      if (count <= 0) continue
      const ms = Date.parse(`${d}T00:00:00Z`)
      if (prevMs !== null && Math.round((ms - prevMs) / 86_400_000) === 1) {
        run += 1
      } else {
        run = 1
      }
      if (run > longestStreak) longestStreak = run
      prevMs = ms

      if (d >= yearCutoffIso) {
        lessonsYear += item.lessons
        homeworkYear += item.homework
        sessionsYear += item.sessions
        activityDays.push({
          date: d,
          count,
          lessons: item.lessons,
          homework: item.homework,
          sessions: item.sessions,
        })
      }
    }

    const lessonsFinished = done?.n ?? 0
    const lessonsTotal = total?.n ?? 0
    return json({
      lessonsFinished,
      lessonsTotal,
      coursesEnrolled: enrolled?.n ?? 0,
      masteryPct: lessonsTotal > 0 ? Math.round((lessonsFinished / lessonsTotal) * 100) : 0,
      streakDays: streak,
      longestStreak,
      activityDays,
      activityTotals: {
        total: lessonsYear + homeworkYear + sessionsYear,
        lessons: lessonsYear,
        homework: homeworkYear,
        sessions: sessionsYear,
      },
      recent: (recent || []).map((r) => ({
        id: r.id,
        title: r.title,
        courseName: r.course_name,
        completedAt: r.completed_at,
      })),
      continueWatching,
    })
  }

  /* ---------- notifications ---------- */
  if (path === '/api/notifications' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, type, title, body, link, read_at, created_at
       FROM notifications WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 50`,
    )
      .bind(user.id)
      .all<{
        id: number
        type: string
        title: string
        body: string | null
        link: string | null
        read_at: number | null
        created_at: number
      }>()
    const unread = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?1 AND read_at IS NULL',
    )
      .bind(user.id)
      .first<{ n: number }>()
    return json({
      items: (results || []).map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        link: r.link,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
      unread: unread?.n ?? 0,
    })
  }

  if (path === '/api/notifications/read' && method === 'POST') {
    const body = await readJson<{ ids?: unknown; all?: boolean }>(request)
    const now = Date.now()
    if (body.all === true) {
      const res = await env.DB.prepare(
        'UPDATE notifications SET read_at = ?1 WHERE user_id = ?2 AND read_at IS NULL',
      )
        .bind(now, user.id)
        .run()
      return json({ ok: true, updated: res.meta.changes ?? 0 })
    }
    const ids = Array.isArray(body.ids)
      ? [...new Set(body.ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 100)
      : []
    if (ids.length === 0) return json({ error: 'Choose at least one notification.' }, 400)
    const placeholders = ids.map((_, index) => `?${index + 3}`).join(', ')
    const res = await env.DB.prepare(
      `UPDATE notifications SET read_at = ?1
       WHERE user_id = ?2 AND read_at IS NULL AND id IN (${placeholders})`,
    )
      .bind(now, user.id, ...ids)
      .run()
    return json({ ok: true, updated: res.meta.changes ?? 0 })
  }

  /* ---------- student payments ---------- */
  if (path === '/api/me/payments' && method === 'GET') {
    background(scanPaymentReminders(env, { userId: user.id }).catch((err) => {
      console.error('Payment reminder scan failed:', err)
    }))
    const { results: plans } = await env.DB.prepare(
      `SELECT p.id, p.enrollment_id, p.course_id, p.teacher_id, p.total_minor, p.installments,
              p.interval_days, p.created_at, c.name AS course_name, c.banner_url,
              t.name AS teacher_name
       FROM course_payment_plans p
       JOIN courses c ON c.id = p.course_id
       JOIN teachers t ON t.id = p.teacher_id
       WHERE p.user_id = ?1 ORDER BY p.created_at DESC`,
    )
      .bind(user.id)
      .all<{
        id: number
        enrollment_id: number
        course_id: number
        teacher_id: number
        total_minor: number
        installments: number
        interval_days: number
        created_at: number
        course_name: string
        banner_url: string | null
        teacher_name: string
      }>()

    const out = []
    for (const plan of plans || []) {
      const { results } = await env.DB.prepare(
        `SELECT id, installment_no, amount_minor, due_at, code, status, submitted_at,
                confirmed_at, rejected_at, reject_reason, waived_at, updated_at
         FROM course_payments WHERE plan_id = ?1 ORDER BY installment_no`,
      )
        .bind(plan.id)
        .all<{
          id: number
          installment_no: number
          amount_minor: number
          due_at: number
          code: string
          status: string
          submitted_at: number | null
          confirmed_at: number | null
          rejected_at: number | null
          reject_reason: string | null
          waived_at: number | null
          updated_at: number
        }>()
      const payments = results || []
      const access = computeCourseAccess(payments, Date.now())
      out.push({
        planId: plan.id,
        enrollmentId: plan.enrollment_id,
        courseId: plan.course_id,
        courseName: plan.course_name,
        bannerUrl: plan.banner_url,
        teacherId: plan.teacher_id,
        teacherName: plan.teacher_name,
        totalMinor: plan.total_minor,
        totalEgp: formatEgpMinor(plan.total_minor),
        installments: plan.installments,
        intervalDays: plan.interval_days,
        createdAt: plan.created_at,
        access,
        payments: payments.map((p) => ({
          id: p.id,
          installmentNo: p.installment_no,
          amountMinor: p.amount_minor,
          amountEgp: formatEgpMinor(p.amount_minor),
          dueAt: p.due_at,
          code: p.code,
          status: p.status,
          submittedAt: p.submitted_at,
          confirmedAt: p.confirmed_at,
          rejectedAt: p.rejected_at,
          rejectReason: p.reject_reason,
          waivedAt: p.waived_at,
          updatedAt: p.updated_at,
        })),
      })
    }
    return json(out)
  }

  const paymentRoute = path.match(/^\/api\/payments\/(\d+)$/)
  if (paymentRoute && method === 'GET') {
    const found = await paymentForViewer(env, user, Number(paymentRoute[1]))
    if (!found) return json({ error: 'Payment not found.' }, 404)
    const proof = await env.DB.prepare(
      'SELECT sender_number, created_at FROM payment_proofs WHERE payment_id = ?1',
    )
      .bind(found.row.id)
      .first<{ sender_number: string | null; created_at: number }>()
    return json({
      ...paymentJson(found.row, true),
      viewerRole: found.role,
      hasProof: !!proof,
      proofAt: proof?.created_at ?? null,
      senderNumber: proof?.sender_number ?? null,
      canPay:
        found.role === 'student' &&
        ['awaiting_payment', 'rejected'].includes(found.row.status),
      canReplaceProof:
        found.role === 'student' &&
        found.row.status === 'submitted' &&
        proofUploadState({ status: found.row.status, submittedAt: found.row.submitted_at }).ok,
      proofReplaceUntil: proofReplaceUntil({ status: found.row.status, submittedAt: found.row.submitted_at }),
    })
  }

  const instapayRedirect = path.match(/^\/api\/payments\/(\d+)\/instapay$/)
  if (instapayRedirect && method === 'GET') {
    const found = await paymentForViewer(env, user, Number(instapayRedirect[1]))
    if (!found || found.role !== 'student') return json({ error: 'Payment not found.' }, 404)
    if (!['awaiting_payment', 'rejected'].includes(found.row.status))
      return json({ error: 'This installment is already submitted or settled.' }, 409)
    if (!(await checkRate(env, `payment:instapay:user:${user.id}`, 60, 60 * 60 * 1000)))
      return json({ error: 'Too many InstaPay opens. Please try again later.' }, 429)

    const teacher = await env.DB.prepare('SELECT instapay_link_enc FROM teachers WHERE id = ?1')
      .bind(found.row.teacher_id)
      .first<{ instapay_link_enc: string | null }>()
    if (!teacher?.instapay_link_enc)
      return json({ error: 'Your teacher has not set up InstaPay yet. Please contact them.' }, 409)
    const link = await decryptAtRest(env, teacher.instapay_link_enc)
    if (!link)
      return json(
        { error: 'The InstaPay link is unavailable right now. Please contact your teacher.' },
        409,
      )
    const validated = validateInstapayLink(link)
    if (!validated.ok)
      return json(
        { error: 'The teacher’s InstaPay link is invalid. Please contact your teacher.' },
        409,
      )

    // Never log the link itself.
    console.log(`InstaPay redirect: payment=${found.row.id} user=${user.id}`)
    const redirectHeaders = new Headers(SECURITY_HEADERS)
    redirectHeaders.set('Location', validated.value)
    redirectHeaders.set('cache-control', 'no-store')
    redirectHeaders.set('referrer-policy', 'no-referrer')
    return new Response(null, { status: 302, headers: redirectHeaders })
  }

  const proofRoute = path.match(/^\/api\/payments\/(\d+)\/proof$/)
  if (proofRoute && method === 'POST') {
    if (!(await checkRate(env, `payment:proof:user:${user.id}`, 20, 60 * 60 * 1000)))
      return json({ error: 'Too many screenshot uploads. Please try again later.' }, 429)
    const found = await paymentForViewer(env, user, Number(proofRoute[1]))
    if (!found || found.role !== 'student')
      return json({ error: 'Payment not found.' }, 404)
    const row = found.row
    // A sent screenshot may only be swapped shortly after sending (wrong file).
    // Later the teacher may already be reviewing it, so it stays locked until
    // they reject it.
    const uploadState = proofUploadState({ status: row.status, submittedAt: row.submitted_at })
    if (!uploadState.ok && uploadState.reason === 'settled')
      return json({ error: 'This installment is already settled.' }, 409)
    const replacing = row.status === 'submitted'
    if (!uploadState.ok)
      return json(
        {
          error:
            'Your screenshot is already with your teacher. If it is wrong, ask them to reject it so you can upload a new one.',
          code: 'proof_locked',
        },
        409,
      )

    const body = await readJson<{ image?: unknown; senderNumber?: unknown }>(request, 2_500_000)
    const sender = validateSenderNumber(body.senderNumber)
    if (!sender.ok || !sender.value) {
      return json({ error: sender.error || 'Enter the phone number you transferred from.' }, 400)
    }
    const senderNumber = sender.value
    const proof = parsePaymentProof(body.image)
    if ('error' in proof) return json({ error: proof.error }, 400)

    const studentCode = await ensureStudentCode(env, user)
    const studentLabel = `${studentNameOf(row)} (${studentCode})`
    const now = Date.now()
    let ledgerRef = row.ledger_ref

    if (!(row.status === 'submitted' && row.ledger_ref)) {
      const retry = row.status === 'rejected'
      const source = retry
        ? {
            type: 'course_payment_retry',
            id: `${row.id}:${row.rejected_at ?? row.updated_at}`,
          }
        : { type: 'course_payment', id: row.id }
      try {
        const record = await recordLedger(env, {
          kind: 'course_payment',
          amountMinor: row.amount_minor,
          from: { type: 'student', id: user.id, label: studentLabel },
          to: { type: 'teacher', id: row.teacher_id, label: row.teacher_name },
          method: 'instapay',
          status: 'pending',
          source,
          reference: row.code,
          courseId: row.course_id,
          teacherId: row.teacher_id,
          note: `Installment ${row.installment_no}/${row.installments} · ${row.course_name}`,
          createdBy: user.id,
        })
        ledgerRef = record.ref
      } catch (err) {
        console.error('Could not record the InstaPay ledger entry:', err)
        return json(
          { error: 'Could not record the payment. Nothing was submitted — please try again.' },
          500,
        )
      }
    }

    // One atomic batch: the status guard runs first and the screenshot is only
    // written when that guard matched, so a confirmed, waived or locked payment
    // can never have its screenshot swapped by a racing upload. A replacement
    // keeps the original submitted_at, so the replace window cannot be renewed.
    const [updated] = await env.DB.batch([
      env.DB.prepare(SUBMIT_PROOF_STATUS_SQL).bind(now, ledgerRef, row.id, now - PROOF_REPLACE_WINDOW_MS),
      env.DB.prepare(SUBMIT_PROOF_IMAGE_SQL).bind(row.id, proof.dataUrl, proof.mime, proof.size, senderNumber, now),
    ])
    if (!updated.meta.changes)
      return json(
        {
          error: replacing
            ? 'Your screenshot is already with your teacher. If it is wrong, ask them to reject it so you can upload a new one.'
            : 'The payment changed meanwhile. Reload the page and try again.',
          code: replacing ? 'proof_locked' : undefined,
        },
        409,
      )

    if (replacing && row.teacher_user_id) {
      // The teacher may already have the old screenshot open: tell them it changed.
      await createNotification(
        env,
        row.teacher_user_id,
        'payment_proof_replaced',
        `Screenshot replaced · ${studentNameOf(row)} · ${row.course_name}`,
        `Installment ${row.installment_no}/${row.installments} · code ${row.code} · from ${senderNumber}. Review the new screenshot before confirming.`,
        '/teacher/payments',
        now,
      )
    }

    if (row.status !== 'submitted' && row.teacher_user_id) {
      const title = `Payment submitted · ${studentNameOf(row)} · ${row.course_name}`
      const notifBody = `Installment ${row.installment_no}/${row.installments} · ${formatEgpMinor(
        row.amount_minor,
      )} · code ${row.code} · from ${senderNumber}`
      await createNotification(
        env,
        row.teacher_user_id,
        'payment_submitted',
        title,
        notifBody,
        '/teacher/payments',
        now,
      )
      const teacherEmail = await env.DB.prepare('SELECT email FROM users WHERE id = ?1')
        .bind(row.teacher_user_id)
        .first<{ email: string }>()
      if (teacherEmail?.email) {
        const safeStudent = escapeHtml(studentNameOf(row))
        const safeCourse = escapeHtml(row.course_name)
        const safeAmount = escapeHtml(formatEgpMinor(row.amount_minor))
        const safeCode = escapeHtml(row.code)
        const safeSender = escapeHtml(senderNumber)
        const paymentsUrl = `${appBaseUrl(env)}/app/teacher/payments`
        const text =
          `${studentNameOf(row)} submitted an InstaPay payment for ${row.course_name}.\n\n` +
          `Installment: ${row.installment_no} of ${row.installments}\n` +
          `Amount: ${formatEgpMinor(row.amount_minor)}\n` +
          `Transaction code: ${row.code}\n` +
          `Sender number: ${senderNumber}\n\n` +
          `Review it here: ${paymentsUrl}`
        const html =
          `<div style="font-family:Inter,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
          `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Payment submitted</h2>` +
          `<p style="font-size:14px;line-height:1.6;"><strong>${safeStudent}</strong> submitted an InstaPay payment for <strong>${safeCourse}</strong>.</p>` +
          `<table style="font-size:14px;line-height:1.7;margin:16px 0;"><tr><td style="padding-right:14px;color:#8a7868;">Installment</td><td>${row.installment_no} of ${row.installments}</td></tr>` +
          `<tr><td style="padding-right:14px;color:#8a7868;">Amount</td><td><strong>${safeAmount}</strong></td></tr>` +
          `<tr><td style="padding-right:14px;color:#8a7868;">Code</td><td><code>${safeCode}</code></td></tr>` +
          `<tr><td style="padding-right:14px;color:#8a7868;">Sender number</td><td>${safeSender}</td></tr></table>` +
          `<p><a href="${paymentsUrl}" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Review the payment</a></p>` +
          `<p style="font-size:11.5px;color:#8a7868;">The screenshot is private and is never attached to email.</p></div>`
        background(sendPaymentEmail(env, teacherEmail.email, title, text, html))
      }
    }

    return json({ ok: true, status: 'submitted', senderNumber })
  }

  if (proofRoute && method === 'GET') {
    const found = await paymentForViewer(env, user, Number(proofRoute[1]))
    if (!found) return json({ error: 'Payment not found.' }, 404)
    const proof = await env.DB.prepare(
      'SELECT image, mime FROM payment_proofs WHERE payment_id = ?1',
    )
      .bind(found.row.id)
      .first<{ image: string; mime: string }>()
    if (!proof) return json({ error: 'No screenshot has been uploaded.' }, 404)
    const match = PAYMENT_PROOF_DATA_RE.exec(proof.image)
    const bytes = match ? base64ToBytes(match[2]) : null
    if (!bytes) return json({ error: 'The screenshot is unavailable.' }, 404)
    const ext = proof.mime === 'image/png' ? 'png' : proof.mime === 'image/webp' ? 'webp' : 'jpg'
    const body = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(body).set(bytes)
    return new Response(body, {
      headers: {
        'content-type': proof.mime,
        'content-security-policy': "default-src 'none'",
        'cache-control': 'no-store',
        'content-disposition': `inline; filename="payment-proof-${found.row.id}.${ext}"`,
        'x-content-type-options': 'nosniff',
      },
    })
  }

  /* ---------- teacher endpoints (room-scoped) ---------- */
  if (path.startsWith('/api/teacher')) {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    let room = await myTeacherRow(env, user.id)
    // Admins get their own demo room on first visit so they can manage every portal.
    if (!room && user.is_admin === 1) {
      const name =
        user.display_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email.split('@')[0]
      await env.DB.prepare(
        "INSERT INTO teachers (user_id, name, title, plan, plan_started_at, override_unlimited) VALUES (?1, ?2, 'Platform admin', 'yearly', ?3, 1)",
      )
        .bind(user.id, name, Date.now())
        .run()
      room = await myTeacherRow(env, user.id)
    }
    if (!room) return json({ error: 'No teacher room linked to this account yet.' }, 403)
    // The platform owner's own room — and any room granted the exclusive unlimited
    // override (`override_unlimited`, set via the admin limits endpoint) — never
    // hits plan caps or expiry. Turning the override off stops the self-heal.
    if (user.is_admin === 1 || room.override_unlimited === 1) {
      const exp = effectivePlanExpiresAt(room.plan, room.plan_started_at, room.plan_expires_at)
      const needsPlan = !room.plan || room.plan === 'free' || (exp !== null && exp <= Date.now() + 7 * 86_400_000)
      if (room.override_unlimited !== 1 || needsPlan || room.room_status !== 'active') {
        await env.DB.prepare(
          `UPDATE teachers SET override_unlimited = 1, room_status = 'active',
             plan = CASE WHEN ?2 = 1 THEN 'yearly' ELSE plan END,
             plan_started_at = CASE WHEN ?2 = 1 THEN ?3 ELSE plan_started_at END,
             plan_expires_at = CASE WHEN ?2 = 1 THEN NULL ELSE plan_expires_at END
           WHERE id = ?1`,
        )
          .bind(room.id, needsPlan ? 1 : 0, Date.now())
          .run()
        room = (await myTeacherRow(env, user.id))!
      }
    }
    if (room.room_status === 'suspended' && user.is_admin !== 1)
      return json({ error: 'Your room is suspended. Contact the admin.' }, 403)
    const state = await roomState(env, room)

    /* ---------- teacher course-notes Library (own NotesRoom Durable Object) ---------- */
    if (path.startsWith('/api/teacher/notes')) {
      return handleNotesRoute({
        request,
        env,
        path,
        method,
        json,
        checkRate,
        teacherId: room.id,
      })
    }

    const paymentStatuses = new Set([
      'awaiting_payment',
      'submitted',
      'confirmed',
      'rejected',
      'refunded',
      'waived',
    ])
    /** Shared filters for the teacher payments list, detail and CSV export. */
    const teacherPaymentFilter = (search: URLSearchParams) => {
      const where = ['cp.teacher_id = ?1']
      const params: Array<string | number> = [room.id]
      const status = (search.get('status') || '').trim()
      if (status && status !== 'all' && paymentStatuses.has(status)) {
        where.push(`cp.status = ?${params.length + 1}`)
        params.push(status)
      }
      const courseId = Number(search.get('courseId'))
      if (Number.isSafeInteger(courseId) && courseId > 0) {
        where.push(`cp.course_id = ?${params.length + 1}`)
        params.push(courseId)
      }
      const from = Number(search.get('from'))
      if (Number.isFinite(from) && from > 0) {
        where.push(`COALESCE(cp.confirmed_at, cp.submitted_at, cp.created_at) >= ?${params.length + 1}`)
        params.push(from)
      }
      const to = Number(search.get('to'))
      if (Number.isFinite(to) && to > 0) {
        where.push(`COALESCE(cp.confirmed_at, cp.submitted_at, cp.created_at) <= ?${params.length + 1}`)
        params.push(to)
      }
      const q = clean(search.get('q'), 80).toLowerCase()
      if (q) {
        const like = `%${q}%`
        where.push(
          `(lower(COALESCE(u.display_name, '')) LIKE ?${params.length + 1}
            OR lower(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) LIKE ?${params.length + 2}
            OR lower(COALESCE(u.student_code, '')) LIKE ?${params.length + 3}
            OR lower(cp.code) LIKE ?${params.length + 4})`,
        )
        params.push(like, like, like, like)
      }
      return { where: where.join(' AND '), params, status, q }
    }

    if (path === '/api/teacher/room' && method === 'GET') return json(state)

    // Live video class invite + share links for this teacher's room.
    if ((path === '/api/teacher/invites/live' && method === 'GET') || (path === '/api/teacher/invites/live/reset' && method === 'POST')) {
      const secret = inviteSecret(env)
      if (!secret) return json({ error: 'Invite links are not available on this server.' }, 503)
      const scope = `live:${room.id}`
      const nonce = method === 'POST' ? await resetInvite(env, scope, user.id) : await inviteNonce(env, scope, user.id)
      if (method === 'POST') await auditAdmin(env, user.id, 'invite.reset', scope)
      const origin = new URL(request.url).origin
      const token = await signInvite(secret, scope, nonce, Date.now() + LIVE_INVITE_TTL_MS)
      return json({
        inviteUrl: `${origin}/share/live/${room.id}?invite=${encodeURIComponent(token)}`,
        shareUrl: `${origin}/share/live/${room.id}?k=${await shareSig(secret, 'live', room.id)}`,
        expiresAt: Date.now() + LIVE_INVITE_TTL_MS,
      })
    }

    if (path === '/api/teacher/instapay' && method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT instapay_link_enc, instapay_updated_at FROM teachers WHERE id = ?1',
      )
        .bind(room.id)
        .first<{ instapay_link_enc: string | null; instapay_updated_at: number | null }>()
      let masked: string | null = null
      if (row?.instapay_link_enc) {
        const link = await decryptAtRest(env, row.instapay_link_enc)
        masked = link ? maskInstapayLink(link) : null
      }
      return json({
        configured: !!row?.instapay_link_enc,
        masked: row?.instapay_link_enc ? masked : null,
        updatedAt: row?.instapay_updated_at ?? null,
      })
    }

    if (path === '/api/teacher/instapay' && method === 'PUT') {
      if (!(await checkRate(env, `instapay:set:user:${user.id}`, 10, 60 * 60 * 1000)))
        return json({ error: 'Too many attempts to change the link. Try again later.' }, 429)
      const body = await readJson<{ link?: unknown }>(request)
      const validated = validateInstapayLink(body.link)
      if (!validated.ok) return json({ error: validated.error, instapay: true }, 400)
      const encrypted = await encryptAtRest(env, validated.value)
      if (!encrypted)
        return json(
          {
            error:
              'Encryption is not configured on this server (TOKEN_ENC_KEY), so the InstaPay link cannot be saved.',
          },
          503,
        )
      const now = Date.now()
      await env.DB.prepare(
        'UPDATE teachers SET instapay_link_enc = ?1, instapay_updated_at = ?2 WHERE id = ?3',
      )
        .bind(encrypted, now, room.id)
        .run()
      await auditAdmin(env, user.id, 'teacher.instapay_update', String(room.id))
      return json({
        ok: true,
        configured: true,
        masked: maskInstapayLink(validated.value),
        updatedAt: now,
      })
    }

    if (path === '/api/teacher/room/external-link' && method === 'PUT') {
      const body = await readJson<{ meetUrl?: string | null }>(request)
      const raw = clean(body.meetUrl, 500)
      if (!raw) {
        await env.DB.prepare(
          'UPDATE teachers SET external_meet_url_enc = NULL, external_provider = NULL WHERE id = ?1',
        )
          .bind(room.id)
          .run()
        return json({ ok: true, configured: false, provider: null, url: null })
      }
      const parsed = parseExternalMeetingUrl(raw)
      if (!parsed) {
        return json(
          { error: 'Enter a valid Google Meet (https://meet.google.com/…) or Zoom (https://zoom.us/j/…) link.' },
          400,
        )
      }
      const encrypted = await encryptAtRest(env, parsed.url)
      if (!encrypted) {
        return json(
          { error: 'Encryption is not configured on this server (TOKEN_ENC_KEY), so the meeting link cannot be saved.' },
          503,
        )
      }
      await env.DB.prepare(
        'UPDATE teachers SET external_meet_url_enc = ?1, external_provider = ?2 WHERE id = ?3',
      )
        .bind(encrypted, parsed.provider, room.id)
        .run()
      return json({ ok: true, configured: true, provider: parsed.provider, url: parsed.url })
    }

    if (
      path === '/api/teacher/room/plan' ||
      path.startsWith('/api/teacher/room/payments')
    ) {
      const handled = await handleTeacherRoomSubscriptionRoute(
        buildRoomSubDeps(request, env, path, method, user),
        room,
      )
      if (handled) return handled
    }

    if (path === '/api/teacher/my-courses' && method === 'GET') {
      const { results } = await env.DB.prepare(`${COURSE_SELECT} WHERE c.teacher_id = ?1 ORDER BY c.id`)
        .bind(room.id)
        .all<CourseRow>()
      return json((results || []).map((r) => mapCourse(r)))
    }

    if (path === '/api/teacher/courses' && method === 'POST') {
      if (!state.plan?.active) return json({ error: 'Choose a room plan first.' }, 403)
      if (state.plan.maxCourses !== null && state.plan.usage.courses >= state.plan.maxCourses)
        return json({ error: `Your plan allows up to ${state.plan.maxCourses} course(s).` }, 403)
      const body = await readJson<{
        name?: string
        subject?: string
        subjectCode?: string
        board?: string
        level?: string
        examSession?: string
        price?: number
        installments?: number
        installmentIntervalDays?: number
        installmentAmounts?: unknown
        description?: string
        bannerUrl?: string | null
      }>(request)
      const name = clean(body.name, 120)
      const subject = clean(body.subject, 60)
      const subjectCode = clean(body.subjectCode, 30)
      const board = clean(body.board, 40)
      const level = clean(body.level, 60)
      if (!name || !subject || !level) return json({ error: 'Name, subject and level are required.' }, 400)
      const examSession = clean(body.examSession, 40) || null
      const sessionError = examSessionError(board, examSession)
      if (sessionError) return json({ error: sessionError }, 400)
      const terms = parseCoursePaymentTerms(
        body.price,
        body.installments,
        body.installmentIntervalDays,
        body.installmentAmounts,
      )
      if (terms.error) return json({ error: terms.error }, 400)
      if (terms.price && room.instapay_configured !== 1)
        return json(
          {
            error:
              'Save your InstaPay payment link before publishing a paid course. Students pay you directly through InstaPay.',
            instapayRequired: true,
          },
          403,
        )
      const bannerUrl = newCourseBanner(body.bannerUrl, subjectCode || null)
      const now = Date.now()
      const requesterEmail = (user.email || '').trim().toLowerCase()
      const autoApproved = user.is_admin === 1 || COURSE_AUTO_APPROVE_EMAILS.has(requesterEmail)
      const status = autoApproved ? 'approved' : 'pending'
      const res = await env.DB.prepare(
        `INSERT INTO courses
           (teacher_id, name, subject, subject_code, board, level, exam_session, price, installments,
            installment_interval_days, installment_amounts_minor, description, banner_url, status,
            submitted_at, reviewed_at, reviewed_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)`,
      )
        .bind(
          room.id,
          name,
          subject,
          subjectCode || null,
          board || null,
          level,
          examSession,
          terms.price,
          terms.installments,
          terms.intervalDays,
          terms.installments > 1 ? JSON.stringify(terms.amountsMinor) : null,
          clean(body.description, 1000) || null,
          bannerUrl,
          status,
          now,
          autoApproved ? now : null,
          autoApproved ? user.id : null,
          now,
        )
        .run()
      // Empty profile slots get the subject's banner / avatar (never overwrites).
      const profile = await fillTeacherProfileDefaults(env, room.id, subjectCode || null).catch((err) => {
        console.error('Default profile banner failed:', err)
        return {}
      })
      if (!autoApproved) {
        const courseId = Number(res.meta.last_row_id)
        const subjectLine = `${subject}${subjectCode ? ` (${subjectCode})` : ''} · ${level}`
        const text = [
          `A new course is waiting for verification.`,
          ``,
          `Course: ${name}`,
          `Teacher: ${room.name} (${requesterEmail || 'unknown email'})`,
          `Subject: ${subjectLine}`,
          `Price: ${terms.price ? `${terms.price} EGP` : 'Free'}`,
          ``,
          `Review it in the admin panel: https://empirica.pages.dev/app/requests`,
        ].join('\n')
        const html = `<div style="font-family:Inter,sans-serif;max-width:540px;margin:0 auto;padding:24px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
          `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">New course waiting for verification</h2>` +
          `<p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(name)}</strong></p>` +
          `<p style="font-size:13.5px;line-height:1.6;color:#6e5b4e;">Teacher: ${escapeHtml(room.name)} (${escapeHtml(requesterEmail || 'unknown')})<br>Subject: ${escapeHtml(subjectLine)}<br>Price: ${escapeHtml(terms.price ? `${terms.price} EGP` : 'Free')}</p>` +
          `<p style="font-size:14px;"><a href="https://empirica.pages.dev/app/requests" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Review course request</a></p>` +
          `</div>`
        background(
          sendAdminCourseRequestEmail(
            env,
            `New course request: ${name} — ${room.name}`,
            text,
            html,
          ).then((sent) => {
            if (!sent) console.warn('Course approval email was not delivered (Resend token or COURSE_REVIEW_EMAIL missing).')
          }),
        )
      }
      return json({
        ok: true,
        id: res.meta.last_row_id,
        profile,
        status,
        pending: !autoApproved,
        message: autoApproved ? null : 'Course submitted for admin verification.',
      })
    }

    const teacherCourse = path.match(/^\/api\/teacher\/courses\/(\d+)$/)
    if (teacherCourse && (method === 'PUT' || method === 'DELETE')) {
      const courseId = Number(teacherCourse[1])
      const own = await env.DB.prepare('SELECT id FROM courses WHERE id = ?1 AND teacher_id = ?2')
        .bind(courseId, room.id)
        .first()
      if (!own) return json({ error: 'Course not found in your room.' }, 404)
      if (method === 'PUT') {
        const res = await saveCourseEdits(env, courseId, await readJson<CourseEditBody>(request), {
          name: 'Your room',
          hasInstapay: room.instapay_configured === 1,
        })
        if ('error' in res) return json({ error: res.error, instapayRequired: res.instapayRequired }, res.status)
        // A rejected course edited by its teacher goes back into the review queue.
        const current = await env.DB.prepare('SELECT name, status FROM courses WHERE id = ?1')
          .bind(courseId)
          .first<{ name: string; status: string | null }>()
        if (current?.status === 'rejected') {
          const now = Date.now()
          const requesterEmail = (user.email || '').trim().toLowerCase()
          const autoApproved = user.is_admin === 1 || COURSE_AUTO_APPROVE_EMAILS.has(requesterEmail)
          await env.DB.prepare(
            `UPDATE courses SET status = ?1, approval_note = NULL, submitted_at = ?2,
               reviewed_at = ?3, reviewed_by = ?4 WHERE id = ?5`,
          )
            .bind(autoApproved ? 'approved' : 'pending', now, autoApproved ? now : null, autoApproved ? user.id : null, courseId)
            .run()
          if (!autoApproved) {
            background(
              sendAdminCourseRequestEmail(
                env,
                `Course resubmitted: ${current.name} — ${room.name}`,
                `Teacher ${room.name} (${requesterEmail || 'unknown'}) edited a rejected course and resubmitted it for verification.\n\nReview: https://empirica.pages.dev/app/requests`,
                `<div style="font-family:Inter,sans-serif;max-width:540px;margin:0 auto;padding:24px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;"><h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Course resubmitted for verification</h2><p style="font-size:14px;line-height:1.6;"><strong>${escapeHtml(current.name)}</strong> by ${escapeHtml(room.name)} (${escapeHtml(requesterEmail || 'unknown')}).</p><p style="font-size:14px;"><a href="https://empirica.pages.dev/app/requests" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Review course request</a></p></div>`,
              ).catch(() => {}),
            )
          }
        }
        await auditAdmin(env, user.id, 'course.update', String(courseId))
        const updated = await env.DB.prepare('SELECT COALESCE(status, \'approved\') AS status FROM courses WHERE id = ?1')
          .bind(courseId)
          .first<{ status: string }>()
        return json({ ok: true, status: updated?.status ?? 'approved' })
      }
      const res = await deleteCourseSafely(env, courseId)
      if ('error' in res) return json({ error: res.error }, res.status)
      await auditAdmin(env, user.id, 'course.delete', String(courseId), 'name' in res ? res.name : null)
      return json({ ok: true })
    }

    if (path === '/api/teacher/overview' && method === 'GET') {
      background(scanPaymentReminders(env, { teacherId: room.id }).catch((err) => {
        console.error('Payment reminder scan failed:', err)
      }))
      const { results: cs } = await env.DB.prepare(`${COURSE_SELECT} WHERE c.teacher_id = ?1 ORDER BY c.id`)
        .bind(room.id)
        .all<CourseRow>()
      const courses = (cs || []).map((r) => mapCourse(r))
      let students = 0
      let lessonsTotal = 0
      for (const c of courses) {
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM enrollments WHERE course_id = ?1')
          .bind(c.id)
          .first<{ n: number }>()
        students += n?.n ?? 0
        lessonsTotal += c.lessonCount
      }
      const { results: hw } = await env.DB.prepare(
        `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.course_id, c.name AS course_name
         FROM homework h JOIN courses c ON c.id = h.course_id
         WHERE c.teacher_id = ?1 ORDER BY h.created_at DESC LIMIT 50`,
      )
        .bind(room.id)
        .all()
      return json({
        room: { id: room.id, name: room.name },
        plan: state.plan,
        courses,
        studentCount: students,
        lessonsTotal,
        homework: (hw || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          dueAt: r.due_at,
          createdAt: r.created_at,
          courseId: r.course_id,
          courseName: r.course_name,
        })),
      })
    }

    const teacherCourseLessons = path.match(/^\/api\/teacher\/courses\/(\d+)\/lessons$/)
    if (teacherCourseLessons && method === 'GET') {
      const courseId = Number(teacherCourseLessons[1])
      if (!(await ownsCourse(env, room.id, courseId))) return json({ error: 'Not your room.' }, 403)
      const { results } = await env.DB.prepare(
        'SELECT id, title, description, video_url, storage_path, position FROM lessons WHERE course_id = ?1 ORDER BY position',
      )
        .bind(courseId)
        .all()
      return json(
        (results || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          videoUrl: r.video_url,
          hasVideo: !!(r.video_url || r.storage_path),
          position: r.position,
        })),
      )
    }

    if (path === '/api/teacher/lessons' && method === 'POST') {
      const body = await readJson<{
        courseId?: number
        title?: string
        description?: string
        videoUrl?: string
        sourceHeight?: number
        forceAutoScale?: boolean
        sizeBytes?: number
      }>(request)
      const courseId = Number(body.courseId)
      const title = clean(body.title, 200)
      let videoUrl = normalizeVideoUrl(body.videoUrl)
      if (!courseId || !title || !videoUrl)
        return json({ error: 'Course, title and a valid https video link are required.' }, 400)
      if (!state.authorized)
        return json(
          { error: 'Your room is not authorized yet. Choose a plan (or wait for admin approval) before uploading lessons.', unauthorized: true },
          403,
        )
      if (!(await ownsCourse(env, room.id, courseId))) return json({ error: 'Not your room.' }, 403)
      if (!state.unlimited && state.plan.maxLessons !== null && state.plan.usage.lessons >= state.plan.maxLessons)
        return json({ error: `Your plan allows up to ${state.plan.maxLessons} lessons. Upgrade to add more.` }, 403)

      const maxHeight = state.unlimited ? 4320 : (state.plan.maxHeight ?? 720)
      const sourceHeight =
        Number.isFinite(Number(body.sourceHeight)) && Number(body.sourceHeight) > 0
          ? Math.round(Number(body.sourceHeight))
          : null
      const sizeBytes =
        Number.isFinite(Number(body.sizeBytes)) && Number(body.sizeBytes) > 0
          ? Math.round(Number(body.sizeBytes))
          : null

      if (!state.unlimited && sizeBytes && state.plan.maxStorageGb) {
        const limitBytes = state.plan.maxStorageGb * 1024 * 1024 * 1024
        if ((state.plan.usage.storageBytes ?? 0) + sizeBytes > limitBytes) {
          await logRoomUsage(env, {
            teacherId: room.id,
            kind: 'limit_block',
            note: `R2 storage cap (${state.plan.maxStorageGb} GB) exceeded`,
          })
          return json(
            {
              error: `Adding this lesson exceeds your ${state.plan.maxStorageGb} GB Cloudflare R2 storage cap.`,
            },
            403,
          )
        }
      }

      let downscaled = false
      if (!state.unlimited && sourceHeight && sourceHeight > maxHeight) {
        if (body.forceAutoScale === false) {
          await logRoomUsage(env, {
            teacherId: room.id,
            kind: 'limit_block',
            quality: `${maxHeight}p`,
            note: `Lesson upload ${sourceHeight}p rejected (> ${maxHeight}p cap)`,
          })
          return json(
            {
              error: `Source video height (${sourceHeight}p) exceeds your plan's ${maxHeight}p limit.`,
            },
            403,
          )
        }
        downscaled = true
      }

      const storedMaxHeight = state.unlimited ? (sourceHeight || 1080) : maxHeight
      if (storedMaxHeight <= 720 && videoUrl.includes('youtube-nocookie.com/embed/') && !videoUrl.includes('vq=')) {
        videoUrl += `${videoUrl.includes('?') ? '&' : '?'}vq=hd720`
      }

      const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM lessons WHERE course_id = ?1')
        .bind(courseId)
        .first<{ p: number }>()
      const ins = await env.DB.prepare(
        `INSERT INTO lessons (course_id, title, description, video_url, max_height, source_height, size_bytes, position, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
        .bind(
          courseId,
          title,
          clean(body.description, 500) || null,
          videoUrl,
          storedMaxHeight,
          sourceHeight,
          sizeBytes,
          pos?.p ?? 1,
          Date.now(),
        )
        .run()

      if (downscaled && sourceHeight) {
        await logRoomUsage(env, {
          teacherId: room.id,
          kind: 'downscale_lesson',
          quality: `${storedMaxHeight}p`,
          note: `Auto-scaled lesson "${title.slice(0, 50)}" ${sourceHeight}p → ${storedMaxHeight}p`,
        })
      }
      if (sizeBytes) {
        await logRoomUsage(env, {
          teacherId: room.id,
          kind: 'r2_upload',
          bytesEstimated: sizeBytes,
          quality: `${storedMaxHeight}p`,
          note: `Lesson "${title.slice(0, 50)}" registered`,
        })
      }

      return json({
        ok: true,
        id: Number(ins.meta.last_row_id),
        maxHeight: storedMaxHeight,
        sourceHeight,
        downscaled,
        notice: downscaled
          ? `Source (${sourceHeight}p) exceeded your plan limit and is automatically capped at ${storedMaxHeight}p.`
          : null,
      })
    }

    if (path === '/api/teacher/homework' && method === 'GET') {
      const courseFilter = Number(url.searchParams.get('courseId'))
      const filterSql = Number.isSafeInteger(courseFilter) && courseFilter > 0 ? 'AND c.id = ?2' : ''
      const stmt = env.DB.prepare(
        `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.course_id, c.name AS course_name
         FROM homework h JOIN courses c ON c.id = h.course_id
         WHERE c.teacher_id = ?1 ${filterSql} ORDER BY h.created_at DESC LIMIT 100`,
      )
      const { results } =
        Number.isSafeInteger(courseFilter) && courseFilter > 0
          ? await stmt.bind(room.id, courseFilter).all()
          : await stmt.bind(room.id).all()
      return json(
        (results || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          dueAt: r.due_at,
          createdAt: r.created_at,
          courseId: r.course_id,
          courseName: r.course_name,
        })),
      )
    }

    if (path === '/api/teacher/homework' && method === 'POST') {
      const body = await readJson<{ courseId?: number; title?: string; description?: string; dueAt?: number | null }>(request)
      const courseId = Number(body.courseId)
      const title = clean(body.title, 200)
      if (!courseId || !title) return json({ error: 'Course and title are required.' }, 400)
      if (!(await ownsCourse(env, room.id, courseId))) return json({ error: 'Not your room.' }, 403)
      await env.DB.prepare(
        'INSERT INTO homework (course_id, teacher_id, title, description, due_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
      )
        .bind(courseId, user.id, title, clean(body.description, 2000) || null, body.dueAt ?? null, Date.now())
        .run()
      return json({ ok: true })
    }

    /* ---------- teacher live sessions (counted against the plan) ---------- */
    if (path === '/api/teacher/sessions' && method === 'GET') {
      await reapAbandonedSessions(env, room.id)
      const { results } = await env.DB.prepare(
        `SELECT s.id, s.title, s.starts_at, s.ends_at, s.started_at, s.ended_at, s.created_at, s.kind,
                COALESCE(s.provider, 'empirica') AS provider, s.ended_reason, s.meet_url_enc, s.board_bytes,
                s.course_id, (SELECT c.name FROM courses c WHERE c.id = s.course_id) AS course_name
         FROM teacher_sessions s
         WHERE s.teacher_id = ?1
         ORDER BY s.starts_at DESC LIMIT 100`,
      )
        .bind(room.id)
        .all<{
          id: number
          title: string
          starts_at: number
          ends_at: number
          started_at: number | null
          ended_at: number | null
          created_at: number
          kind: string | null
          provider: string
          ended_reason: string | null
          meet_url_enc: string | null
          board_bytes: number | null
          course_id: number | null
          course_name: string | null
        }>()
      // Board byte accounting, DO-authoritative: refresh every board's figure from
      // its Durable Object (assets SUM(size) + strokes LENGTH) and persist drift, so
      // displayed/quota bytes stay exact even though uploads only incrementally
      // maintain the column. Unreachable DO falls back to the stored figure.
      const boardBytesById = new Map<number, number>()
      await Promise.all(
        (results || [])
          .filter((r) => r.kind === 'board')
          .map(async (r) => {
            const stored = r.board_bytes ?? 0
            const live = await boardDoBytes(env, r.id)
            const bytes = live ?? stored
            if (live !== null && live !== stored) {
              try {
                await env.DB.prepare('UPDATE teacher_sessions SET board_bytes = ?1 WHERE id = ?2')
                  .bind(live, r.id)
                  .run()
              } catch {
                /* column unavailable — figure still reported below */
              }
            }
            boardBytesById.set(r.id, bytes)
          }),
      )
      const out = []
      const shareSecret = inviteSecret(env)
      for (const r of results || []) {
        const meetUrl = r.meet_url_enc ? await decryptAtRest(env, r.meet_url_enc) : null
        const shareKind = r.kind === 'board' ? 'board' : r.provider === 'google_meet' || r.provider === 'zoom' ? 'external' : null
        out.push({
          // Signed share-preview key (lets the preview show the session details).
          shareKey: shareSecret && shareKind ? await shareSig(shareSecret, shareKind, r.id) : null,
          id: r.id,
          title: r.title,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          startedAt: r.started_at,
          endedAt: r.ended_at,
          createdAt: r.created_at,
          kind: r.kind === 'board' ? 'board' : 'live',
          provider: r.kind === 'board' ? 'board' : r.provider,
          endedReason: r.ended_reason,
          meetUrl,
          courseId: r.course_id ?? null,
          courseName: r.course_name ?? null,
          boardBytes: r.kind === 'board' ? boardBytesById.get(r.id) ?? 0 : 0,
        })
      }
      return json(out)
    }

    if (path === '/api/teacher/sessions' && method === 'POST') {
      if (!state.authorized)
        return json(
          { error: 'Your room is not authorized yet. Choose a plan before starting a live session.', unauthorized: true },
          403,
        )
      await reapAbandonedSessions(env, room.id)
      const body = await readJson<{
        title?: string
        startsAt?: number
        endsAt?: number
        meetUrl?: string
        kind?: string
        now?: boolean
        courseId?: number | string | null
        noteId?: string
      }>(request)
      const kind = body.kind === 'board' ? 'board' : 'live'
      let libraryNote: Awaited<ReturnType<typeof fetchNote>> = null
      if (body.noteId !== undefined && body.noteId !== null && body.noteId !== '') {
        if (kind !== 'board') return json({ error: 'Only a board session can open a saved note.' }, 400)
        if (!env.NOTES) return json({ error: 'The notes library is not configured on this deployment yet.' }, 503)
        if (typeof body.noteId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(body.noteId))
          return json({ error: 'Note not found in your Library.' }, 404)
        libraryNote = await fetchNote(env, room.id, body.noteId)
        if (!libraryNote) return json({ error: 'Note not found in your Library.' }, 404)
      }
      const rawCourseId =
        body.courseId === undefined || body.courseId === null || body.courseId === ''
          ? libraryNote?.courseId
          : Number(body.courseId)
      let courseId: number | null = null
      if (rawCourseId !== undefined && rawCourseId !== null && !Number.isNaN(rawCourseId)) {
        if (!Number.isSafeInteger(rawCourseId) || rawCourseId <= 0 || !(await ownsCourse(env, room.id, rawCourseId)))
          return json({ error: 'Course not found in your room.' }, 403)
        if (libraryNote && rawCourseId !== libraryNote.courseId)
          return json({ error: 'This note belongs to a different course.' }, 400)
        courseId = rawCourseId
      }
      const isExternalLive = kind === 'live' && state.conferenceMode === 'external'
      const rawMeetInput = clean(body.meetUrl, 500)
      // "Start board now", "Start external live class now", or an instant start from a
      // Meet/Zoom link in Empirica mode (validity is enforced by the parse below).
      const instant =
        body.now === true && (kind === 'board' || isExternalLive || Boolean(rawMeetInput))
      const title =
        clean(body.title, 160) ||
        (instant ? (kind === 'board' ? (libraryNote?.title.slice(0, 160) || 'Board session') : 'External Live Class') : '')
      const maxDurationMins = state.unlimited
        ? 240
        : isExternalLive
          ? 240
          : (state.plan.maxSessionMinutes || 60)
      const startsAt = instant ? Date.now() : Number(body.startsAt)
      const endsAt = instant ? startsAt + maxDurationMins * 60_000 : Number(body.endsAt)
      if (!title || !startsAt || !endsAt || endsAt <= startsAt)
        return json({ error: 'Title, start and end time are required.' }, 400)
      const durationMins = Math.round((endsAt - startsAt) / 60_000)
      if (!state.unlimited && !isExternalLive && durationMins > maxDurationMins) {
        return json(
          {
            error: `Your plan caps each session at ${maxDurationMins} minutes (requested ${durationMins} min). Shorten the window to match your plan.`,
          },
          403,
        )
      }
      if (kind === 'board') {
        if (
          !state.unlimited &&
          state.plan.maxBoardSessions !== null &&
          state.plan.usage.boardSessions >= state.plan.maxBoardSessions
        ) {
          return json(
            {
              error: `Your plan allows ${state.plan.maxBoardSessions} board sessions. Upgrade or renew to add more.`,
            },
            403,
          )
        }
      } else if (
        !isExternalLive &&
        !state.unlimited &&
        state.plan.maxOnlineSessions !== null &&
        state.plan.usage.sessions >= state.plan.maxOnlineSessions
      ) {
        return json(
          {
            error: `Your plan allows ${state.plan.maxOnlineSessions} live online sessions. Upgrade or ask the admin for a limit increase.`,
          },
          403,
        )
      }

      const rawMeet = rawMeetInput || (isExternalLive ? state.externalMeeting.url || '' : '')
      let parsedExternal: ReturnType<typeof parseExternalMeetingUrl> = null
      if (rawMeet) {
        parsedExternal = parseExternalMeetingUrl(rawMeet)
        if (!parsedExternal) {
          return json(
            { error: 'Enter a valid Google Meet (https://meet.google.com/…) or Zoom (https://zoom.us/j/…) link.' },
            400,
          )
        }
      } else if (isExternalLive) {
        return json(
          {
            error: 'Enter your Google Meet or Zoom link before starting an External Conference class.',
            missingExternalLink: true,
          },
          400,
        )
      }

      const meetEnc = parsedExternal && kind === 'live' ? await encryptAtRest(env, parsedExternal.url) : null
      if (parsedExternal && kind === 'live' && !meetEnc) {
        return json({ error: 'Encryption is not configured on this server (TOKEN_ENC_KEY).' }, 503)
      }
      const provider = kind === 'board' ? 'board' : (parsedExternal?.provider ?? 'empirica')
      if (instant) {
        const conflict = findSessionConflict(await runningTeacherSessions(env, room.id), null)
        if (conflict) return sessionConflictResponse(conflict)
      }
      const created = await env.DB.prepare(
        `INSERT INTO teacher_sessions
           (teacher_id, course_id, title, starts_at, ends_at, meet_url_enc, created_at, kind, provider, started_at, host_last_seen_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
        .bind(
          room.id,
          courseId,
          title,
          startsAt,
          endsAt,
          meetEnc,
          Date.now(),
          kind,
          provider,
          instant ? startsAt : null,
          instant ? startsAt : null,
        )
        .run()
      const sessionId = Number(created.meta.last_row_id)
      if (libraryNote) {
        try {
          const attached = await boardStub(env, sessionId).fetch('https://board/note/attach', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-board-role': 'teacher' },
            body: JSON.stringify({
              noteId: libraryNote.id,
              noteTitle: libraryNote.title,
              teacherId: room.id,
              tab: libraryNote.tab,
              strokes: libraryNote.strokes,
            }),
          })
          if (!attached.ok) throw new Error('attach failed')
        } catch {
          await env.DB.prepare('DELETE FROM teacher_sessions WHERE id = ?1').bind(sessionId).run().catch(() => {})
          return json({ error: 'Could not open this note on the board. Try again.' }, 502)
        }
      }
      return json({ ok: true, id: sessionId, kind, provider, courseId, noteId: libraryNote?.id ?? null })
    }

    const teacherSessionAction = path.match(/^\/api\/teacher\/sessions\/(\d+)\/(start|end|heartbeat|leave)$/)
    if (teacherSessionAction && method === 'POST') {
      if (!state.authorized)
        return json(
          { error: 'Your room is not authorized yet. Choose a plan before starting a live session.', unauthorized: true },
          403,
        )
      const sessionId = Number(teacherSessionAction[1])
      const action = teacherSessionAction[2]
      const now = Date.now()
      let res
      if (action === 'start') {
        await reapAbandonedSessions(env, room.id)
        const conflict = findSessionConflict(await runningTeacherSessions(env, room.id), sessionId)
        if (conflict) return sessionConflictResponse(conflict)
        res = await env.DB.prepare(
          'UPDATE teacher_sessions SET started_at = ?1, host_last_seen_at = ?1, host_left_at = NULL, ended_at = NULL, ended_reason = NULL WHERE id = ?2 AND teacher_id = ?3',
        )
          .bind(now, sessionId, room.id)
          .run()
      } else if (action === 'heartbeat') {
        res = await env.DB.prepare(
          'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2 AND teacher_id = ?3 AND ended_at IS NULL',
        )
          .bind(now, sessionId, room.id)
          .run()
      } else if (action === 'leave') {
        res = await env.DB.prepare(
          'UPDATE teacher_sessions SET host_left_at = ?1 WHERE id = ?2 AND teacher_id = ?3 AND ended_at IS NULL AND host_left_at IS NULL',
        )
          .bind(now, sessionId, room.id)
          .run()
      } else {
        res = await env.DB.prepare(
          "UPDATE teacher_sessions SET ended_at = ?1, ended_reason = COALESCE(ended_reason, 'manual'), host_left_at = NULL WHERE id = ?2 AND teacher_id = ?3",
        )
          .bind(now, sessionId, room.id)
          .run()
      }
      if (!res.meta.changes && (action === 'start' || action === 'end')) {
        return json({ error: 'Session not found.' }, 404)
      }
      if (action === 'end' && env.BOARD) {
        const row = await env.DB.prepare('SELECT kind FROM teacher_sessions WHERE id = ?1').bind(sessionId).first<{ kind: string }>()
        if (row?.kind === 'board') await boardStub(env, sessionId).fetch('https://board/end?reason=manual', { method: 'POST' })
      }
      return json({
        ok: true,
        startedAt: action === 'start' ? now : null,
        endedAt: action === 'end' ? now : null,
      })
    }

    const teacherSessionDelete = path.match(/^\/api\/teacher\/sessions\/(\d+)$/)
    if (teacherSessionDelete && method === 'DELETE') {
      const sessionId = Number(teacherSessionDelete[1])
      const row = await env.DB.prepare('SELECT kind FROM teacher_sessions WHERE id = ?1 AND teacher_id = ?2')
        .bind(sessionId, room.id)
        .first<{ kind: string }>()
      await env.DB.prepare('DELETE FROM teacher_sessions WHERE id = ?1 AND teacher_id = ?2')
        .bind(sessionId, room.id)
        .run()
      // Deleting a board session also deletes its strokes and page images.
      if (row?.kind === 'board' && env.BOARD) {
        await boardStub(env, sessionId).fetch('https://board/wipe', { method: 'POST' })
      }
      if (row?.kind === 'board') await dropInvite(env, `board:${sessionId}`).catch(() => {})
      return json({ ok: true })
    }

    /* ---------- teacher payments ---------- */
    if (path === '/api/teacher/payments' && method === 'GET') {
      background(scanPaymentReminders(env, { teacherId: room.id }).catch((err) => {
        console.error('Payment reminder scan failed:', err)
      }))
      const filter = teacherPaymentFilter(url.searchParams)
      const sort = url.searchParams.get('sort') === 'oldest' ? 'ASC' : 'DESC'
      const order =
        filter.status === 'submitted'
          ? 'cp.submitted_at ASC'
          : `COALESCE(cp.confirmed_at, cp.submitted_at, cp.created_at) ${sort}`
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 500)
      const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0)

      const { results } = await env.DB.prepare(
        `SELECT cp.*, pl.installments,
                c.name AS course_name, u.display_name, u.first_name, u.last_name,
                u.email, u.student_code,
                pp.sender_number AS sender_number, pp.created_at AS proof_at,
                CASE WHEN pp.payment_id IS NOT NULL THEN 1 ELSE 0 END AS has_proof
         FROM course_payments cp
         JOIN course_payment_plans pl ON pl.id = cp.plan_id
         JOIN courses c ON c.id = cp.course_id
         LEFT JOIN users u ON u.id = cp.user_id
         LEFT JOIN payment_proofs pp ON pp.payment_id = cp.id
         WHERE ${filter.where}
         ORDER BY ${order}
         LIMIT ?${filter.params.length + 1} OFFSET ?${filter.params.length + 2}`,
      )
        .bind(...filter.params, limit, offset)
        .all<{
          id: number
          plan_id: number
          user_id: string
          course_id: number
          teacher_id: number
          installment_no: number
          amount_minor: number
          due_at: number
          code: string
          status: string
          submitted_at: number | null
          confirmed_at: number | null
          rejected_at: number | null
          reject_reason: string | null
          waived_at: number | null
          waive_reason: string | null
          created_at: number
          updated_at: number
          installments: number
          course_name: string
          display_name: string | null
          first_name: string | null
          last_name: string | null
          email: string
          student_code: string | null
          sender_number: string | null
          proof_at: number | null
          has_proof: number
        }>()

      const totals = await env.DB.prepare(
        `SELECT COUNT(*) AS count,
                COALESCE(SUM(CASE WHEN cp.status = 'confirmed' THEN cp.amount_minor ELSE 0 END), 0) AS confirmed_minor,
                COALESCE(SUM(CASE WHEN cp.status = 'submitted' THEN cp.amount_minor ELSE 0 END), 0) AS submitted_minor,
                COALESCE(SUM(CASE WHEN cp.status IN ('confirmed', 'submitted') THEN cp.amount_minor ELSE 0 END), 0) AS total_minor
         FROM course_payments cp
         LEFT JOIN users u ON u.id = cp.user_id
         JOIN courses c ON c.id = cp.course_id
         WHERE ${filter.where}`,
      )
        .bind(...filter.params)
        .first<{
          count: number
          confirmed_minor: number
          submitted_minor: number
          total_minor: number
        }>()

      const { results: courses } = await env.DB.prepare(
        'SELECT id, name FROM courses WHERE teacher_id = ?1 ORDER BY name',
      )
        .bind(room.id)
        .all<{ id: number; name: string }>()

      return json({
        items: (results || []).map((r) => ({
          id: r.id,
          planId: r.plan_id,
          studentId: r.user_id,
          studentName:
            r.display_name ||
            [r.first_name, r.last_name].filter(Boolean).join(' ') ||
            (r.email ? r.email.split('@')[0] : 'Deleted user'),
          studentCode: r.student_code,
          studentEmail: r.email,
          courseId: r.course_id,
          courseName: r.course_name,
          installmentNo: r.installment_no,
          installments: r.installments,
          amountMinor: r.amount_minor,
          amountEgp: formatEgpMinor(r.amount_minor),
          dueAt: r.due_at,
          code: r.code,
          status: r.status,
          submittedAt: r.submitted_at,
          confirmedAt: r.confirmed_at,
          rejectedAt: r.rejected_at,
          rejectReason: r.reject_reason,
          waivedAt: r.waived_at,
          waiveReason: r.waive_reason,
          createdAt: r.created_at,
          hasProof: r.has_proof === 1,
          proofAt: r.proof_at ?? null,
          senderNumber: r.sender_number ?? null,
        })),
        totals: {
          count: totals?.count ?? 0,
          confirmedMinor: totals?.confirmed_minor ?? 0,
          submittedMinor: totals?.submitted_minor ?? 0,
          totalMinor: totals?.total_minor ?? 0,
          confirmedEgp: formatEgpMinor(totals?.confirmed_minor ?? 0),
          submittedEgp: formatEgpMinor(totals?.submitted_minor ?? 0),
          totalEgp: formatEgpMinor(totals?.total_minor ?? 0),
        },
        courses: courses || [],
      })
    }

    if (path === '/api/teacher/payments/export' && method === 'GET') {
      const filter = teacherPaymentFilter(url.searchParams)
      const { results } = await env.DB.prepare(
        `SELECT cp.id, cp.code, cp.installment_no, cp.amount_minor, cp.status, cp.due_at,
                cp.submitted_at, cp.confirmed_at, cp.rejected_at, cp.reject_reason,
                pl.installments, c.name AS course_name, pp.sender_number AS sender_number,
                u.display_name, u.first_name, u.last_name, u.email, u.student_code
         FROM course_payments cp
         JOIN course_payment_plans pl ON pl.id = cp.plan_id
         JOIN courses c ON c.id = cp.course_id
         LEFT JOIN users u ON u.id = cp.user_id
         LEFT JOIN payment_proofs pp ON pp.payment_id = cp.id
         WHERE ${filter.where}
         ORDER BY COALESCE(cp.confirmed_at, cp.submitted_at, cp.created_at) DESC
         LIMIT 10000`,
      )
        .bind(...filter.params)
        .all<{
          id: number
          code: string
          installment_no: number
          amount_minor: number
          status: string
          due_at: number
          submitted_at: number | null
          confirmed_at: number | null
          rejected_at: number | null
          reject_reason: string | null
          installments: number
          course_name: string
          display_name: string | null
          first_name: string | null
          last_name: string | null
          email: string
          student_code: string | null
          sender_number: string | null
        }>()

      const csvCell = (value: unknown) => {
        let text = String(value ?? '')
        // Formula-injection protection: never let a cell start a formula.
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
        return `"${text.replace(/"/g, '""')}"`
      }
      const rows: string[] = [
        [
          'Payment ID',
          'Transaction code',
          'Student',
          'User ID',
          'Email',
          'Sender number',
          'Course',
          'Installment',
          'Amount (EGP)',
          'Status',
          'Due',
          'Submitted',
          'Confirmed',
          'Rejected',
          'Reject reason',
        ]
          .map(csvCell)
          .join(','),
      ]
      for (const r of results || []) {
        rows.push(
          [
            r.id,
            r.code,
            r.display_name ||
              [r.first_name, r.last_name].filter(Boolean).join(' ') ||
              (r.email ? r.email.split('@')[0] : 'Deleted user'),
            r.student_code || '',
            r.email,
            r.sender_number || '',
            r.course_name,
            `${r.installment_no}/${r.installments}`,
            (r.amount_minor / 100).toFixed(2),
            r.status,
            new Date(r.due_at).toISOString(),
            r.submitted_at ? new Date(r.submitted_at).toISOString() : '',
            r.confirmed_at ? new Date(r.confirmed_at).toISOString() : '',
            r.rejected_at ? new Date(r.rejected_at).toISOString() : '',
            r.reject_reason || '',
          ]
            .map(csvCell)
            .join(','),
        )
      }
      await auditAdmin(env, user.id, 'teacher.payments_export', String(room.id), String(rows.length - 1))
      return new Response(rows.join('\r\n'), {
        headers: {
          ...SECURITY_HEADERS,
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="empirica-payments-${new Date()
            .toISOString()
            .slice(0, 10)}.csv"`,
          'cache-control': 'no-store',
        },
      })
    }

    const teacherPaymentDetail = path.match(/^\/api\/teacher\/payments\/(\d+)$/)
    if (teacherPaymentDetail && method === 'GET') {
      const row = await env.DB.prepare(`${paymentSelect} WHERE cp.id = ?1 AND cp.teacher_id = ?2`)
        .bind(Number(teacherPaymentDetail[1]), room.id)
        .first<PaymentRow>()
      if (!row) return json({ error: 'Payment not found.' }, 404)
      const { results } = await env.DB.prepare(
        `SELECT id, installment_no, amount_minor, due_at, code, status, submitted_at,
                confirmed_at, rejected_at, reject_reason, waived_at, waive_reason
         FROM course_payments WHERE plan_id = ?1 ORDER BY installment_no`,
      )
        .bind(row.plan_id)
        .all<{
          id: number
          installment_no: number
          amount_minor: number
          due_at: number
          code: string
          status: string
          submitted_at: number | null
          confirmed_at: number | null
          rejected_at: number | null
          reject_reason: string | null
          waived_at: number | null
          waive_reason: string | null
        }>()
      const planPayments = results || []
      const access = computeCourseAccess(planPayments, Date.now())
      const proof = await env.DB.prepare(
        'SELECT sender_number, created_at FROM payment_proofs WHERE payment_id = ?1',
      )
        .bind(row.id)
        .first<{ sender_number: string | null; created_at: number }>()
      return json({
        ...paymentJson(row, true),
        studentEmail: row.student_email,
        hasProof: !!proof,
        proofAt: proof?.created_at ?? null,
        senderNumber: proof?.sender_number ?? null,
        access,
        planPayments: planPayments.map((p) => ({
          id: p.id,
          installmentNo: p.installment_no,
          amountMinor: p.amount_minor,
          amountEgp: formatEgpMinor(p.amount_minor),
          dueAt: p.due_at,
          code: p.code,
          status: p.status,
          submittedAt: p.submitted_at,
          confirmedAt: p.confirmed_at,
          rejectedAt: p.rejected_at,
          rejectReason: p.reject_reason,
          waivedAt: p.waived_at,
          waiveReason: p.waive_reason,
        })),
      })
    }

    const teacherPaymentAction = path.match(/^\/api\/teacher\/payments\/(\d+)\/(confirm|reject|waive)$/)
    if (teacherPaymentAction && method === 'POST') {
      const paymentId = Number(teacherPaymentAction[1])
      const action = teacherPaymentAction[2]
      const body = await readJson<{ reason?: string; proofAt?: unknown }>(request)
      const reason = clean(body.reason, 500)
      if (action !== 'confirm' && !reason)
        return json({ error: 'Give a reason so the student understands.' }, 400)
      // The screenshot version the teacher looked at. A confirm only applies to
      // that exact screenshot, so a swap after review can never be confirmed.
      const seenProofAt = parseSeenProofAt(body.proofAt)

      const row = await env.DB.prepare(`${paymentSelect} WHERE cp.id = ?1 AND cp.teacher_id = ?2`)
        .bind(paymentId, room.id)
        .first<PaymentRow>()
      if (!row) return json({ error: 'Payment not found.' }, 404)

      const now = Date.now()
      if (action === 'confirm') {
        if (row.status === 'confirmed') return json({ ok: true, status: 'confirmed', already: true })
        if (row.status !== 'submitted')
          return json({ error: 'Only a submitted payment can be confirmed.' }, 409)
        const currentProof = await env.DB.prepare('SELECT created_at FROM payment_proofs WHERE payment_id = ?1')
          .bind(row.id)
          .first<{ created_at: number }>()
        if (!proofMatchesSeen(currentProof?.created_at ?? null, seenProofAt))
          return json(
            {
              error: 'The student replaced the screenshot. Review the new one, then confirm.',
              code: 'proof_changed',
            },
            409,
          )
        if (row.ledger_ref) {
          await setPaymentLedgerStatus(
            env,
            row,
            'confirmed',
            user.id,
            `Confirmed installment ${row.installment_no}/${row.installments}`,
          )
        } else {
          const record = await recordLedger(env, {
            kind: 'course_payment',
            amountMinor: row.amount_minor,
            from: {
              type: 'student',
              id: row.user_id,
              label: `${studentNameOf(row)} (${row.student_code || 'no ID'})`,
            },
            to: { type: 'teacher', id: row.teacher_id, label: row.teacher_name },
            method: 'instapay',
            status: 'confirmed',
            source: { type: 'course_payment_confirm', id: `${row.id}:${row.submitted_at ?? row.updated_at}` },
            reference: row.code,
            courseId: row.course_id,
            teacherId: row.teacher_id,
            note: `Installment ${row.installment_no}/${row.installments} · ${row.course_name}`,
            createdBy: user.id,
          })
          await env.DB.prepare('UPDATE course_payments SET ledger_ref = ?1 WHERE id = ?2')
            .bind(record.ref, row.id)
            .run()
        }
        const res = await env.DB.prepare(CONFIRM_PAYMENT_SQL)
          .bind(now, row.id, room.id, seenProofAt)
          .run()
        if (!res.meta.changes) {
          const current = await env.DB.prepare('SELECT status FROM course_payments WHERE id = ?1')
            .bind(row.id)
            .first<{ status: string }>()
          if (current?.status === 'submitted')
            return json(
              {
                error: 'The student replaced the screenshot. Review the new one, then confirm.',
                code: 'proof_changed',
              },
              409,
            )
          if (current?.status !== 'confirmed')
            return json({ error: 'The payment changed meanwhile. Reload and try again.' }, 409)
          return json({ ok: true, status: 'confirmed', already: true })
        }
        const title = `Payment confirmed · ${row.course_name}`
        await createNotification(
          env,
          row.user_id,
          'payment_confirmed',
          title,
          `Installment ${row.installment_no}/${row.installments} · ${formatEgpMinor(row.amount_minor)} · ${row.code}`,
          `/pay/${row.id}`,
          now,
        )
        if (row.student_email) {
          const safeCourse = escapeHtml(row.course_name)
          const amount = escapeHtml(formatEgpMinor(row.amount_minor))
          const link = `${appBaseUrl(env)}/app/pay/${row.id}`
          const text = `Your teacher confirmed your payment for ${row.course_name}.\n\nInstallment ${row.installment_no} of ${row.installments}\nAmount: ${formatEgpMinor(row.amount_minor)}\nCode: ${row.code}\n\n${link}`
          const html =
            `<div style="font-family:Inter,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
            `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Payment confirmed</h2>` +
            `<p style="font-size:14px;line-height:1.6;">Your payment for <strong>${safeCourse}</strong> has been confirmed.</p>` +
            `<p style="font-size:14px;line-height:1.6;">Installment ${row.installment_no} of ${row.installments} · <strong>${amount}</strong></p>` +
            `<p><a href="${link}" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Open your payment</a></p></div>`
          background(sendPaymentEmail(env, row.student_email, title, text, html))
        }
        await auditAdmin(env, user.id, 'payment.confirm', String(row.id))
        return json({ ok: true, status: 'confirmed' })
      }

      if (action === 'reject') {
        if (row.status === 'rejected') return json({ ok: true, status: 'rejected', already: true })
        if (row.status !== 'submitted')
          return json({ error: 'Only a submitted payment can be rejected.' }, 409)
        if (row.ledger_ref)
          await setPaymentLedgerStatus(env, row, 'rejected', user.id, reason)
        const res = await env.DB.prepare(
          `UPDATE course_payments
           SET status = 'rejected', rejected_at = ?1, reject_reason = ?2, updated_at = ?1
           WHERE id = ?3 AND teacher_id = ?4 AND status = 'submitted'`,
        )
          .bind(now, reason, row.id, room.id)
          .run()
        if (!res.meta.changes)
          return json({ error: 'The payment changed meanwhile. Reload and try again.' }, 409)
        const title = `Payment rejected · ${row.course_name}`
        await createNotification(
          env,
          row.user_id,
          'payment_rejected',
          title,
          `Installment ${row.installment_no}/${row.installments} · ${formatEgpMinor(row.amount_minor)} · Reason: ${reason}`,
          `/pay/${row.id}`,
          now,
        )
        if (row.student_email) {
          const safeCourse = escapeHtml(row.course_name)
          const safeReason = escapeHtml(reason)
          const link = `${appBaseUrl(env)}/app/pay/${row.id}`
          const text = `Your teacher could not confirm your payment for ${row.course_name}.\n\nReason: ${reason}\n\nOpen the checkout to upload a new screenshot: ${link}`
          const html =
            `<div style="font-family:Inter,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
            `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Payment rejected</h2>` +
            `<p style="font-size:14px;line-height:1.6;">Your payment for <strong>${safeCourse}</strong> could not be confirmed.</p>` +
            `<p style="font-size:14px;line-height:1.6;">Reason: ${safeReason}</p>` +
            `<p><a href="${link}" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Upload a new screenshot</a></p></div>`
          background(sendPaymentEmail(env, row.student_email, title, text, html))
        }
        await auditAdmin(env, user.id, 'payment.reject', String(row.id), reason)
        return json({ ok: true, status: 'rejected' })
      }

      // waive
      if (row.status === 'waived') return json({ ok: true, status: 'waived', already: true })
      if (['confirmed', 'refunded'].includes(row.status))
        return json({ error: 'A confirmed or refunded payment cannot be waived.' }, 409)
      if (row.ledger_ref) {
        const entry = await env.DB.prepare('SELECT id, status FROM ledger_entries WHERE ref = ?1')
          .bind(row.ledger_ref)
          .first<{ id: number; status: string }>()
        if (entry?.status === 'confirmed')
          return json({ error: 'The money is already confirmed; record a refund instead.' }, 409)
        if (entry?.status === 'pending') {
          const ledger = await setLedgerStatus(env, { id: entry.id }, 'void', user.id, reason)
          if (ledger.ok === false) return json({ error: ledger.error }, 500)
        }
      }
      const res = await env.DB.prepare(
        `UPDATE course_payments
         SET status = 'waived', waived_at = ?1, waive_reason = ?2, updated_at = ?1
         WHERE id = ?3 AND teacher_id = ?4
           AND status IN ('awaiting_payment', 'submitted', 'rejected', 'refunded')`,
      )
        .bind(now, reason, row.id, room.id)
        .run()
      if (!res.meta.changes) return json({ error: 'The payment changed meanwhile.' }, 409)
      const title = `Payment waived · ${row.course_name}`
      await createNotification(
        env,
        row.user_id,
        'payment_waived',
        title,
        `Installment ${row.installment_no}/${row.installments} · ${formatEgpMinor(row.amount_minor)} · ${reason}`,
        `/pay/${row.id}`,
        now,
      )
      await auditAdmin(env, user.id, 'payment.waive', String(row.id), reason)
      return json({ ok: true, status: 'waived' })
    }

    if (path === '/api/teacher/students' && method === 'GET') {
      // One query instead of one-per-student: a full class stays well under
      // D1's 50-query free-plan limit.
      const { results } = await env.DB.prepare(
        `SELECT e.id AS enrollment_id, u.id, u.email, u.display_name, u.first_name, u.last_name,
                u.student_code, u.whatsapp, c.name AS course_name, e.course_id, e.created_at AS enrolled_at,
                (SELECT COUNT(*) FROM lesson_progress p
                 JOIN lessons l ON l.id = p.lesson_id
                 WHERE p.user_id = u.id AND l.course_id = e.course_id) AS lessons_done
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         JOIN courses c ON c.id = e.course_id
         WHERE c.teacher_id = ?1
         ORDER BY e.created_at DESC`,
      )
        .bind(room.id)
        .all<{
          enrollment_id: number
          id: string
          email: string
          display_name: string | null
          first_name: string | null
          last_name: string | null
          student_code: string | null
          whatsapp: string | null
          course_name: string
          course_id: number
          enrolled_at: number
          lessons_done: number
        }>()
      return json(
        (results || []).map((r) => ({
          enrollmentId: r.enrollment_id,
          id: r.id,
          email: r.email,
          studentCode: r.student_code,
          whatsapp: r.whatsapp ?? null,
          displayName: r.display_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
          courseName: r.course_name,
          courseId: r.course_id,
          enrolledAt: r.enrolled_at,
          lessonsDone: r.lessons_done ?? 0,
        })),
      )
    }

    // Teachers can revoke a student's access to one of their own courses.
    const revokeEnrollment = path.match(/^\/api\/teacher\/enrollments\/(\d+)$/)
    if (revokeEnrollment && method === 'DELETE') {
      const enrollment = await env.DB.prepare(
        `SELECT e.id FROM enrollments e JOIN courses c ON c.id = e.course_id
         WHERE e.id = ?1 AND c.teacher_id = ?2`,
      )
        .bind(Number(revokeEnrollment[1]), room.id)
        .first()
      if (!enrollment) return json({ error: 'Enrollment not found in your room.' }, 404)
      await env.DB.prepare('DELETE FROM enrollments WHERE id = ?1').bind(Number(revokeEnrollment[1])).run()
      return json({ ok: true })
    }

    if (path === '/api/teacher/history' && method === 'GET') {
      await reapAbandonedSessions(env, room.id)
      const now = Date.now()
      const formatDuration = (mins: number) => {
        if (mins < 60) return `${mins}m`
        const h = Math.floor(mins / 60)
        const m = mins % 60
        return m > 0 ? `${h}h ${m}m` : `${h}h`
      }

      const items: Array<{
        id: string
        type: string
        title: string
        detail: string | null
        date: number
        startsAt?: number
        endsAt?: number | null
        durationMin?: number | null
        status?: 'live' | 'completed' | 'auto_ended' | 'missed' | 'scheduled'
        kind?: 'live' | 'board' | 'homework' | 'lesson'
        provider?: string | null
        endedReason?: string | null
        courseId?: number | null
        courseName?: string | null
      }> = []

      const { results: sessions } = await env.DB.prepare(
        `SELECT s.id, s.title, s.starts_at, s.ends_at, s.started_at, s.ended_at, s.created_at, s.kind,
                COALESCE(s.provider, 'empirica') AS provider, s.ended_reason, s.course_id,
                (SELECT c.name FROM courses c WHERE c.id = s.course_id) AS course_name
         FROM teacher_sessions s
         WHERE s.teacher_id = ?1
         ORDER BY COALESCE(s.started_at, s.starts_at, s.created_at) DESC
         LIMIT 150`,
      )
        .bind(room.id)
        .all<{
          id: number
          title: string
          starts_at: number
          ends_at: number
          started_at: number | null
          ended_at: number | null
          created_at: number
          kind: string | null
          provider: string
          ended_reason: string | null
          course_id: number | null
          course_name: string | null
        }>()

      const sessionWindows: Array<{ start: number; end: number }> = []
      for (const r of sessions || []) {
        const isBoard = r.kind === 'board'
        const actualStart = r.started_at ?? r.starts_at ?? r.created_at
        const actualEnd = r.ended_at ?? (r.started_at ? null : r.ends_at)
        let status: 'live' | 'completed' | 'auto_ended' | 'missed' | 'scheduled'
        if (r.ended_at) {
          status = r.ended_reason === 'host_absent' ? 'auto_ended' : 'completed'
        } else if (r.started_at) {
          status = 'live'
        } else if (r.ends_at < now) {
          status = 'missed'
        } else {
          status = 'scheduled'
        }

        let durationMin: number | null = null
        if (r.started_at) {
          const stopTs = r.ended_at ?? now
          durationMin = Math.max(1, Math.round((stopTs - r.started_at) / 60_000))
          sessionWindows.push({ start: r.started_at - 120_000, end: (r.ended_at ?? now) + 120_000 })
        } else if (r.ends_at > r.starts_at) {
          durationMin = Math.max(1, Math.round((r.ends_at - r.starts_at) / 60_000))
          sessionWindows.push({ start: r.starts_at - 120_000, end: r.ends_at + 120_000 })
        }

        const providerLabel =
          isBoard
            ? 'Interactive Board'
            : r.provider === 'google_meet'
              ? 'Google Meet'
              : r.provider === 'zoom'
                ? 'Zoom'
                : 'Empirica Live'
        const detailParts: string[] = [providerLabel]
        if (durationMin !== null) detailParts.push(formatDuration(durationMin))
        if (status === 'auto_ended') detailParts.push('Auto-ended (host away 15m)')
        else if (status === 'live') detailParts.push('In progress')
        else if (status === 'missed') detailParts.push('Window elapsed')

        items.push({
          id: `session-${r.id}`,
          type: isBoard ? 'Board Session' : r.provider === 'google_meet' || r.provider === 'zoom' ? 'External Class' : 'Live Class',
          title: r.title,
          detail: detailParts.join(' · '),
          date: actualStart,
          startsAt: actualStart,
          endsAt: actualEnd,
          durationMin,
          status,
          kind: isBoard ? 'board' : 'live',
          provider: isBoard ? 'board' : r.provider,
          endedReason: r.ended_reason,
          courseId: r.course_id ?? null,
          courseName: r.course_name ?? null,
        })
      }

      // Also reconstruct historical LiveKit / Board bursts logged prior to session row tracking
      try {
        const { results: pingRows } = await env.DB.prepare(
          `SELECT id, kind, duration_sec, created_at
           FROM room_usage_logs
           WHERE teacher_id = ?1 AND kind IN ('live_ping', 'board_ping', 'board_rt_ping')
           ORDER BY created_at DESC LIMIT 200`,
        )
          .bind(room.id)
          .all<{ id: number; kind: string; duration_sec: number; created_at: number }>()

        const unlinked = (pingRows || [])
          .filter((p) => !sessionWindows.some((w) => p.created_at >= w.start && p.created_at <= w.end))
          .sort((a, b) => a.created_at - b.created_at)

        const bursts: Array<{ kind: string; start: number; end: number; sec: number; id: number }> = []
        for (const p of unlinked) {
          const last = bursts[bursts.length - 1]
          if (last && last.kind === p.kind && p.created_at - last.end <= 10 * 60_000) {
            last.end = p.created_at
            last.sec += Math.max(15, p.duration_sec || 30)
          } else {
            bursts.push({
              kind: p.kind,
              start: p.created_at - Math.max(15, p.duration_sec || 30) * 1000,
              end: p.created_at,
              sec: Math.max(15, p.duration_sec || 30),
              id: p.id,
            })
          }
        }
        for (const b of bursts) {
          const isBoard = b.kind === 'board_ping' || b.kind === 'board_rt_ping'
          const mins = Math.max(1, Math.round(b.sec / 60))
          items.push({
            id: `usage-${b.id}`,
            type: isBoard ? 'Board Session' : 'Live Class',
            title: isBoard ? 'Instant Board Session' : 'Instant Live Class',
            detail: `${isBoard ? 'Interactive Board' : 'Empirica Live'} · ${formatDuration(mins)}`,
            date: b.start,
            startsAt: b.start,
            endsAt: b.end,
            durationMin: mins,
            status: now - b.end < 2 * 60_000 ? 'live' : 'completed',
            kind: isBoard ? 'board' : 'live',
            provider: isBoard ? 'board' : 'empirica',
          })
        }
      } catch {
        /* usage log table optional */
      }

      const { results: hws } = await env.DB.prepare(
        `SELECT h.id, h.title, h.created_at, c.id AS course_id, c.name AS course_name
         FROM homework h JOIN courses c ON c.id = h.course_id
         WHERE c.teacher_id = ?1 ORDER BY h.created_at DESC LIMIT 100`,
      )
        .bind(room.id)
        .all<{ id: number; title: string; created_at: number; course_id: number; course_name: string }>()
      for (const r of hws || [])
        items.push({
          id: `homework-${r.id}`,
          type: 'Homework',
          title: r.title,
          detail: r.course_name,
          date: r.created_at,
          kind: 'homework',
          courseId: r.course_id,
          courseName: r.course_name,
        })
      const { results: lessons } = await env.DB.prepare(
        `SELECT l.id, l.title, l.created_at, c.id AS course_id, c.name AS course_name
         FROM lessons l JOIN courses c ON c.id = l.course_id
         WHERE c.teacher_id = ?1 ORDER BY l.created_at DESC LIMIT 100`,
      )
        .bind(room.id)
        .all<{ id: number; title: string; created_at: number; course_id: number; course_name: string }>()
      for (const r of lessons || [])
        items.push({
          id: `lesson-${r.id}`,
          type: 'Lesson',
          title: r.title,
          detail: r.course_name,
          date: r.created_at,
          kind: 'lesson',
          courseId: r.course_id,
          courseName: r.course_name,
        })
      items.sort((a, b) => b.date - a.date)
      return json(items.slice(0, 200))
    }

    return json({ error: 'Not found' }, 404)
  }

  /* ---------- therapy (therapist portal; /api/therapy/book below is for clients) ---------- */
  if (path.startsWith('/api/therapy') && path !== '/api/therapy/book') {
    let therapistRow = await env.DB.prepare('SELECT * FROM therapists WHERE user_id = ?1')
      .bind(user.id)
      .first<{ id: number; name: string; title: string | null }>()
    // Admins can open the therapy portal: attach the unlinked clinic profile, or create one.
    if (!therapistRow && user.is_admin === 1) {
      const unlinked = await env.DB.prepare('SELECT * FROM therapists WHERE user_id IS NULL ORDER BY id LIMIT 1')
        .first<{ id: number; name: string; title: string | null }>()
      if (unlinked) {
        await env.DB.prepare('UPDATE therapists SET user_id = ?1 WHERE id = ?2').bind(user.id, unlinked.id).run()
      } else {
        const name =
          user.display_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email.split('@')[0]
        await env.DB.prepare("INSERT INTO therapists (user_id, name, title) VALUES (?1, ?2, 'Psychotherapy')")
          .bind(user.id, name)
          .run()
      }
      therapistRow = await env.DB.prepare('SELECT * FROM therapists WHERE user_id = ?1')
        .bind(user.id)
        .first<{ id: number; name: string; title: string | null }>()
    }
    if (!therapistRow) return json({ error: 'Forbidden — therapists only.' }, 403)

    if (path === '/api/therapy/me' && method === 'GET')
      return json({
        ...therapistRow,
        googleMeet: googleMeetConfigured(env),
        meetStorage: Boolean(await tokenEncKey(env)),
      })

    /* ---------- therapy requests (therapist inbox) ---------- */
    if (path === '/api/therapy/requests' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT r.*, u.email AS client_email, u.display_name AS client_name
         FROM therapy_requests r LEFT JOIN users u ON u.id = r.user_id
         WHERE r.therapist_id = ?1 ORDER BY r.created_at DESC LIMIT 200`,
      )
        .bind(therapistRow.id)
        .all<TherapyRequestRow & { client_email: string | null; client_name: string | null }>()
      const now = Date.now()
      const out = []
      for (const r of results || []) {
        const status = r.status === 'paid' && r.ends_at && r.ends_at < now ? 'completed' : r.status
        out.push({
          id: r.id,
          clientAlias: aliasFor(r.user_id),
          status,
          reason: r.reason,
          goals: r.goals,
          preferredTimes: r.preferred_times,
          contactNote: r.contact_note,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          priceEgp: r.price_egp,
          paymentNote: r.payment_note,
          paymentReference: r.payment_reference,
          declineReason: r.decline_reason,
          paidAt: r.paid_at,
          paymentConfirmedAt: r.payment_confirmed_at,
          meetUri: r.meet_uri_enc ? await decryptAtRest(env, r.meet_uri_enc) : null,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })
      }
      return json(out)
    }

    const reqConfirm = path.match(/^\/api\/therapy\/requests\/(\d+)\/confirm$/)
    if (reqConfirm && method === 'POST') {
      const requestId = Number(reqConfirm[1])
      const body = await readJson<{
        startsAt?: number
        endsAt?: number
        priceEgp?: number
        paymentNote?: string
      }>(request)
      const startsAt = Number(body.startsAt)
      const endsAt = Number(body.endsAt)
      const priceEgp = Math.round(Number(body.priceEgp))
      if (!startsAt || !endsAt || endsAt <= startsAt)
        return json({ error: 'Choose a valid session date and time.' }, 400)
      if (endsAt - startsAt > 4 * 60 * 60 * 1000)
        return json({ error: 'A single session cannot exceed 4 hours.' }, 400)
      if (startsAt < Date.now() - 5 * 60 * 1000)
        return json({ error: 'Choose a future session time.' }, 400)
      if (!Number.isFinite(priceEgp) || priceEgp <= 0)
        return json({ error: 'Set a session price greater than zero.' }, 400)

      const req = await env.DB.prepare(
        'SELECT * FROM therapy_requests WHERE id = ?1 AND therapist_id = ?2',
      )
        .bind(requestId, therapistRow.id)
        .first<TherapyRequestRow>()
      if (!req) return json({ error: 'Request not found.' }, 404)
      if (req.status !== 'pending')
        return json({ error: 'This request has already been handled.' }, 409)

      const clash = await env.DB.prepare(
        `SELECT 1 FROM therapy_requests
         WHERE therapist_id = ?1 AND id != ?2
         AND status IN ('confirmed','payment_review','paid')
         AND starts_at < ?3 AND ends_at > ?4`,
      )
        .bind(therapistRow.id, requestId, endsAt, startsAt)
        .first()
      if (clash) return json({ error: 'That overlaps another confirmed session.' }, 409)

      const paymentNote = clean(body.paymentNote, 1000)
      await env.DB.prepare(
        `UPDATE therapy_requests
         SET status = 'confirmed', starts_at = ?1, ends_at = ?2, price_egp = ?3,
             payment_note = ?4, updated_at = ?5
         WHERE id = ?6 AND therapist_id = ?7`,
      )
        .bind(startsAt, endsAt, priceEgp, paymentNote || null, Date.now(), requestId, therapistRow.id)
        .run()
      return json({ ok: true })
    }

    const reqDecline = path.match(/^\/api\/therapy\/requests\/(\d+)\/decline$/)
    if (reqDecline && method === 'POST') {
      const requestId = Number(reqDecline[1])
      const body = await readJson<{ reason?: string }>(request)
      const req = await env.DB.prepare(
        'SELECT * FROM therapy_requests WHERE id = ?1 AND therapist_id = ?2',
      )
        .bind(requestId, therapistRow.id)
        .first<TherapyRequestRow>()
      if (!req) return json({ error: 'Request not found.' }, 404)
      if (req.status !== 'pending')
        return json({ error: 'This request has already been handled.' }, 409)
      const reason = clean(body.reason, 1000)
      await env.DB.prepare(
        "UPDATE therapy_requests SET status = 'declined', decline_reason = ?1, updated_at = ?2 WHERE id = ?3 AND therapist_id = ?4",
      )
        .bind(reason || null, Date.now(), requestId, therapistRow.id)
        .run()
      return json({ ok: true })
    }

    const reqConfirmPayment = path.match(/^\/api\/therapy\/requests\/(\d+)\/confirm-payment$/)
    if (reqConfirmPayment && method === 'POST') {
      const requestId = Number(reqConfirmPayment[1])
      const body = await readJson<{ meetUri?: string }>(request)
      const manualMeetUri = clean(body.meetUri, 500)
      if (manualMeetUri && !isGoogleMeetUrl(manualMeetUri))
        return json({ error: 'Enter a valid Google Meet link (https://meet.google.com/…).' }, 400)

      const req = await env.DB.prepare(
        'SELECT * FROM therapy_requests WHERE id = ?1 AND therapist_id = ?2',
      )
        .bind(requestId, therapistRow.id)
        .first<TherapyRequestRow>()
      if (!req) return json({ error: 'Request not found.' }, 404)
      if (!['confirmed', 'payment_review'].includes(req.status))
        return json({ error: 'This request is not awaiting payment confirmation.' }, 409)
      if (!req.starts_at || !req.ends_at)
        return json({ error: 'Set the session date before confirming payment.' }, 409)

      let meetUri = req.meet_uri_enc ? await decryptAtRest(env, req.meet_uri_enc) : null
      let googleEventId = req.google_event_id

      if (manualMeetUri) {
        if (req.google_event_id) await deleteGoogleMeetEvent(env, req.google_event_id)
        meetUri = manualMeetUri
        googleEventId = null
      } else if (!meetUri) {
        if (!googleMeetConfigured(env))
          return json(
            {
              error:
                'Google Meet is not connected. Paste a Meet link or configure the Google secrets first.',
            },
            503,
          )
        try {
          const event = await createGoogleMeetEvent(env, {
            summary: `Therapy session — ${therapistRow.name}`,
            description:
              'Private psychotherapy session booked through Empirica. The join link is revealed in Empirica 10 minutes before the session.',
            startsAt: req.starts_at,
            endsAt: req.ends_at,
          })
          meetUri = event.meetUrl
          googleEventId = event.eventId
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Google Meet is unavailable.'
          return json({ error: `Could not create a Google Meet link: ${msg}` }, 502)
        }
      }

      const meetEnc = meetUri ? await encryptAtRest(env, meetUri) : null
      if (meetUri && !meetEnc)
        return json(
          { error: 'Meeting links cannot be stored because the TOKEN_ENC_KEY secret is not configured.' },
          500,
        )

      const now = Date.now()
      await env.DB.prepare(
        `UPDATE therapy_requests
         SET status = 'paid', paid_at = COALESCE(paid_at, ?1), payment_confirmed_at = ?1,
             meet_uri_enc = ?2, google_event_id = ?3, updated_at = ?1
         WHERE id = ?4 AND therapist_id = ?5`,
      )
        .bind(now, meetEnc, googleEventId, requestId, therapistRow.id)
        .run()
      await ledgerTherapyPayment(env, requestId, 'confirmed', user.id)
      return json({ ok: true, meetUri })
    }

    if (path === '/api/therapy/slots' && method === 'POST') {
      const body = await readJson<{ startsAt?: number; endsAt?: number; meetUri?: string }>(request)
      const startsAt = Number(body.startsAt)
      const endsAt = Number(body.endsAt)
      if (!startsAt || !endsAt || endsAt <= startsAt)
        return json({ error: 'Enter a valid start and end time.' }, 400)
      if (endsAt - startsAt > 4 * 60 * 60 * 1000)
        return json({ error: 'A single session cannot exceed 4 hours.' }, 400)
      const clash = await env.DB.prepare(
        `SELECT 1 FROM therapy_slots WHERE therapist_id = ?1 AND booked_by IS NULL
         AND starts_at < ?2 AND ends_at > ?3`,
      )
        .bind(therapistRow.id, endsAt, startsAt)
        .first()
      if (clash) return json({ error: 'That overlaps another open slot.' }, 409)

      const manualMeetUri = clean(body.meetUri, 500)
      if (manualMeetUri && !isGoogleMeetUrl(manualMeetUri))
        return json({ error: 'Enter a valid Google Meet link (https://meet.google.com/…).' }, 400)
      const autoMeet = !manualMeetUri && googleMeetConfigured(env)
      if ((manualMeetUri || autoMeet) && !(await tokenEncKey(env)))
        return json(
          { error: 'Meeting links cannot be stored because the TOKEN_ENC_KEY secret is not configured.' },
          500,
        )

      let meetUri: string | null = manualMeetUri || null
      let googleEventId: string | null = null
      let meetWarning: string | null = null

      if (!meetUri) {
        if (autoMeet) {
          try {
            const event = await createGoogleMeetEvent(env, {
              summary: `Therapy session — ${therapistRow.name}`,
              description:
                'Private psychotherapy session booked through Empirica. The join link is revealed in Empirica 10 minutes before the session.',
              startsAt,
              endsAt,
            })
            meetUri = event.meetUrl
            googleEventId = event.eventId
          } catch (e) {
            const msg = e instanceof Error ? e.message : 'Google Meet is unavailable.'
            return json({ error: `Could not create a Google Meet link: ${msg}` }, 502)
          }
        } else {
          meetWarning =
            'Slot published without a meeting link because Google Meet is not connected. Create one from Availability.'
        }
      }

      const meetEnc = meetUri ? await encryptAtRest(env, meetUri) : null
      if (meetUri && !meetEnc)
        return json(
          { error: 'Meeting links cannot be stored because the TOKEN_ENC_KEY secret is not configured.' },
          500,
        )

      let insert
      try {
        insert = await env.DB.prepare(
          'INSERT INTO therapy_slots (therapist_id, starts_at, ends_at, meet_uri_enc, google_event_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
        )
          .bind(therapistRow.id, startsAt, endsAt, meetEnc, googleEventId, Date.now())
          .run()
      } catch (e) {
        // Do not leave an orphaned calendar event if the slot could not be saved.
        if (googleEventId) await deleteGoogleMeetEvent(env, googleEventId)
        throw e
      }
      return json({ ok: true, id: insert.meta.last_row_id, meetUri, meetWarning })
    }

    const slotDel = path.match(/^\/api\/therapy\/slots\/(\d+)$/)
    if (slotDel && method === 'DELETE') {
      const slot = await env.DB.prepare(
        'SELECT id, google_event_id FROM therapy_slots WHERE id = ?1 AND therapist_id = ?2 AND booked_by IS NULL',
      )
        .bind(Number(slotDel[1]), therapistRow.id)
        .first<{ id: number; google_event_id: string | null }>()
      if (!slot) return json({ error: 'Slot not found or already booked.' }, 404)
      if (slot.google_event_id) await deleteGoogleMeetEvent(env, slot.google_event_id)
      await env.DB.prepare('DELETE FROM therapy_slots WHERE id = ?1 AND therapist_id = ?2 AND booked_by IS NULL')
        .bind(Number(slotDel[1]), therapistRow.id)
        .run()
      return json({ ok: true })
    }

    // Create, replace, or clear the Google Meet link for an existing slot.
    const slotMeet = path.match(/^\/api\/therapy\/slots\/(\d+)\/meet$/)
    if (slotMeet && method === 'PUT') {
      const slotId = Number(slotMeet[1])
      const slot = await env.DB.prepare(
        'SELECT id, starts_at, ends_at, meet_uri_enc, google_event_id FROM therapy_slots WHERE id = ?1 AND therapist_id = ?2',
      )
        .bind(slotId, therapistRow.id)
        .first<{
          id: number
          starts_at: number
          ends_at: number
          meet_uri_enc: string | null
          google_event_id: string | null
        }>()
      if (!slot) return json({ error: 'Session not found.' }, 404)

      const body = await readJson<{ meetUri?: string | null; regenerate?: boolean }>(request)
      const manualMeetUri = typeof body.meetUri === 'string' ? clean(body.meetUri, 500) : ''
      const clearing = body.meetUri === null || body.meetUri === ''
      const regenerate = body.regenerate === true

      if (manualMeetUri && !isGoogleMeetUrl(manualMeetUri))
        return json({ error: 'Enter a valid Google Meet link (https://meet.google.com/…).' }, 400)

      let meetUri: string | null = null
      let googleEventId: string | null = slot.google_event_id

      if (clearing) {
        if (slot.google_event_id) await deleteGoogleMeetEvent(env, slot.google_event_id)
        googleEventId = null
      } else if (manualMeetUri) {
        if (slot.google_event_id) await deleteGoogleMeetEvent(env, slot.google_event_id)
        googleEventId = null
        meetUri = manualMeetUri
      } else if (regenerate || !slot.google_event_id) {
        if (!googleMeetConfigured(env))
          return json(
            {
              error:
                'Google Meet is not connected. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN, or paste a Meet link.',
            },
            503,
          )
        if (slot.google_event_id) await deleteGoogleMeetEvent(env, slot.google_event_id)
        try {
          const event = await createGoogleMeetEvent(env, {
            summary: `Therapy session — ${therapistRow.name}`,
            description:
              'Private psychotherapy session booked through Empirica. The join link is revealed in Empirica 10 minutes before the session.',
            startsAt: slot.starts_at,
            endsAt: slot.ends_at,
          })
          meetUri = event.meetUrl
          googleEventId = event.eventId
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Google Meet is unavailable.'
          return json({ error: `Could not create a Google Meet link: ${msg}` }, 502)
        }
      } else {
        meetUri = slot.meet_uri_enc ? await decryptAtRest(env, slot.meet_uri_enc) : null
      }

      const meetEnc = meetUri ? await encryptAtRest(env, meetUri) : null
      if (meetUri && !meetEnc)
        return json(
          { error: 'Meeting links cannot be stored because the TOKEN_ENC_KEY secret is not configured.' },
          500,
        )

      await env.DB.prepare(
        'UPDATE therapy_slots SET meet_uri_enc = ?1, google_event_id = ?2, meet_ended = 0 WHERE id = ?3 AND therapist_id = ?4',
      )
        .bind(meetEnc, googleEventId, slotId, therapistRow.id)
        .run()
      return json({ ok: true, meetUri })
    }

    if (path === '/api/therapy/sessions' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT s.*, u.email AS client_email, u.display_name AS client_name
         FROM therapy_slots s LEFT JOIN users u ON u.id = s.booked_by
         WHERE s.therapist_id = ?1 ORDER BY s.starts_at DESC LIMIT 100`,
      )
        .bind(therapistRow.id)
        .all<{
          id: number
          starts_at: number
          ends_at: number
          booked_by: string | null
          meet_uri_enc: string | null
          client_email: string | null
          client_name: string | null
        }>()
      const out = []
      for (const r of results || []) {
        out.push({
          id: r.id,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          booked: !!r.booked_by,
          clientAlias: r.booked_by ? aliasFor(r.booked_by) : null,
          meetUri: r.meet_uri_enc ? await decryptAtRest(env, r.meet_uri_enc) : null,
        })
      }
      return json(out)
    }

    if (path === '/api/therapy/history' && method === 'GET') {
      const items: Array<{ id: string; type: string; title: string; detail: string | null; date: number }> = []
      const { results: reqs } = await env.DB.prepare(
        'SELECT id, status, reason, starts_at, created_at FROM therapy_requests WHERE therapist_id = ?1 ORDER BY created_at DESC LIMIT 100',
      )
        .bind(therapistRow.id)
        .all<{ id: number; status: string; reason: string; starts_at: number | null; created_at: number }>()
      for (const r of reqs || [])
        items.push({ id: `request-${r.id}`, type: 'Request', title: r.reason, detail: r.status, date: r.starts_at || r.created_at })
      const { results: slots } = await env.DB.prepare(
        'SELECT id, starts_at, created_at, booked_by FROM therapy_slots WHERE therapist_id = ?1 ORDER BY created_at DESC LIMIT 100',
      )
        .bind(therapistRow.id)
        .all<{ id: number; starts_at: number; created_at: number; booked_by: string | null }>()
      for (const r of slots || [])
        items.push({
          id: `slot-${r.id}`,
          type: 'Session',
          title: r.booked_by ? 'Booked session' : 'Available slot',
          detail: null,
          date: r.starts_at || r.created_at,
        })
      items.sort((a, b) => b.date - a.date)
      return json(items.slice(0, 200))
    }

    return json({ error: 'Not found' }, 404)
  }

  /* ---------- therapy booking (any logged-in user) ---------- */
  if (path === '/api/therapists' && method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, name, title, bio FROM therapists ORDER BY id LIMIT 100',
    ).all()
    return json(results || [])
  }

  const therapistSlots = path.match(/^\/api\/therapists\/(\d+)\/slots$/)
  if (therapistSlots && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, starts_at, ends_at FROM therapy_slots
       WHERE therapist_id = ?1 AND booked_by IS NULL AND ends_at > ?2 ORDER BY starts_at LIMIT 60`,
    )
      .bind(Number(therapistSlots[1]), Date.now())
      .all()
    return json(
      (results || []).map((r: Record<string, unknown>) => ({
        id: r.id,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
      })),
    )
  }

  if (path === '/api/therapy/book' && method === 'POST') {
    const body = await readJson<{ slotId?: number }>(request)
    const slotId = Number(body.slotId)
    if (!slotId) return json({ error: 'Missing slotId.' }, 400)
    const slot = await env.DB.prepare(
      'SELECT id, starts_at, ends_at FROM therapy_slots WHERE id = ?1 AND booked_by IS NULL AND ends_at > ?2',
    )
      .bind(slotId, Date.now())
      .first<{ id: number }>()
    if (!slot) return json({ error: 'That slot is no longer available.' }, 409)
    const res = await env.DB.prepare(
      'UPDATE therapy_slots SET booked_by = ?1, booked_at = ?2 WHERE id = ?3 AND booked_by IS NULL',
    )
      .bind(user.id, Date.now(), slotId)
      .run()
    if (!res.meta.changes) return json({ error: 'That slot is no longer available.' }, 409)
    return json({ ok: true })
  }

  if (path === '/api/me/sessions' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT s.id, s.starts_at, s.ends_at, s.meet_uri_enc, t.name AS therapist_name
       FROM therapy_slots s JOIN therapists t ON t.id = s.therapist_id
       WHERE s.booked_by = ?1 AND s.ends_at > ?2 ORDER BY s.starts_at`,
    )
      .bind(user.id, Date.now() - 24 * 60 * 60 * 1000)
      .all<{ id: number; starts_at: number; ends_at: number; meet_uri_enc: string | null; therapist_name: string }>()
    const out = []
    for (const r of results || []) {
      // Reveal the Meet link only from T-10 minutes until the session ends
      const revealable = Date.now() >= r.starts_at - 10 * 60 * 1000 && Date.now() <= r.ends_at
      out.push({
        id: r.id,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        therapistName: r.therapist_name,
        meetUri: revealable && r.meet_uri_enc ? await decryptAtRest(env, r.meet_uri_enc) : null,
      })
    }
    return json(out)
  }

  /* ---------- therapy requests (client side) ---------- */
  if (path === '/api/me/therapy/requests' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT r.*, t.name AS therapist_name
       FROM therapy_requests r JOIN therapists t ON t.id = r.therapist_id
       WHERE r.user_id = ?1 ORDER BY r.created_at DESC LIMIT 100`,
    )
      .bind(user.id)
      .all<TherapyRequestRow & { therapist_name: string }>()
    const now = Date.now()
    const out = []
    for (const r of results || []) {
      const status = r.status === 'paid' && r.ends_at && r.ends_at < now ? 'completed' : r.status
      const revealAt = r.starts_at ? r.starts_at - 10 * 60 * 1000 : null
      const meetVisible =
        status !== 'completed' &&
        !!r.meet_uri_enc &&
        !!r.starts_at &&
        !!r.ends_at &&
        revealAt !== null &&
        now >= revealAt &&
        now <= r.ends_at
      out.push({
        id: r.id,
        therapistId: r.therapist_id,
        therapistName: r.therapist_name,
        status,
        reason: r.reason,
        goals: r.goals,
        preferredTimes: r.preferred_times,
        contactNote: r.contact_note,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        priceEgp: r.price_egp,
        paymentNote: r.payment_note,
        paymentReference: r.payment_reference,
        declineReason: r.decline_reason,
        meetUri: meetVisible && r.meet_uri_enc ? await decryptAtRest(env, r.meet_uri_enc) : null,
        meetUnlocksAt: revealAt,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })
    }
    return json(out)
  }

  if (path === '/api/me/therapy/requests' && method === 'POST') {
    if (!(await checkRate(env, `therapy-request:${user.id}`, 10, 24 * 60 * 60 * 1000)))
      return json({ error: 'Too many therapy requests. Try again later.' }, 429)
    const body = await readJson<{
      therapistId?: number
      reason?: string
      goals?: string
      preferredTimes?: string
      contactNote?: string
    }>(request)
    const therapistId = Number(body.therapistId)
    const reason = clean(body.reason, 2000)
    if (!therapistId || !reason)
      return json({ error: 'Choose a therapist and explain why you want a session.' }, 400)
    const therapist = await env.DB.prepare('SELECT id, name FROM therapists WHERE id = ?1')
      .bind(therapistId)
      .first<{ id: number; name: string }>()
    if (!therapist) return json({ error: 'Therapist not found.' }, 404)
    const self = await env.DB.prepare('SELECT 1 FROM therapists WHERE id = ?1 AND user_id = ?2')
      .bind(therapistId, user.id)
      .first()
    if (self) return json({ error: 'You cannot request a session from your own therapist profile.' }, 400)
    const active = await env.DB.prepare(
      `SELECT 1 FROM therapy_requests
       WHERE user_id = ?1 AND therapist_id = ?2
       AND status IN ('pending','confirmed','payment_review','paid')`,
    )
      .bind(user.id, therapistId)
      .first()
    if (active)
      return json({ error: 'You already have an active request with this therapist.' }, 409)
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO therapy_requests
       (therapist_id, user_id, status, reason, goals, preferred_times, contact_note, created_at, updated_at)
       VALUES (?1, ?2, 'pending', ?3, ?4, ?5, ?6, ?7, ?7)`,
    )
      .bind(
        therapistId,
        user.id,
        reason,
        clean(body.goals, 2000) || null,
        clean(body.preferredTimes, 500) || null,
        clean(body.contactNote, 500) || null,
        now,
      )
      .run()
    return json({ ok: true })
  }

  const myReqPay = path.match(/^\/api\/me\/therapy\/requests\/(\d+)\/pay$/)
  if (myReqPay && method === 'POST') {
    const requestId = Number(myReqPay[1])
    const body = await readJson<{ reference?: string }>(request)
    const req = await env.DB.prepare(
      'SELECT * FROM therapy_requests WHERE id = ?1 AND user_id = ?2',
    )
      .bind(requestId, user.id)
      .first<TherapyRequestRow>()
    if (!req) return json({ error: 'Request not found.' }, 404)
    if (req.status !== 'confirmed')
      return json({ error: 'This request is not awaiting payment.' }, 409)
    const reference = clean(body.reference, 200)
    await env.DB.prepare(
      "UPDATE therapy_requests SET status = 'payment_review', payment_reference = ?1, updated_at = ?2 WHERE id = ?3 AND user_id = ?4",
    )
      .bind(reference || null, Date.now(), requestId, user.id)
      .run()
    await ledgerTherapyPayment(env, requestId, 'pending', user.id)
    return json({ ok: true })
  }

  const myReqCancel = path.match(/^\/api\/me\/therapy\/requests\/(\d+)\/cancel$/)
  if (myReqCancel && method === 'POST') {
    const requestId = Number(myReqCancel[1])
    const req = await env.DB.prepare(
      'SELECT * FROM therapy_requests WHERE id = ?1 AND user_id = ?2',
    )
      .bind(requestId, user.id)
      .first<TherapyRequestRow>()
    if (!req) return json({ error: 'Request not found.' }, 404)
    if (!['pending', 'confirmed'].includes(req.status))
      return json({ error: 'This request can no longer be cancelled.' }, 409)
    await env.DB.prepare(
      "UPDATE therapy_requests SET status = 'cancelled', updated_at = ?1 WHERE id = ?2 AND user_id = ?3",
    )
      .bind(Date.now(), requestId, user.id)
      .run()
    return json({ ok: true })
  }

  /* ---------- teachers list (for feedback & course selector) ---------- */
  if (path === '/api/teachers/list' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.name, t.title, t.subjects,
              COALESCE(u.avatar_url, t.avatar_url, CASE t.id WHEN 1 THEN '/img/t1.svg' WHEN 2 THEN '/img/t2.svg' ELSE '/img/t3.svg' END) AS avatar_url
       FROM teachers t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id`,
    ).all()
    return json(
      (results || []).map((r: Record<string, unknown>) => ({
        id: r.id,
        name: r.name,
        title: r.title,
        subjects: r.subjects,
        avatarUrl: r.avatar_url,
      })),
    )
  }

  /* ---------- feedback & community ---------- */
  if (path === '/api/feedback' && method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT f.id, f.target_type, f.target_teacher, f.category, f.subject, f.message, f.rating, f.upvotes, f.status, f.created_at,
              COALESCE(u.display_name, u.first_name, 'Student') AS author_name,
              u.avatar_url AS author_avatar
       FROM feedback f
       LEFT JOIN users u ON u.id = f.user_id
       WHERE f.type = 'general'
       ORDER BY f.created_at DESC LIMIT 100`,
    ).all()
    return json(
      (results || []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        targetType: r.target_type || 'platform',
        targetTeacher: r.target_teacher,
        category: r.category || 'Feature',
        subject: r.subject || 'Feedback',
        message: r.message,
        rating: r.rating,
        upvotes: r.upvotes || 1,
        status: r.status || 'Under Review',
        createdAt: r.created_at,
        authorName: r.author_name,
        authorAvatar: r.author_avatar,
      })),
    )
  }

  if (path === '/api/feedback/upvote' && method === 'POST') {
    const gate = requireVerifiedAccount(user)
    if (gate) return gate
    if (!(await checkRate(env, `feedback-upvote:${user.id}`, 30, 60 * 60 * 1000)))
      return json({ error: 'Too many upvotes. Try again later.' }, 429)
    const body = await readJson<{ id?: string | number }>(request, 4_000)
    const id = Number(body.id)
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'Missing feedback id.' }, 400)
    if (!(await checkRate(env, `upvote:fb:${id}:u:${user.id}`, 1, 3650 * 24 * 60 * 60 * 1000))) {
      return json({ error: 'You already upvoted this item.' }, 409)
    }
    const res = await env.DB.prepare(
      "UPDATE feedback SET upvotes = COALESCE(upvotes, 0) + 1 WHERE id = ?1 AND type = 'general'",
    )
      .bind(id)
      .run()
    if (!res.meta.changes) return json({ error: 'Feedback not found.' }, 404)
    return json({ ok: true })
  }

  if (path === '/api/feedback' && method === 'POST') {
    if (isLockdown(env)) return lockdownResponse()

    const gate = requireVerifiedAccount(user)
    if (gate) return gate

    const body = await readJson<{
      type?: string
      targetType?: string
      targetTeacher?: string
      category?: string
      subject?: string
      message?: string
      contact?: string
      rating?: number
      teacherName?: string
      headline?: string
      subjects?: string
      experience?: string
      bio?: string
      avatarUrl?: string
      website?: string
      turnstileToken?: string
      'cf-turnstile-response'?: string
    }>(request, 32_000)

    // Honeypot: real users never see this field. Pretend it worked so bots
    // don't learn that they were filtered.
    const honeypot = typeof body.website === 'string' ? body.website.trim() : ''
    if (honeypot) return json({ ok: true })

    const isRoom = body.type === 'room_request'
    const turnstileToken =
      typeof body.turnstileToken === 'string'
        ? body.turnstileToken
        : typeof body['cf-turnstile-response'] === 'string'
          ? body['cf-turnstile-response']
          : ''

    const messageField = textField(body.message, MAX_FEEDBACK_CHARS, 'Feedback')
    if (messageField.error) return json({ error: messageField.error }, 400)
    const message = messageField.value

    const captcha = await verifyTurnstile(
      request,
      env,
      turnstileToken,
      isRoom ? 'teacher_request' : 'feedback',
    )
    if (!captcha.success) return json({ error: captcha.error }, 403)

    if (isRoom) {
      // Validate and length-limit every field before touching D1.
      const teacherNameField = textField(body.teacherName, 120, 'Teacher name')
      const headlineField = textField(body.headline, 160, 'Headline')
      const subjectsField = textField(body.subjects, 200, 'Subjects')
      const experienceField = textField(body.experience, 600, 'Experience')
      const bioField = textField(body.bio, 2000, 'About you')
      const avatarField = textField(body.avatarUrl, 500, 'Profile picture URL')
      for (const field of [
        teacherNameField,
        headlineField,
        subjectsField,
        experienceField,
        bioField,
        avatarField,
      ]) {
        if (field.error) return json({ error: field.error }, 400)
      }
      const teacherName = teacherNameField.value
      if (!teacherName) return json({ error: 'Tell us your name as it should appear in your room.' }, 400)
      if (avatarField.value && !/^https:\/\//i.test(avatarField.value)) {
        return json({ error: 'Profile picture URL must start with https://.' }, 400)
      }

      if (!(await checkRate(env, `teacher-request:user:${user.id}:day`, 3, 24 * 60 * 60 * 1000)))
        return json({ error: 'Too many teacher room requests. Try again tomorrow.' }, 429)

      const pending = await env.DB.prepare(
        "SELECT id FROM feedback WHERE user_id = ?1 AND type = 'room_request' AND status = 'pending'",
      )
        .bind(user.id)
        .first()
      if (pending) return json({ error: 'You already have a room request under review.' }, 409)

      const pendingCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM feedback WHERE type = 'room_request' AND status = 'pending'",
      ).first<{ n: number }>()
      if ((pendingCount?.n ?? 0) >= MAX_PENDING_TEACHER_REQUESTS) {
        return json(
          { error: 'Teacher room applications are temporarily full. Please try again in a few days.' },
          503,
        )
      }

      const lastRejected = await env.DB.prepare(
        `SELECT reviewed_at, created_at FROM feedback
         WHERE user_id = ?1 AND type = 'room_request' AND status = 'rejected'
         ORDER BY COALESCE(reviewed_at, created_at) DESC LIMIT 1`,
      )
        .bind(user.id)
        .first<{ reviewed_at: number | null; created_at: number }>()
      const rejectedAt = lastRejected?.reviewed_at ?? lastRejected?.created_at ?? 0
      if (rejectedAt && Date.now() - rejectedAt < TEACHER_REQUEST_COOLDOWN_MS) {
        const daysLeft = Math.max(
          1,
          Math.ceil((TEACHER_REQUEST_COOLDOWN_MS - (Date.now() - rejectedAt)) / (24 * 60 * 60 * 1000)),
        )
        return json(
          {
            error: `Your previous teacher room application was not approved. You can apply again in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`,
          },
          429,
        )
      }

      try {
        await env.DB.prepare(
          `INSERT INTO feedback (user_id, type, message, teacher_name, headline, subjects, experience, bio, avatar_url, status, created_at)
           VALUES (?1, 'room_request', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?9)`,
        )
          .bind(
            user.id,
            message || null,
            teacherName,
            headlineField.value || null,
            subjectsField.value || null,
            experienceField.value || null,
            bioField.value || null,
            avatarField.value || null,
            Date.now(),
          )
          .run()
      } catch (err) {
        // Partial unique index is the final guard against concurrent submits.
        if (/unique|constraint/i.test(String(err))) {
          return json({ error: 'You already have a room request under review.' }, 409)
        }
        throw err
      }
      return json({ ok: true })
    }

    if (!message) return json({ error: 'Write your feedback details first.' }, 400)

    const subjectField = textField(body.subject, 150, 'Subject')
    const targetField = textField(body.targetTeacher, 120, 'Teacher')
    const categoryField = textField(body.category, 60, 'Category')
    const contactField = textField(body.contact, 200, 'Contact')
    for (const field of [subjectField, targetField, categoryField, contactField]) {
      if (field.error) return json({ error: field.error }, 400)
    }

    if (
      !(await checkRate(env, `feedback:user:${user.id}:hour`, 6, 60 * 60 * 1000)) ||
      !(await checkRate(env, `feedback:ip:${clientIp(request)}:day`, 6, 24 * 60 * 60 * 1000))
    ) {
      return json({ error: 'You have reached the feedback limit. Please try again later.' }, 429)
    }

    const subject = subjectField.value || 'Feedback'
    const targetType = body.targetType === 'teacher' ? 'teacher' : 'platform'
    const targetTeacher = targetType === 'teacher' ? targetField.value || null : null
    const category = categoryField.value || 'Feature'
    const contact = contactField.value || user.email || null
    const rating = typeof body.rating === 'number' ? Math.max(1, Math.min(5, body.rating)) : null

    const duplicate = await env.DB.prepare(
      `SELECT id FROM feedback
       WHERE user_id = ?1 AND type = 'general' AND subject = ?2 AND message = ?3
       LIMIT 1`,
    )
      .bind(user.id, subject, message)
      .first()
    if (duplicate) return json({ error: 'You already submitted this exact feedback.' }, 409)

    const res = await env.DB.prepare(
      `INSERT INTO feedback (user_id, type, target_type, target_teacher, category, subject, message, contact, rating, status, upvotes, created_at)
       VALUES (?1, 'general', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'Under Review', 1, ?9)`,
    )
      .bind(user.id, targetType, targetTeacher, category, subject, message, contact, rating, Date.now())
      .run()

    return json({ ok: true, id: res.meta?.last_row_id })
  }

  if (path === '/api/me/feedback' && method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, type, status, review_note, created_at, reviewed_at FROM feedback WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 20',
    )
      .bind(user.id)
      .all()
    return json(
      (results || []).map((r: Record<string, unknown>) => ({
        id: r.id,
        type: r.type,
        status: r.status,
        reviewNote: r.review_note,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
      })),
    )
  }

  /* ---------- protected video (HLS playlist, segments, key) ---------- */
  const canAccessLessonVideo = async (courseId: number): Promise<boolean> => {
    if (user.is_admin === 1) return true
    if (user.role === 'teacher') {
      const room = await myTeacherRow(env, user.id)
      if (room && (await ownsCourse(env, room.id, courseId))) return true
    }
    return (await courseAccess(env, user.id, courseId)).allowed
  }

  const videoPlaylist = path.match(/^\/api\/video\/(\d+)\/playlist$/)
  if (videoPlaylist && method === 'GET') {
    if (!env.VIDEO) return json({ error: 'Video storage is not configured yet.' }, 503)
    const lessonId = Number(videoPlaylist[1])
    const lesson = await env.DB.prepare(
      `SELECT l.id, l.course_id, l.storage_path, l.max_height,
              t.plan AS teacher_plan, t.student_tier AS teacher_student_tier, t.override_unlimited
       FROM lessons l
       JOIN courses c ON c.id = l.course_id
       JOIN teachers t ON t.id = c.teacher_id
       WHERE l.id = ?1 AND l.storage_path IS NOT NULL`,
    )
      .bind(lessonId)
      .first<{
        id: number
        course_id: number
        storage_path: string
        max_height: number | null
        teacher_plan: string | null
        teacher_student_tier: string | null
        override_unlimited: number | null
      }>()
    if (!lesson) return json({ error: 'Video not found.' }, 404)
    if (!(await canAccessLessonVideo(lesson.course_id)))
      return json({ error: 'Enroll in this course first.' }, 403)
    const obj = await env.VIDEO.get(`${lesson.storage_path}/index.m3u8`)
    if (!obj) return json({ error: 'Video assets missing.' }, 404)

    const unlimited = lesson.override_unlimited === 1
    const planQuote = calculatePlanQuote(
      PLAN_ORDER.includes(lesson.teacher_plan || '') ? lesson.teacher_plan! : 'free',
      normalizeStudentTier(lesson.teacher_student_tier),
    )
    const capHeight = unlimited
      ? 4320
      : Math.min(lesson.max_height || planQuote.maxHeight, planQuote.maxHeight)

    const rawLines = (await obj.text()).split('\n')
    const outLines: string[] = []
    let keptStreams = 0
    let fallbackVariant: { inf: string; uri: string; height: number } | null = null
    let sawMasterVariant = false

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i]
      const t = line.trim()
      if (!t) {
        outLines.push(line)
        continue
      }
      if (t.startsWith('#EXT-X-STREAM-INF')) {
        sawMasterVariant = true
        const nextUri = rawLines[i + 1]?.trim() || ''
        const resMatch = t.match(/RESOLUTION=\d+x(\d+)/i)
        const h = resMatch ? Number(resMatch[1]) : 720
        const rewrittenUri = nextUri ? `/api/video/${lessonId}/file/${nextUri}` : ''
        if (!fallbackVariant || h < fallbackVariant.height) {
          fallbackVariant = { inf: line, uri: rewrittenUri, height: h }
        }
        if (h <= capHeight && nextUri) {
          outLines.push(line, rewrittenUri)
          keptStreams++
        }
        i += 1
        continue
      }
      if (t.startsWith('#EXT-X-KEY')) {
        outLines.push(line.replace(/URI="([^"]+)"/, `URI="/api/video/${lessonId}/file/$1"`))
        continue
      }
      if (t.startsWith('#')) {
        outLines.push(line)
        continue
      }
      outLines.push(`/api/video/${lessonId}/file/${t}`)
    }
    if (sawMasterVariant && keptStreams === 0 && fallbackVariant && fallbackVariant.uri) {
      outLines.push(fallbackVariant.inf, fallbackVariant.uri)
    }

    return new Response(outLines.join('\n'), {
      headers: {
        ...SECURITY_HEADERS,
        'content-type': 'application/vnd.apple.mpegurl',
        'x-empirica-max-height': String(capHeight),
        'cache-control': 'no-store',
      },
    })
  }

  const videoFile = path.match(/^\/api\/video\/(\d+)\/file\/([A-Za-z0-9._-]+)$/)
  if (videoFile && method === 'GET') {
    if (!env.VIDEO) return json({ error: 'Video storage is not configured yet.' }, 503)
    const lessonId = Number(videoFile[1])
    const name = videoFile[2]
    const lesson = await env.DB.prepare(
      'SELECT id, course_id, storage_path, video_key_enc FROM lessons WHERE id = ?1 AND storage_path IS NOT NULL',
    )
      .bind(lessonId)
      .first<{ id: number; course_id: number; storage_path: string; video_key_enc: string | null }>()
    if (!lesson) return json({ error: 'Video not found.' }, 404)
    if (!(await canAccessLessonVideo(lesson.course_id)))
      return json({ error: 'Enroll in this course first.' }, 403)

    if (name === 'enc.key') {
      if (!lesson.video_key_enc) return json({ error: 'Key not registered.' }, 404)
      const hex = await decryptAtRest(env, lesson.video_key_enc)
      if (!hex) return json({ error: 'Key decryption failed.' }, 500)
      return new Response(hexToBytes(hex.trim()), {
        headers: {
          ...SECURITY_HEADERS,
          'content-type': 'application/octet-stream',
          'cache-control': 'no-store',
        },
      })
    }
    if (!name.endsWith('.ts')) return json({ error: 'Not found.' }, 404)
    const seg = await env.VIDEO.get(`${lesson.storage_path}/${name}`)
    if (!seg) return json({ error: 'Segment missing.' }, 404)
    return new Response(seg.body, {
      headers: {
        ...SECURITY_HEADERS,
        'content-type': 'video/mp2t',
        'cache-control': 'private, max-age=86400',
      },
    })
  }

  return json({ error: 'Not found' }, 404)
}

export const onRequest: PagesFunction<Env> = async (context) => {
  try {
    return await routeRequest(context)
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    console.error('Unhandled API error:', err)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  } finally {
    // Attribute this request to its signed-in user (8-char id prefix only) so
    // `empirica-logs record --user …` can follow one person. Log only.
    const who = requestUsers.get(context.request)
    if (who) console.log(JSON.stringify({ ev: 'req.user', user: who.id.slice(0, 8), role: who.role }))
  }
}
