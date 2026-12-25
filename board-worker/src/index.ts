/**
 * Empirica board relay — one Durable Object per board session.
 *
 * The Pages API (functions/api/_board.ts) authenticates every request and then
 * forwards it to `BOARD.get(idFromName("board-<sessionId>"))`. This worker has
 * no public route, so the `x-board-*` headers set by the Pages API are trusted.
 *
 * Latency choices
 *  - Messages are relayed to viewers *before* anything is written to storage,
 *    so the Durable Object output gate never holds a broadcast back.
 *  - In-progress strokes are streamed point-by-point and kept in memory only;
 *    a stroke is persisted once, when the teacher lifts the pen.
 *  - Hibernatable WebSockets: an idle board costs nothing, and a wake-up
 *    restores the per-socket role from the socket attachment.
 *
 * Waiting room
 *  - A student socket starts "pending": it receives only `wait`/`me`/`teacher`
 *    messages and none of the board until the teacher admits them.
 *  - Approval is remembered per student for this board, so a reconnect or a
 *    reload does not ask again. Students never learn about other students.
 *
 * Protocol (JSON text frames, short keys)
 *   teacher → server
 *     s0 {id, tab, tool, c, w}       stroke start
 *     sp {id, p:[x,y,…]}             stroke points (appended)
 *     s1 {id}                        stroke end (persisted)
 *     add {s:[stroke…]}              re-add strokes (redo / paste)
 *     del {ids:[…]}                  erase strokes
 *     clear {tab}                    erase every stroke on a tab
 *     tab+ {tab}  tabu {tab}  tab- {id}  act {id}
 *     page {tab, i, a}               page i of tab now has asset hash a
 *     view {tab, r:[x,y,w,h]}        teacher viewport, board units
 *     ptr {tab, x, y} | {tab:null}   laser pointer
 *     admit {u} | {all}              let a waiting student in
 *     deny {u}                       decline a waiting student
 *     remove {u}                     remove an admitted student
 *     mute {u, m} | {all, m}         mute (m=true) / unmute a student
 *     lower {u} | {all}              lower a raised hand
 *     rec {on}                       teacher started/stopped recording on their device
 *   student → server
 *     hand {up}                      raise / lower own hand
 *   any → server
 *     ping {n}                       → pong {n}
 *   server → client
 *     init {tabs, active, view, live, teacher, role}
 *     sb {s:[stroke…]}               stroke batch (initial sync)
 *     ready {}                       initial sync complete
 *     pres {n}                       admitted students online (teacher only)
 *     roster {p:[…]}                 students and requests (teacher only)
 *     hand {u, n, up}                a student raised/lowered a hand (teacher only)
 *     me {s, m, h}                   a student's own status (that student only)
 *     wait {}                        waiting for the teacher to admit you
 *     teacher {on}                   teacher connected? (students)
 *     end {}                         session ended
 *     rec {on}                       the teacher is recording (shown to everyone)
 *     media {}                       re-sync voice/camera (Cloudflare Realtime)
 *     … plus every teacher board message above, relayed verbatim.
 */

import { DurableObject } from 'cloudflare:workers'
import { BoardMedia, MEDIA_SCHEMA, type MediaEnv, type SqlLike } from './media'
import { LiveRoomCore, type LiveOpResult, type SocketAtt } from './live'
import { ChatCore } from './chat'
export { NotesRoom } from './notes'
export { HomeworkRoom } from './homework'

export interface Env extends MediaEnv {
  BOARD: DurableObjectNamespace<BoardRoom>
  LIVE: DurableObjectNamespace<LiveRoom>
  NOTES?: DurableObjectNamespace
}

type Role = 'teacher' | 'viewer'
interface Attachment {
  role: Role
  uid: string
  name: string
  code: string
  /** Student admitted to the board (always true for the teacher). */
  ok: boolean
  /** Chat display name (first + last name), set by the Pages API. */
  cn?: string
}

export interface Stroke {
  id: string
  tab: string
  tool: 'pen' | 'hl'
  c: string
  w: number
  p: number[]
}

interface Page {
  w: number
  h: number
  a?: string | null
}
interface Tab {
  id: string
  kind: 'whiteboard' | 'notes' | 'paper' | 'graph'
  title: string
  /** Background pattern: none | grid | lines | dots */
  bg?: string
  /** Pattern spacing in board units. */
  gs?: number
  /** Page colour. */
  pc?: string
  pages: Page[]
}

type Status = 'pending' | 'approved' | 'denied' | 'removed'
type Person = {
  uid: string
  name: string
  code: string
  status: Status
  muted: number
  hand: number
  guest: number
}

const MAX_MSG_BYTES = 512 * 1024
const MAX_POINTS = 40_000
const MAX_TABS = 24
const MAX_PAGES = 800
const MAX_ASSET_BYTES = 2_000_000
const MAX_STROKES = 50_000
const INIT_CHUNK_BYTES = 200_000
const HAND_COOLDOWN_MS = 2_000
const HOST_ABSENT_AUTO_END_MS = 15 * 60 * 1000
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const UID_RE = /^[A-Za-z0-9-]{1,64}$/
const HASH_RE = /^[a-f0-9]{64}$/
const COLOR_RE = /^#[0-9a-fA-F]{6}$/
const BG_PATTERNS = new Set(['none', 'grid', 'lines', 'dots'])
const ASSET_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg'])

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

function cleanPoints(p: unknown): number[] | null {
  if (!Array.isArray(p) || p.length % 2 !== 0 || p.length > MAX_POINTS) return null
  const out: number[] = new Array(p.length)
  for (let i = 0; i < p.length; i++) {
    const v = p[i]
    if (!finite(v) || Math.abs(v) > 1e6) return null
    out[i] = Math.round(v * 10) / 10
  }
  return out
}

function cleanStroke(s: unknown, tabs: Map<string, Tab>): Stroke | null {
  if (!s || typeof s !== 'object') return null
  const o = s as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
  if (typeof o.tab !== 'string' || !tabs.has(o.tab)) return null
  if (o.tool !== 'pen' && o.tool !== 'hl') return null
  if (typeof o.c !== 'string' || !COLOR_RE.test(o.c)) return null
  if (!finite(o.w) || o.w <= 0 || o.w > 200) return null
  const p = cleanPoints(o.p ?? [])
  if (!p) return null
  return { id: o.id, tab: o.tab, tool: o.tool, c: o.c, w: o.w, p }
}

function cleanTab(t: unknown): Tab | null {
  if (!t || typeof t !== 'object') return null
  const o = t as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
  if (o.kind !== 'whiteboard' && o.kind !== 'notes' && o.kind !== 'paper' && o.kind !== 'graph') return null
  const title = typeof o.title === 'string' ? o.title.replace(/[<>]/g, '').slice(0, 120) : ''
  if (!Array.isArray(o.pages) || o.pages.length > MAX_PAGES) return null
  const pages: Page[] = []
  for (const pg of o.pages) {
    if (!pg || typeof pg !== 'object') return null
    const q = pg as Record<string, unknown>
    if (!finite(q.w) || !finite(q.h) || q.w <= 0 || q.h <= 0 || q.w > 10000 || q.h > 20000) return null
    const a = typeof q.a === 'string' && HASH_RE.test(q.a) ? q.a : null
    pages.push({ w: q.w, h: q.h, a })
  }
  const tab: Tab = { id: o.id, kind: o.kind, title, pages }
  if (typeof o.bg === 'string' && BG_PATTERNS.has(o.bg)) tab.bg = o.bg
  if (finite(o.gs) && o.gs >= 10 && o.gs <= 100) tab.gs = Math.round(o.gs)
  if (typeof o.pc === 'string' && COLOR_RE.test(o.pc)) tab.pc = o.pc.toLowerCase()
  return tab
}

export class BoardRoom extends DurableObject<Env> {
  private sql: SqlStorage
  private tabs = new Map<string, Tab>()
  private tabOrder: string[] = []
  private active: string | null = null
  private view: { tab: string; r: number[] } | null = null
  /** Strokes being drawn right now (not yet persisted). */
  private live = new Map<string, Stroke>()
  private seq = 0
  private ended = false
  /** Socket → attachment cache (rebuilt lazily after hibernation). */
  private atts = new WeakMap<WebSocket, Attachment>()
  private lastHand = new Map<string, number>()
  /** Voice and camera (Cloudflare Realtime SFU); inert without its secrets. */
  private media: BoardMedia
  /** In-session chat authority (privacy shaping + limits live in ChatCore). */
  private chat: ChatCore
  private nudgeQueued = { teacher: false, students: false }
  /** Board (teacher_sessions) id, learnt from the `x-board-id` header. */
  private boardId: string | null = null
  /** The teacher is recording this session on their own device. */
  private recording = false
  /** Saved Library note attached to this board (page assets stay in NotesRoom). */
  private noteId: string | null = null
  private noteTitle: string | null = null
  private noteTabId: string | null = null
  private noteTeacher: number | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.ensureSchema()
    // SqlStorage's generic bound is stricter than the tiny interface media.ts uses.
    const mediaSql: SqlLike = {
      exec: <T,>(q: string, ...b: unknown[]) =>
        this.sql.exec(q, ...(b as SqlStorageValue[])) as unknown as { toArray(): T[] },
    }
    this.chat = new ChatCore(mediaSql)
    this.media = new BoardMedia(mediaSql, env, {
      person: (uid) => {
        const p = this.person(uid)
        return p ? { status: p.status, muted: p.muted === 1 } : null
      },
      online: (uid) =>
        this.socketsOf(uid).some((ws) => ws.readyState === WebSocket.OPEN && this.att(ws)?.ok === true),
      ended: () => this.ended,
      nudge: (target) => this.nudge(target),
    }, {
      defer: (p, label) => void this.mediaTask(p, label),
      log: (ev, fields) => this.log(ev, fields),
    })
    for (const row of this.sql.exec<{ k: string; v: string }>(`SELECT k, v FROM meta`)) {
      if (row.k === 'tabs') {
        const list = JSON.parse(row.v) as Tab[]
        for (const t of list) this.tabs.set(t.id, t)
        this.tabOrder = list.map((t) => t.id)
      } else if (row.k === 'active') this.active = row.v
      else if (row.k === 'ended') this.ended = row.v === '1'
      else if (row.k === 'boardId') this.boardId = row.v
      else if (row.k === 'recording') this.recording = row.v === '1'
      else if (row.k === 'noteId') this.noteId = row.v
      else if (row.k === 'noteTitle') this.noteTitle = row.v
      else if (row.k === 'noteTabId') this.noteTabId = row.v
      else if (row.k === 'noteTeacher') this.noteTeacher = Number(row.v) || null
      else if (row.k === 'view') {
        try {
          const v = JSON.parse(row.v)
          if (v && typeof v.tab === 'string' && Array.isArray(v.r) && v.r.length === 4) this.view = v
        } catch {
          /* ignore */
        }
      }
    }
    const top = this.sql.exec<{ s: number | null }>(`SELECT MAX(seq) AS s FROM strokes`).one()
    this.seq = top.s ?? 0
    // Respond to keepalive pings without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ka"}', '{"t":"ka"}'))
  }

  private ensureSchema() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`)
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS strokes (id TEXT PRIMARY KEY, tab TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL)`,
    )
    this.sql.exec(`CREATE INDEX IF NOT EXISTS strokes_tab ON strokes(tab)`)
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS assets (hash TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL)`,
    )
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS people (uid TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL, status TEXT NOT NULL, muted INTEGER NOT NULL DEFAULT 1, hand INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`,
    )
    for (const q of MEDIA_SCHEMA) this.sql.exec(q)
    // v2: invited guests (not enrolled) are labelled for the teacher.
    try {
      this.sql.exec(`ALTER TABLE people ADD COLUMN guest INTEGER NOT NULL DEFAULT 0`)
    } catch {
      /* column already exists */
    }
  }

  /**
   * One structured line per notable event, for the operator's session recorder
   * (`wrangler tail`) and Workers Logs. User ids are shortened; no content.
   */
  private log(ev: string, data: Record<string, unknown> = {}) {
    console.log(JSON.stringify({ ev, board: this.boardId, ...data, at: Date.now() }))
  }

  /** Coalesce "re-sync your media" hints into one message per target per tick. */
  private nudge(target: 'teacher' | 'students') {
    if (this.nudgeQueued[target]) return
    this.nudgeQueued[target] = true
    queueMicrotask(() => {
      this.nudgeQueued[target] = false
      this.broadcast({ t: 'media' }, target === 'teacher' ? 'teacher' : 'viewer')
    })
  }

  /** Run media clean-up in the background without ever throwing into a handler. */
  private mediaTask(p: Promise<unknown>, label = 'media.cleanup') {
    const started = Date.now()
    const safe = p.then(
      () => this.log(label, { ms: Date.now() - started }),
      (e) => this.log(`${label}.failed`, { ms: Date.now() - started, error: e instanceof Error ? e.message : 'unknown' }),
    )
    this.ctx.waitUntil(safe)
    return safe
  }

  /* ───────────── HTTP (reached only through the Pages API binding) ───────────── */

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const role = request.headers.get('x-board-role') as Role | null
    const uid = request.headers.get('x-board-user') || ''
    const bid = request.headers.get('x-board-id')
    if (bid && /^\d{1,12}$/.test(bid) && bid !== this.boardId) {
      this.boardId = bid
      this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('boardId', ?)`, bid)
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 })
      if (role !== 'teacher' && role !== 'viewer') return new Response('Forbidden', { status: 403 })
      if (!UID_RE.test(uid)) return new Response('Forbidden', { status: 403 })
      if (role === 'teacher' && this.ended) this.setEnded(false)
      const maxHdr = Number(request.headers.get('x-board-max-students') || 0)
      if (role === 'teacher' && Number.isFinite(maxHdr) && maxHdr >= 0) {
        this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('maxStudents', ?)`, String(Math.round(maxHdr)))
      }
      const name = safeHeader(request.headers.get('x-board-name'), 80) || 'Student'
      const code = safeHeader(request.headers.get('x-board-code'), 32)
      const cn = safeHeader(request.headers.get('x-board-chat-name'), 80) || name
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server, [role])

      if (role === 'teacher') {
        this.sql.exec(`DELETE FROM meta WHERE k IN ('hostLeftAt', 'endedReason')`)
        void this.ctx.storage.deleteAlarm()
        this.setAtt(server, { role, uid, name, code, ok: true, cn })
        this.sendInit(server, role)
        this.sendRoster(server)
        this.broadcast({ t: 'teacher', on: true }, 'viewer')
      } else {
        if (!this.teacherOnline() && !this.ended) {
          const existingLeft = this.metaNumber('hostLeftAt')
          if (!existingLeft) {
            const leftAt = Date.now()
            this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('hostLeftAt', ?)`, String(leftAt))
            void this.ctx.storage.setAlarm(leftAt + HOST_ABSENT_AUTO_END_MS)
          }
        }
        const person = this.upsertPerson(uid, name, code, request.headers.get('x-board-guest') === '1')
        const ok = person.status === 'approved'
        this.setAtt(server, { role, uid, name, code, ok, cn })
        server.send(JSON.stringify({ t: 'teacher', on: this.teacherOnline() }))
        this.sendMe(server, person)
        if (ok) this.sendInit(server, role)
        else {
          server.send('{"t":"wait"}')
          if (this.recording) server.send('{"t":"rec","on":true}')
        }
        this.sendRoster()
      }
      this.sendPresence()
      this.log('ws.open', { role, user: uid.slice(0, 8), admitted: role === 'teacher' || this.person(uid)?.status === 'approved' })
      return new Response(null, { status: 101, webSocket: client })
    }

    const mediaMatch = url.pathname.match(/^\/media\/([a-z]{3,10})$/)
    if (mediaMatch) {
      if (request.method !== 'POST' && !(request.method === 'GET' && mediaMatch[1] === 'config'))
        return Response.json({ error: 'Method not allowed.' }, { status: 405 })
      if (mediaMatch[1] !== 'config' && ((role !== 'teacher' && role !== 'viewer') || !UID_RE.test(uid)))
        return Response.json({ error: 'Forbidden.' }, { status: 403 })
      let body: Record<string, unknown> = {}
      if (request.method === 'POST') {
        const text = await request.text()
        if (text.length > 160_000) return Response.json({ error: 'Request too large.' }, { status: 413 })
        try {
          const parsed = text ? JSON.parse(text) : {}
          body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
        } catch {
          return Response.json({ error: 'Invalid request.' }, { status: 400 })
        }
      }
      const started = Date.now()
      const result = await this.media.handle(
        mediaMatch[1],
        { uid, role: role as 'teacher' | 'viewer', allowCamera: request.headers.get('x-board-allow-camera') === '1' },
        body,
      )
      if (mediaMatch[1] !== 'config')
        this.log(`media.${mediaMatch[1]}`, {
          role,
          user: uid.slice(0, 8),
          purpose: typeof body.purpose === 'string' ? body.purpose : undefined,
          status: result.ok ? (result.status ?? 200) : result.status,
          code: result.ok ? undefined : result.code,
          tracks: result.ok && Array.isArray(result.body.tracks) ? result.body.tracks.length : undefined,
          pending: result.ok && typeof result.body.pending === 'number' && result.body.pending ? result.body.pending : undefined,
          ms: Date.now() - started,
        })
      return result.ok
        ? Response.json(result.body, { status: result.status ?? 200 })
        : Response.json({ error: result.error, code: result.code }, { status: result.status })
    }

    if (url.pathname === '/person' && request.method === 'GET') {
      const who = url.searchParams.get('u') || ''
      const p = this.person(who)
      return Response.json(p ? { status: p.status, muted: p.muted === 1 } : { status: 'none', muted: true })
    }

    if (url.pathname === '/note/attach' && request.method === 'POST') {
      if (role !== 'teacher') return new Response('Forbidden', { status: 403 })
      const text = await request.text()
      if (text.length > 14_000_000) return Response.json({ error: 'Note too large.' }, { status: 413 })
      let body: Record<string, unknown>
      try {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          return Response.json({ error: 'Invalid request.' }, { status: 400 })
        body = parsed as Record<string, unknown>
      } catch {
        return Response.json({ error: 'Invalid request.' }, { status: 400 })
      }
      // A new session starts empty; never overwrite an existing board's state.
      if (this.tabs.size > 0) return Response.json({ ok: true, skipped: true })
      const noteId = typeof body.noteId === 'string' && ID_RE.test(body.noteId) ? body.noteId : null
      const teacherId = Number(body.teacherId)
      const tab = cleanTab(body.tab)
      if (!noteId || !Number.isSafeInteger(teacherId) || teacherId <= 0 || !tab)
        return Response.json({ error: 'Invalid note data.' }, { status: 400 })
      this.tabs.set(tab.id, tab)
      this.tabOrder = [tab.id]
      this.active = tab.id
      this.saveTabs()
      this.setActive(tab.id)
      this.noteId = noteId
      this.noteTitle = typeof body.noteTitle === 'string' ? body.noteTitle.slice(0, 200) : ''
      this.noteTabId = tab.id
      this.noteTeacher = teacherId
      this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('noteId', ?)`, noteId)
      this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('noteTitle', ?)`, this.noteTitle)
      this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('noteTabId', ?)`, tab.id)
      this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('noteTeacher', ?)`, String(teacherId))
      const rawStrokes = Array.isArray(body.strokes) ? body.strokes : []
      for (const raw of rawStrokes) {
        const s = cleanStroke(raw, this.tabs)
        if (s && s.p.length >= 2) this.persistStroke(s)
      }
      return Response.json({ ok: true, tabId: tab.id })
    }

    if (url.pathname === '/assets' && request.method === 'POST') {
      if (role !== 'teacher') return new Response('Forbidden', { status: 403 })
      const mime = (request.headers.get('content-type') || '').split(';')[0].trim()
      if (!ASSET_TYPES.has(mime)) return Response.json({ error: 'Unsupported image type.' }, { status: 415 })
      const buf = await request.arrayBuffer()
      if (buf.byteLength === 0 || buf.byteLength > MAX_ASSET_BYTES)
        return Response.json({ error: 'Page image is too large.' }, { status: 413 })
      const digest = await crypto.subtle.digest('SHA-256', buf)
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      const cur = this.sql.exec(
        `INSERT OR IGNORE INTO assets (hash, mime, size, data, created) VALUES (?, ?, ?, ?, ?)`,
        hash,
        mime,
        buf.byteLength,
        buf,
        Date.now(),
      )
      // Bytes actually added (0 when the hash was already stored) so the Pages
      // API can keep its per-teacher board-storage accounting exact.
      const added = cur.rowsWritten > 0 ? buf.byteLength : 0
      return Response.json({ hash }, { headers: { 'x-board-asset-bytes': String(added) } })
    }

    const assetMatch = url.pathname.match(/^\/assets\/([a-f0-9]{64})$/)
    if (assetMatch && request.method === 'GET') {
      // Page images are only for the teacher and admitted students.
      if (role !== 'teacher' && this.person(uid)?.status !== 'approved')
        return new Response('Forbidden', { status: 403 })
      const rows = this.sql
        .exec<{ mime: string; data: ArrayBuffer }>(`SELECT mime, data FROM assets WHERE hash = ?`, assetMatch[1])
        .toArray()
      if (!rows.length) {
        // Pages of a saved Library note live in the NotesRoom, not in the board,
        // so they never count toward the 500 MB board-storage budget.
        if (this.noteId && this.noteTeacher && this.env.NOTES) {
          try {
            const stub = this.env.NOTES.get(this.env.NOTES.idFromName(`notes-${this.noteTeacher}`))
            const res = await stub.fetch(`https://notes/assets/${assetMatch[1]}`)
            if (res.ok)
              return new Response(res.body, {
                headers: {
                  'content-type': res.headers.get('content-type') || 'application/octet-stream',
                  'cache-control': 'private, max-age=31536000, immutable',
                },
              })
          } catch {
            /* fall through to 404 */
          }
        }
        return new Response('Not found', { status: 404 })
      }
      return new Response(rows[0].data, {
        headers: {
          'content-type': rows[0].mime,
          // Content-addressed, so a hash never changes meaning.
          'cache-control': 'private, max-age=31536000, immutable',
        },
      })
    }

    if (url.pathname === '/end' && request.method === 'POST') {
      const reason = url.searchParams.get('reason') || 'manual'
      this.log('room.end', { reason })
      await this.endRoom(reason)
      return Response.json({ ok: true, endedReason: reason })
    }

    if (url.pathname === '/wipe' && request.method === 'POST') {
      this.log('room.wipe')
      this.setEnded(true)
      // Stop every voice/camera track before the records that name them go.
      await this.mediaTask(this.media.endAll(), 'media.end_all')
      void this.ctx.storage.deleteAlarm()
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(4001, 'Session deleted')
        } catch {
          /* already closed */
        }
      }
      await this.ctx.storage.deleteAll()
      this.ensureSchema()
      this.chat.ensureSchema()
      this.tabs.clear()
      this.tabOrder = []
      this.active = null
      this.live.clear()
      this.noteId = null
      this.noteTitle = null
      this.noteTabId = null
      this.noteTeacher = null
      return Response.json({ ok: true })
    }

    if (url.pathname === '/info' && request.method === 'GET') {
      // Payload bytes (page images + stroke data) for the Pages API's
      // per-teacher board-storage accounting.
      const assetBytes =
        this.sql.exec<{ b: number | null }>(`SELECT COALESCE(SUM(size), 0) AS b FROM assets`).one().b ?? 0
      const strokeBytes =
        this.sql.exec<{ b: number | null }>(`SELECT COALESCE(SUM(LENGTH(data)), 0) AS b FROM strokes`).one().b ?? 0
      return Response.json({
        tabs: this.tabOrder.length,
        viewers: this.admittedOnline(),
        teacher: this.teacherOnline(),
        ended: this.ended,
        media: this.media.configured,
        hostLeftAt: this.metaNumber('hostLeftAt'),
        endedReason: this.metaString('endedReason'),
        noteId: this.noteId,
        noteTitle: this.noteTitle,
        noteTabId: this.noteTabId,
        bytes: assetBytes + strokeBytes,
      })
    }

    return new Response('Not found', { status: 404 })
  }

  async alarm() {
    if (this.ended || this.teacherOnline()) {
      this.sql.exec(`DELETE FROM meta WHERE k = 'hostLeftAt'`)
      return
    }
    const leftAt = this.metaNumber('hostLeftAt')
    const now = Date.now()
    if (leftAt && now - leftAt < HOST_ABSENT_AUTO_END_MS - 1000) {
      await this.ctx.storage.setAlarm(leftAt + HOST_ABSENT_AUTO_END_MS)
      return
    }
    this.log('room.end', { reason: 'host_absent' })
    await this.endRoom('host_absent')
  }

  /* ───────────── WebSocket handlers ───────────── */

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX_MSG_BYTES) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return
    const att = this.att(ws)
    if (msg.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', n: msg.n }))
      return
    }
    if (!att) return
    if (att.role === 'teacher') return this.handleTeacher(ws, msg)
    // Students may only raise or lower their own hand or chat, once admitted.
    if (msg.t === 'hand' && att.ok) this.handleHand(att, msg.up === true)
    if (msg.t === 'chat' && att.ok) return this.handleChat(ws, att, msg.text)
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closing')
    } catch {
      /* already closed */
    }
    this.afterDisconnect(ws)
  }

  async webSocketError(ws: WebSocket) {
    this.afterDisconnect(ws)
  }

  private afterDisconnect(ws: WebSocket) {
    const att = this.att(ws)
    if (att) this.log('ws.close', { role: att.role, user: att.uid.slice(0, 8) })
    if (att?.role === 'teacher') {
      const stillThere = this.ctx
        .getWebSockets('teacher')
        .some((s) => s !== ws && s.readyState === WebSocket.OPEN)
      if (!stillThere) {
        // Persist anything that was mid-stroke so it is not lost.
        for (const s of this.live.values()) if (s.p.length >= 2) this.persistStroke(s)
        this.live.clear()
        this.broadcast({ t: 'teacher', on: false }, 'viewer')
        this.broadcast({ t: 'ptr', tab: null }, 'viewer')
        // The recording lives on the teacher's device; if they left, it stopped.
        if (this.recording) this.setRecording(false)
        if (!this.ended) {
          const leftAt = Date.now()
          this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('hostLeftAt', ?)`, String(leftAt))
          void this.ctx.storage.setAlarm(leftAt + HOST_ABSENT_AUTO_END_MS)
        }
      }
    }
    this.sendPresence(ws)
    if (att?.role === 'viewer') {
      this.sendRoster(undefined, ws)
      // The teacher stops receiving a student who went offline.
      this.nudge('teacher')
    }
  }

  /* ───────────── students ───────────── */

  private handleHand(att: Attachment, up: boolean) {
    const now = Date.now()
    if (up && now - (this.lastHand.get(att.uid) ?? 0) < HAND_COOLDOWN_MS) return
    if (up) this.lastHand.set(att.uid, now)
    const p = this.person(att.uid)
    if (!p || p.status !== 'approved') return
    if (!!p.hand === up) return
    this.sql.exec(`UPDATE people SET hand = ?, updated = ? WHERE uid = ?`, up ? now : 0, now, att.uid)
    this.broadcast({ t: 'hand', u: att.uid, n: p.name, up }, 'teacher')
    this.sendMeTo(att.uid)
    this.sendRoster()
  }

  private handlePeople(m: Record<string, unknown>) {
    const all = m.all === true
    const target = typeof m.u === 'string' && UID_RE.test(m.u) ? m.u : null
    if (!all && !target) return
    this.log(`people.${String(m.t)}`, { target: all ? 'all' : target!.slice(0, 8), muted: m.t === 'mute' ? m.m !== false : undefined })
    const now = Date.now()
    switch (m.t) {
      case 'admit': {
        const capRow = this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k = 'maxStudents'`).toArray()[0]
        const maxStudents = capRow ? Number(capRow.v) : 0
        let approvedCount =
          maxStudents > 0
            ? (this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM people WHERE status = 'approved'`).one()?.n ?? 0)
            : 0
        const uids = all
          ? this.sql
              .exec<{ uid: string }>(`SELECT uid FROM people WHERE status = 'pending'`)
              .toArray()
              .map((r) => r.uid)
          : [target!]
        let capped = false
        for (const u of uids) {
          if (maxStudents > 0 && approvedCount >= maxStudents) {
            capped = true
            break
          }
          const res = this.sql.exec(
            `UPDATE people SET status = 'approved', muted = 1, hand = 0, updated = ? WHERE uid = ? AND status = 'pending'`,
            now,
            u,
          )
          if (!res.rowsWritten) continue
          approvedCount++
          for (const ws of this.socketsOf(u)) {
            const a = this.att(ws)!
            this.setAtt(ws, { ...a, ok: true })
            this.sendMe(ws, this.person(u)!)
            this.sendInit(ws, 'viewer')
          }
        }
        if (capped) {
          this.broadcast({ t: 'cap', maxStudents }, 'teacher')
        }
        break
      }
      case 'deny':
      case 'remove': {
        if (!target) return
        const status: Status = m.t === 'deny' ? 'denied' : 'removed'
        this.sql.exec(
          `UPDATE people SET status = ?, muted = 1, hand = 0, updated = ? WHERE uid = ?`,
          status,
          now,
          target,
        )
        // No media of any kind for someone who is not (or no longer) admitted.
        void this.mediaTask(this.media.revokeAll(target), 'media.revoke_all')
        for (const ws of this.socketsOf(target)) {
          try {
            ws.send(JSON.stringify({ t: 'me', s: status, m: true, h: 0 }))
            ws.close(4002, m.t === 'deny' ? 'Request declined' : 'Removed by the teacher')
          } catch {
            /* closing */
          }
        }
        break
      }
      case 'mute': {
        const muted = m.m !== false
        const affected = all
          ? this.sql
              .exec<{ uid: string }>(`SELECT uid FROM people WHERE status = 'approved'`)
              .toArray()
              .map((r) => r.uid)
          : [target!]
        if (all) this.sql.exec(`UPDATE people SET muted = ?, updated = ? WHERE status = 'approved'`, muted ? 1 : 0, now)
        else
          this.sql.exec(
            // Unmuting answers a raised hand, so lower it too.
            `UPDATE people SET muted = ?, hand = CASE WHEN ? = 0 THEN 0 ELSE hand END, updated = ? WHERE uid = ? AND status = 'approved'`,
            muted ? 1 : 0,
            muted ? 1 : 0,
            now,
            target,
          )
        // Muting cuts the student's published tracks on the SFU right away,
        // before (and regardless of) what their browser does.
        if (muted) for (const u of affected) void this.mediaTask(this.media.revokeStudent(u), 'media.revoke')
        if (all) for (const p of this.people()) this.sendMeTo(p.uid)
        else this.sendMeTo(target!)
        break
      }
      case 'lower': {
        if (all) this.sql.exec(`UPDATE people SET hand = 0, updated = ? WHERE hand <> 0`, now)
        else this.sql.exec(`UPDATE people SET hand = 0, updated = ? WHERE uid = ?`, now, target)
        if (all) for (const p of this.people()) this.sendMeTo(p.uid)
        else this.sendMeTo(target!)
        break
      }
    }
    this.sendRoster()
    this.sendPresence()
  }

  private person(uid: string): Person | null {
    const rows = this.sql.exec<Person>(`SELECT uid, name, code, status, muted, hand, guest FROM people WHERE uid = ?`, uid).toArray()
    return rows[0] ?? null
  }

  private people(): Person[] {
    return this.sql
      .exec<Person>(`SELECT uid, name, code, status, muted, hand, guest FROM people ORDER BY updated DESC LIMIT 500`)
      .toArray()
  }

  /** Record a student's arrival; a declined/removed student asks again. */
  private upsertPerson(uid: string, name: string, code: string, guest: boolean): Person {
    const now = Date.now()
    const existing = this.person(uid)
    if (!existing) {
      this.sql.exec(
        `INSERT INTO people (uid, name, code, status, muted, hand, updated, guest) VALUES (?, ?, ?, 'pending', 1, 0, ?, ?)`,
        uid,
        name,
        code,
        now,
        guest ? 1 : 0,
      )
    } else {
      const status = existing.status === 'approved' ? 'approved' : 'pending'
      this.sql.exec(
        `UPDATE people SET name = ?, code = ?, status = ?, updated = ?, guest = ? WHERE uid = ?`,
        name,
        code,
        status,
        now,
        guest ? 1 : 0,
        uid,
      )
    }
    return this.person(uid)!
  }

  private socketsOf(uid: string): WebSocket[] {
    return this.ctx.getWebSockets('viewer').filter((ws) => this.att(ws)?.uid === uid)
  }

  private sendMe(ws: WebSocket, p: Person) {
    try {
      ws.send(JSON.stringify({ t: 'me', s: p.status, m: p.muted === 1, h: p.hand }))
    } catch {
      /* closing */
    }
  }

  private sendMeTo(uid: string) {
    const p = this.person(uid)
    if (!p) return
    for (const ws of this.socketsOf(uid)) this.sendMe(ws, p)
  }

  /** Roster for the teacher: waiting requests and admitted students. */
  private sendRoster(to?: WebSocket, closing?: WebSocket) {
    const online = new Map<string, boolean>()
    for (const ws of this.ctx.getWebSockets('viewer')) {
      if (ws === closing || ws.readyState !== WebSocket.OPEN) continue
      const a = this.att(ws)
      if (a) online.set(a.uid, true)
    }
    const p = this.people()
      .filter((x) => x.status === 'approved' || (x.status === 'pending' && online.has(x.uid)))
      .map((x) => ({ u: x.uid, n: x.name, c: x.code, s: x.status, on: online.has(x.uid), m: x.muted === 1, h: x.hand, g: x.guest === 1 }))
    const data = JSON.stringify({ t: 'roster', p })
    for (const ws of to ? [to] : this.ctx.getWebSockets('teacher')) {
      try {
        ws.send(data)
      } catch {
        /* closing */
      }
    }
  }

  /* ───────────── teacher operations ───────────── */

  private handleTeacher(sender: WebSocket, m: Record<string, unknown>) {
    switch (m.t) {
      case 'admit':
      case 'deny':
      case 'remove':
      case 'mute':
      case 'lower':
        return this.handlePeople(m)
      case 'rec': {
        const on = m.on === true
        if (on === this.recording) return
        this.setRecording(on)
        return
      }
      case 'chat':
        return this.handleChat(sender, this.att(sender)!, m.text)
      case 'chatblock': {
        const att = this.att(sender)
        if (!att || att.role !== 'teacher') return
        const u = m.u
        const on = m.on
        if (typeof u !== 'string' || !UID_RE.test(u) || typeof on !== 'boolean') return
        this.chat.setBlocked(u, on)
        const blockFrame = JSON.stringify({ t: 'chatblock', uids: this.chat.blocked() })
        for (const ws of this.ctx.getWebSockets('teacher')) {
          try {
            ws.send(blockFrame)
          } catch {
            /* closing */
          }
        }
        const meFrame = JSON.stringify({ t: 'chatme', blocked: on })
        for (const ws of this.socketsOf(u)) {
          if (this.att(ws)?.ok !== true) continue
          try {
            ws.send(meFrame)
          } catch {
            /* closing */
          }
        }
        return
      }
      case 's0': {
        const s = cleanStroke({ ...m, p: [] }, this.tabs)
        if (!s) return
        this.live.set(s.id, s)
        this.relay(sender, { t: 's0', id: s.id, tab: s.tab, tool: s.tool, c: s.c, w: s.w })
        return
      }
      case 'sp': {
        const s = typeof m.id === 'string' ? this.live.get(m.id) : undefined
        const p = cleanPoints(m.p)
        if (!s || !p || s.p.length + p.length > MAX_POINTS) return
        for (const v of p) s.p.push(v)
        this.relay(sender, { t: 'sp', id: s.id, p })
        return
      }
      case 's1': {
        const s = typeof m.id === 'string' ? this.live.get(m.id) : undefined
        if (!s) return
        this.live.delete(s.id)
        this.relay(sender, { t: 's1', id: s.id })
        if (s.p.length >= 2) this.persistStroke(s)
        return
      }
      case 'add': {
        if (!Array.isArray(m.s) || m.s.length > 2000) return
        const list: Stroke[] = []
        for (const raw of m.s) {
          const s = cleanStroke(raw, this.tabs)
          if (s && s.p.length >= 2) list.push(s)
        }
        if (!list.length) return
        this.relay(sender, { t: 'add', s: list })
        for (const s of list) this.persistStroke(s)
        return
      }
      case 'del': {
        if (!Array.isArray(m.ids) || m.ids.length > 5000) return
        const ids = m.ids.filter((x): x is string => typeof x === 'string' && ID_RE.test(x))
        if (!ids.length) return
        this.relay(sender, { t: 'del', ids })
        for (const id of ids) {
          this.live.delete(id)
          this.sql.exec(`DELETE FROM strokes WHERE id = ?`, id)
        }
        return
      }
      case 'clear': {
        if (typeof m.tab !== 'string' || !this.tabs.has(m.tab)) return
        this.relay(sender, { t: 'clear', tab: m.tab })
        for (const [id, s] of this.live) if (s.tab === m.tab) this.live.delete(id)
        this.sql.exec(`DELETE FROM strokes WHERE tab = ?`, m.tab)
        return
      }
      case 'tab+':
      case 'tabu': {
        const tab = cleanTab(m.tab)
        if (!tab) return
        const exists = this.tabs.has(tab.id)
        if (m.t === 'tab+' && !exists && this.tabs.size >= MAX_TABS) return
        if (m.t === 'tabu' && !exists) return
        this.tabs.set(tab.id, tab)
        if (!exists) this.tabOrder.push(tab.id)
        this.relay(sender, { t: m.t, tab })
        this.saveTabs()
        return
      }
      case 'tab-': {
        if (typeof m.id !== 'string' || !this.tabs.has(m.id)) return
        const id = m.id
        this.relay(sender, { t: 'tab-', id })
        this.tabs.delete(id)
        this.tabOrder = this.tabOrder.filter((x) => x !== id)
        for (const [sid, s] of this.live) if (s.tab === id) this.live.delete(sid)
        this.sql.exec(`DELETE FROM strokes WHERE tab = ?`, id)
        if (this.view?.tab === id) {
          this.view = null
          this.sql.exec(`DELETE FROM meta WHERE k = 'view'`)
        }
        if (this.active === id) this.setActive(this.tabOrder[0] ?? null)
        this.saveTabs()
        return
      }
      case 'act': {
        if (typeof m.id !== 'string' || !this.tabs.has(m.id)) return
        this.relay(sender, { t: 'act', id: m.id })
        this.setActive(m.id)
        return
      }
      case 'page': {
        const tab = typeof m.tab === 'string' ? this.tabs.get(m.tab) : undefined
        const i = m.i
        if (!tab || typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= tab.pages.length) return
        if (typeof m.a !== 'string' || !HASH_RE.test(m.a)) return
        tab.pages[i].a = m.a
        this.relay(sender, { t: 'page', tab: tab.id, i, a: m.a })
        this.saveTabs()
        return
      }
      case 'view': {
        if (typeof m.tab !== 'string' || !this.tabs.has(m.tab)) return
        const r = cleanPoints(m.r)
        if (!r || r.length !== 4) return
        this.view = { tab: m.tab, r }
        this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('view', ?)`, JSON.stringify(this.view))
        this.relay(sender, { t: 'view', tab: m.tab, r })
        return
      }
      case 'ptr': {
        if (m.tab === null) return this.relay(sender, { t: 'ptr', tab: null })
        if (typeof m.tab !== 'string' || !finite(m.x) || !finite(m.y)) return
        this.relay(sender, { t: 'ptr', tab: m.tab, x: Math.round(m.x), y: Math.round(m.y) })
        return
      }
    }
  }

  /* ───────────── chat ───────────── */

  private handleChat(ws: WebSocket, att: Attachment, text: unknown) {
    const r = this.chat.post({ uid: att.uid, role: att.role, name: att.cn || att.name }, text)
    if (!r.ok) {
      try {
        ws.send(JSON.stringify({ t: 'chaterr', code: r.code, retryInMs: r.retryInMs ?? 0 }))
      } catch {
        /* closing */
      }
      return
    }
    // Each admitted receiver gets its own view; ChatCore decides who sees what.
    for (const target of this.ctx.getWebSockets()) {
      const a = this.att(target)
      if (!a || a.ok !== true) continue
      const view = this.chat.viewFor({ uid: a.uid, role: a.role }, r.msg)
      try {
        target.send(JSON.stringify({ t: 'chat', m: view }))
      } catch {
        /* closing */
      }
    }
    this.log('chat.msg', { role: att.role, len: r.msg.text.length })
  }

  /* ───────────── helpers ───────────── */

  private att(ws: WebSocket): Attachment | null {
    let a = this.atts.get(ws)
    if (!a) {
      a = (ws.deserializeAttachment() as Attachment | null) ?? undefined
      if (a) this.atts.set(ws, a)
    }
    return a ?? null
  }

  private setAtt(ws: WebSocket, a: Attachment) {
    ws.serializeAttachment(a)
    this.atts.set(ws, a)
  }

  private teacherOnline() {
    return this.ctx.getWebSockets('teacher').some((s) => s.readyState === WebSocket.OPEN)
  }

  private admittedOnline(closing?: WebSocket) {
    const uids = new Set<string>()
    for (const ws of this.ctx.getWebSockets('viewer')) {
      if (ws === closing || ws.readyState !== WebSocket.OPEN) continue
      const a = this.att(ws)
      if (a?.ok) uids.add(a.uid)
    }
    return uids.size
  }

  private persistStroke(s: Stroke) {
    const count = this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM strokes`).one().n
    if (count >= MAX_STROKES) return
    this.seq += 1
    this.sql.exec(
      `INSERT OR REPLACE INTO strokes (id, tab, seq, data) VALUES (?, ?, ?, ?)`,
      s.id,
      s.tab,
      this.seq,
      JSON.stringify(s),
    )
  }

  private saveTabs() {
    const list = this.tabOrder.map((id) => this.tabs.get(id)).filter(Boolean)
    this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('tabs', ?)`, JSON.stringify(list))
  }

  private setActive(id: string | null) {
    this.active = id
    if (id) this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('active', ?)`, id)
    else this.sql.exec(`DELETE FROM meta WHERE k = 'active'`)
  }

  private setRecording(on: boolean) {
    this.recording = on
    this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('recording', ?)`, on ? '1' : '0')
    this.log('room.recording', { on })
    this.broadcast({ t: 'rec', on })
  }

  private setEnded(v: boolean) {
    this.ended = v
    this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('ended', ?)`, v ? '1' : '0')
  }

  private metaNumber(k: string): number | null {
    const row = this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k = ?`, k).toArray()[0]
    if (!row) return null
    const n = Number(row.v)
    return Number.isFinite(n) && n > 0 ? n : null
  }

  private metaString(k: string): string | null {
    const row = this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k = ?`, k).toArray()[0]
    return row ? row.v : null
  }

  private endRoom(reason: string): Promise<unknown> {
    this.setEnded(true)
    this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES ('endedReason', ?)`, reason)
    this.sql.exec(`DELETE FROM meta WHERE k = 'hostLeftAt'`)
    void this.ctx.storage.deleteAlarm()
    this.live.clear()
    this.chat.clear()
    this.sql.exec(`UPDATE people SET hand = 0, muted = 1`)
    if (this.recording) this.setRecording(false)
    this.broadcast({ t: 'end', reason })
    const closeMsg =
      reason === 'host_absent'
        ? 'Session ended automatically (host away >15 minutes)'
        : 'Session ended'
    for (const ws of this.ctx.getWebSockets('viewer')) {
      try {
        ws.close(4000, closeMsg)
      } catch {
        /* already closed */
      }
    }
    this.sendRoster()
    // Every voice/camera track for everyone stops with the session.
    return this.mediaTask(this.media.endAll(), 'media.end_all')
  }

  private sendInit(ws: WebSocket, role: Role) {
    const tabs = this.tabOrder.map((id) => this.tabs.get(id)).filter(Boolean)
    ws.send(
      JSON.stringify({
        t: 'init',
        role,
        tabs,
        active: this.active,
        view: this.view,
        live: [...this.live.values()],
        teacher: this.teacherOnline(),
        rec: this.recording,
      }),
    )
    // Stream persisted strokes in bounded chunks so one frame never gets huge.
    let batch: string[] = []
    let bytes = 0
    for (const row of this.sql.exec<{ data: string }>(`SELECT data FROM strokes ORDER BY seq`)) {
      batch.push(row.data)
      bytes += row.data.length
      if (bytes >= INIT_CHUNK_BYTES) {
        ws.send(`{"t":"sb","s":[${batch.join(',')}]}`)
        batch = []
        bytes = 0
      }
    }
    if (batch.length) ws.send(`{"t":"sb","s":[${batch.join(',')}]}`)
    ws.send('{"t":"ready"}')
    const att = this.att(ws)
    const viewer = { uid: att?.uid ?? '', role }
    ws.send(JSON.stringify({ t: 'chatlog', m: this.chat.history(viewer) }))
    if (role === 'teacher') ws.send(JSON.stringify({ t: 'chatblock', uids: this.chat.blocked() }))
    else ws.send(JSON.stringify({ t: 'chatme', blocked: this.chat.isBlocked(viewer.uid) }))
  }

  /** Send to the teacher's other tabs and to admitted students (not the sender). */
  private relay(sender: WebSocket, msg: unknown) {
    const data = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === sender) continue
      const a = this.att(ws)
      if (!a?.ok) continue
      try {
        ws.send(data)
      } catch {
        /* closing */
      }
    }
  }

  /** Broadcast to a role; board content only ever reaches admitted students. */
  private broadcast(msg: unknown, tag?: Role) {
    const data = JSON.stringify(msg)
    const t = (msg as { t?: string }).t
    // Waiting students also learn the teacher is online, the session ended, or it is being recorded.
    const toPending = t === 'teacher' || t === 'end' || t === 'rec'
    for (const ws of this.ctx.getWebSockets(tag)) {
      if (!toPending && !this.att(ws)?.ok) continue
      try {
        ws.send(data)
      } catch {
        /* closing */
      }
    }
  }

  private sendPresence(closing?: WebSocket) {
    this.broadcast({ t: 'pres', n: this.admittedOnline(closing) }, 'teacher')
  }
}

/**
 * Live video classes — one Durable Object per teacher (`live-teacher-<id>`),
 * reached only through the Pages API (`/api/live/*`, see functions/api/_live.ts).
 * The heavy lifting is LiveRoomCore (src/live.ts); this wrapper only adapts
 * WebSockets and HTTP to it. Like BoardRoom it has no public route, so the
 * `x-live-*` headers set by the Pages API are trusted.
 *
 * Header contract from Pages: x-live-role (teacher|viewer), x-live-user
 * (the hashed live identity), x-live-name / x-live-alias (URL-encoded,
 * students; the teacher is named through attendees only), and
 * x-live-allow-camera (plan fact for the media authority).
 */
const LIVE_UID_RE = /^[A-Za-z0-9_-]{1,64}$/

export class LiveRoom extends DurableObject<Env> {
  private core: LiveRoomCore

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const sql = ctx.storage.sql
    const sqlLike: SqlLike = {
      exec: <T,>(q: string, ...b: unknown[]) =>
        sql.exec(q, ...(b as SqlStorageValue[])) as unknown as { toArray(): T[] },
    }
    this.core = new LiveRoomCore(sqlLike, env, {
      allSockets: () => [...this.ctx.getWebSockets()],
      log: (ev, data) => this.log(ev, data),
    })
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ka"}', '{"t":"ka"}'))
  }

  private log(ev: string, data: Record<string, unknown> = {}) {
    console.log(JSON.stringify({ ev, live: true, ...data, at: Date.now() }))
  }

  private opResult(r: LiveOpResult): Response {
    return r.ok ? Response.json(r.body) : Response.json({ error: r.error }, { status: r.status })
  }

  private async readBody(request: Request, max = 16_384): Promise<Record<string, unknown>> {
    const text = await request.text()
    if (text.length > max) throw new Error('too_large')
    if (!text) return {}
    const parsed = JSON.parse(text) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const role = request.headers.get('x-live-role')
    const uid = request.headers.get('x-live-user') || ''
    const isTeacher = role === 'teacher'
    const isViewer = role === 'viewer'
    const uidOk = LIVE_UID_RE.test(uid)

    /* ── control socket (push-only; state changes go over HTTPS) ── */
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 })
      if ((!isTeacher && !isViewer) || !uidOk) return new Response('Forbidden', { status: 403 })
      const att: SocketAtt = {
        role: role as 'teacher' | 'viewer',
        uid,
        name: safeHeader(request.headers.get('x-live-name'), 80),
        alias: safeHeader(request.headers.get('x-live-alias'), 32),
      }
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
      this.ctx.acceptWebSocket(server, [att.role])
      server.serializeAttachment(att)
      this.core.handleConnect(server, att)
      this.log('ws.open', { role: att.role, user: uid.slice(0, 8) })
      return new Response(null, { status: 101, webSocket: client })
    }

    /* ── media authority (same ops as the board) ── */
    const mediaMatch = url.pathname.match(/^\/media\/([a-z]{3,10})$/)
    if (mediaMatch) {
      const op = mediaMatch[1]
      if (request.method !== 'POST' && !(request.method === 'GET' && op === 'config'))
        return Response.json({ error: 'Method not allowed.' }, { status: 405 })
      if (op !== 'config' && ((!isTeacher && !isViewer) || !uidOk))
        return Response.json({ error: 'Forbidden.' }, { status: 403 })
      let body: Record<string, unknown> = {}
      if (request.method === 'POST') {
        try {
          body = await this.readBody(request, 160_000)
        } catch (e) {
          return Response.json({ error: e instanceof Error && e.message === 'too_large' ? 'Request too large.' : 'Invalid request.' }, { status: e instanceof Error && e.message === 'too_large' ? 413 : 400 })
        }
      }
      const started = Date.now()
      const result = await this.core.mediaHandle(
        op,
        { uid, role: role as 'teacher' | 'viewer', allowCamera: request.headers.get('x-live-allow-camera') === '1' },
        body,
      )
      if (op !== 'config')
        this.log(`media.${op}`, {
          role,
          user: uid.slice(0, 8),
          purpose: typeof body.purpose === 'string' ? body.purpose : undefined,
          status: result.ok ? (result.status ?? 200) : result.status,
          code: result.ok ? undefined : result.code,
          ms: Date.now() - started,
        })
      return result.ok
        ? Response.json(result.body, { status: result.status ?? 200 })
        : Response.json({ error: result.error, code: result.code }, { status: result.status })
    }

    /* ── teacher operations ── */
    const teacherOps = new Set(['/admit', '/remove', '/mic', '/recording', '/quality', '/end'])
    if (teacherOps.has(url.pathname) && request.method === 'POST') {
      if (!isTeacher || !uidOk) return Response.json({ error: 'Forbidden.' }, { status: 403 })
      let body: Record<string, unknown>
      try {
        body = await this.readBody(request)
      } catch {
        return Response.json({ error: 'Invalid request.' }, { status: 400 })
      }
      const target = typeof body.uid === 'string' && LIVE_UID_RE.test(body.uid) ? body.uid : null
      switch (url.pathname) {
        case '/admit':
          if (!target) return Response.json({ error: 'Choose a student.' }, { status: 400 })
          return this.opResult(
            this.core.admit(
              target,
              typeof body.name === 'string' ? body.name.slice(0, 80) : '',
              typeof body.alias === 'string' ? body.alias.slice(0, 32) : '',
            ),
          )
        case '/remove':
          if (!target) return Response.json({ error: 'Choose a student.' }, { status: 400 })
          return this.opResult(await this.core.remove(target))
        case '/mic':
          if (!target) return Response.json({ error: 'Choose a student.' }, { status: 400 })
          return this.opResult(await this.core.mic(target, body.allowed === true))
        case '/recording':
          return this.opResult(this.core.setRecording(body.on === true))
        case '/quality':
          return this.opResult(this.core.setQuality(typeof body.quality === 'string' ? body.quality : ''))
        case '/end':
          return this.opResult(await this.core.end())
      }
    }

    /* ── student hand-raise (own uid from the header, never the body) ── */
    if (url.pathname === '/hand' && request.method === 'POST') {
      if (!isViewer || !uidOk) return Response.json({ error: 'Forbidden.' }, { status: 403 })
      let body: Record<string, unknown>
      try {
        body = await this.readBody(request)
      } catch {
        return Response.json({ error: 'Invalid request.' }, { status: 400 })
      }
      return this.opResult(this.core.hand(uid, body.up === true))
    }

    if (url.pathname === '/attendees' && request.method === 'GET') {
      if (!isTeacher) return Response.json({ error: 'Forbidden.' }, { status: 403 })
      return Response.json({ attendees: this.core.attendees() })
    }
    if (url.pathname === '/person' && request.method === 'GET') {
      const who = url.searchParams.get('u') || ''
      return Response.json(LIVE_UID_RE.test(who) ? this.core.personStatus(who) : { status: 'none', muted: true })
    }
    if (url.pathname === '/info' && request.method === 'GET') {
      return Response.json(this.core.info())
    }
    return new Response('Not found', { status: 404 })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 4096) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }
    if (msg && typeof msg === 'object') this.core.handleMessage(ws, msg)
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closing')
    } catch {
      /* already closed */
    }
    this.core.handleDisconnect(ws)
  }

  async webSocketError(ws: WebSocket) {
    this.core.handleDisconnect(ws)
  }
}

function safeHeader(v: string | null, max: number) {
  if (!v) return ''
  try {
    return decodeURIComponent(v).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max)
  } catch {
    return ''
  }
}

export default {
  async fetch(): Promise<Response> {
    // No public surface: the Pages API talks to BoardRoom through its binding.
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
