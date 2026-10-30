/**
 * Empirica — Cloudflare Pages Function (catch-all under /api/*)
 *
 * Auth: email + PBKDF2-hashed password, HttpOnly session cookies (SHA-256 at rest),
 * D1-backed rate limiting, same-origin check on mutating requests.
 * Data: teachers, courses, lessons, enrollments, progress, homework.
 */

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  RESEND_API_TOKEN?: string
  EMAIL_FROM?: string
  ADMIN_EMAIL?: string
  TOKEN_ENC_KEY?: string
}

/* ───────────────────────────── helpers ───────────────────────────── */

const SESSION_COOKIE = 'empr_session'
/** Non-sensitive, JS-readable companion cookie so the static landing page can
 *  detect "logged in" (the real session cookie is HttpOnly and invisible to JS). */
const HINT_COOKIE = 'empr_hint'
const SESSION_TTL = 60 * 60 * 24 * 7 // 7 days, sliding
const PBKDF2_ITERATIONS = 25_000
const encoder = new TextEncoder()

const DEFAULT_ADMIN_EMAIL = 'contact@empirica-igcse.com'
const getAdminEmail = (env: Env) => (env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase()

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
}

const json = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
  setCookies: string[] = [],
) => {
  const h = new Headers({
    'content-type': 'application/json; charset=utf-8',
    ...SECURITY_HEADERS,
    ...headers,
  })
  for (const c of setCookies) h.append('Set-Cookie', c)
  return new Response(JSON.stringify(data), { status, headers: h })
}

async function pbkdf2(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const salt = hexToBytes(saltHex)
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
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
  if (!origin) return true
  try {
    return new URL(origin).host === new URL(request.url).host
  } catch {
    return false
  }
}

const clean = (s: unknown, max = 120) =>
  typeof s === 'string' ? s.replace(/[<>]/g, '').trim().slice(0, max) : ''

async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T
  } catch {
    return {} as T
  }
}

/* ─────────────────────────── rate limiting ───────────────────────── */

async function checkRate(env: Env, key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now()
  const row = await env.DB.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?1')
    .bind(key)
    .first<{ count: number; window_start: number }>()
  if (!row || now - row.window_start >= windowMs) {
    await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET count = 1, window_start = ?2`,
    )
      .bind(key, now)
      .run()
    return true
  }
  if (row.count >= limit) return false
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?1').bind(key).run()
  return true
}

/* ─────────────────────────── email (Resend) ──────────────────────── */

async function sendWelcomeEmail(env: Env, to: string, name: string): Promise<void> {
  const token = env.RESEND_API_TOKEN?.trim()
  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!token) return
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
          `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">Welcome to Empirica, ${name} 👋</h2>` +
          `<p style="font-size:14.5px;line-height:1.6;color:#6e5b4e;">Pick a teacher, follow clear self-paced courses, and know exactly where you stand before exam day.</p>` +
          `<p style="font-size:14px;line-height:1.6;"><a href="https://empirica.pages.dev/app/courses" style="background:#8a6242;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;display:inline-block;">Browse courses</a></p>` +
          `</div>`,
      }),
    })
  } catch (e) {
    console.error('sendWelcomeEmail failed:', e)
  }
}

/* ───────────────────────────── sessions ──────────────────────────── */

interface UserRow {
  id: string
  email: string
  password_hash: string
  salt: string
  first_name: string | null
  last_name: string | null
  display_name: string | null
  role: string
  is_admin: number
  active_session: string | null
  created_at: number
  last_active: number | null
}

const sessionCookie = (token: string, secure: boolean, maxAge = SESSION_TTL) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

const hintCookie = (secure: boolean, maxAge = SESSION_TTL) =>
  `${HINT_COOKIE}=1; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`

/** Issues a fresh session. Students get exactly ONE active device: any prior
 *  session row is deleted immediately and the active session hash is stored on
 *  the user record (admins may keep multiple devices). */
async function createSession(env: Env, user: { id: string; role: string; is_admin: number }, request: Request): Promise<string[]> {
  const token = randomToken()
  const id = await sha256Hex(token)
  const now = Date.now()
  const singleDevice = user.role === 'student' && user.is_admin !== 1

  if (singleDevice) {
    // device kick: invalidate every prior session now
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id).run()
  } else {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND expires_at < ?2')
      .bind(user.id, now)
      .run()
  }

  await env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?1, ?2, ?3)')
    .bind(id, user.id, now + SESSION_TTL * 1000)
    .run()
  await env.DB.prepare('UPDATE users SET active_session = ?1, last_active = ?2 WHERE id = ?3')
    .bind(id, now, user.id)
    .run()

  const secure = !isPrivateRequest(request)
  return [sessionCookie(token, secure), hintCookie(secure)]
}

async function userFromRequest(env: Env, request: Request): Promise<UserRow | null> {
  const token = getCookie(request, SESSION_COOKIE)
  if (!token) return null
  const id = await sha256Hex(token)
  const row = await env.DB.prepare(
    `SELECT u.*, s.id AS session_id, s.expires_at AS session_expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ?1 AND s.expires_at > ?2`,
  )
    .bind(id, Date.now())
    .first<UserRow & { session_id: string; session_expires_at: number }>()
  if (!row) return null

  // One-active-device enforcement for students: a newer login invalidates this one.
  if (row.role === 'student' && row.is_admin !== 1 && row.active_session && row.active_session !== row.session_id)
    return null

  // Sliding expiry: bump the deadline when the session is more than 1 day old.
  const msLeft = row.session_expires_at - Date.now()
  if (msLeft < SESSION_TTL * 1000 - 24 * 60 * 60 * 1000) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ?1 WHERE id = ?2')
      .bind(Date.now() + SESSION_TTL * 1000, row.session_id)
      .run()
  }

  return row
}

const publicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  firstName: u.first_name,
  lastName: u.last_name,
  displayName: u.display_name,
  role: u.role,
  isAdmin: u.is_admin === 1,
  /** Stable pseudonym shown in watermarks & staff views instead of the real name. */
  alias: aliasFor(u.id),
  createdAt: u.created_at,
})

/* ──────────────────────────── auth handlers ──────────────────────── */

async function handleSignup(request: Request, env: Env): Promise<Response> {
  if (!(await checkRate(env, `signup:${clientIp(request)}`, 10, 60 * 60 * 1000)))
    return json({ error: 'Too many signup attempts. Try again later.' }, 429)

  const body = await readJson<{ email?: string; password?: string; firstName?: string; lastName?: string }>(request)
  const email = clean(body.email, 200).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const firstName = clean(body.firstName, 60)
  const lastName = clean(body.lastName, 60)

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
  if (password.length < 8) return json({ error: 'Password must be at least 8 characters.' }, 400)

  const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first()
  if (exists) return json({ error: 'An account with this email already exists — try logging in.' }, 409)

  const id = crypto.randomUUID()
  const salt = randomToken()
  const passwordHash = await pbkdf2(password, salt)
  const isAdmin = email === getAdminEmail(env) ? 1 : 0

  await env.DB.prepare(
    `INSERT INTO users (id, email, password_hash, salt, first_name, last_name, display_name, role, is_admin, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'student', ?8, ?9)`,
  )
    .bind(id, email, passwordHash, salt, firstName || null, lastName || null,
      firstName ? `${firstName}${lastName ? ' ' + lastName : ''}` : null, isAdmin, Date.now())
    .run()

  // New accounts created with a teacher email pattern do nothing special; role upgrades are admin-driven.
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(id).first<UserRow>()
  void sendWelcomeEmail(env, email, firstName || 'there')
  return json(publicUser(row!), 200, {}, await createSession(env, row!, request))
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ email?: string; password?: string }>(request)
  const email = clean(body.email, 200).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''

  // Rate-limit per IP and per email account
  if (!(await checkRate(env, `login:ip:${clientIp(request)}`, 20, 15 * 60 * 1000)) ||
      !(await checkRate(env, `login:em:${email || 'blank'}`, 10, 15 * 60 * 1000)))
    return json({ error: 'Too many login attempts. Try again later.' }, 429)

  const row = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first<UserRow>()
  if (!row) return json({ error: 'Wrong email or password.' }, 401)

  const hash = await pbkdf2(password, row.salt)
  if (!digestEquals(hash, row.password_hash)) return json({ error: 'Wrong email or password.' }, 401)

  return json(publicUser(row), 200, {}, await createSession(env, row, request))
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

function digestEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const clientIp = (request: Request) =>
  request.headers.get('CF-Connecting-IP') ??
  request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
  'unknown'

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

interface CourseRow {
  id: number
  name: string
  subject: string
  level: string
  exam_session: string | null
  price: number | null
  description: string | null
  teacher_id: number
  teacher_name: string
  teacher_title: string | null
  lesson_count: number
}

const COURSE_COLS = `
  c.id, c.name, c.subject, c.level, c.exam_session, c.price, c.description,
  t.id AS teacher_id, t.name AS teacher_name, t.title AS teacher_title,
  (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lesson_count`
const COURSE_SELECT = `SELECT ${COURSE_COLS} FROM courses c JOIN teachers t ON t.id = c.teacher_id`

async function isEnrolled(env: Env, userId: string, courseId: number): Promise<boolean> {
  const r = await env.DB.prepare('SELECT 1 FROM enrollments WHERE user_id = ?1 AND course_id = ?2')
    .bind(userId, courseId)
    .first()
  return !!r
}

function mapCourse(r: CourseRow, enrolled?: boolean) {
  return {
    id: r.id,
    name: r.name,
    subject: r.subject,
    level: r.level,
    examSession: r.exam_session,
    price: r.price,
    description: r.description,
    teacherId: r.teacher_id,
    teacherName: r.teacher_name,
    teacherTitle: r.teacher_title,
    lessonCount: r.lesson_count,
    ...(enrolled !== undefined ? { enrolled } : {}),
  }
}

/* ─────────────────────────── main handler ────────────────────────── */

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '') || '/api'
  const method = request.method

  // CSRF defence: mutating requests must come from this origin
  if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
    if (!sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)
  }

  /* ---------- public / auth ---------- */
  if (path === '/api/auth/signup' && method === 'POST') return handleSignup(request, env)
  if (path === '/api/auth/login' && method === 'POST') return handleLogin(request, env)
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env)

  if (path === '/api/auth/me') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    return json(publicUser(user))
  }

  if (path === '/api/auth/profile' && method === 'PUT') {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    const body = await readJson<{ firstName?: string; lastName?: string; displayName?: string }>(request)
    const firstName = body.firstName !== undefined ? clean(body.firstName, 60) : user.first_name
    const lastName = body.lastName !== undefined ? clean(body.lastName, 60) : user.last_name
    const displayName = body.displayName !== undefined ? clean(body.displayName, 80) : user.display_name
    await env.DB.prepare('UPDATE users SET first_name = ?1, last_name = ?2, display_name = ?3 WHERE id = ?4')
      .bind(firstName || null, lastName || null, displayName || null, user.id)
      .run()
    const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(user.id).first<UserRow>()
    return json(publicUser(row!))
  }

  /* ---------- admin ---------- */
  if (path.startsWith('/api/admin')) {
    const user = await userFromRequest(env, request)
    if (!user) return json({ error: 'Unauthorized' }, 401)
    if (user.is_admin !== 1) return json({ error: 'Forbidden — admin only.' }, 403)

    if (path === '/api/admin/users' && method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT id, email, first_name, last_name, display_name, role, is_admin, created_at, last_active FROM users ORDER BY created_at DESC',
      ).all<UserRow & { is_admin: number }>()
      return json((results || []).map((u) => publicUser(u)))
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

      const name =
        target.display_name || [target.first_name, target.last_name].filter(Boolean).join(' ') || email.split('@')[0]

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
      const body = await readJson<{ action?: string }>(request)
      const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?1 OR email = ?1')
        .bind(decodeURIComponent(userAction[1]).toLowerCase())
        .first<UserRow>()
      if (!target) return json({ error: 'User not found.' }, 404)

      if (body.action === 'revoke_session') {
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(target.id).run()
        await env.DB.prepare('UPDATE users SET active_session = NULL WHERE id = ?1').bind(target.id).run()
        return json({ ok: true, action: 'revoke_session', email: target.email })
      }
      return json({ error: 'Unknown action.' }, 400)
    }
    return json({ error: 'Not found' }, 404)
  }

  /* ---------- everything below needs a login ---------- */
  const user = await userFromRequest(env, request)
  if (!user) return json({ error: 'Unauthorized' }, 401)
  const teacher = user.role === 'teacher' || user.is_admin === 1

  /* ---------- courses (browse & enroll) ---------- */
  if (path === '/api/courses' && method === 'GET') {
    const { results } = await env.DB.prepare(`${COURSE_SELECT} ORDER BY c.id`).all<CourseRow>()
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
  }

  if (path === '/api/courses/enroll' && method === 'POST') {
    const body = await readJson<{ courseId?: number }>(request)
    const courseId = Number(body.courseId)
    if (!courseId) return json({ error: 'Missing courseId.' }, 400)
    const course = await env.DB.prepare('SELECT id, price, name FROM courses WHERE id = ?1')
      .bind(courseId)
      .first<{ id: number; price: number | null; name: string }>()
    if (!course) return json({ error: 'Course not found.' }, 404)
    try {
      await env.DB.prepare('INSERT INTO enrollments (user_id, course_id, price_paid, created_at) VALUES (?1, ?2, ?3, ?4)')
        .bind(user.id, courseId, course.price ?? 0, Date.now())
        .run()
    } catch {
      return json({ error: 'You are already enrolled in this course.' }, 409)
    }
    return json({ ok: true })
  }

  /* ---------- student data ---------- */
  if (path === '/api/me/courses' && method === 'GET') {
    const sqlMain = `SELECT ${COURSE_COLS}, e.created_at AS enrolled_at
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN teachers t ON t.id = c.teacher_id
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
      out.push({
        ...mapCourse(r, true),
        enrolledAt: r.enrolled_at,
        lessonsDone: doneRow?.n ?? 0,
        lessonsTotal: total,
        nextLesson: next,
      })
    }
    return json(out)
  }

  const meCourseLessons = path.match(/^\/api\/me\/courses\/(\d+)\/lessons$/)
  if (meCourseLessons && method === 'GET') {
    const courseId = Number(meCourseLessons[1])
    if (!(await isEnrolled(env, user.id, courseId)))
      return json({ error: 'Enroll in this course first.' }, 403)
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
    const lesson = await env.DB.prepare(
      `SELECT l.id, l.title, l.description, l.video_url, l.position, l.course_id, c.name AS course_name
       FROM lessons l JOIN courses c ON c.id = l.course_id WHERE l.id = ?1`,
    )
      .bind(lessonId)
      .first<{
        id: number
        title: string
        description: string | null
        video_url: string | null
        position: number
        course_id: number
        course_name: string
      }>()
    if (!lesson) return json({ error: 'Lesson not found.' }, 404)
    if (!(await isEnrolled(env, user.id, lesson.course_id)))
      return json({ error: 'Enroll in this course first.' }, 403)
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
      videoUrl: lesson.video_url,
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
    if (!(await isEnrolled(env, user.id, lesson.course_id)))
      return json({ error: 'Enroll in this course first.' }, 403)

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
    const { results } = await env.DB.prepare(
      `SELECT h.id, h.title, h.description, h.due_at, h.created_at,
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
        course_name: string
        teacher_name: string
      }>()
    return json(
      (results || []).map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        dueAt: r.due_at,
        createdAt: r.created_at,
        courseName: r.course_name,
        teacherName: r.teacher_name,
      })),
    )
  }

  if (path === '/api/me/overview' && method === 'GET') {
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
       WHERE e.user_id = ?1 ORDER BY e.created_at DESC LIMIT 4`,
    )
      .bind(user.id)
      .all<CourseRow & { enrolled_at: number }>()

    const continueWatching = []
    for (const r of contRows || []) {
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

    // streak: distinct completion days
    const { results: days } = await env.DB.prepare(
      `SELECT DISTINCT DATE(completed_at / 1000, 'unixepoch') AS d
       FROM lesson_progress WHERE user_id = ?1 ORDER BY d DESC`,
    )
      .bind(user.id)
      .all<{ d: string }>()
    let streak = 0
    const day = new Date()
    for (;;) {
      const iso = day.toISOString().slice(0, 10)
      if ((days || []).some((x) => x.d === iso)) {
        streak++
        day.setDate(day.getDate() - 1)
      } else break
    }

    const lessonsFinished = done?.n ?? 0
    const lessonsTotal = total?.n ?? 0
    return json({
      lessonsFinished,
      lessonsTotal,
      coursesEnrolled: enrolled?.n ?? 0,
      masteryPct: lessonsTotal > 0 ? Math.round((lessonsFinished / lessonsTotal) * 100) : 0,
      streakDays: streak,
      recent: (recent || []).map((r) => ({
        id: r.id,
        title: r.title,
        courseName: r.course_name,
        completedAt: r.completed_at,
      })),
      continueWatching,
    })
  }

  /* ---------- teacher endpoints ---------- */
  if (path.startsWith('/api/teacher')) {
    if (!teacher) return json({ error: 'Forbidden — teachers only.' }, 403)

    if (path === '/api/teacher/my-courses' && method === 'GET') {
      const { results } = await env.DB.prepare(`${COURSE_SELECT} ORDER BY c.id`).all<CourseRow>()
      return json((results || []).map((r) => mapCourse(r)))
    }

    if (path === '/api/teacher/overview' && method === 'GET') {
      const { results: cs } = await env.DB.prepare(`${COURSE_SELECT} ORDER BY c.id`).all<CourseRow>()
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
        `SELECT h.id, h.title, h.description, h.due_at, h.created_at,
                c.name AS course_name, t.name AS teacher_name
         FROM homework h JOIN courses c ON c.id = h.course_id JOIN teachers t ON t.id = c.teacher_id
         ORDER BY h.created_at DESC LIMIT 50`,
      ).all()
      return json({
        courses,
        studentCount: students,
        lessonsTotal,
        homework: (hw || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          dueAt: r.due_at,
          createdAt: r.created_at,
          courseName: r.course_name,
          teacherName: r.teacher_name,
        })),
      })
    }

    const teacherCourseLessons = path.match(/^\/api\/teacher\/courses\/(\d+)\/lessons$/)
    if (teacherCourseLessons && method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT id, title, description, video_url, position FROM lessons WHERE course_id = ?1 ORDER BY position',
      )
        .bind(Number(teacherCourseLessons[1]))
        .all()
      return json(
        (results || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          videoUrl: r.video_url,
          position: r.position,
        })),
      )
    }

    if (path === '/api/teacher/lessons' && method === 'POST') {
      const body = await readJson<{ courseId?: number; title?: string; description?: string; videoUrl?: string }>(request)
      const courseId = Number(body.courseId)
      const title = clean(body.title, 200)
      const videoUrl = clean(body.videoUrl, 500)
      if (!courseId || !title || !videoUrl) return json({ error: 'Course, title and video link are required.' }, 400)
      const pos = await env.DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM lessons WHERE course_id = ?1')
        .bind(courseId)
        .first<{ p: number }>()
      await env.DB.prepare(
        'INSERT INTO lessons (course_id, title, description, video_url, position, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
      )
        .bind(courseId, title, clean(body.description, 500) || null, videoUrl, pos?.p ?? 1, Date.now())
        .run()
      return json({ ok: true })
    }

    if (path === '/api/teacher/homework' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT h.id, h.title, h.description, h.due_at, h.created_at,
                c.name AS course_name, t.name AS teacher_name
         FROM homework h JOIN courses c ON c.id = h.course_id JOIN teachers t ON t.id = c.teacher_id
         ORDER BY h.created_at DESC LIMIT 100`,
      ).all()
      return json(
        (results || []).map((r: Record<string, unknown>) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          dueAt: r.due_at,
          createdAt: r.created_at,
          courseName: r.course_name,
          teacherName: r.teacher_name,
        })),
      )
    }

    if (path === '/api/teacher/homework' && method === 'POST') {
      const body = await readJson<{ courseId?: number; title?: string; description?: string; dueAt?: number | null }>(request)
      const courseId = Number(body.courseId)
      const title = clean(body.title, 200)
      if (!courseId || !title) return json({ error: 'Course and title are required.' }, 400)
      await env.DB.prepare(
        'INSERT INTO homework (course_id, teacher_id, title, description, due_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
      )
        .bind(courseId, user.id, title, clean(body.description, 2000) || null, body.dueAt ?? null, Date.now())
        .run()
      return json({ ok: true })
    }

    if (path === '/api/teacher/students' && method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.email, u.display_name, u.first_name, u.last_name,
                c.name AS course_name, e.course_id, e.created_at AS enrolled_at
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         JOIN courses c ON c.id = e.course_id
         ORDER BY e.created_at DESC`,
      ).all<{
        id: string
        email: string
        display_name: string | null
        first_name: string | null
        last_name: string | null
        course_name: string
        course_id: number
        enrolled_at: number
      }>()
      const out = []
      for (const r of results || []) {
        const doneRow = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM lesson_progress p
           JOIN lessons l ON l.id = p.lesson_id
           WHERE p.user_id = ?1 AND l.course_id = ?2`,
        )
          .bind(r.id, r.course_id)
          .first<{ n: number }>()
        out.push({
          id: r.id,
          email: r.email,
          displayName: r.display_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || null,
          courseName: r.course_name,
          enrolledAt: r.enrolled_at,
          lessonsDone: doneRow?.n ?? 0,
        })
      }
      return json(out)
    }

    return json({ error: 'Not found' }, 404)
  }

  /* ---------- therapy (therapist portal; /api/therapy/book below is for clients) ---------- */
  if (path.startsWith('/api/therapy') && path !== '/api/therapy/book') {
    const therapistRow = await env.DB.prepare('SELECT * FROM therapists WHERE user_id = ?1')
      .bind(user.id)
      .first<{ id: number; name: string; title: string | null }>()
    if (!therapistRow) return json({ error: 'Forbidden — therapists only.' }, 403)

    if (path === '/api/therapy/me' && method === 'GET') return json(therapistRow)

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
      const meetEnc = body.meetUri ? await encryptAtRest(env, clean(body.meetUri, 500)) : null
      await env.DB.prepare(
        'INSERT INTO therapy_slots (therapist_id, starts_at, ends_at, meet_uri_enc, created_at) VALUES (?1, ?2, ?3, ?4, ?5)',
      )
        .bind(therapistRow.id, startsAt, endsAt, meetEnc, Date.now())
        .run()
      return json({ ok: true })
    }

    const slotDel = path.match(/^\/api\/therapy\/slots\/(\d+)$/)
    if (slotDel && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM therapy_slots WHERE id = ?1 AND therapist_id = ?2 AND booked_by IS NULL')
        .bind(Number(slotDel[1]), therapistRow.id)
        .run()
      return json({ ok: true })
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

    return json({ error: 'Not found' }, 404)
  }

  /* ---------- therapy booking (any logged-in user) ---------- */
  if (path === '/api/therapists' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT id, name, title, bio FROM therapists ORDER BY id').all()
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

  return json({ error: 'Not found' }, 404)
}
