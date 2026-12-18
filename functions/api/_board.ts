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
 * Voice and camera — provider chosen by BOARD_MEDIA_PROVIDER ("cloudflare" by
 * default, or "livekit"). If the chosen provider is not configured, the other
 * one is used; if neither is, the board works with voice hidden.
 *
 * Cloudflare Realtime SFU (`/media/*`): the BoardRoom Durable Object is the
 * authority (admission, mute, ownership) and holds the Realtime app token; this
 * file only authenticates, checks enrolment, plan and session state, then
 * forwards. See board-worker/src/media.ts.
 *
 * LiveKit (`/voice*`, the fallback; reuses the live-class LiveKit project)
 *  - Main room `empirica-board-<id>`: the teacher publishes their microphone
 *    and camera; admitted students are hidden, subscribe-only listeners.
 *  - Speaker rooms `empirica-board-<id>-s-<hash>`: one per unmuted student.
 *    The student publishes their microphone and camera; the teacher joins as
 *    a hidden listener. Students therefore never see or hear each other.
 *  - Without LIVEKIT_* secrets the board still works; voice reports 503.
 */

import type { Env } from './[[route]]'
import { accessToTeacher } from './_access'
import { PLAN_ORDER, calculatePlanQuote, normalizeConferenceMode, normalizeStudentTier } from './_room-plans.js'
import { pickMediaProvider } from './_board-media.js'
import { storageCheckMode } from './_board-storage.js'
import { BOARD_INVITE_TTL_MS, dropInvite, hasInviteGrant, inviteNonce, inviteSecret, resetInvite, shareSig, signInvite } from './_invites.js'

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
  teacher_plan: string | null
  teacher_conference_mode: string | null
  teacher_student_tier: string | null
  override_unlimited: number | null
  ended_reason: string | null
  host_last_seen_at: number | null
  host_left_at: number | null
}

const ASSET_UPLOAD_RE = /^\/api\/boards\/\d+\/assets$/

export const isBoardAssetUpload = (path: string, method: string) => method === 'POST' && ASSET_UPLOAD_RE.test(path)
export { isBoardMediaCall, isLiveMediaCall, pickMediaProvider } from './_board-media.js'

/** Is Cloudflare Realtime configured on the board worker? Cached briefly per isolate. */
let cfReadyCache: { at: number; ready: boolean } | null = null
async function cloudflareMediaReady(env: Env, id: number): Promise<boolean> {
  if (!env.BOARD) return false
  const now = Date.now()
  if (cfReadyCache && now - cfReadyCache.at < 60_000) return cfReadyCache.ready
  try {
    const res = await boardStub(env, id).fetch('https://board/media/config')
    const ready = res.ok && ((await res.json()) as { configured?: boolean }).configured === true
    cfReadyCache = { at: now, ready }
    return ready
  } catch {
    return false
  }
}

/**
 * The session's Durable Object. Every call carries `x-board-id` so the object
 * can tag its logs with the board it serves (it cannot read its own name).
 */
export const boardStub = (env: Env, sessionId: number) => {
  const ns = env.BOARD!
  const stub = ns.get(ns.idFromName(`board-${sessionId}`))
  return {
    fetch(input: string, init: RequestInit = {}): Promise<Response> {
      const headers = new Headers(init.headers)
      headers.set('x-board-id', String(sessionId))
      return stub.fetch(input, { ...init, headers })
    },
  }
}

const ASSET_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
}

/**
 * Per-teacher board storage cap: page images + strokes across ALL their board
 * sessions (each board's DO bytes, summed in D1 `board_bytes`). New uploads are
 * refused over the cap; existing boards are never evicted — teachers free space
 * by deleting sessions. Keep in sync with BOARD_STORAGE_LIMIT_BYTES in
 * app/src/pages/teacher/LiveSessions.tsx.
 */
export const BOARD_STORAGE_LIMIT_BYTES = 500 * 1024 * 1024

/** Live byte count from a board's Durable Object (null when unavailable). */
export async function boardDoBytes(env: Env, id: number): Promise<number | null> {
  if (!env.BOARD) return null
  try {
    const res = await boardStub(env, id).fetch('https://board/info')
    if (!res.ok) return null
    const info = (await res.json()) as { bytes?: number }
    return typeof info.bytes === 'number' && Number.isFinite(info.bytes) ? Math.max(0, Math.floor(info.bytes)) : null
  } catch {
    return null
  }
}

/** Teacher total: D1 accounting for their other boards + this board's live DO figure. */
async function teacherBoardBytes(env: Env, teacherId: number, thisId: number, thisDoBytes: number): Promise<number> {
  try {
    const row = await env.DB.prepare(
      `SELECT COALESCE(SUM(board_bytes), 0) AS b FROM teacher_sessions
       WHERE teacher_id = ?1 AND kind = 'board' AND id != ?2`,
    )
      .bind(teacherId, thisId)
      .first<{ b: number }>()
    return (row?.b ?? 0) + thisDoBytes
  } catch {
    return thisDoBytes
  }
}

/**
 * Oldest-first auto-expiry: when an upload would exceed the cap, wipe (DO storage)
 * and delete the teacher's oldest *ended* boards — never the current board, never a
 * live one — until the incoming page fits. Returns the eviction count and the
 * resulting total. Boards gone this way cannot be reopened or exported (their DO
 * storage and session row are removed, same cleanup as a manual delete).
 */
async function evictOldestBoards(
  env: Env,
  teacherId: number,
  currentId: number,
  totalBytes: number,
  incomingBytes: number,
): Promise<{ evicted: number; totalBytes: number }> {
  let total = totalBytes
  let evicted = 0
  if (total + incomingBytes <= BOARD_STORAGE_LIMIT_BYTES) return { evicted, totalBytes: total }
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, COALESCE(board_bytes, 0) AS bytes FROM teacher_sessions
       WHERE teacher_id = ?1 AND kind = 'board' AND id != ?2 AND ended_at IS NOT NULL
       ORDER BY ended_at ASC, id ASC`,
    )
      .bind(teacherId, currentId)
      .all<{ id: number; bytes: number }>()
    for (const old of results || []) {
      if (total + incomingBytes <= BOARD_STORAGE_LIMIT_BYTES) break
      const bytes = old.bytes || (await boardDoBytes(env, old.id)) || 0
      if (env.BOARD) {
        try {
          await boardStub(env, old.id).fetch('https://board/wipe', { method: 'POST' })
        } catch {
          /* object may already be gone */
        }
      }
      await dropInvite(env, `board:${old.id}`).catch(() => {})
      await env.DB.prepare('DELETE FROM teacher_sessions WHERE id = ?1').bind(old.id).run()
      total -= bytes
      evicted++
    }
  } catch {
    /* accounting unavailable — caller still enforces the cap by refusing below */
  }
  return { evicted, totalBytes: Math.max(0, total) }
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
            ts.ended_reason, ts.host_last_seen_at, ts.host_left_at,
            t.id AS teacher_id, t.name AS teacher_name, t.user_id AS teacher_user_id,
            t.room_status, t.plan AS teacher_plan, t.conference_mode AS teacher_conference_mode,
            t.student_tier AS teacher_student_tier, t.override_unlimited
     FROM teacher_sessions ts JOIN teachers t ON t.id = ts.teacher_id
     WHERE ts.id = ?1 AND ts.kind = 'board'`,
  )
    .bind(id)
    .first<BoardRow>()
}

/** Waiting-room status of a student, from the board's Durable Object. */
async function personStatus(env: Env, id: number, uid: string) {
  const res = await boardStub(env, id).fetch(`https://board/person?u=${encodeURIComponent(uid)}`)
  return (await res.json()) as { status: string; muted: boolean }
}

const statusOf = (b: BoardRow) => (b.ended_at ? 'ended' : b.started_at ? 'live' : 'waiting')

const displayName = (u: BoardCtx['user']) =>
  u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Student'

const chatName = (u: BoardCtx['user']) =>
  [u.first_name, u.last_name].filter(Boolean).join(' ') || u.display_name || 'Student'

const AVATAR_DATA_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i
const AVATAR_MAX_BYTES = 2_000_000

function decodeAvatarDataUrl(raw: string): { mime: string; bytes: Uint8Array } | null {
  const match = raw.match(AVATAR_DATA_RE)
  if (!match) return null
  const b64 = match[2].replace(/\s+/g, '')
  if (b64.length > 2_700_000) return null
  try {
    const binary = atob(b64)
    if (binary.length > AVATAR_MAX_BYTES) return null
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const type = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase()
    return { mime: `image/${type}`, bytes }
  } catch {
    return null
  }
}

export async function handleBoardRoute(ctx: BoardCtx): Promise<Response> {
  const { request, env, path, method, user, json, livekit } = ctx
  const m = path.match(
    /^\/api\/boards\/(\d+)(\/ws|\/assets(?:\/([a-f0-9]{64}))?|\/voice(?:\/(speak|listen|drop))?|\/media\/(session|push|unpush|pull|answer)|\/invite(\/reset)?|\/avatar\/(teacher|[A-Za-z0-9-]{1,64}))?$/,
  )
  if (!m) return json({ error: 'Not found' }, 404)
  const id = Number(m[1])
  if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'Not found' }, 404)
  const sub = m[2] || ''
  const hash = m[3]
  const voiceAction = m[4] || ''
  const mediaOp = m[5] || ''
  const inviteReset = !!m[6]
  const avatarWho = m[7] || ''

  let board = await loadBoard(env, id)
  if (!board) return json({ error: 'Board session not found.' }, 404)

  // Reconcile if Durable Object alarm auto-ended the board due to 15m host absence.
  // Media signalling and avatars skip this: the Durable Object itself refuses
  // media once the board has ended, and avatars are cheap image reads.
  if (env.BOARD && board.started_at && !board.ended_at && !mediaOp && !avatarWho) {
    try {
      const infoRes = await boardStub(env, id).fetch('https://board/info')
      if (infoRes.ok) {
        const info = (await infoRes.json()) as {
          teacher?: boolean
          ended?: boolean
          hostLeftAt?: number | null
          endedReason?: string | null
        }
        const now = Date.now()
        if (info.ended) {
          const reason = info.endedReason || 'host_absent'
          await env.DB.prepare(
            'UPDATE teacher_sessions SET ended_at = COALESCE(ended_at, ?1), ended_reason = COALESCE(ended_reason, ?2) WHERE id = ?3',
          )
            .bind(now, reason, id)
            .run()
          board = (await loadBoard(env, id))!
        } else if (info.teacher) {
          await env.DB.prepare(
            'UPDATE teacher_sessions SET host_last_seen_at = ?1, host_left_at = NULL WHERE id = ?2',
          )
            .bind(now, id)
            .run()
        } else {
          const anchor = info.hostLeftAt ?? board.host_left_at ?? board.host_last_seen_at ?? board.started_at
          if (anchor && now - anchor >= 15 * 60 * 1000) {
            await boardStub(env, id).fetch('https://board/end?reason=host_absent', { method: 'POST' })
            await env.DB.prepare(
              "UPDATE teacher_sessions SET ended_at = ?1, ended_reason = 'host_absent' WHERE id = ?2 AND ended_at IS NULL",
            )
              .bind(now, id)
              .run()
            board = (await loadBoard(env, id))!
          }
        }
      }
    } catch {
      /* DO unavailable */
    }
  }

  // Teacher: owns the room. Viewer: an enrolled student of that teacher, or any
  // signed-in account holding a current invite grant for *this* board (guest).
  let role: 'teacher' | 'viewer' | null = null
  let guest = false
  if (board.teacher_user_id === user.id) role = 'teacher'
  else if (board.room_status === 'active') {
    if (user.role === 'student' && (await accessToTeacher(env, user.id, board.teacher_id))) role = 'viewer'
    else if (await hasInviteGrant(env, `board:${id}`, user.id)) {
      role = 'viewer'
      guest = true
    }
  }
  if (!role) return json({ error: 'You do not have access to this board.' }, 403)

  /** Invite (any account may ask to join) and share (preview for people with access). */
  const boardLinks = async (reset = false) => {
    const secret = inviteSecret(env)
    if (!secret) return null
    const scope = `board:${id}`
    const nonce = reset ? await resetInvite(env, scope, user.id) : await inviteNonce(env, scope, user.id)
    const origin = new URL(request.url).origin
    const token = await signInvite(secret, scope, nonce, Date.now() + BOARD_INVITE_TTL_MS)
    return {
      inviteUrl: `${origin}/share/board/${id}?invite=${encodeURIComponent(token)}`,
      shareUrl: `${origin}/share/board/${id}?k=${await shareSig(secret, 'board', id)}`,
    }
  }

  const status = statusOf(board)
  const unlimited = board.override_unlimited === 1
  const planQuote = calculatePlanQuote(
    PLAN_ORDER.includes(board.teacher_plan || '') ? board.teacher_plan! : 'free',
    normalizeStudentTier(board.teacher_student_tier),
    normalizeConferenceMode(board.teacher_conference_mode),
  )
  const allowCamera = unlimited || planQuote.allowBoardCamera
  const maxStudents = unlimited ? null : planQuote.maxStudents
  const maxSessionMinutes = unlimited ? 120 : planQuote.maxSessionMinutes

  /* ---- metadata ---- */
  if (sub === '' && method === 'GET') {
    const provider = pickMediaProvider(
      env.BOARD_MEDIA_PROVIDER,
      await cloudflareMediaReady(env, id),
      !!livekit.wsUrl,
    )
    if (role === 'viewer' && status === 'live') {
      try {
        await env.DB.prepare(
          `INSERT INTO student_session_attendance (user_id, session_key, kind, title, attended_at)
           VALUES (?1, ?2, 'board', ?3, ?4)
           ON CONFLICT (user_id, session_key) DO NOTHING`,
        )
          .bind(user.id, `board-${board.id}`, board.title, Date.now())
          .run()
      } catch {
        /* non-fatal if table not yet migrated */
      }
    }
    let noteInfo: { noteId?: string | null; noteTitle?: string | null; noteTabId?: string | null } = {}
    if (role === 'teacher' && env.BOARD) {
      try {
        const infoRes = await boardStub(env, id).fetch('https://board/info')
        if (infoRes.ok) {
          const info = (await infoRes.json()) as {
            noteId?: string | null
            noteTitle?: string | null
            noteTabId?: string | null
          }
          noteInfo = { noteId: info.noteId ?? null, noteTitle: info.noteTitle ?? null, noteTabId: info.noteTabId ?? null }
        }
      } catch {
        /* board object unavailable — no note metadata */
      }
    }
    return json({
      id: board.id,
      title: board.title,
      startsAt: board.starts_at,
      endsAt: board.ends_at,
      startedAt: board.started_at,
      endedAt: board.ended_at,
      endedReason: board.ended_reason,
      teacherId: board.teacher_id,
      teacherName: board.teacher_name,
      role,
      guest,
      links: role === 'teacher' ? await boardLinks().catch(() => null) : null,
      status,
      configured: !!env.BOARD,
      voice: !!provider,
      media: provider,
      allowCamera,
      maxStudents,
      maxSessionMinutes,
      ...noteInfo,
    })
  }

  /* ---- chat / teacher / student avatars ---- */
  if (avatarWho) {
    if (method !== 'GET') return json({ error: 'Method not allowed.' }, 405)
    let targetUid: string | null = null
    if (avatarWho === 'teacher') {
      targetUid = board.teacher_user_id
      if (!targetUid) return json({ error: 'Not found' }, 404)
    } else {
      // A student's picture is teacher-only; strangers were already 403'd above.
      if (role !== 'teacher') return json({ error: 'Forbidden.' }, 403)
      if (!env.BOARD) return json({ error: 'Not found' }, 404)
      try {
        const person = await personStatus(env, id, avatarWho)
        if (person.status === 'none') return json({ error: 'Not found' }, 404)
      } catch {
        return json({ error: 'Not found' }, 404)
      }
      targetUid = avatarWho
    }
    const row = await env.DB.prepare(`SELECT avatar_url FROM users WHERE id = ?1`)
      .bind(targetUid)
      .first<{ avatar_url: string | null }>()
    const raw = typeof row?.avatar_url === 'string' ? row.avatar_url.trim() : ''
    if (!raw) return json({ error: 'Not found' }, 404)
    if (raw.toLowerCase().startsWith('data:')) {
      const decoded = decodeAvatarDataUrl(raw)
      if (!decoded) return json({ error: 'Not found' }, 404)
      return new Response(decoded.bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'content-type': decoded.mime,
          'cache-control': 'private, max-age=600',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'",
        },
      })
    }
    if ((raw.startsWith('/') && !raw.startsWith('//')) || raw.startsWith('https://')) {
      return new Response(null, { status: 302, headers: { location: raw } })
    }
    return json({ error: 'Not found' }, 404)
  }

  /* ---- invite links (teacher) ---- */
  if (sub.startsWith('/invite')) {
    if (role !== 'teacher') return json({ error: 'Only the teacher can manage invite links.' }, 403)
    if (inviteReset ? method !== 'POST' : method !== 'GET') return json({ error: 'Method not allowed.' }, 405)
    const links = await boardLinks(inviteReset)
    if (!links) return json({ error: 'Invite links are not available on this server.' }, 503)
    return json(links, 200, { 'cache-control': 'no-store' })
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
    headers.set('x-board-chat-name', encodeURIComponent(chatName(user).slice(0, 80)))
    headers.set('x-board-code', encodeURIComponent(user.student_code || ''))
    headers.set('x-board-max-students', String(maxStudents ?? 0))
    headers.set('x-board-guest', guest ? '1' : '0')
    return boardStub(env, id).fetch('https://board/ws', { headers })
  }

  /* ---- page images (rendered PDF pages, uploaded images) ---- */
  if (sub === '/assets' && method === 'POST') {
    if (role !== 'teacher') return json({ error: 'Only the teacher can add pages.' }, 403)
    if (!(await ctx.checkRate(env, `board-asset:user:${user.id}`, 600, 10 * 60 * 1000)))
      return json({ error: 'Too many page uploads. Please wait a moment.' }, 429)
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 2_000_000) return json({ error: 'Page image is too large.' }, 413)
    // Cheap check first: the D1 counter over all the teacher's boards (this one included).
    // Only near the cap (or when the counter is unavailable) do the exact Durable Object check.
    let counterTotal: number | null = null
    try {
      const row = await env.DB.prepare(
        `SELECT COALESCE(SUM(board_bytes), 0) AS b FROM teacher_sessions WHERE teacher_id = ?1 AND kind = 'board'`,
      )
        .bind(board.teacher_id)
        .first<{ b: number }>()
      counterTotal = row ? Number(row.b) : null
    } catch {
      counterTotal = null
    }
    const fast = storageCheckMode(counterTotal, declared, BOARD_STORAGE_LIMIT_BYTES) === 'fast'
    let doBytesBefore = 0
    let evicted = 0
    if (!fast) {
      // ---- the existing exact path, unchanged ----
      doBytesBefore = (await boardDoBytes(env, id)) || 0
      const totalBytes = await teacherBoardBytes(env, board.teacher_id, id, doBytesBefore)
      if (declared > 0 && totalBytes + declared > BOARD_STORAGE_LIMIT_BYTES) {
        const ev = await evictOldestBoards(env, board.teacher_id, id, totalBytes, declared)
        evicted = ev.evicted
        if (ev.totalBytes + declared > BOARD_STORAGE_LIMIT_BYTES)
          return json(
            {
              error:
                'Board storage limit reached (500 MB across all your board sessions). Please delete board sessions you no longer need to free up space, then upload again.',
            },
            413,
          )
      }
    }
    const res = await boardStub(env, id).fetch('https://board/assets', {
      method: 'POST',
      headers: { 'content-type': request.headers.get('content-type') || '', 'x-board-role': 'teacher' },
      body: await request.arrayBuffer(),
    })
    if (res.ok) {
      const addedHeader = Number(res.headers.get('x-board-asset-bytes') || 0)
      const added = Number.isFinite(addedHeader) ? addedHeader : 0
      try {
        if (fast) {
          // One atomic increment; nothing to heal on the fast path.
          if (added > 0)
            await env.DB.prepare('UPDATE teacher_sessions SET board_bytes = COALESCE(board_bytes, 0) + ?1 WHERE id = ?2')
              .bind(added, id)
              .run()
        } else {
          // Parallel page uploads race on doBytesBefore: increment atomically when the
          // column is already caught up, heal to the DO figure when it is stale.
          const cur = await env.DB.prepare('SELECT COALESCE(board_bytes, 0) AS b FROM teacher_sessions WHERE id = ?1')
            .bind(id)
            .first<{ b: number }>()
          const col = cur?.b ?? 0
          if (col >= doBytesBefore) {
            await env.DB.prepare('UPDATE teacher_sessions SET board_bytes = COALESCE(board_bytes, 0) + ?1 WHERE id = ?2')
              .bind(added, id)
              .run()
          } else {
            await env.DB.prepare('UPDATE teacher_sessions SET board_bytes = ?1 WHERE id = ?2')
              .bind(doBytesBefore + added, id)
              .run()
          }
        }
      } catch {
        /* accounting column unavailable — the DO figure still gates via doBytesBefore */
      }
    }
    return new Response(res.body, {
      status: res.status,
      headers: {
        ...ASSET_HEADERS,
        'content-type': 'application/json',
        'cache-control': 'no-store',
        ...(evicted > 0 ? { 'x-board-evicted': String(evicted) } : {}),
      },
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

  /* ---- voice and camera (Cloudflare Realtime SFU, via the Durable Object) ---- */
  if (mediaOp) {
    if (method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    if (viewerBlocked)
      return json({ error: status === 'ended' ? 'This board session has ended.' : 'The board is not live.' }, 409)
    const origin = request.headers.get('Origin')
    if (origin && !ctx.sameOrigin(request)) return json({ error: 'Cross-origin request blocked.' }, 403)
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 160_000) return json({ error: 'Request too large.' }, 413)
    const body = await request.text()
    if (body.length > 160_000) return json({ error: 'Request too large.' }, 413)
    let res: Response
    try {
      res = await boardStub(env, id).fetch(`https://board/media/${mediaOp}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-board-role': role,
          'x-board-user': user.id,
          'x-board-allow-camera': allowCamera ? '1' : '0',
        },
        body,
      })
    } catch {
      return json({ error: 'The board service is busy. Please try again.' }, 503)
    }
    const data = await res.json().catch(() => ({ error: 'Voice failed.' }))
    return json(data, res.status, { 'cache-control': 'no-store' })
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
      const sources = allowCamera ? ['microphone', 'camera'] : ['microphone']
      if (role === 'teacher') {
        const token = await livekit.sign(
          `bt_${(await hex(`board:${id}:teacher:${user.id}`)).slice(0, 20)}`,
          {
            room,
            roomJoin: true,
            canPublish: true,
            canPublishSources: sources,
            canSubscribe: false,
            canPublishData: false,
          },
          { name: board.teacher_name, ttlSeconds: Math.min(VOICE_TTL, maxSessionMinutes * 60) },
        )
        return json({
          url: livekit.wsUrl,
          token,
          room,
          allowCamera,
          maxHeight: allowCamera ? 480 : 0,
          maxBitrateBps: allowCamera ? 300_000 : 0,
        })
      }
      const token = await livekit.sign(
        await studentIdentity(id, user.id),
        { room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false, hidden: true },
        { ttlSeconds: Math.min(VOICE_TTL, maxSessionMinutes * 60) },
      )
      return json({ url: livekit.wsUrl, token, room, allowCamera })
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
          canPublishSources: allowCamera ? ['microphone', 'camera'] : ['microphone'],
          canSubscribe: false,
          canPublishData: false,
          hidden: false,
        },
        { ttlSeconds: SPEAK_TTL },
      )
      return json({
        url: livekit.wsUrl,
        token,
        room: speak,
        allowCamera,
        maxHeight: allowCamera ? 480 : 0,
        maxBitrateBps: allowCamera ? 300_000 : 0,
      })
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
