/**
 * In-session chat authority, shared by the board and live-class Durable Objects.
 *
 * Privacy (the blind classroom): a student never learns who the other students
 * are. Only the teacher sees a student's real name and user id. Students see the
 * teacher's name, their own messages as "You", and every other student as
 * "Student" — no id, no name, nothing to look up a picture with. Shaping happens
 * here, per receiver, so a raw message never leaves the room.
 *
 * Limits are enforced here, not in the browser: 500 characters, a 5-second
 * pause between a student's messages, and a per-session block list the teacher
 * controls. History lives only as long as the session (`clear()` on end).
 *
 * No runtime imports (tested in Node with node:sqlite).
 */

export interface ChatSql {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): { toArray(): T[] }
}

export type ChatRole = 'teacher' | 'viewer'

/** Who is acting. `name` is the sender's first + last name (server-provided, never from the client). */
export interface ChatSender {
  uid: string
  role: ChatRole
  name: string
}

/** Who will read a message. */
export interface ChatViewer {
  uid: string
  role: ChatRole
}

/** A message as one particular receiver may see it. */
export interface ChatView {
  id: string
  at: number
  text: string
  mine: boolean
  from: {
    role: 'teacher' | 'student'
    name: string
    /** Only present when the receiver is the teacher and the sender is a student. */
    uid?: string
  }
}

export type ChatPostResult =
  | { ok: true; msg: StoredChat }
  | { ok: false; code: 'empty' | 'too_long' | 'throttled' | 'blocked'; retryInMs?: number }

export interface StoredChat {
  id: string
  at: number
  uid: string
  role: ChatRole
  name: string
  text: string
}

export const CHAT_MAX_CHARS = 500
export const CHAT_THROTTLE_MS = 5_000
export const CHAT_KEEP = 200
const NAME_MAX = 80

/** Characters allowed in a message: printable text, tabs and line breaks. */
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g

/**
 * Clean a message. Returns the cleaned text, or an error code.
 * Length is counted in user-visible characters (code points), so an emoji counts once.
 */
export function cleanChatText(raw: unknown): { text: string } | { error: 'empty' | 'too_long' } {
  if (typeof raw !== 'string') return { error: 'empty' }
  // Refuse absurd payloads before doing any work on them.
  if (raw.length > CHAT_MAX_CHARS * 8) return { error: 'too_long' }
  let t = raw.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '')
  t = t.replace(/\n{3,}/g, '\n\n').trim()
  if (!t) return { error: 'empty' }
  if ([...t].length > CHAT_MAX_CHARS) return { error: 'too_long' }
  return { text: t }
}

export const cleanChatName = (raw: unknown, fallback: string) => {
  const n = typeof raw === 'string' ? raw.replace(CONTROL_RE, '').replace(/\s+/g, ' ').trim() : ''
  return ([...n].slice(0, NAME_MAX).join('') || fallback).trim()
}

export interface ChatOptions {
  now?: () => number
  throttleMs?: number
  keep?: number
  newId?: () => string
}

export class ChatCore {
  private readonly sql: ChatSql
  private readonly now: () => number
  private readonly throttleMs: number
  private readonly keep: number
  private readonly newId: () => string

  constructor(sql: ChatSql, opts: ChatOptions = {}) {
    this.sql = sql
    this.now = opts.now ?? (() => Date.now())
    this.throttleMs = opts.throttleMs ?? CHAT_THROTTLE_MS
    this.keep = opts.keep ?? CHAT_KEEP
    this.newId =
      opts.newId ??
      (() => {
        const b = new Uint8Array(8)
        crypto.getRandomValues(b)
        return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
      })
    this.ensureSchema()
  }

  ensureSchema() {
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS chat_messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, at INTEGER NOT NULL, uid TEXT NOT NULL, role TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL)`,
    )
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS chat_people (uid TEXT PRIMARY KEY, last_at INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0)`,
    )
  }

  /** Validate, rate-limit and store a message. */
  post(sender: ChatSender, raw: unknown): ChatPostResult {
    const cleaned = cleanChatText(raw)
    if ('error' in cleaned) return { ok: false, code: cleaned.error }
    const now = this.now()
    if (sender.role !== 'teacher') {
      const row = this.sql
        .exec<{ last_at: number; blocked: number }>(`SELECT last_at, blocked FROM chat_people WHERE uid = ?`, sender.uid)
        .toArray()[0]
      if (row?.blocked) return { ok: false, code: 'blocked' }
      const wait = row ? row.last_at + this.throttleMs - now : 0
      if (wait > 0) return { ok: false, code: 'throttled', retryInMs: wait }
      this.sql.exec(
        `INSERT INTO chat_people (uid, last_at, blocked) VALUES (?, ?, 0) ON CONFLICT(uid) DO UPDATE SET last_at = excluded.last_at`,
        sender.uid,
        now,
      )
    }
    const msg: StoredChat = {
      id: this.newId(),
      at: now,
      uid: sender.uid,
      role: sender.role,
      name: cleanChatName(sender.name, sender.role === 'teacher' ? 'Teacher' : 'Student'),
      text: cleaned.text,
    }
    this.sql.exec(
      `INSERT INTO chat_messages (id, at, uid, role, name, text) VALUES (?, ?, ?, ?, ?, ?)`,
      msg.id,
      msg.at,
      msg.uid,
      msg.role,
      msg.name,
      msg.text,
    )
    // Keep only the most recent messages.
    this.sql.exec(
      `DELETE FROM chat_messages WHERE seq NOT IN (SELECT seq FROM chat_messages ORDER BY seq DESC LIMIT ?)`,
      this.keep,
    )
    return { ok: true, msg }
  }

  /** The one function that decides what a receiver may see. */
  viewFor(viewer: ChatViewer, m: StoredChat): ChatView {
    const mine = m.uid === viewer.uid
    if (m.role === 'teacher') {
      return { id: m.id, at: m.at, text: m.text, mine, from: { role: 'teacher', name: m.name } }
    }
    if (viewer.role === 'teacher') {
      return { id: m.id, at: m.at, text: m.text, mine, from: { role: 'student', name: m.name, uid: m.uid } }
    }
    if (mine) return { id: m.id, at: m.at, text: m.text, mine: true, from: { role: 'student', name: 'You' } }
    return { id: m.id, at: m.at, text: m.text, mine: false, from: { role: 'student', name: 'Student' } }
  }

  /** Stored history, oldest first, shaped for one receiver. */
  history(viewer: ChatViewer): ChatView[] {
    return this.sql
      .exec<StoredChat>(`SELECT id, at, uid, role, name, text FROM chat_messages ORDER BY seq`)
      .toArray()
      .map((m) => this.viewFor(viewer, m))
  }

  /** Teacher control: stop a student from sending for the rest of the session. */
  setBlocked(uid: string, blocked: boolean) {
    this.sql.exec(
      `INSERT INTO chat_people (uid, last_at, blocked) VALUES (?, 0, ?) ON CONFLICT(uid) DO UPDATE SET blocked = excluded.blocked`,
      uid,
      blocked ? 1 : 0,
    )
  }

  isBlocked(uid: string): boolean {
    return !!this.sql.exec<{ blocked: number }>(`SELECT blocked FROM chat_people WHERE uid = ?`, uid).toArray()[0]?.blocked
  }

  /** User ids the teacher has blocked (teacher-only data). */
  blocked(): string[] {
    return this.sql
      .exec<{ uid: string }>(`SELECT uid FROM chat_people WHERE blocked = 1 ORDER BY uid`)
      .toArray()
      .map((r) => r.uid)
  }

  /** Wipe history, pauses and blocks (the session ended). */
  clear() {
    this.sql.exec(`DELETE FROM chat_messages`)
    this.sql.exec(`DELETE FROM chat_people`)
  }
}
