/**
 * Board sessions — the Pages side of the realtime writing board.
 *
 * Every request is authenticated here (session cookie → user → session row),
 * then forwarded to the session's Durable Object in board-worker/. The DO trusts
 * the `x-board-*` headers because it has no public route of its own.
 *
 * Access
 *  - teacher: owns the session's teacher room → read/write.
 *  - viewer:  a student enrolled in one of that teacher's courses, while the
 *             session is started and not ended → may *request* to join. The
 *             Durable Object holds them in a waiting room until the teacher
 *             admits them; nothing on the board reaches them before that.
 *  Nobody else (including other teachers and admins) can open a board.
 *
 * Voice (optional, reuses the live-class LiveKit project — no extra setup)
 *  - Main room `empirica-board-<id>`: the teacher publishes their microphone;
 *    admitted students are hidden, subscribe-only listeners.
 *  - Speaker rooms `empirica-board-<id>-s-<hash>`: one per unmuted student.
 *    The student publishes their microphone; the teacher joins as a hidden
 *    listener. Students therefore never see or hear each other.
 *  - Without LIVEKIT_* secrets the board still works; voice reports 503.
 */

import type { Env } from './[[route]]'

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => Response
type CheckRate = (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>

export interface BoardLiveKit {
  wsUrl: string | null
  sign: (
    identity: string,
    grant: Record<string, unknown>,
    opts?: { name?: string; ttlSeconds?: number },
  ) => Promise<string>
  roomApi: (method: string, body: Record<string, unknown>, grant: Record<string, unknown>) => Promise<unknown>
}

interface BoardCtx {
  request: Request
  env: Env
  path: string
  method: string
  user: {
    id: string
    role: string
    is_admin: number
    display_name?: string | null
    first_name?: string | null
    last_name?: string | null
    email?: string
    student_code?: string | null
  }
  json: Json
  checkRate: CheckRate
  sameOrigin: (request: Request) => boolean
  livekit: BoardLiveKit
}

interface BoardRow {
  id: number
  title: string
  starts_at: number
  ends_at: number
  started_at: number | null
  ended_at: number | null
  teacher_id: number
  teacher_name: string
  teacher_user_id: string | null
  room_status: string
}

const ASSET_UPLOAD_RE = /^\/api\/boards\/\d+\/assets$/

export const isBoardAssetUpload = (path: string, method: string) => method === 'POST' && ASSET_UPLOAD_RE.test(path)

export const boardStub = (env: Env, sessionId: number) => {
  const ns = env.BOARD!
  return ns.get(ns.idFromName(`board-${sessionId}`))
}

const ASSET_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
}

const VOICE_TTL = 2 * 60 * 60
const SPEAK_TTL = 10 * 60

const hex = async (s: string) => {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}
/** Opaque LiveKit identities and room names: raw user IDs never reach the SFU. */
const voiceRoom = (id: number) => `empirica-board-${id}`
const studentKey = async (id: number, uid: string) => (await hex(`board:${id}:student:${uid}`)).slice(0, 20)
const speakerRoom = async (id: number, uid: string) => `${voiceRoom(id)}-s-${await studentKey(id, uid)}`
const studentIdentity = async (id: number, uid: string) => `bs_${await studentKey(id, uid)}`

async function loadBoard(env: Env, id: number) {
  return env.DB.prepare(
    `SELECT ts.id, ts.title, ts.starts_at, ts.ends_at, ts.started_at, ts.ended_at,
            t.id AS teacher_id, t.name AS teacher_name, t.user_id AS teacher_user_id, t.room_status
     FROM teacher_sessions ts JOIN teachers t ON t.id = ts.teacher_id
     WHERE ts.id = ?1 AND ts.kind = 'board'`,
  )
    .bind(id)
    .first<BoardRow>()
}

async function isEnrolledWithTeacher(env: Env, userId: string, teacherId: number) {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM enrollments e JOIN courses c ON c.id = e.course_id
     WHERE e.user_id = ?1 AND c.teacher_id = ?2 LIMIT 1`,
  )
    .bind(userId, teacherId)
    .first<{ ok: number }>()
  return !!row
}

/** Waiting-room status of a student, from the board's Durable Object. */
async function personStatus(env: Env, id: number, uid: string) {
  const res = await boardStub(env, id).fetch(`https://board/person?u=${encodeURIComponent(uid)}`)
  return (await res.json()) as { status: string; muted: boolean }
}

const statusOf = (b: BoardRow) => (b.ended_at ? 'ended' : b.started_at ? 'live' : 'waiting')

const displayName = (u: BoardCtx['user']) =>
  u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Student'

export async function handleBoardRoute(ctx: BoardCtx): Promise<Response> {
  const { request, env, path, method, user, json, livekit } = ctx
  const m = path.match(/^\/api\/boards\/(\d+)(\/ws|\/assets(?:\/([a-f0-9]{64}))?|\/voice(?:\/(speak|listen|drop))?)?$/)
  if (!m) return json({ error: 'Not found' }, 404)
  const id = Number(m[1])
  const sub = m[2] || ''
  const hash = m[3]
  const voiceAction = m[4] || ''

  const board = await loadBoard(env, id)
  if (!board) return json({ error: 'Board session not found.' }, 404)

  let role: 'teacher' | 'viewer' | null = null
  if (board.teacher_user_id === user.id) role = 'teacher'
  else if (
    board.room_status === 'active' &&
    user.role === 'student' &&
    (await isEnrolledWithTeacher(env, user.id, board.teacher_id))
  )
    role = 'viewer'
  if (!role) return json({ error: 'You do not have access to this board.' }, 403)

  const status = statusOf(board)

  /* ---- metadata ---- */
  if (sub === '' && method === 'GET') {
    return json({
      id: board.id,
      title: board.title,
      startsAt: board.starts_at,
      endsAt: board.ends_at,
      startedAt: board.started_at,
      endedAt: board.ended_at,
      teacherName: board.teacher_name,
      role,
      status,
      configured: !!env.BOARD,
      voice: !!livekit.wsUrl,
    })
  }

  if (!env.BOARD) return json({ error: 'The board service is not configured on this deployment.' }, 503)
  const viewerBlocked = role === 'viewer' && status !== 'live'

  /* ---- realtime socket ---- */
  if (sub === '/ws' && method === 'GET') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: 'Expected a WebSocket upgrade.' }, 426)
    // Browsers always send Origin on WebSocket handshakes; block cross-site
    // socket hijacking with the user's cookie.
    const origin = request.headers.get('Origin')
    if (origin && !ctx.sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)
    if (viewerBlocked)
      return json({ error: status === 'ended' ? 'This board session has ended.' : 'The board has not started yet.' }, 409)
    const headers = new Headers()
    for (const h of ['Upgrade', 'Connection', 'Sec-WebSocket-Key', 'Sec-WebSocket-Version', 'Sec-WebSocket-Extensions']) {
      const v = request.headers.get(h)
      if (v) headers.set(h, v)
    }
    headers.set('x-board-role', role)
    headers.set('x-board-user', user.id)
    headers.set('x-board-name', encodeURIComponent(displayName(user).slice(0, 80)))
    headers.set('x-board-code', encodeURIComponent(user.student_code || ''))
    return boardStub(env, id).fetch('https://board/ws', { headers })
  }

  /* ---- page images (rendered PDF pages, uploaded images) ---- */
  if (sub === '/assets' && method === 'POST') {
    if (role !== 'teacher') return json({ error: 'Only the teacher can add pages.' }, 403)
    if (!(await ctx.checkRate(env, `board-asset:user:${user.id}`, 600, 10 * 60 * 1000)))
      return json({ error: 'Too many page uploads. Please wait a moment.' }, 429)
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 2_000_000) return json({ error: 'Page image is too large.' }, 413)
    const res = await boardStub(env, id).fetch('https://board/assets', {
      method: 'POST',
      headers: { 'content-type': request.headers.get('content-type') || '', 'x-board-role': 'teacher' },
      body: await request.arrayBuffer(),
    })
    return new Response(res.body, {
      status: res.status,
      headers: { ...ASSET_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
  }

  if (sub.startsWith('/assets/') && hash && method === 'GET') {
    if (role === 'viewer' && status === 'waiting') return json({ error: 'The board has not started yet.' }, 409)
    // The Durable Object also checks that a student has been admitted.
    const res = await boardStub(env, id).fetch(`https://board/assets/${hash}`, {
      headers: { 'x-board-role': role, 'x-board-user': user.id },
    })
    if (res.status === 403) return json({ error: 'Wait for your teacher to let you in.' }, 403)
    if (!res.ok) return json({ error: 'Page not found.' }, 404)
    return new Response(res.body, {
      headers: {
        ...ASSET_HEADERS,
        'content-type': res.headers.get('content-type') || 'application/octet-stream',
        'cache-control': 'private, max-age=31536000, immutable',
      },
    })
  }

  /* ---- voice (LiveKit tokens) ---- */
  if (sub.startsWith('/voice') && method === 'POST') {
    if (viewerBlocked) return json({ error: 'The board is not live.' }, 409)
    // Students must be admitted before they get any voice token.
    let person: { status: string; muted: boolean } | null = null
    if (role === 'viewer') {
      person = await personStatus(env, id, user.id)
      if (person.status !== 'approved') return json({ error: 'Wait for your teacher to let you in.' }, 403)
    }
    if (!livekit.wsUrl) return json({ error: 'Voice is not available on this server.', voice: false }, 503)
    const room = voiceRoom(id)

    if (voiceAction === '') {
      if (role === 'teacher') {
        const token = await livekit.sign(
          `bt_${(await hex(`board:${id}:teacher:${user.id}`)).slice(0, 20)}`,
          {
            room,
            roomJoin: true,
            canPublish: true,
            canPublishSources: ['microphone'],
            canSubscribe: false,
            canPublishData: false,
          },
          { name: board.teacher_name, ttlSeconds: VOICE_TTL },
        )
        return json({ url: livekit.wsUrl, token, room })
      }
      const token = await livekit.sign(
        await studentIdentity(id, user.id),
        { room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false, hidden: true },
        { ttlSeconds: VOICE_TTL },
      )
      return json({ url: livekit.wsUrl, token, room })
    }

    if (voiceAction === 'speak') {
      if (role !== 'viewer') return json({ error: 'Only students use the speaker room.' }, 403)
      if (person!.muted) return json({ error: 'Your teacher has not unmuted you.' }, 403)
      const speak = await speakerRoom(id, user.id)
      const token = await livekit.sign(
        await studentIdentity(id, user.id),
        {
          room: speak,
          roomJoin: true,
          canPublish: true,
          canPublishSources: ['microphone'],
          canSubscribe: false,
          canPublishData: false,
          hidden: false,
        },
        { ttlSeconds: SPEAK_TTL },
      )
      return json({ url: livekit.wsUrl, token, room: speak })
    }

    // Teacher-only: listen to / drop one student's speaker room.
    if (role !== 'teacher') return json({ error: 'Teachers only.' }, 403)
    const body = (await request.json().catch(() => ({}))) as { u?: string }
    const uid = typeof body.u === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(body.u) ? body.u : null
    if (!uid) return json({ error: 'Choose a student.' }, 400)
    const speak = await speakerRoom(id, uid)

    if (voiceAction === 'listen') {
      const token = await livekit.sign(
        `bl_${(await hex(`board:${id}:listener:${user.id}:${uid}`)).slice(0, 20)}`,
        { room: speak, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false, hidden: true },
        { ttlSeconds: VOICE_TTL },
      )
      return json({ url: livekit.wsUrl, token, room: speak })
    }
    // drop: remove a muted student's microphone from their speaker room.
    try {
      await livekit.roomApi(
        'RemoveParticipant',
        { room: speak, identity: await studentIdentity(id, uid) },
        { room: speak, roomAdmin: true },
      )
    } catch {
      /* they may not have connected */
    }
    return json({ ok: true })
  }

  return json({ error: 'Not found' }, 404)
}
