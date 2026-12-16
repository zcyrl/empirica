/**
 * Live video classes — provider-neutral routes (`/api/live/*`).
 *
 * The waiting room (D1 `live_join_requests`), enrolment and plan checks are
 * identical for both providers. What differs is the media path:
 *  - provider "cloudflare": the LiveRoom Durable Object (board-worker) is
 *    the authority — admission, the single-speaker rule, hand-raise,
 *    recording flag, presence and End-class — and media runs over
 *    Cloudflare Realtime SFU through its `/media/*` ops.
 *  - provider "livekit": the browser uses the older `/api/livekit/*`
 *    routes (tokens, RoomService). These routes then only report the
 *    provider (join-request/join-status/config) so the client can choose.
 *
 * Provider choice: LIVE_MEDIA_PROVIDER ("livekit" | "cloudflare", starting
 * at "livekit" until the decision tests pass), via pickMediaProvider — if
 * the chosen provider is not configured, the other is used; with neither,
 * live classes report 503. Room and identity always come from the server:
 * room = `liveRoomName(teacherId)`, identity = the hashed live identity.
 */

import type { Env } from './[[route]]'
import { PLAN_ORDER, calculatePlanQuote, normalizeConferenceMode, normalizeStudentTier } from './_room-plans.js'
import { pickMediaProvider } from './_board-media.js'

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => Response
type CheckRate = (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>

export interface LiveTeacherRowLike {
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

export interface StudentAccessLike {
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

interface LiveUsageEntry {
  teacherId: number
  sessionId?: number | null
  kind: string
  roomName?: string | null
  durationSec?: number
  participants?: number
  bytesEstimated?: number
  quality?: string | null
  note?: string | null
}

export interface LiveCtx {
  request: Request
  env: Env
  path: string
  method: string
  url: URL
  user: {
    id: string
    role: string
    is_admin: number
    display_name?: string | null
    first_name?: string | null
    last_name?: string | null
    student_code?: string | null
  }
  teacher: boolean
  json: Json
  checkRate: CheckRate
  sameOrigin: (request: Request) => boolean
  clean: (s: unknown, max?: number) => string
  readJson: <T>(request: Request, maxBytes?: number) => Promise<T>
  aliasFor: (userId: string) => string
  liveTeacherRow: (userId: string) => Promise<LiveTeacherRowLike | null>
  studentRoomAccess: (userId: string, roomName: string) => Promise<StudentAccessLike | null>
  liveIdentity: (role: 'teacher' | 'student', userId: string) => Promise<string>
  liveRoomName: (teacherId: number) => string
  isTeacherInRoom: (roomName: string, teacherUserId: string) => Promise<boolean>
  logRoomUsage: (entry: LiveUsageEntry) => Promise<void>
  auditAdmin: (actorId: string, action: string, target?: string | null) => Promise<void>
  reapAbandonedSessions: (teacherId: number) => Promise<void>
  effectivePlanExpiresAt: (plan: string | null, startedAt: number | null, expiresAt: number | null) => number | null
  livekitReady: boolean
}

type Provider = 'cloudflare' | 'livekit' | null

const LIVE_JOIN_PENDING_TTL = 15 * 60 * 1000
const LIVE_JOIN_DECLINED_TTL = 5 * 60 * 1000
const LIVE_JOIN_APPROVED_TTL = 2 * 60 * 60 * 1000
const LIVE_TOKEN_TTL = 2 * 60 * 60

const displayName = (u: LiveCtx['user'], aliasFor: LiveCtx['aliasFor']) =>
  u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || aliasFor(u.id)

/** The teacher's LiveRoom Durable Object in empirica-board. */
export const liveStub = (env: Env, teacherId: number) => {
  const ns = env.LIVE!
  return ns.get(ns.idFromName(`live-teacher-${teacherId}`))
}

async function liveInfo(env: Env, teacherId: number): Promise<{ teacher: boolean; ended: boolean } | null> {
  if (!env.LIVE) return null
  try {
    const res = await liveStub(env, teacherId).fetch('https://live/info')
    if (!res.ok) return null
    return (await res.json()) as { teacher: boolean; ended: boolean }
  } catch {
    return null
  }
}

/** Is Cloudflare Realtime configured on the board worker? Cached briefly per isolate. */
let cfReadyCache: { at: number; ready: boolean } | null = null
async function cloudflareLiveReady(env: Env): Promise<boolean> {
  if (!env.LIVE) return false
  const now = Date.now()
  if (cfReadyCache && now - cfReadyCache.at < 60_000) return cfReadyCache.ready
  try {
    const res = await liveStub(env, 1).fetch('https://live/media/config')
    const ready = res.ok && ((await res.json()) as { configured?: boolean }).configured === true
    cfReadyCache = { at: now, ready }
    return ready
  } catch {
    return false
  }
}

async function resolveProvider(ctx: LiveCtx): Promise<Provider> {
  return pickMediaProvider(ctx.env.LIVE_MEDIA_PROVIDER, await cloudflareLiveReady(ctx.env), ctx.livekitReady)
}

interface TeacherFacts {
  unlimited: boolean
  conferenceMode: 'empirica' | 'external'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plan: any | null
  authorized: boolean
}

function teacherFacts(ctx: LiveCtx, room: LiveTeacherRowLike): TeacherFacts {
  const unlimited = room.override_unlimited === 1
  const conferenceMode = normalizeConferenceMode(room.conference_mode)
  const plan =
    room.plan && PLAN_ORDER.includes(room.plan)
      ? calculatePlanQuote(room.plan, normalizeStudentTier(room.student_tier), conferenceMode)
      : null
  const expiresAt = ctx.effectivePlanExpiresAt(room.plan, room.plan_started_at, room.plan_expires_at)
  const authorized = !!plan && room.room_status === 'active' && (!expiresAt || expiresAt > Date.now())
  return { unlimited, conferenceMode, plan, authorized }
}

/** Mirror of the LiveKit token endpoint's session-row handling: reuse the
 *  active/scheduled teacher_sessions row, or start a new instant session. */
async function ensureTeacherSession(
  ctx: LiveCtx,
  room: LiveTeacherRowLike,
  facts: TeacherFacts,
  ttlSeconds: number,
): Promise<{ sessionId: number | null; error?: string; status?: number }> {
  const { env } = ctx
  const now = Date.now()
  try {
    const activeRow = await env.DB.prepare(
      "SELECT id FROM teacher_sessions WHERE teacher_id = ?1 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
    )
      .bind(room.id)
      .first<{ id: number }>()
    if (activeRow) {
      await env.DB.prepare('UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2')
        .bind(now, activeRow.id)
        .run()
      return { sessionId: activeRow.id }
    }
    const running = await env.DB.prepare(
      "SELECT id, COALESCE(kind, 'live') AS kind, COALESCE(title, 'Session') AS title FROM teacher_sessions WHERE teacher_id = ?1 AND started_at IS NOT NULL AND ended_at IS NULL ORDER BY started_at DESC",
    )
      .bind(room.id)
      .all<{ id: number; kind: string; title: string }>()
    const runningRows = running.results || []
    if (runningRows.length > 0 && !runningRows.some((r) => r.kind === 'live')) {
      const conflict = runningRows[0]
      return {
        sessionId: null,
        status: 409,
        error: `"${conflict.title}" is still running (maybe on another device). End it before starting another session.`,
      }
    }
    const scheduled = await env.DB.prepare(
      "SELECT id FROM teacher_sessions WHERE teacher_id = ?1 AND COALESCE(kind, 'live') = 'live' AND started_at IS NULL AND ended_at IS NULL AND starts_at <= ?2 AND ends_at >= ?3 ORDER BY starts_at ASC LIMIT 1",
    )
      .bind(room.id, now + 15 * 60_000, now)
      .first<{ id: number }>()
    if (scheduled) {
      await env.DB.prepare(
        "UPDATE teacher_sessions SET started_at = ?1, host_last_seen_at = ?1, host_left_at = NULL, ended_at = NULL, ended_reason = NULL WHERE id = ?2",
      )
        .bind(now, scheduled.id)
        .run()
      return { sessionId: scheduled.id }
    }
    if (!facts.unlimited && facts.plan.maxOnlineSessions !== null) {
      const usedRow = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM teacher_sessions WHERE teacher_id = ?1 AND starts_at >= ?2 AND COALESCE(kind, 'live') != 'board'",
      )
        .bind(room.id, room.plan_started_at ?? 0)
        .first<{ n: number }>()
      if ((usedRow?.n ?? 0) >= facts.plan.maxOnlineSessions) {
        return {
          sessionId: null,
          status: 403,
          error: `Your plan allows ${facts.plan.maxOnlineSessions} live online sessions. Upgrade or renew to add more.`,
        }
      }
    }
    const inserted = await env.DB.prepare(
      "INSERT INTO teacher_sessions (teacher_id, title, starts_at, ends_at, created_at, kind, provider, started_at, host_last_seen_at) VALUES (?1, 'Live class', ?2, ?3, ?2, 'live', 'empirica', ?2, ?2)",
    )
      .bind(room.id, now, now + ttlSeconds * 1000)
      .run()
    return { sessionId: Number(inserted.meta.last_row_id) || null }
  } catch {
    return { sessionId: null }
  }
}

async function approvedRow(ctx: LiveCtx, roomName: string, userId: string) {
  return ctx.env.DB.prepare(
    `SELECT 1 AS ok FROM live_join_requests
     WHERE room_name = ?1 AND user_id = ?2 AND status = 'approved' AND expires_at > ?3`,
  )
    .bind(roomName, userId, Date.now())
    .first<{ ok: number }>()
}

async function teacherPresent(ctx: LiveCtx, access: StudentAccessLike, provider: Provider): Promise<boolean> {
  if (provider === 'cloudflare') {
    const info = await liveInfo(ctx.env, access.teacherId)
    return !!info?.teacher && !info.ended
  }
  return ctx.isTeacherInRoom(access.roomName, access.teacherUserId)
}

/** Call a LiveRoom op; returns null on transport failure. */
async function liveOp(
  ctx: LiveCtx,
  teacherId: number,
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Response | null> {
  if (!ctx.env.LIVE) return null
  try {
    return await liveStub(ctx.env, teacherId).fetch(`https://live${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  } catch {
    return null
  }
}

const providerError = (ctx: LiveCtx, provider: Provider) =>
  provider === null
    ? ctx.json({ error: 'Live classes are not configured on this server.', provider }, 503)
    : ctx.json({ error: 'This class is not running on Cloudflare Realtime right now.', provider }, 409)

export async function handleLiveRoute(ctx: LiveCtx): Promise<Response> {
  const { request, env, path, method, user, json } = ctx
  const sub = path.slice('/api/live'.length)

  /* ---------- teacher config / diagnose ---------- */
  if (sub === '/diagnose' && method === 'GET') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const realtime = await cloudflareLiveReady(env)
    const provider = pickMediaProvider(env.LIVE_MEDIA_PROVIDER, realtime, ctx.livekitReady)
    return json(
      {
        configured: !!provider,
        provider,
        realtime: realtime ? 'ok' : 'not_configured',
        livekit: ctx.livekitReady ? 'ok' : 'not_configured',
      },
      provider ? 200 : 503,
    )
  }

  if (sub === '/config' && method === 'GET') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'Open your Teacher Room before starting a class.' }, 403)
    const facts = teacherFacts(ctx, room)
    if (facts.conferenceMode === 'external' && !facts.unlimited) {
      return json(
        {
          error:
            'Your room uses External Conference (Google Meet / Zoom). Start your class from Live Sessions instead.',
          externalConference: true,
        },
        409,
      )
    }
    if (!facts.authorized) return json({ error: 'Your room plan is not active.' }, 403)
    const provider = await resolveProvider(ctx)
    if (!provider) return json({ error: 'Live classes are not configured on this server.', provider }, 503)

    const ttlSeconds = facts.unlimited ? LIVE_TOKEN_TTL : Math.min(LIVE_TOKEN_TTL, facts.plan.maxSessionMinutes * 60)
    let sessionId: number | null = null
    if (provider === 'cloudflare') {
      await ctx.reapAbandonedSessions(room.id)
      const ensured = await ensureTeacherSession(ctx, room, facts, ttlSeconds)
      if (ensured.error) return json({ error: ensured.error }, ensured.status ?? 403)
      sessionId = ensured.sessionId
      await liveOp(ctx, room.id, '/quality', { quality: facts.unlimited ? '1080p' : facts.plan.maxVideoQuality }, {
        'x-live-role': 'teacher',
        'x-live-user': await ctx.liveIdentity('teacher', user.id),
      }).catch(() => null)
    }
    return json({
      provider,
      roomName: ctx.liveRoomName(room.id),
      teacherId: room.id,
      sessionId,
      identity: await ctx.liveIdentity('teacher', user.id),
      teacherName: displayName(user, ctx.aliasFor),
      studentTier: facts.plan.studentTier,
      maxStudents: facts.unlimited ? null : facts.plan.maxStudents,
      maxVideoQuality: facts.unlimited ? '1080p' : facts.plan.maxVideoQuality,
      maxHeight: facts.unlimited ? 1080 : facts.plan.maxHeight,
      maxBitrateBps: facts.unlimited ? 2_000_000 : facts.plan.maxBitrateBps,
      maxSessionMinutes: facts.unlimited ? 120 : facts.plan.maxSessionMinutes,
      expiresIn: ttlSeconds,
    })
  }

  /* ---------- waiting room (D1, provider-agnostic) ---------- */
  if (sub === '/join-request' && method === 'POST') {
    if (ctx.teacher) return json({ error: 'Teachers do not need to request access.' }, 403)
    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
    if (!(await ctx.checkRate(env, `live-join:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many join requests. Wait a moment.' }, 429)
    const body = await ctx.readJson<{ roomName?: string }>(request)
    const roomName = ctx.clean(body.roomName, 80)
    const access = await ctx.studentRoomAccess(user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)
    const provider = await resolveProvider(ctx)
    const now = Date.now()
    const existing = await env.DB.prepare(
      'SELECT status, expires_at FROM live_join_requests WHERE room_name = ?1 AND user_id = ?2',
    )
      .bind(roomName, user.id)
      .first<{ status: string; expires_at: number }>()
    const present = await teacherPresent(ctx, access, provider)
    if (existing?.status === 'approved' && existing.expires_at > now)
      return json({ status: 'approved', teacherPresent: present, provider, roomName, teacherName: access.teacherName, requestedAt: now })
    if (existing?.status === 'pending' && existing.expires_at > now)
      return json({ status: 'pending', teacherPresent: present, provider, roomName, teacherName: access.teacherName, requestedAt: now })
    const identity = await ctx.liveIdentity('student', user.id)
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
    return json({ status: 'pending', teacherPresent: present, provider, roomName, teacherName: access.teacherName, requestedAt: now })
  }

  if (sub === '/join-status' && method === 'GET') {
    if (ctx.teacher) return json({ error: 'Forbidden — students only.' }, 403)
    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
    const roomName = ctx.clean(ctx.url.searchParams.get('roomName'), 80)
    const access = await ctx.studentRoomAccess(user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)
    const provider = await resolveProvider(ctx)
    const now = Date.now()
    const row = await env.DB.prepare(
      'SELECT status, requested_at, expires_at FROM live_join_requests WHERE room_name = ?1 AND user_id = ?2',
    )
      .bind(roomName, user.id)
      .first<{ status: string; requested_at: number; expires_at: number }>()
    const present = await teacherPresent(ctx, access, provider)
    const base = { teacherPresent: present, provider, roomName, teacherName: access.teacherName }
    if (!row) {
      // No request row: the gate may have been submitted via the LiveKit
      // endpoint (shared table). Report through the same lens below.
      return json({ status: 'none', ...base })
    }
    if (row.expires_at <= now) return json({ status: 'expired', ...base })
    if (row.status === 'declined') return json({ status: 'declined', ...base })
    if (row.status !== 'approved') return json({ status: 'pending', ...base, requestedAt: row.requested_at })
    if (!present) return json({ status: 'approved', teacherPresent: false, provider, roomName, teacherName: access.teacherName })
    if (provider === 'cloudflare') {
      const identity = await ctx.liveIdentity('student', user.id)
      // Heal a missed admission: D1 approval is the source of truth.
      await liveOp(ctx, access.teacherId, '/admit', {
        uid: identity,
        name: displayName(user, ctx.aliasFor),
        alias: ctx.aliasFor(user.id),
      }, { 'x-live-role': 'teacher', 'x-live-user': await ctx.liveIdentity('teacher', access.teacherUserId) }).catch(() => null)
      return json({
        status: 'approved',
        teacherPresent: true,
        provider,
        roomName,
        teacherName: access.teacherName,
        identity,
        teacherIdentity: await ctx.liveIdentity('teacher', access.teacherUserId),
        maxVideoQuality: access.maxVideoQuality,
        maxHeight: access.maxHeight,
        maxBitrateBps: access.maxBitrateBps,
        maxSessionMinutes: access.maxSessionMinutes,
        expiresIn: Math.min(LIVE_TOKEN_TTL, access.maxSessionMinutes * 60),
      })
    }
    if (provider === 'livekit') return json({ status: 'approved', teacherPresent: true, provider, roomName, teacherName: access.teacherName })
    return json({ error: 'Live classes are not configured on this server.', status: 'approved', provider }, 503)
  }

  if (sub === '/waiting/accept' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await ctx.readJson<{ identity?: string }>(request)
    const identity = ctx.clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)
    const facts = teacherFacts(ctx, room)
    const now = Date.now()
    const roomName = ctx.liveRoomName(room.id)
    if (!facts.unlimited) {
      const approvedRowCount = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM live_join_requests
         WHERE room_name = ?1 AND status = 'approved' AND expires_at > ?2`,
      )
        .bind(roomName, now)
        .first<{ n: number }>()
      if ((approvedRowCount?.n ?? 0) >= facts.plan.maxStudents) {
        await ctx.logRoomUsage({
          teacherId: room.id,
          kind: 'limit_block',
          roomName,
          note: `Live waiting/accept blocked at ${approvedRowCount?.n ?? 0}/${facts.plan.maxStudents} student cap`,
        })
        return json(
          {
            error: `Live classroom capacity (${facts.plan.maxStudents} students on ${facts.plan.studentTierLabel}) is full. Upgrade your student tier to admit more.`,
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
    if (!result.meta.changes) return json({ error: 'That request has expired or was already handled.' }, 404)
    const provider = await resolveProvider(ctx)
    if (provider === 'cloudflare') {
      let studentName = ''
      let studentAlias = ''
      try {
        const joined = await env.DB.prepare(
          `SELECT r.user_id, u.display_name, u.first_name, u.last_name
           FROM live_join_requests r JOIN users u ON u.id = r.user_id
           WHERE r.room_name = ?1 AND r.identity = ?2`,
        )
          .bind(roomName, identity)
          .first<{ user_id: string; display_name: string | null; first_name: string | null; last_name: string | null }>()
        if (joined) {
          studentName = joined.display_name || [joined.first_name, joined.last_name].filter(Boolean).join(' ') || ctx.aliasFor(joined.user_id)
          studentAlias = ctx.aliasFor(joined.user_id)
        }
      } catch {
        /* name is cosmetic for the DO copy */
      }
      await liveOp(ctx, room.id, '/admit', { uid: identity, name: studentName, alias: studentAlias }, {
        'x-live-role': 'teacher',
        'x-live-user': await ctx.liveIdentity('teacher', user.id),
      }).catch(() => null)
    }
    return json({ ok: true, status: 'approved', provider })
  }

  if (sub === '/waiting/decline' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await ctx.readJson<{ identity?: string }>(request)
    const identity = ctx.clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)
    const now = Date.now()
    const roomName = ctx.liveRoomName(room.id)
    const result = await env.DB.prepare(
      `UPDATE live_join_requests
       SET status = 'declined', decided_at = ?1, expires_at = ?2
       WHERE room_name = ?3 AND identity = ?4 AND status = 'pending' AND expires_at > ?5`,
    )
      .bind(now, now + LIVE_JOIN_DECLINED_TTL, roomName, identity, now)
      .run()
    if (!result.meta.changes) return json({ error: 'That request has expired or was already handled.' }, 404)
    const provider = await resolveProvider(ctx)
    if (provider === 'cloudflare') {
      await liveOp(ctx, room.id, '/remove', { uid: identity }, {
        'x-live-role': 'teacher',
        'x-live-user': await ctx.liveIdentity('teacher', user.id),
      }).catch(() => null)
    }
    return json({ ok: true, status: 'declined', provider })
  }

  /* ---------- socket (control + presence, proxied to the LiveRoom) ---------- */
  if (sub === '/socket' && method === 'GET') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: 'Expected a WebSocket upgrade.' }, 426)
    const origin = request.headers.get('Origin')
    if (origin && !ctx.sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)
    if (!env.LIVE) return json({ error: 'Live classes are not configured on this server.' }, 503)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)

    let role: 'teacher' | 'viewer'
    let identity: string
    let teacherId: number
    let allowCamera = false
    if (ctx.teacher) {
      const room = await ctx.liveTeacherRow(user.id)
      if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
      const facts = teacherFacts(ctx, room)
      if (!facts.authorized) return json({ error: 'Your room plan is not active.' }, 403)
      role = 'teacher'
      teacherId = room.id
      identity = await ctx.liveIdentity('teacher', user.id)
      allowCamera = facts.plan.maxHeight > 0
    } else {
      if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
      const roomName = ctx.clean(ctx.url.searchParams.get('roomName'), 80)
      const access = await ctx.studentRoomAccess(user.id, roomName)
      if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)
      if (!(await approvedRow(ctx, roomName, user.id))) return json({ error: 'The teacher has not accepted your request yet.' }, 403)
      identity = await ctx.liveIdentity('student', user.id)
      const info = await liveInfo(env, access.teacherId)
      if (info?.ended) return json({ error: 'This class has ended.' }, 410)
      let person: { status: string } | null = null
      try {
        const res = await liveStub(env, access.teacherId).fetch(
          `https://live/person?u=${encodeURIComponent(identity)}`,
          { headers: { 'x-live-role': 'viewer', 'x-live-user': identity } },
        )
        if (res.ok) person = (await res.json()) as { status: string }
      } catch {
        /* fall through to 403 */
      }
      if (person?.status !== 'approved') return json({ error: 'The teacher has not accepted your request yet.' }, 403)
      role = 'viewer'
      teacherId = access.teacherId
    }
    const headers = new Headers()
    for (const h of ['Upgrade', 'Connection', 'Sec-WebSocket-Key', 'Sec-WebSocket-Version', 'Sec-WebSocket-Extensions']) {
      const v = request.headers.get(h)
      if (v) headers.set(h, v)
    }
    headers.set('x-live-role', role)
    headers.set('x-live-user', identity)
    headers.set('x-live-name', encodeURIComponent(displayName(user, ctx.aliasFor).slice(0, 80)))
    headers.set('x-live-alias', encodeURIComponent(ctx.aliasFor(user.id)))
    headers.set('x-live-allow-camera', allowCamera ? '1' : '0')
    return liveStub(env, teacherId).fetch('https://live/ws', { headers })
  }

  /* ---------- media (proxied to the LiveRoom authority) ---------- */
  const mediaMatch = sub.match(/^\/media\/([a-z]+)$/)
  if (mediaMatch) {
    if (method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    const op = mediaMatch[1]
    if (!['session', 'push', 'unpush', 'pull', 'answer'].includes(op)) return json({ error: 'Not found.' }, 404)
    if (!env.LIVE) return json({ error: 'Live classes are not configured on this server.' }, 503)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const origin = request.headers.get('Origin')
    if (origin && !ctx.sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 160_000) return json({ error: 'Request too large.' }, 413)
    const text = await request.text()
    if (text.length > 160_000) return json({ error: 'Request too large.' }, 413)

    let role: 'teacher' | 'viewer'
    let identity: string
    let teacherId: number
    let allowCamera = false
    if (ctx.teacher) {
      const room = await ctx.liveTeacherRow(user.id)
      if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
      const facts = teacherFacts(ctx, room)
      if (!facts.authorized) return json({ error: 'Your room plan is not active.' }, 403)
      role = 'teacher'
      teacherId = room.id
      identity = await ctx.liveIdentity('teacher', user.id)
      allowCamera = facts.plan.maxHeight > 0
    } else {
      if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
      // The client names the room it entered (from its class link); Pages
      // re-validates enrolment + approval for exactly that room. Media
      // bodies may carry `roomName` (ignored by the DO); fall back to the
      // caller's latest approved request when absent.
      let wantedRoom = ''
      try {
        wantedRoom = ctx.clean((JSON.parse(text || '{}') as { roomName?: string }).roomName, 80)
      } catch {
        /* malformed body: fallback below */
      }
      if (!wantedRoom) {
        const row = await env.DB.prepare(
          `SELECT room_name FROM live_join_requests
           WHERE user_id = ?1 AND status = 'approved' AND expires_at > ?2
           ORDER BY decided_at DESC LIMIT 1`,
        )
          .bind(user.id, Date.now())
          .first<{ room_name: string }>()
        wantedRoom = row?.room_name || ''
      }
      if (!wantedRoom) return json({ error: 'The teacher has not accepted your request yet.' }, 403)
      const access = await ctx.studentRoomAccess(user.id, wantedRoom)
      if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)
      if (!(await approvedRow(ctx, wantedRoom, user.id)))
        return json({ error: 'The teacher has not accepted your request yet.' }, 403)
      role = 'viewer'
      teacherId = access.teacherId
      identity = await ctx.liveIdentity('student', user.id)
    }
    let res: Response
    try {
      res = await liveStub(env, teacherId).fetch(`https://live/media/${op}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-live-role': role,
          'x-live-user': identity,
          'x-live-allow-camera': allowCamera ? '1' : '0',
        },
        body: text,
      })
    } catch {
      return json({ error: 'The live service is busy. Please try again.' }, 503)
    }
    const data = await res.json().catch(() => ({ error: 'Live media failed.' }))
    return json(data, res.status, { 'cache-control': 'no-store' })
  }

  /* ---------- teacher/student controls (Cloudflare path) ---------- */
  if (sub === '/mic' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const body = await ctx.readJson<{ identity?: string; allowed?: boolean; allowMic?: boolean }>(request)
    const identity = ctx.clean(body.identity, 80)
    if (!identity.startsWith('s_')) return json({ error: 'Invalid student identity.' }, 400)
    const allowed = body.allowed === true || body.allowMic === true
    const res = await liveOp(ctx, room.id, '/mic', { uid: identity, allowed }, {
      'x-live-role': 'teacher',
      'x-live-user': await ctx.liveIdentity('teacher', user.id),
    })
    if (!res) return json({ error: 'Could not update microphone access.' }, 502)
    const data = await res.json().catch(() => ({ error: 'Could not update microphone access.' }))
    return json(data, res.status, { 'cache-control': 'no-store' })
  }

  if (sub === '/hand' && method === 'POST') {
    if (ctx.teacher) return json({ error: 'Only students raise hands.' }, 403)
    if (user.role !== 'student' && user.role !== 'therapist') return json({ error: 'Forbidden — students only.' }, 403)
    if (!(await ctx.checkRate(env, `live-hand:${user.id}`, 30, 60_000)))
      return json({ error: 'Too many hand-raise requests. Wait a moment.' }, 429)
    const body = await ctx.readJson<{ roomName?: string; raised?: boolean; up?: boolean }>(request)
    const roomName = ctx.clean(body.roomName, 80)
    const access = await ctx.studentRoomAccess(user.id, roomName)
    if (!access) return json({ error: 'You are not enrolled in this class.' }, 403)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const res = await liveOp(ctx, access.teacherId, '/hand', { up: body.raised !== false || body.up === true }, {
      'x-live-role': 'viewer',
      'x-live-user': await ctx.liveIdentity('student', user.id),
    })
    if (!res) return json({ error: 'Could not update your hand.' }, 502)
    const data = await res.json().catch(() => ({ error: 'Could not update your hand.' }))
    return json(data, res.status, { 'cache-control': 'no-store' })
  }

  if (sub === '/recording' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const body = await ctx.readJson<{ on?: boolean }>(request, 1_000)
    const on = body.on === true
    const res = await liveOp(ctx, room.id, '/recording', { on }, {
      'x-live-role': 'teacher',
      'x-live-user': await ctx.liveIdentity('teacher', user.id),
    })
    if (!res?.ok) return json({ error: 'Could not tell students about the recording. Try again.' }, 502)
    await ctx.auditAdmin(user.id, on ? 'live.recording_start' : 'live.recording_stop', ctx.liveRoomName(room.id))
    return json({ ok: true })
  }

  if (sub === '/end' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const res = await liveOp(ctx, room.id, '/end', {}, {
      'x-live-role': 'teacher',
      'x-live-user': await ctx.liveIdentity('teacher', user.id),
    })
    if (!res?.ok) return json({ error: 'Could not end the class.' }, 502)
    const roomName = ctx.liveRoomName(room.id)
    await env.DB.prepare('DELETE FROM live_join_requests WHERE room_name = ?1').bind(roomName).run().catch(() => {})
    await env.DB.prepare(
      "UPDATE teacher_sessions SET ended_at = ?1, ended_reason = COALESCE(ended_reason, 'manual'), host_left_at = NULL WHERE teacher_id = ?2 AND started_at IS NOT NULL AND ended_at IS NULL",
    )
      .bind(Date.now(), room.id)
      .run()
      .catch(() => {})
    return json({ ok: true })
  }

  if (sub === '/leave' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    await env.DB.prepare(
      "UPDATE teacher_sessions SET host_left_at = ?1 WHERE teacher_id = ?2 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL AND host_left_at IS NULL",
    )
      .bind(Date.now(), room.id)
      .run()
      .catch(() => {})
    return json({ ok: true })
  }

  if (sub === '/attendees' && method === 'GET') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const provider = await resolveProvider(ctx)
    if (provider !== 'cloudflare') return providerError(ctx, provider)
    const roomName = ctx.liveRoomName(room.id)
    const now = Date.now()
    let attendees: unknown[] = []
    try {
      const res = await liveStub(env, room.id).fetch('https://live/attendees', {
        headers: { 'x-live-role': 'teacher', 'x-live-user': await ctx.liveIdentity('teacher', user.id) },
      })
      if (res.ok) attendees = ((await res.json()) as { attendees?: unknown[] }).attendees || []
    } catch {
      /* the socket pushes remain the primary source */
    }
    let waiting: { identity: string; name: string; alias: string; requestedAt: number }[] = []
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
        name:
          (row.display_name || [row.first_name, row.last_name].filter(Boolean).join(' ') || ctx.aliasFor(row.user_id)) +
          (row.guest ? ' · Guest' : ''),
        alias: ctx.aliasFor(row.user_id),
        requestedAt: row.requested_at,
      }))
    } catch {
      /* waiting-room table may not exist on an older deployment */
    }
    return json({ roomName, attendees, waiting, serverTime: now })
  }

  /* ---------- iPad screen share: native getDisplayMedia now (plan §5) ---------- */
  if ((sub === '/ipad' || sub === '/ipad/stop') && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    return json(
      {
        error:
          'On Cloudflare Realtime, iPad screen share uses the built-in Share screen button — no broadcaster app or stream key is needed.',
        provider: 'cloudflare',
      },
      410,
    )
  }

  /* ---------- usage metering ---------- */
  if (sub === '/usage-ping' && method === 'POST') {
    if (!ctx.teacher) return json({ error: 'Forbidden — teachers only.' }, 403)
    const room = await ctx.liveTeacherRow(user.id)
    if (!room) return json({ error: 'No teacher room linked to this account.' }, 403)
    const body = await ctx.readJson<{
      roomName?: string
      durationSec?: number
      participants?: number
      bytesEstimated?: number
      quality?: string
      downscaledFromHeight?: number
      sourceLabel?: string
    }>(request)
    const provider = await resolveProvider(ctx)
    const durationSec = Math.max(0, Math.min(180, Math.round(Number(body.durationSec ?? 30))))
    const participants = Math.max(1, Math.min(1000, Math.round(Number(body.participants ?? 1))))
    const bytesEstimated = Math.max(0, Math.round(Number(body.bytesEstimated ?? 0)))
    const facts = teacherFacts(ctx, room)
    const roomName = ctx.clean(body.roomName, 80) || ctx.liveRoomName(room.id)
    const quality = body.quality === '1080p' ? '1080p' : facts.plan ? facts.plan.maxVideoQuality : '720p'
    await env.DB.prepare(
      "UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE teacher_id = ?2 AND COALESCE(kind, 'live') = 'live' AND started_at IS NOT NULL AND ended_at IS NULL",
    )
      .bind(Date.now(), room.id)
      .run()
      .catch(() => {})
    await ctx.logRoomUsage({
      teacherId: room.id,
      kind: provider === 'cloudflare' ? 'live_rt_ping' : 'live_ping',
      roomName,
      durationSec,
      participants,
      bytesEstimated,
      quality,
    })
    if (
      provider === 'livekit' &&
      body.downscaledFromHeight &&
      facts.plan &&
      Number(body.downscaledFromHeight) > facts.plan.maxHeight &&
      room.override_unlimited !== 1
    ) {
      await ctx.logRoomUsage({
        teacherId: room.id,
        kind: 'downscale_live',
        roomName,
        quality: `${facts.plan.maxHeight}p`,
        note: `${ctx.clean(body.sourceLabel, 40) || 'stream'} ${Math.round(Number(body.downscaledFromHeight))}p → ${facts.plan.maxHeight}p`,
      })
    }
    return json({ ok: true, provider })
  }

  return json({ error: 'Not found.' }, 404)
}
