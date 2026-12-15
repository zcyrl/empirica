/**
 * Live video classes over Cloudflare Realtime SFU — the room authority.
 *
 * One LiveRoomCore per teacher (DO name `live-teacher-<teacherId>`, created
 * by the Pages API binding; see index.ts for the Durable Object wrapper).
 * It replaces everything LiveKit RoomService and data packets used to do:
 * admission, the single-speaker rule, hand-raise, recording flag, teacher
 * presence and End-class — as server-side state plus WebSocket pushes.
 * Media itself is BoardMedia with livePolicy (see media.ts).
 *
 * Privacy rules enforced here:
 *  - A student socket is opened only after the Pages API has seen an
 *    approved waiting-room request; this core refuses unadmitted students
 *    anyway (no messages at all, socket closed).
 *  - Students only ever receive messages about themselves and the teacher:
 *    their own mic permission, teacher presence, recording, ended, media
 *    nudges. Attendee lists and hand events go to the teacher only.
 *  - At most one student is the speaker. Granting a second returns 409.
 *  - Revoking a mic cuts the student's tracks on the SFU immediately
 *    (BoardMedia.revokeStudent), without waiting for their browser.
 *
 * State changes arrive over authenticated HTTPS from the Pages API
 * (admit/remove/mic/hand/recording/end). The socket carries only pushes
 * plus `{t:'ping'}` keepalives — permissions are never trusted from it.
 *
 * No runtime imports, like media.ts, so this runs under plain Node tests.
 */

import { BoardMedia, livePolicy, type Caller, type MediaEnv, type MediaResult, type SqlLike } from './media.ts'

/** The slice of a WebSocket this core needs (real DO sockets qualify). */
export interface LiveSocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  readonly readyState: number
  /** Present on real DO sockets: restores the attachment after hibernation. */
  deserializeAttachment?(): unknown
}

export interface SocketAtt {
  role: 'teacher' | 'viewer'
  uid: string
  name: string
  alias: string
}

export interface LiveHooks {
  allSockets(): LiveSocket[]
  log(ev: string, data?: Record<string, unknown>): void
}

export interface LiveAttendeeRow {
  identity: string
  name: string
  alias: string | null
  state: string
  status: 'live' | 'left'
  joinedAt: number | null
  isPublisher: boolean
  micEnabled: boolean
  cameraEnabled: boolean
  screenShareEnabled: boolean
  micAllowed: boolean
  hidden: boolean
  handRaised: boolean
  handRaisedAt: number | null
  lastSeen: number
}

interface PersonRow {
  uid: string
  name: string
  alias: string
  admitted: number
  hand: number
  mic_allowed: number
  joined_at: number
  last_seen: number
}

const OPEN = 1
const HAND_COOLDOWN_MS = 2_000

export type LiveOpResult = { ok: true; body: Record<string, unknown> } | { ok: false; status: number; error: string }

const ok = (body: Record<string, unknown> = { ok: true }): LiveOpResult => ({ ok: true, body })
const fail = (status: number, error: string): LiveOpResult => ({ ok: false, status, error })

export class LiveRoomCore {
  private readonly sql: SqlLike
  private readonly hooks: LiveHooks
  readonly media: BoardMedia
  private atts = new WeakMap<LiveSocket, SocketAtt>()
  private lastHand = new Map<string, number>()

  constructor(sql: SqlLike, env: MediaEnv, hooks: LiveHooks) {
    this.sql = sql
    this.hooks = hooks
    this.ensureSchema()
    const facts = {
      person: (uid: string) => {
        const p = this.person(uid)
        if (!p) return null
        return { status: p.admitted === 1 ? 'approved' : 'pending', muted: !this.isSpeaker(uid) }
      },
      online: (uid: string) => this.online(uid),
      ended: () => this.ended(),
      nudge: (target: 'teacher' | 'students') => {
        if (target === 'teacher') this.toTeacher({ t: 'media' })
        else this.toStudents({ t: 'media' })
      },
    }
    this.media = new BoardMedia(sql, env, facts, { policy: livePolicy(facts) })
  }

  private ensureSchema() {
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS people (uid TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', alias TEXT NOT NULL DEFAULT '', admitted INTEGER NOT NULL DEFAULT 0, hand INTEGER NOT NULL DEFAULT 0, mic_allowed INTEGER NOT NULL DEFAULT 0, joined_at INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
    )
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room (k TEXT PRIMARY KEY, v TEXT NOT NULL)`)
  }

  /* ───────────── meta ───────────── */

  private meta(k: string): string {
    const row = this.sql.exec<{ v: string }>(`SELECT v FROM room WHERE k = ?`, k).toArray()[0]
    return row?.v ?? ''
  }

  private setMeta(k: string, v: string) {
    this.sql.exec(`INSERT OR REPLACE INTO room (k, v) VALUES (?, ?)`, k, v)
  }

  ended() {
    return this.meta('ended') === '1'
  }

  private recordingOn() {
    return this.meta('recording') === '1'
  }

  private speakerUid(): string {
    return this.meta('speaker_uid')
  }

  private isSpeaker(uid: string) {
    const p = this.sql.exec<{ mic_allowed: number }>(`SELECT mic_allowed FROM people WHERE uid = ?`, uid).toArray()[0]
    return !!p && p.mic_allowed === 1 && this.speakerUid() === uid
  }

  /** Quality label from the plan, kept for logs/diagnostics only. */
  setQuality(quality: string) {
    this.setMeta('quality', quality.slice(0, 16))
    return ok()
  }

  /* ───────────── people ───────────── */

  private person(uid: string): PersonRow | null {
    return this.sql
      .exec<PersonRow>(`SELECT uid, name, alias, admitted, hand, mic_allowed, joined_at, last_seen FROM people WHERE uid = ?`, uid)
      .toArray()[0] ?? null
  }

  private upsertPerson(uid: string, name: string, alias: string): PersonRow {
    const now = Date.now()
    const existing = this.person(uid)
    if (!existing) {
      this.sql.exec(
        `INSERT INTO people (uid, name, alias, admitted, hand, mic_allowed, joined_at, last_seen) VALUES (?, ?, ?, 0, 0, 0, ?, ?)`,
        uid,
        name,
        alias,
        now,
        now,
      )
    } else {
      this.sql.exec(`UPDATE people SET name = ?, alias = ?, last_seen = ? WHERE uid = ?`, name, alias, now, uid)
    }
    return this.person(uid)!
  }

  online(uid: string) {
    return this.hooks.allSockets().some((ws) => {
      const a = this.att(ws)
      return !!a && a.uid === uid && a.role === 'viewer' && ws.readyState === OPEN
    })
  }

  teacherOnline() {
    return this.hooks.allSockets().some((ws) => {
      const a = this.att(ws)
      return !!a && a.role === 'teacher' && ws.readyState === OPEN
    })
  }

  personStatus(uid: string) {
    const p = this.person(uid)
    if (!p) return { status: 'none', muted: true }
    return { status: p.admitted === 1 ? 'approved' : 'pending', muted: !this.isSpeaker(uid) }
  }

  attendees(): LiveAttendeeRow[] {
    const now = Date.now()
    const micPubs = new Set(
      this.sql.exec<{ uid: string }>(`SELECT uid FROM media_pubs WHERE name = 'mic'`).toArray().map((r) => r.uid),
    )
    return this.sql
      .exec<PersonRow>(`SELECT uid, name, alias, admitted, hand, mic_allowed, joined_at, last_seen FROM people WHERE admitted = 1 ORDER BY joined_at ASC LIMIT 500`)
      .toArray()
      .map((p) => {
        const on = this.online(p.uid)
        const micEnabled = on && micPubs.has(p.uid)
        return {
          identity: p.uid,
          name: p.name || 'Student',
          alias: p.alias || null,
          state: on ? 'joined' : 'left',
          status: on ? ('live' as const) : ('left' as const),
          joinedAt: p.joined_at,
          isPublisher: micEnabled,
          micEnabled,
          cameraEnabled: false,
          screenShareEnabled: false,
          micAllowed: this.isSpeaker(p.uid),
          hidden: true,
          handRaised: p.hand > 0,
          handRaisedAt: p.hand > 0 ? p.hand : null,
          lastSeen: on ? now : p.last_seen,
        }
      })
  }

  info() {
    return {
      teacher: this.teacherOnline(),
      ended: this.ended(),
      recording: this.recordingOn(),
      media: this.media.configured,
      students: this.attendees().filter((a) => a.status === 'live').length,
    }
  }

  /* ───────────── socket lifecycle ───────────── */

  /**
   * Role/uid for a socket. After the DO hibernates the in-memory WeakMap is
   * gone, so fall back to the attachment serialized on the WebSocket (the
   * same pattern as BoardRoom). Without this every wake-up would treat live
   * sockets as anonymous: presence false, no pushes, media pulls empty.
   */
  private att(ws: LiveSocket): SocketAtt | null {
    let a = this.atts.get(ws)
    if (a) return a
    try {
      const raw = ws.deserializeAttachment?.()
      if (raw && typeof raw === 'object') {
        const o = raw as Record<string, unknown>
        if ((o.role === 'teacher' || o.role === 'viewer') && typeof o.uid === 'string' && o.uid) {
          a = {
            role: o.role,
            uid: o.uid,
            name: typeof o.name === 'string' ? o.name : '',
            alias: typeof o.alias === 'string' ? o.alias : '',
          }
          this.atts.set(ws, a)
          return a
        }
      }
    } catch {
      /* keep anonymous */
    }
    return null
  }

  socketsOf(uid: string): LiveSocket[] {
    return this.hooks.allSockets().filter((ws) => this.att(ws)?.uid === uid && ws.readyState === OPEN)
  }

  private send(ws: LiveSocket, msg: unknown) {
    try {
      ws.send(JSON.stringify(msg))
    } catch {
      /* closing */
    }
  }

  private toTeacher(msg: unknown) {
    for (const ws of this.hooks.allSockets()) if (this.att(ws)?.role === 'teacher' && ws.readyState === OPEN) this.send(ws, msg)
  }

  /** Admitted students only — never anything about other students. */
  private toStudents(msg: unknown) {
    for (const ws of this.hooks.allSockets()) {
      const a = this.att(ws)
      if (a?.role === 'viewer' && ws.readyState === OPEN && this.person(a.uid)?.admitted === 1) this.send(ws, msg)
    }
  }

  private toUid(uid: string, msg: unknown) {
    for (const ws of this.socketsOf(uid)) this.send(ws, msg)
  }

  private pushAttendees() {
    this.toTeacher({ t: 'attendees', list: this.attendees() })
  }

  handleConnect(ws: LiveSocket, att: SocketAtt) {
    this.atts.set(ws, att)
    const now = Date.now()
    if (att.role === 'teacher') {
      // A teacher opening the room starts a fresh class (same rule as boards).
      if (this.ended()) {
        this.setMeta('ended', '0')
        this.setMeta('speaker_uid', '')
      }
      this.setMeta('started', '1')
      this.toStudents({ t: 'teacher', present: true })
      this.pushAttendees()
      if (this.recordingOn()) this.send(ws, { t: 'recording', on: true })
      this.hooks.log('live.teacher.join', { user: att.uid.slice(0, 8) })
      return
    }
    const p = this.upsertPerson(att.uid, att.name, att.alias)
    this.sql.exec(`UPDATE people SET last_seen = ? WHERE uid = ?`, now, att.uid)
    if (this.ended()) {
      this.send(ws, { t: 'ended' })
      try {
        ws.close(4000, 'Class ended')
      } catch {
        /* closing */
      }
      return
    }
    if (p.admitted !== 1) {
      try {
        ws.close(4003, 'Not admitted')
      } catch {
        /* closing */
      }
      return
    }
    this.send(ws, { t: 'teacher', present: this.teacherOnline() })
    this.send(ws, { t: 'mic', allowed: this.isSpeaker(att.uid) })
    if (this.recordingOn()) this.send(ws, { t: 'recording', on: true })
    if (p.hand > 0) this.toTeacher({ t: 'hand', uid: att.uid, up: true })
    // A reconnecting speaker may still have an open media push; let the
    // teacher's receiver re-sync pulls now instead of waiting for the poll.
    this.toTeacher({ t: 'media' })
    this.pushAttendees()
    this.hooks.log('live.join', { user: att.uid.slice(0, 8) })
  }

  handleMessage(ws: LiveSocket, msg: Record<string, unknown>) {
    // The socket is push-only plus keepalive; every state change goes
    // through the authenticated HTTPS routes below.
    if (msg.t === 'ping') this.send(ws, { t: 'pong', n: msg.n })
  }

  handleDisconnect(ws: LiveSocket) {
    const att = this.att(ws)
    if (!att) return
    this.hooks.log('live.leave', { role: att.role, user: att.uid.slice(0, 8) })
    if (att.role === 'viewer') {
      this.sql.exec(`UPDATE people SET last_seen = ? WHERE uid = ?`, Date.now(), att.uid)
      // The speaker grant survives a reload (like LiveKit metadata did), but
      // an offline student is never pulled. Media nudges the teacher's sync.
      this.pushAttendees()
      this.toTeacher({ t: 'media' })
      return
    }
    // Teacher gone: the recording lived on their device, so it has stopped.
    if (this.recordingOn()) this.setRecording(false)
    this.toStudents({ t: 'teacher', present: this.teacherOnline() })
    this.pushAttendees()
  }

  /* ───────────── HTTPS operations (Pages API calls these) ───────────── */

  admit(uid: string, name = '', alias = ''): LiveOpResult {
    const now = Date.now()
    const existing = this.person(uid)
    if (!existing) {
      this.sql.exec(
        `INSERT INTO people (uid, name, alias, admitted, hand, mic_allowed, joined_at, last_seen) VALUES (?, ?, ?, 1, 0, 0, ?, ?)`,
        uid,
        name,
        alias,
        now,
        now,
      )
    } else {
      this.sql.exec(
        `UPDATE people SET admitted = 1, name = CASE WHEN ? <> '' THEN ? ELSE name END, alias = CASE WHEN ? <> '' THEN ? ELSE alias END, last_seen = ? WHERE uid = ?`,
        name,
        name,
        alias,
        alias,
        now,
        uid,
      )
    }
    this.toUid(uid, { t: 'teacher', present: this.teacherOnline() })
    this.toUid(uid, { t: 'mic', allowed: this.isSpeaker(uid) })
    if (this.recordingOn()) this.toUid(uid, { t: 'recording', on: true })
    this.pushAttendees()
    this.hooks.log('live.admit', { user: uid.slice(0, 8) })
    return ok()
  }

  async remove(uid: string): Promise<LiveOpResult> {
    if (this.speakerUid() === uid) this.setMeta('speaker_uid', '')
    this.sql.exec(`UPDATE people SET admitted = 0, mic_allowed = 0, hand = 0 WHERE uid = ?`, uid)
    // Cut every track they publish and every pull of it, right now.
    await this.media.revokeAll(uid)
    for (const ws of this.socketsOf(uid)) {
      this.send(ws, { t: 'mic', allowed: false })
      try {
        ws.close(4002, 'Removed by the teacher')
      } catch {
        /* closing */
      }
    }
    this.pushAttendees()
    this.hooks.log('live.remove', { user: uid.slice(0, 8) })
    return ok()
  }

  async mic(uid: string, allowed: boolean): Promise<LiveOpResult> {
    const p = this.person(uid)
    if (!p || p.admitted !== 1) return fail(404, 'That student is not in this classroom.')
    const now = Date.now()
    if (allowed) {
      const speaker = this.speakerUid()
      if (speaker && speaker !== uid) return fail(409, 'Another student is already speaking')
      this.sql.exec(`UPDATE people SET mic_allowed = 1, hand = 0, last_seen = ? WHERE uid = ?`, now, uid)
      this.setMeta('speaker_uid', uid)
      this.toUid(uid, { t: 'mic', allowed: true })
      this.hooks.log('live.mic.grant', { user: uid.slice(0, 8) })
    } else {
      // Revoke first: the SFU cut happens before anyone is told.
      await this.media.revokeStudent(uid)
      if (this.speakerUid() === uid) this.setMeta('speaker_uid', '')
      this.sql.exec(`UPDATE people SET mic_allowed = 0, hand = 0, last_seen = ? WHERE uid = ?`, now, uid)
      this.toUid(uid, { t: 'mic', allowed: false })
      this.hooks.log('live.mic.revoke', { user: uid.slice(0, 8) })
    }
    this.pushAttendees()
    return ok({ ok: true, allowed })
  }

  hand(uid: string, up: boolean): LiveOpResult {
    const p = this.person(uid)
    if (!p || p.admitted !== 1) return fail(403, 'Wait for your teacher to let you in.')
    const now = Date.now()
    if (up && now - (this.lastHand.get(uid) ?? 0) < HAND_COOLDOWN_MS) return ok()
    if (up) this.lastHand.set(uid, now)
    if ((p.hand > 0) === up) return ok()
    this.sql.exec(`UPDATE people SET hand = ?, last_seen = ? WHERE uid = ?`, up ? now : 0, now, uid)
    this.toTeacher({ t: 'hand', uid, up })
    this.pushAttendees()
    return ok({ ok: true, handRaised: up })
  }

  setRecording(on: boolean): LiveOpResult {
    this.setMeta('recording', on ? '1' : '0')
    this.toTeacher({ t: 'recording', on })
    this.toStudents({ t: 'recording', on })
    this.hooks.log('live.recording', { on })
    return ok()
  }

  async end(): Promise<LiveOpResult> {
    this.setMeta('ended', '1')
    this.setMeta('started', '0')
    this.setMeta('recording', '0')
    this.setMeta('speaker_uid', '')
    this.sql.exec(`UPDATE people SET admitted = 0, mic_allowed = 0, hand = 0`)
    const everyone = this.hooks.allSockets().filter((ws) => ws.readyState === OPEN)
    for (const ws of everyone) this.send(ws, { t: 'ended' })
    for (const ws of everyone) {
      try {
        ws.close(4000, 'Class ended')
      } catch {
        /* closing */
      }
    }
    await this.media.endAll()
    this.hooks.log('live.end', {})
    return ok()
  }

  /** Media authority call (session/push/pull/answer/unpush/config). */
  mediaHandle(op: string, caller: Caller, body: Record<string, unknown>): Promise<MediaResult> {
    return this.media.handle(op, caller, body)
  }
}
