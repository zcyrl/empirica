/**
 * Voice and camera over Cloudflare Realtime SFU — shared by board sessions
 * (boardPolicy) and live video classes (livePolicy).
 *
 * The room's Durable Object is the single authority for media. Browsers
 * never talk to the Realtime API: every call goes through the Pages API
 * (authentication, enrolment, plan) and then through this module (admission,
 * mute state, ownership), which holds the Realtime app token.
 *
 * Model
 *  - Every participant has at most one session per purpose:
 *      mic         – send-only, one audio track
 *      cam         – send-only, one video track
 *      screen      – send-only, one video track (live classes, teacher only)
 *      screenaudio – send-only, one audio track (live classes, teacher only)
 *      recv        – receive-only, pulls tracks the server chooses for them
 *    Turning a device off closes its PeerConnection, so nothing lingers.
 *  - Which purposes a caller may open and publish, and whose tracks they may
 *    pull, is decided by a MediaPolicy (boardPolicy / livePolicy below). In
 *    both, students pull only the teacher's tracks. Track names are never
 *    taken from the browser; a student cannot name another student's track.
 *  - Muting, removing or declining a student force-closes their published
 *    tracks and the teacher's pulls of them on the SFU at once, without
 *    waiting for any browser.
 *  - Nothing identifying reaches Cloudflare: sessions are anonymous, track
 *    names are just "mic"/"cam"/"screen"/"screenaudio", and no correlation
 *    id or TURN identifier is sent.
 *
 * This file has no runtime imports so it can be unit-tested with Node.
 */

/* ───────────────────────────── types ───────────────────────────── */

export interface MediaEnv {
  CF_REALTIME_APP_ID?: string
  CF_REALTIME_APP_TOKEN?: string
  CF_TURN_KEY_ID?: string
  CF_TURN_KEY_API_TOKEN?: string
}

/** The subset of Durable Object SqlStorage this module uses. */
export interface SqlLike {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): { toArray(): T[] }
}

export type Role = 'teacher' | 'viewer'
export type Purpose = 'mic' | 'cam' | 'screen' | 'screenaudio' | 'recv'
type Kind = 'audio' | 'video'

export const ALL_PURPOSES: readonly Purpose[] = ['mic', 'cam', 'screen', 'screenaudio', 'recv']

/** Facts the Durable Object knows about the room. */
export interface RoomFacts {
  /** Waiting-room state of a student, or null if they never asked to join. */
  person(uid: string): { status: string; muted: boolean } | null
  /** Student has an open, admitted board socket right now. */
  online(uid: string): boolean
  /** Board has ended (no media for anyone). */
  ended(): boolean
  /** Tell clients to re-sync what they receive. */
  nudge(target: 'teacher' | 'students'): void
}

export interface Caller {
  uid: string
  role: Role
  allowCamera: boolean
}

export interface IceServer {
  urls: string | string[]
  username?: string
  credential?: string
}

export interface PulledTrack {
  mid: string
  kind: Kind
  /** 'teacher' or 'student:<uid>' (the teacher already knows student uids). */
  owner: string
  /** Generic source purpose ('mic'|'cam'|'screen'|'screenaudio'), so a client
   *  can tell the teacher's screen from their camera. Never identifying. */
  name: string
}

export type MediaResult =
  | { ok: true; status?: number; body: Record<string, unknown> }
  | { ok: false; status: number; error: string; code?: string }

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

interface SessionRow {
  sid: string
  uid: string
  role: Role
  purpose: Purpose
}
/** One published track as recorded by the authority (never sent to students). */
export interface PublishedTrack {
  sid: string
  mid: string
  uid: string
  role: Role
  kind: Kind
  name: string
}
type PubRow = PublishedTrack
interface PullRow {
  sid: string
  mid: string
  src_sid: string
  src_name: string
  owner: string
  kind: Kind
}

/* ─────────────────────────── constants ─────────────────────────── */

export const REALTIME_BASE = 'https://rtc.live.cloudflare.com/v1'
const API_TIMEOUT_MS = 8_000
/** Closing tracks is best effort; never let a slow SFU close hold a session lock longer than this. */
const CLOSE_TIMEOUT_MS = 2_000
const MAX_SDP = 64 * 1024
const MID_RE = /^[A-Za-z0-9_-]{1,16}$/
const SID_RE = /^[A-Za-z0-9_-]{8,128}$/
const MAX_PULLS_PER_CALL = 60
/** TURN credentials live this long; a board class is at most a few hours. */
const TURN_TTL_S = 6 * 60 * 60
/** Reuse generated TURN credentials for a while (they are not per-user secrets). */
const TURN_CACHE_MS = 60 * 60 * 1000
const STUN_ONLY: IceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] }]
/** Per participant, in memory: generous for real use, stops a runaway client. */
const RATE_LIMIT = 90
const RATE_WINDOW_MS = 60_000

const PURPOSE_KIND: Record<Exclude<Purpose, 'recv'>, Kind> = {
  mic: 'audio',
  cam: 'video',
  screen: 'video',
  screenaudio: 'audio',
}

/* ───────────────────────────── policies ───────────────────────────── */

/**
 * What a caller may do in one kind of room. The board and live classes share
 * the media machinery; this object is everything that differs between them.
 * `RoomFacts.person(uid).muted` means "may not publish right now" in both:
 * on a board that is the teacher's mute flag; in a live class it is inverted
 * mic permission (not the single approved speaker).
 */
export interface MediaPolicy {
  /** Connection purposes this caller may open a session for. */
  purposesFor(caller: Caller): readonly Purpose[]
  /** Whether this caller may publish on a purpose (session checks still apply). */
  canPublish(caller: Caller, purpose: Purpose): boolean
  /** The published tracks this caller is allowed to receive right now. */
  sourcesFor(caller: Caller, pubs: PublishedTrack[]): PublishedTrack[]
  /** At most this many viewers may publish at once (live classes: 1). */
  maxSpeakers?: number
}

/** Board sessions: teacher publishes mic/cam; unmuted students publish mic/cam. */
export function boardPolicy(room: RoomFacts): MediaPolicy {
  const studentSources = (pubs: PublishedTrack[]) => pubs.filter((x) => x.role === 'teacher')
  return {
    purposesFor: () => ['mic', 'cam', 'recv'],
    canPublish: (_caller, purpose) => purpose !== 'recv',
    sourcesFor: (caller, pubs) => {
      if (caller.role === 'viewer') {
        const p = room.person(caller.uid)
        if (!p || p.status !== 'approved') return []
        // Students hear and see only the teacher. Never another student.
        return studentSources(pubs)
      }
      // The teacher hears and sees students who are admitted, unmuted and online.
      return pubs.filter((x) => {
        if (x.role !== 'viewer') return false
        const p = room.person(x.uid)
        return !!p && p.status === 'approved' && !p.muted && room.online(x.uid)
      })
    },
  }
}

/**
 * Live video classes: the teacher publishes mic/cam/screen/screen-audio and
 * pulls only the single approved speaker's mic. Students pull only the
 * teacher and may publish the mic only (never camera or screen).
 */
export function livePolicy(room: RoomFacts): MediaPolicy {
  return {
    purposesFor: (caller) =>
      caller.role === 'teacher' ? ['mic', 'cam', 'screen', 'screenaudio', 'recv'] : ['mic', 'recv'],
    canPublish: (caller, purpose) => {
      if (purpose === 'recv') return false
      return caller.role === 'teacher' ? true : purpose === 'mic'
    },
    sourcesFor: (caller, pubs) => {
      if (caller.role === 'viewer') {
        const p = room.person(caller.uid)
        if (!p || p.status !== 'approved') return []
        return pubs.filter((x) => x.role === 'teacher')
      }
      // Only the current speaker's microphone: `muted` here means "not the
      // approved speaker", and the name check keeps it mic-only regardless.
      return pubs.filter((x) => {
        if (x.role !== 'viewer' || x.name !== 'mic') return false
        const p = room.person(x.uid)
        return !!p && p.status === 'approved' && !p.muted && room.online(x.uid)
      })
    },
    maxSpeakers: 1,
  }
}

export const MEDIA_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS media_sessions (sid TEXT PRIMARY KEY, uid TEXT NOT NULL, role TEXT NOT NULL, purpose TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS media_sessions_uid ON media_sessions(uid, purpose)`,
  `CREATE TABLE IF NOT EXISTS media_pubs (sid TEXT NOT NULL, mid TEXT NOT NULL, uid TEXT NOT NULL, role TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (sid, mid))`,
  `CREATE TABLE IF NOT EXISTS media_pulls (sid TEXT NOT NULL, mid TEXT NOT NULL, src_sid TEXT NOT NULL, src_name TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (sid, mid))`,
]

export const mediaConfigured = (env: MediaEnv) =>
  !!(clean(env.CF_REALTIME_APP_ID) && clean(env.CF_REALTIME_APP_TOKEN))

function clean(v: string | undefined) {
  return (v || '').trim()
}

/* ───────────────────────────── SDP ───────────────────────────── */

export interface SdpMedia {
  type: string
  mid: string | null
  direction: string
  port: number
}

/** Minimal SDP m-section parser: type, mid, direction and port of each section. */
export function parseSdpMedia(sdp: string): SdpMedia[] {
  const out: SdpMedia[] = []
  let cur: SdpMedia | null = null
  let sessionDir = 'sendrecv'
  for (const raw of sdp.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('m=')) {
      const parts = line.slice(2).split(' ')
      cur = { type: parts[0] || '', mid: null, direction: sessionDir, port: Number(parts[1] || 0) }
      out.push(cur)
      continue
    }
    const dir = /^a=(sendrecv|sendonly|recvonly|inactive)$/.exec(line)
    if (dir) {
      if (cur) cur.direction = dir[1]
      else sessionDir = dir[1]
      continue
    }
    if (cur && line.startsWith('a=mid:')) cur.mid = line.slice(6).trim()
  }
  return out
}

/**
 * A publish offer must carry exactly one live section that sends, with the
 * declared mid and the kind its purpose allows. Anything else is rejected.
 */
export function checkPublishOffer(sdp: string, mid: string, kind: Kind, purpose?: Purpose): string | null {
  if (!sdp.startsWith('v=0')) return 'Invalid offer.'
  const media = parseSdpMedia(sdp)
  const sending = media.filter((m) => m.port !== 0 && (m.direction === 'sendonly' || m.direction === 'sendrecv'))
  if (sending.length !== 1) return 'Publish one track at a time.'
  const m = sending[0]
  if (m.mid !== mid) return 'Offer does not match the track.'
  if (m.type !== kind) {
    if (kind === 'audio') return purpose === 'screenaudio' ? 'This connection is for screen audio only.' : 'This connection is for the microphone only.'
    return purpose === 'screen' ? 'This connection is for screen sharing only.' : 'This connection is for the camera only.'
  }
  return null
}

/* ─────────────────────────── the module ─────────────────────────── */

export class BoardMedia {
  private readonly appId: string
  private readonly token: string
  private readonly turnId: string
  private readonly turnToken: string
  private readonly fetcher: FetchLike
  private readonly now: () => number
  private locks = new Map<string, Promise<unknown>>()
  /** Bumped whenever a student's right to publish may have changed. */
  private grantEpoch = new Map<string, number>()
  private turnCache: { at: number; servers: IceServer[] } | null = null
  private rate = new Map<string, { start: number; n: number }>()
  private readonly sql: SqlLike
  private readonly room: RoomFacts
  private readonly policy: MediaPolicy
  private readonly deferFn: ((p: Promise<unknown>, label: string) => void) | null
  private readonly logFn: ((ev: string, fields: Record<string, unknown>) => void) | null
  private readonly closeTimeoutMs: number

  constructor(
    sql: SqlLike,
    env: MediaEnv,
    room: RoomFacts,
    opts: {
      fetch?: FetchLike
      now?: () => number
      policy?: MediaPolicy
      /** Run SFU clean-up after the response (the Durable Object passes ctx.waitUntil-backed mediaTask). */
      defer?: (p: Promise<unknown>, label: string) => void
      /** Structured log line (the Durable Object passes its this.log). */
      log?: (ev: string, fields: Record<string, unknown>) => void
      /** Override CLOSE_TIMEOUT_MS (tests). */
      closeTimeoutMs?: number
    } = {},
  ) {
    this.sql = sql
    this.room = room
    this.policy = opts.policy ?? boardPolicy(room)
    this.appId = clean(env.CF_REALTIME_APP_ID)
    this.token = clean(env.CF_REALTIME_APP_TOKEN)
    this.turnId = clean(env.CF_TURN_KEY_ID)
    this.turnToken = clean(env.CF_TURN_KEY_API_TOKEN)
    this.fetcher = opts.fetch ?? ((input, init) => fetch(input, init))
    this.now = opts.now ?? Date.now
    this.deferFn = opts.defer ?? null
    this.logFn = opts.log ?? null
    this.closeTimeoutMs = opts.closeTimeoutMs ?? CLOSE_TIMEOUT_MS
    for (const q of MEDIA_SCHEMA) this.sql.exec(q)
  }

  get configured() {
    return !!(this.appId && this.token)
  }

  /* ─────────────── entry point (HTTP from the Pages API) ─────────────── */

  async handle(op: string, caller: Caller, body: Record<string, unknown>): Promise<MediaResult> {
    if (op === 'config') return { ok: true, body: { configured: this.configured } }
    if (!this.configured) return fail(503, 'Voice is not available on this server.', 'not_configured')
    if (caller.role !== 'teacher' && caller.role !== 'viewer') return fail(403, 'Forbidden.')
    if (this.room.ended()) return fail(409, 'This session has ended.', 'ended')
    if (!this.allowRate(caller.uid)) return fail(429, 'Too many voice requests. Please wait a moment.')
    // Students must be admitted before they get anything at all.
    if (caller.role === 'viewer' && this.room.person(caller.uid)?.status !== 'approved')
      return fail(403, 'Wait for your teacher to let you in.', 'not_admitted')

    switch (op) {
      case 'session':
        return this.createSession(caller, body)
      case 'push':
        return this.withSidLock(body, caller, (s) => this.push(caller, s, body))
      case 'unpush':
        return this.withSidLock(body, caller, (s) => this.unpush(s))
      case 'pull':
        // No session yet: just say whether there is anything to receive, so an
        // idle receive session is never opened (the SFU expires unused ones).
        if (body.sessionId === undefined || body.sessionId === null)
          return { ok: true, body: { tracks: [], sdp: null, pending: 0, available: this.allowedSources(caller).length } }
        return this.withSidLock(body, caller, (s) => this.pull(caller, s))
      case 'answer':
        return this.withSidLock(body, caller, (s) => this.answer(s, body))
      default:
        return fail(404, 'Not found.')
    }
  }

  /* ─────────────── sessions ─────────────── */

  private async createSession(caller: Caller, body: Record<string, unknown>): Promise<MediaResult> {
    const purpose = body.purpose as Purpose
    if (!ALL_PURPOSES.includes(purpose)) return fail(400, 'Unknown connection type.')
    const denied = this.publishDenied(caller, purpose)
    if (denied) return denied

    const res = await this.api('POST', `/sessions/new`)
    if (!res.ok) return res
    const sid = typeof res.body.sessionId === 'string' ? res.body.sessionId : ''
    if (!SID_RE.test(sid)) return fail(502, 'Voice service returned an invalid session.')

    // One session per person and purpose: a reload or second tab replaces the old one.
    const old = this.sql
      .exec<SessionRow>(`SELECT sid, uid, role, purpose FROM media_sessions WHERE uid = ? AND purpose = ?`, caller.uid, purpose)
      .toArray()
    this.sql.exec(
      `INSERT OR REPLACE INTO media_sessions (sid, uid, role, purpose, created) VALUES (?, ?, ?, ?, ?)`,
      sid,
      caller.uid,
      caller.role,
      purpose,
      this.now(),
    )
    for (const o of old) if (o.sid !== sid) await this.dropSession(o.sid)

    // A publish permission may have been revoked while we were creating it.
    const late = this.publishDenied(caller, purpose)
    if (late) {
      await this.dropSession(sid)
      return late
    }
    return { ok: true, body: { sessionId: sid, iceServers: await this.iceServers() } }
  }

  /** Why this caller may not open/use a connection of this purpose (null = allowed). */
  private publishDenied(caller: Caller, purpose: Purpose): MediaResult | null {
    if (this.room.ended()) return fail(409, 'This session has ended.', 'ended')
    if (caller.role === 'viewer') {
      const p = this.room.person(caller.uid)
      if (!p || p.status !== 'approved') return fail(403, 'Wait for your teacher to let you in.', 'not_admitted')
      if (purpose !== 'recv' && p.muted) return fail(403, 'Your teacher has not unmuted you.', 'muted')
    }
    if (purpose !== 'recv' && !this.policy.purposesFor(caller).includes(purpose))
      return fail(
        403,
        purpose === 'cam' ? 'Camera is not available for you in this room.' : 'You cannot publish that in this room.',
        'purpose_denied',
      )
    if (purpose !== 'recv' && !this.policy.canPublish(caller, purpose))
      return fail(403, 'You cannot publish that in this room.', 'purpose_denied')
    if (purpose === 'cam' && !caller.allowCamera)
      return fail(403, 'Camera is not included in the current plan.', 'camera_locked')
    return null
  }

  private ownSession(caller: Caller, body: Record<string, unknown>): SessionRow | null {
    const sid = typeof body.sessionId === 'string' ? body.sessionId : ''
    if (!SID_RE.test(sid)) return null
    const row = this.sql
      .exec<SessionRow>(`SELECT sid, uid, role, purpose FROM media_sessions WHERE sid = ?`, sid)
      .toArray()[0]
    // A session belongs to exactly one person; nobody can act on another's.
    if (!row || row.uid !== caller.uid || row.role !== caller.role) return null
    return row
  }

  private async withSidLock(
    body: Record<string, unknown>,
    caller: Caller,
    fn: (s: SessionRow) => Promise<MediaResult>,
  ): Promise<MediaResult> {
    const s = this.ownSession(caller, body)
    if (!s) return fail(409, 'This voice connection expired. Reconnecting…', 'stale_session')
    return this.lock(s.sid, () => {
      // Re-check after waiting: it may have been dropped meanwhile.
      const still = this.ownSession(caller, body)
      if (!still) return Promise.resolve(fail(409, 'This voice connection expired. Reconnecting…', 'stale_session'))
      return fn(still)
    })
  }

  /** The SFU wants one mutation at a time per session. */
  private lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve()
    const run = prev.then(fn, fn)
    const tail = run.catch(() => {})
    this.locks.set(key, tail)
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key)
    })
    return run
  }

  /* ─────────────── publishing ─────────────── */

  private async push(caller: Caller, s: SessionRow, body: Record<string, unknown>): Promise<MediaResult> {
    if (s.purpose === 'recv') return fail(400, 'This connection only receives.')
    const kind = PURPOSE_KIND[s.purpose]
    const mid = typeof body.mid === 'string' ? body.mid : ''
    const sdp = typeof body.sdp === 'string' ? body.sdp : ''
    if (!MID_RE.test(mid)) return fail(400, 'Invalid track.')
    if (!sdp || sdp.length > MAX_SDP) return fail(400, 'Invalid offer.')
    const bad = checkPublishOffer(sdp, mid, kind, s.purpose)
    if (bad) return fail(400, bad)
    const denied = this.publishDenied(caller, s.purpose)
    if (denied) return denied
    if (this.sql.exec(`SELECT 1 FROM media_pubs WHERE sid = ?`, s.sid).toArray().length)
      return fail(409, 'Already live. Turn it off first.')

    const epoch = this.epochOf(caller.uid)
    const res = await this.api('POST', `/sessions/${s.sid}/tracks/new`, {
      sessionDescription: { type: 'offer', sdp },
      tracks: [{ location: 'local', mid, trackName: s.purpose }],
    })
    if (this.isSessionGone(res)) return this.sessionGone(s.sid)
    if (!res.ok) return res
    const track = firstTrack(res.body)
    const answer = sessionDescription(res.body, 'answer')
    if (!answer || (track && track.errorCode)) {
      await this.closeNow(s.sid, [mid])
      return fail(502, 'Voice service could not start this track. Please try again.')
    }

    // The teacher may have muted the student while the SFU was answering.
    const late = this.publishDenied(caller, s.purpose)
    if (late || this.epochOf(caller.uid) !== epoch || !this.ownSession(caller, { sessionId: s.sid })) {
      await this.closeNow(s.sid, [mid])
      return late ?? fail(403, 'Your teacher has not unmuted you.', 'muted')
    }

    // One live publication per person and purpose (mic and screen-audio are
    // both audio, cam and screen are both video: they must be able to coexist).
    const others = this.sql
      .exec<PubRow>(`SELECT sid, mid, uid, role, kind, name FROM media_pubs WHERE uid = ? AND name = ? AND sid <> ?`, caller.uid, s.purpose, s.sid)
      .toArray()
    for (const o of others) await this.dropSession(o.sid)

    this.sql.exec(
      `INSERT OR REPLACE INTO media_pubs (sid, mid, uid, role, kind, name, created) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      s.sid,
      mid,
      caller.uid,
      caller.role,
      kind,
      s.purpose,
      this.now(),
    )
    this.room.nudge(caller.role === 'teacher' ? 'students' : 'teacher')
    return { ok: true, body: { sdp: answer } }
  }

  /** The browser turned a device off: close it on the SFU and forget the session. */
  private async unpush(s: SessionRow): Promise<MediaResult> {
    if (!this.deferFn) {
      await this.dropSession(s.sid, true)
      return { ok: true, body: { ok: true } }
    }
    const { pubs, own, dependants } = this.forgetSession(s.sid)
    if (pubs.some((p) => p.role === 'teacher')) this.room.nudge('students')
    if (pubs.some((p) => p.role === 'viewer')) this.room.nudge('teacher')
    const jobs: Promise<unknown>[] = []
    const mids = [...pubs.map((p) => p.mid), ...own.map((p) => p.mid)]
    if (mids.length) jobs.push(this.closeLocked(s.sid, mids))
    for (const [psid, list] of groupBy(dependants, (p) => p.sid)) jobs.push(this.closeLocked(psid, list.map((p) => p.mid)))
    const closeAll = Promise.all(jobs).catch(() => {})
    this.deferFn(closeAll, 'media.unpush_close')
    return { ok: true, body: { ok: true } }
  }

  /* ─────────────── receiving ─────────────── */

  /** What this caller is allowed to receive right now (policy decides). */
  private allowedSources(caller: Caller): PubRow[] {
    const pubs = this.sql.exec<PubRow>(`SELECT sid, mid, uid, role, kind, name FROM media_pubs`).toArray()
    return this.policy.sourcesFor(caller, pubs)
  }

  private ownerOf(pub: PubRow) {
    return pub.role === 'teacher' ? 'teacher' : `student:${pub.uid}`
  }

  private async pull(caller: Caller, s: SessionRow): Promise<MediaResult> {
    if (s.purpose !== 'recv') return fail(400, 'This connection only sends.')
    const allowed = this.allowedSources(caller)
    const key = (sid: string, name: string) => `${sid}\u0000${name}`
    const allowedKeys = new Set(allowed.map((p) => key(p.sid, p.name)))
    const current = this.sql
      .exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls WHERE sid = ?`, s.sid)
      .toArray()

    // Stop anything this person should no longer receive.
    const stale = current.filter((p) => !allowedKeys.has(key(p.src_sid, p.src_name)))
    if (stale.length) await this.closePulls(s.sid, stale.map((p) => p.mid))

    const have = new Set(current.filter((p) => !stale.includes(p)).map((p) => key(p.src_sid, p.src_name)))
    const wanted = allowed.filter((p) => !have.has(key(p.sid, p.name))).slice(0, MAX_PULLS_PER_CALL)

    let offer: string | null = null
    let pending = 0
    if (wanted.length) {
      const res = await this.api('POST', `/sessions/${s.sid}/tracks/new`, {
        tracks: wanted.map((p) => ({ location: 'remote', sessionId: p.sid, trackName: p.name })),
      })
      if (this.isSessionGone(res)) return this.sessionGone(s.sid)
      if (!res.ok) return res
      const tracks = Array.isArray(res.body.tracks) ? (res.body.tracks as Record<string, unknown>[]) : []
      const added: PullRow[] = []
      for (const t of tracks) {
        const src = wanted.find((p) => p.sid === t.sessionId && p.name === t.trackName)
        if (!src || typeof t.mid !== 'string' || !MID_RE.test(t.mid) || t.errorCode) continue
        added.push({ sid: s.sid, mid: t.mid, src_sid: src.sid, src_name: src.name, owner: this.ownerOf(src), kind: src.kind })
      }
      pending = wanted.length - added.length

      // Permissions may have changed while the SFU was answering (e.g. a mute).
      const nowAllowed = new Set(this.allowedSources(caller).map((p) => key(p.sid, p.name)))
      const revoked = added.filter((a) => !nowAllowed.has(key(a.src_sid, a.src_name)))
      for (const a of added) {
        if (revoked.includes(a)) continue
        this.sql.exec(
          `INSERT OR REPLACE INTO media_pulls (sid, mid, src_sid, src_name, owner, kind) VALUES (?, ?, ?, ?, ?, ?)`,
          a.sid,
          a.mid,
          a.src_sid,
          a.src_name,
          a.owner,
          a.kind,
        )
      }
      if (revoked.length) await this.closeNow(s.sid, revoked.map((a) => a.mid))
      const kept = added.filter((a) => !revoked.includes(a))
      if (kept.length) {
        offer = sessionDescription(res.body, 'offer')
        if (!offer) {
          // The browser cannot receive without the SFU's offer: undo and retry later.
          for (const a of kept) this.sql.exec(`DELETE FROM media_pulls WHERE sid = ? AND mid = ?`, a.sid, a.mid)
          await this.closeNow(s.sid, kept.map((a) => a.mid))
          return fail(502, 'The voice service did not answer correctly. Retrying…', 'no_offer')
        }
      }
    }

    const tracks: PulledTrack[] = this.sql
      .exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls WHERE sid = ?`, s.sid)
      .toArray()
      .map((p) => ({ mid: p.mid, kind: p.kind, owner: p.owner, name: p.src_name }))
    return { ok: true, body: { tracks, sdp: offer, pending } }
  }

  private async answer(s: SessionRow, body: Record<string, unknown>): Promise<MediaResult> {
    const sdp = typeof body.sdp === 'string' ? body.sdp : ''
    if (!sdp.startsWith('v=0') || sdp.length > MAX_SDP) return fail(400, 'Invalid answer.')
    const res = await this.api('PUT', `/sessions/${s.sid}/renegotiate`, {
      sessionDescription: { type: 'answer', sdp },
    })
    if (this.isSessionGone(res)) return this.sessionGone(s.sid)
    if (!res.ok) return res
    return { ok: true, body: { ok: true } }
  }

  /**
   * The SFU no longer knows this session (it expired unused, or its peer went
   * away): forget it and tell the browser to open a fresh one.
   */
  private async sessionGone(sid: string): Promise<MediaResult> {
    await this.dropSession(sid, true)
    return fail(409, 'This voice connection expired. Reconnecting…', 'stale_session')
  }

  private isSessionGone(res: { ok: boolean; code?: string }) {
    return !res.ok && (res.code === 'session_error' || res.code === 'http_410' || res.code === 'not_found')
  }

  /* ─────────────── revocation (called by the Durable Object) ─────────────── */

  /**
   * A student was muted, removed or declined: cut everything they publish and
   * every pull of it, on the SFU, now. Safe to call when nothing is live.
   */
  async revokeStudent(uid: string): Promise<void> {
    this.grantEpoch.set(uid, this.epochOf(uid) + 1)
    if (!this.configured) {
      this.forgetPublisher(uid)
      return
    }
    const sessions = this.sql
      .exec<SessionRow>(`SELECT sid, uid, role, purpose FROM media_sessions WHERE uid = ? AND role = 'viewer' AND purpose <> 'recv'`, uid)
      .toArray()
    const owner = `student:${uid}`
    const pulls = this.sql
      .exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls WHERE owner = ?`, owner)
      .toArray()
    const pubs = this.sql
      .exec<PubRow>(`SELECT sid, mid, uid, role, kind, name FROM media_pubs WHERE uid = ? AND role = 'viewer'`, uid)
      .toArray()
    // Forget first, so no concurrent pull can pick them up again.
    this.forgetPublisher(uid)
    const jobs: Promise<unknown>[] = []
    // 1. Their published tracks stop at the source, right now (not queued):
    //    once the source is closed nobody can receive it.
    for (const [sid, list] of groupBy(pubs, (p) => p.sid)) jobs.push(this.closeNow(sid, list.map((p) => p.mid)))
    // 2. The teacher's pulls of them are closed too, queued behind any request
    //    already running on the teacher's session (which re-checks on its own).
    for (const [sid, list] of groupBy(pulls, (p) => p.sid)) jobs.push(this.closeLocked(sid, list.map((p) => p.mid)))
    await Promise.all(jobs)
    // 3. Belt and braces: anything else the SFU still lists on their send sessions
    //    (e.g. a push that was answered but not yet recorded).
    await Promise.all(sessions.map((s) => this.closeAllOn(s.sid)))
    this.room.nudge('teacher')
  }

  private forgetPublisher(uid: string) {
    const owner = `student:${uid}`
    const sids = this.sql
      .exec<{ sid: string }>(`SELECT sid FROM media_sessions WHERE uid = ? AND role = 'viewer' AND purpose <> 'recv'`, uid)
      .toArray()
      .map((r) => r.sid)
    this.sql.exec(`DELETE FROM media_pulls WHERE owner = ?`, owner)
    this.sql.exec(`DELETE FROM media_pubs WHERE uid = ? AND role = 'viewer'`, uid)
    for (const sid of sids) this.sql.exec(`DELETE FROM media_sessions WHERE sid = ?`, sid)
  }

  /** A removed/declined student also loses what they receive. */
  async revokeAll(uid: string): Promise<void> {
    await this.revokeStudent(uid)
    const recv = this.sql
      .exec<{ sid: string }>(`SELECT sid FROM media_sessions WHERE uid = ? AND role = 'viewer'`, uid)
      .toArray()
    for (const r of recv) await this.dropSession(r.sid)
  }

  /** Session ended or deleted: every track for everyone stops. */
  async endAll(): Promise<void> {
    for (const uid of this.sql.exec<{ uid: string }>(`SELECT DISTINCT uid FROM media_sessions`).toArray())
      this.grantEpoch.set(uid.uid, this.epochOf(uid.uid) + 1)
    const pulls = this.sql.exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls`).toArray()
    const pubs = this.sql.exec<PubRow>(`SELECT sid, mid, uid, role, kind, name FROM media_pubs`).toArray()
    this.sql.exec(`DELETE FROM media_pulls`)
    this.sql.exec(`DELETE FROM media_pubs`)
    this.sql.exec(`DELETE FROM media_sessions`)
    if (!this.configured) return
    const jobs: Promise<unknown>[] = []
    // Everything stops now; nothing new can start (the board is ended).
    for (const [sid, list] of groupBy(pubs, (p) => p.sid)) jobs.push(this.closeNow(sid, list.map((p) => p.mid)))
    for (const [sid, list] of groupBy(pulls, (p) => p.sid)) jobs.push(this.closeNow(sid, list.map((p) => p.mid)))
    await Promise.all(jobs)
  }

  /* ─────────────── helpers ─────────────── */

  private epochOf(uid: string) {
    return this.grantEpoch.get(uid) ?? 0
  }

  private allowRate(uid: string) {
    const now = this.now()
    const r = this.rate.get(uid)
    if (!r || now - r.start >= RATE_WINDOW_MS) {
      this.rate.set(uid, { start: now, n: 1 })
      if (this.rate.size > 2000) this.rate.clear()
      return true
    }
    r.n += 1
    return r.n <= RATE_LIMIT
  }

  /** Forget a session and everything that depends on it (sync). Returns what still has to be closed on the SFU. */
  private forgetSession(sid: string): { pubs: PubRow[]; own: PullRow[]; dependants: PullRow[] } {
    const pubs = this.sql.exec<PubRow>(`SELECT sid, mid, uid, role, kind, name FROM media_pubs WHERE sid = ?`, sid).toArray()
    const own = this.sql.exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls WHERE sid = ?`, sid).toArray()
    const dependants = this.sql
      .exec<PullRow>(`SELECT sid, mid, src_sid, src_name, owner, kind FROM media_pulls WHERE src_sid = ?`, sid)
      .toArray()
    this.sql.exec(`DELETE FROM media_pubs WHERE sid = ?`, sid)
    this.sql.exec(`DELETE FROM media_pulls WHERE sid = ? OR src_sid = ?`, sid, sid)
    this.sql.exec(`DELETE FROM media_sessions WHERE sid = ?`, sid)
    return { pubs, own, dependants }
  }

  /**
   * Close a session's tracks and every pull that depends on them, then forget
   * it. `ownLockHeld`: the caller already holds this session's lock.
   */
  private async dropSession(sid: string, ownLockHeld = false) {
    const { pubs, own, dependants } = this.forgetSession(sid)
    const jobs: Promise<unknown>[] = []
    const mids = [...pubs.map((p) => p.mid), ...own.map((p) => p.mid)]
    if (mids.length) jobs.push(ownLockHeld ? this.closeNow(sid, mids) : this.closeLocked(sid, mids))
    for (const [psid, list] of groupBy(dependants, (p) => p.sid)) jobs.push(this.closeLocked(psid, list.map((p) => p.mid)))
    await Promise.all(jobs)
    if (pubs.some((p) => p.role === 'teacher')) this.room.nudge('students')
    if (pubs.some((p) => p.role === 'viewer')) this.room.nudge('teacher')
  }

  /** Force-close every track the SFU reports on a session (belt and braces). */
  private async closeAllOn(sid: string) {
    const info = await this.api('GET', `/sessions/${sid}`)
    const mids = new Set<string>()
    if (info.ok && Array.isArray(info.body.tracks))
      for (const t of info.body.tracks as Record<string, unknown>[])
        if (typeof t.mid === 'string' && t.status !== 'inactive') mids.add(t.mid)
    if (mids.size) await this.closeNow(sid, [...mids])
  }

  /** Inside the session's own lock. */
  private async closePulls(sid: string, mids: string[]) {
    for (const mid of mids) this.sql.exec(`DELETE FROM media_pulls WHERE sid = ? AND mid = ?`, sid, mid)
    await this.closeNow(sid, mids)
  }

  /**
   * Close tracks on a session, queued behind any request already running on
   * that session (the SFU wants one change at a time per session).
   */
  private closeLocked(sid: string, mids: string[]) {
    if (!mids.length) return Promise.resolve()
    return this.lock(sid, () => this.closeNow(sid, mids))
  }

  /**
   * Stop forwarding without SDP, immediately. Use inside a held lock, or to cut
   * a source that must stop now (mute). Retries once on a busy service: closing
   * twice is harmless.
   */
  private async closeNow(sid: string, mids: string[]) {
    const list = [...new Set(mids)].filter((m) => MID_RE.test(m))
    if (!list.length || !this.configured) return
    const started = this.now()
    const body = { tracks: list.map((mid) => ({ mid })), force: true }
    const call = () => this.api('PUT', `/sessions/${sid}/tracks/close`, body, this.closeTimeoutMs)
    let res = await call()
    if (!res.ok && res.status === 503) res = await call()
    this.logFn?.('media.close', {
      ms: this.now() - started,
      n: list.length,
      ok: res.ok,
      ...(res.ok ? {} : { code: res.code ?? null }),
    })
  }

  async iceServers(): Promise<IceServer[]> {
    if (!this.turnId || !this.turnToken) return STUN_ONLY
    const now = this.now()
    if (this.turnCache && now - this.turnCache.at < TURN_CACHE_MS) return this.turnCache.servers
    try {
      const res = await this.fetcher(
        `${REALTIME_BASE}/turn/keys/${encodeURIComponent(this.turnId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${this.turnToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({ ttl: TURN_TTL_S }),
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
        },
      )
      if (!res.ok) return this.turnCache?.servers ?? STUN_ONLY
      const data = (await res.json()) as { iceServers?: IceServer[] }
      const servers = Array.isArray(data.iceServers)
        ? data.iceServers.filter((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)))
        : []
      if (!servers.length) return STUN_ONLY
      this.turnCache = { at: now, servers }
      return servers
    } catch {
      // TURN is a fallback for strict networks; STUN still works for most.
      return this.turnCache?.servers ?? STUN_ONLY
    }
  }

  /**
   * One Realtime API call. Never throws and never leaks the token. Failures map
   * to 502/503/504 only, so a Realtime auth problem can never look like the
   * user being logged out (401) or forbidden (403) in the browser.
   */
  private async api(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
    timeoutMs = API_TIMEOUT_MS,
  ): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number; error: string; code?: string }> {
    const url = `${REALTIME_BASE}/apps/${encodeURIComponent(this.appId)}${path}`
    let res: Response
    try {
      res = await this.fetcher(url, {
        method,
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      return { ok: false, status: 504, error: 'The voice service did not respond. Please try again.', code: 'timeout' }
    }
    let data: Record<string, unknown> = {}
    try {
      data = ((await res.json()) as Record<string, unknown>) || {}
    } catch {
      data = {}
    }
    const errorCode = typeof data.errorCode === 'string' && data.errorCode ? data.errorCode : null
    if (!res.ok || errorCode) {
      const busy = res.status === 503 || res.status === 429 || errorCode === 'retryable_transient_error' || errorCode === 'temporarily_unavailable_error'
      return {
        ok: false,
        status: busy ? 503 : 502,
        error: busy ? 'The voice service is busy. Please try again.' : 'The voice service rejected the request.',
        code: errorCode ?? `http_${res.status}`,
      }
    }
    return { ok: true, body: data }
  }
}

/* ─────────────────────────── utilities ─────────────────────────── */

function fail(status: number, error: string, code?: string): MediaResult {
  return { ok: false, status, error, code }
}

function firstTrack(body: Record<string, unknown>): Record<string, unknown> | null {
  return Array.isArray(body.tracks) && body.tracks[0] && typeof body.tracks[0] === 'object'
    ? (body.tracks[0] as Record<string, unknown>)
    : null
}

function sessionDescription(body: Record<string, unknown>, type: 'offer' | 'answer'): string | null {
  const d = body.sessionDescription as { type?: string; sdp?: string } | undefined
  return d && d.type === type && typeof d.sdp === 'string' && d.sdp.startsWith('v=0') ? d.sdp : null
}

function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of list) {
    const k = key(x)
    const arr = m.get(k)
    if (arr) arr.push(x)
    else m.set(k, [x])
  }
  return m
}
