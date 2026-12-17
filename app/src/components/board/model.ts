/**
 * Board state shared by the teacher (writer) and students (viewers).
 *
 * One reducer (`apply`) handles every protocol message, whether it came from
 * the server or was produced locally by the teacher. That keeps the teacher's
 * screen and the students' screens on exactly the same code path.
 *
 * Coordinates are "board units": every page is 1000 units wide and pages are
 * stacked vertically with PAGE_GAP between them.
 */
import type { ChatErrorCode, ChatMessage } from '../chat/types'

export const PAGE_W = 1000
export const PAGE_GAP = 28
export const SLIDE_H = 625 // 16:10 blank pages for whiteboard / graph paper

export type TabKind = 'whiteboard' | 'notes' | 'paper' | 'graph'
export type Tool = 'hand' | 'pen' | 'hl' | 'eraser' | 'laser'

export interface Page {
  w: number
  h: number
  /** Content hash of the page image, or null while it is still uploading. */
  a?: string | null
}

export interface Tab {
  id: string
  kind: TabKind
  title: string
  /** Background pattern for blank pages: none | grid | lines | dots */
  bg?: string
  /** Pattern spacing in board units. */
  gs?: number
  /** Page colour for blank pages (hex). */
  pc?: string
  pages: Page[]
}

export type GridKind = 'none' | 'grid' | 'lines' | 'dots'
export const DEFAULT_GRID = 25

/** Pattern and colour actually used for a tab's pages. */
export function pageStyle(tab: Tab): { color: string; grid: GridKind; size: number; dark: boolean } {
  const blank = tab.kind === 'whiteboard' || tab.kind === 'graph'
  const color = blank && tab.pc ? tab.pc : '#ffffff'
  const grid = (blank ? (tab.bg as GridKind) || (tab.kind === 'graph' ? 'grid' : 'none') : 'none') as GridKind
  return { color, grid, size: tab.gs || DEFAULT_GRID, dark: isDark(color) }
}

export function isDark(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 140
}

/** A student as the teacher sees them (never sent to students). */
export interface RosterEntry {
  u: string
  n: string
  c: string
  /** Joined through an invite link (not enrolled with this teacher). */
  g?: boolean
  s: 'pending' | 'approved'
  on: boolean
  m: boolean
  h: number
}

/** A student's own waiting-room / mic / hand status. */
export interface MyStatus {
  s: 'pending' | 'approved' | 'denied' | 'removed'
  m: boolean
  h: number
}

export interface Stroke {
  id: string
  tab: string
  tool: 'pen' | 'hl'
  c: string
  w: number
  p: number[]
}

export interface ViewMsg {
  tab: string
  r: number[]
}

export interface Pointer {
  tab: string
  x: number
  y: number
  at: number
}

/** Cached geometry for fast culling, hit-testing and drawing. */
export interface StrokeGeom {
  minX: number
  minY: number
  maxX: number
  maxY: number
  path: Path2D | null
  pathLen: number
}

type Msg = Record<string, unknown> & { t: string }
type Listener = () => void
export type BoardEvent =
  | 'tabs'
  | 'strokes'
  | 'live'
  | 'view'
  | 'ptr'
  | 'pres'
  | 'teacher'
  | 'end'
  | 'ready'
  | 'page'
  | 'roster'
  | 'me'
  | 'hand'
  /** Voice/camera changed on the server: re-sync what this client receives. */
  | 'media'
  /** The teacher started or stopped recording the session on their device. */
  | 'rec'
  /** Chat history/messages or block state changed. */
  | 'chat'
  /** The server refused a chat message (too long, throttled, blocked…). */
  | 'chaterr'

const CHAT_KEEP = 200

function parseChatMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.text !== 'string') return null
  if (typeof o.at !== 'number' || !Number.isFinite(o.at)) return null
  if (!o.from || typeof o.from !== 'object') return null
  const f = o.from as Record<string, unknown>
  if (f.role !== 'teacher' && f.role !== 'student') return null
  if (typeof f.name !== 'string') return null
  const msg: ChatMessage = {
    id: o.id,
    at: o.at,
    text: o.text,
    mine: o.mine === true,
    from: { role: f.role, name: f.name },
  }
  if (typeof f.uid === 'string' && f.uid) msg.from.uid = f.uid
  return msg
}

export const uid = (n = 10) => {
  const a = crypto.getRandomValues(new Uint8Array(n))
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
}

export function pageTops(tab: Tab): number[] {
  const tops: number[] = []
  let y = 0
  for (const p of tab.pages) {
    tops.push(y)
    y += p.h + PAGE_GAP
  }
  return tops
}

export function docHeight(tab: Tab): number {
  let y = 0
  for (const p of tab.pages) y += p.h + PAGE_GAP
  return Math.max(0, y - PAGE_GAP)
}

/** Build a smoothed path (quadratic curves through midpoints). */
export function buildPath(p: number[]): Path2D {
  const path = new Path2D()
  const n = p.length / 2
  if (n === 0) return path
  path.moveTo(p[0], p[1])
  if (n === 1) {
    path.lineTo(p[0] + 0.01, p[1])
    return path
  }
  if (n === 2) {
    path.lineTo(p[2], p[3])
    return path
  }
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 2]
    const y = p[i * 2 + 1]
    const mx = (x + p[i * 2 + 2]) / 2
    const my = (y + p[i * 2 + 3]) / 2
    path.quadraticCurveTo(x, y, mx, my)
  }
  path.lineTo(p[p.length - 2], p[p.length - 1])
  return path
}

export function geomOf(s: Stroke, prev?: StrokeGeom): StrokeGeom {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < s.p.length; i += 2) {
    const x = s.p[i]
    const y = s.p[i + 1]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const pad = s.w / 2 + 1
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
    path: prev && prev.pathLen === s.p.length ? prev.path : null,
    pathLen: s.p.length,
  }
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const len = dx * dx + dy * dy
  let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

export function strokeHit(s: Stroke, g: StrokeGeom, x: number, y: number, r: number): boolean {
  if (x < g.minX - r || x > g.maxX + r || y < g.minY - r || y > g.maxY + r) return false
  const reach = r + s.w / 2
  const p = s.p
  if (p.length === 2) return Math.hypot(p[0] - x, p[1] - y) <= reach
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (distToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= reach) return true
  }
  return false
}

export class BoardModel {
  role: 'teacher' | 'viewer'
  tabs: Tab[] = []
  active: string | null = null
  /** Committed strokes, per tab, in draw order. */
  strokes = new Map<string, Stroke[]>()
  geom = new Map<string, StrokeGeom>()
  /** Strokes being drawn right now (local or remote). */
  live = new Map<string, Stroke>()
  teacherView: ViewMsg | null = null
  pointer: Pointer | null = null
  viewers = 0
  teacherOnline = false
  ended = false
  roster: RosterEntry[] = []
  me: MyStatus | null = null
  /** Most recent hand event (teacher): who raised/lowered. */
  lastHand: { u: string; n: string; up: boolean } | null = null
  ready = false
  /** The teacher is recording this session (students are always told). */
  recording = false
  /** In-session chat, already shaped for this viewer by the server. */
  chat: ChatMessage[] = []
  /** Teacher only: user ids the teacher blocked from chatting. */
  chatBlocked = new Set<string>()
  /** This student is blocked from chatting in this session. */
  chatMeBlocked = false
  chatError: { code: ChatErrorCode; retryInMs: number; at: number } | null = null
  /** What caused the last 'chat' event (history vs one new message). */
  chatEvent: 'log' | 'msg' | 'meta' = 'meta'
  /** hash → local object URL for pages the teacher rendered on this device. */
  localAssets = new Map<string, string>()

  private listeners = new Map<BoardEvent, Set<Listener>>()

  constructor(role: 'teacher' | 'viewer') {
    this.role = role
  }

  on(ev: BoardEvent, fn: Listener) {
    let set = this.listeners.get(ev)
    if (!set) this.listeners.set(ev, (set = new Set()))
    set.add(fn)
    return () => set!.delete(fn)
  }

  emit(ev: BoardEvent) {
    this.listeners.get(ev)?.forEach((fn) => fn())
  }

  tab(id: string | null | undefined): Tab | undefined {
    return id ? this.tabs.find((t) => t.id === id) : undefined
  }

  tabStrokes(tab: string): Stroke[] {
    let list = this.strokes.get(tab)
    if (!list) this.strokes.set(tab, (list = []))
    return list
  }

  findStroke(id: string): Stroke | undefined {
    for (const list of this.strokes.values()) {
      const s = list.find((x) => x.id === id)
      if (s) return s
    }
    return undefined
  }

  private commit(s: Stroke) {
    const list = this.tabStrokes(s.tab)
    const i = list.findIndex((x) => x.id === s.id)
    if (i >= 0) list[i] = s
    else list.push(s)
    this.geom.set(s.id, geomOf(s))
  }

  /** Apply one protocol message and notify listeners. */
  apply(m: Msg): void {
    switch (m.t) {
      case 'init': {
        this.tabs = (m.tabs as Tab[]) || []
        this.active = (m.active as string) || this.tabs[0]?.id || null
        this.teacherView = (m.view as ViewMsg) || null
        this.teacherOnline = !!m.teacher
        this.recording = m.rec === true
        this.emit('rec')
        this.strokes.clear()
        this.geom.clear()
        this.live.clear()
        for (const s of (m.live as Stroke[]) || []) this.live.set(s.id, s)
        this.ready = false
        this.ended = false
        this.emit('tabs')
        this.emit('strokes')
        this.emit('live')
        this.emit('teacher')
        this.emit('view')
        return
      }
      case 'sb': {
        for (const s of (m.s as Stroke[]) || []) this.commit(s)
        this.emit('strokes')
        return
      }
      case 'ready': {
        this.ready = true
        this.emit('ready')
        this.emit('strokes')
        return
      }
      case 's0': {
        const s: Stroke = {
          id: m.id as string,
          tab: m.tab as string,
          tool: m.tool as Stroke['tool'],
          c: m.c as string,
          w: m.w as number,
          p: [],
        }
        this.live.set(s.id, s)
        this.emit('live')
        return
      }
      case 'sp': {
        const s = this.live.get(m.id as string)
        if (!s) return
        for (const v of m.p as number[]) s.p.push(v)
        this.emit('live')
        return
      }
      case 's1': {
        const s = this.live.get(m.id as string)
        if (!s) return
        this.live.delete(s.id)
        if (s.p.length >= 2) {
          this.commit(s)
          this.emit('strokes')
        }
        this.emit('live')
        return
      }
      case 'add': {
        for (const s of (m.s as Stroke[]) || []) this.commit(s)
        this.emit('strokes')
        return
      }
      case 'del': {
        const ids = new Set(m.ids as string[])
        for (const [tab, list] of this.strokes) {
          if (list.some((s) => ids.has(s.id)))
            this.strokes.set(
              tab,
              list.filter((s) => !ids.has(s.id)),
            )
        }
        for (const id of ids) {
          this.geom.delete(id)
          this.live.delete(id)
        }
        this.emit('strokes')
        return
      }
      case 'clear': {
        const tab = m.tab as string
        for (const s of this.strokes.get(tab) || []) this.geom.delete(s.id)
        this.strokes.set(tab, [])
        this.emit('strokes')
        return
      }
      case 'tab+':
      case 'tabu': {
        const tab = m.tab as Tab
        const i = this.tabs.findIndex((t) => t.id === tab.id)
        if (i >= 0) this.tabs = this.tabs.map((t) => (t.id === tab.id ? tab : t))
        else this.tabs = [...this.tabs, tab]
        if (!this.active) this.active = tab.id
        this.emit('tabs')
        this.emit('strokes')
        return
      }
      case 'tab-': {
        const id = m.id as string
        this.tabs = this.tabs.filter((t) => t.id !== id)
        for (const s of this.strokes.get(id) || []) this.geom.delete(s.id)
        this.strokes.delete(id)
        if (this.active === id) this.active = this.tabs[0]?.id ?? null
        this.emit('tabs')
        this.emit('strokes')
        return
      }
      case 'act': {
        this.active = m.id as string
        this.emit('tabs')
        this.emit('strokes')
        return
      }
      case 'page': {
        const tab = this.tab(m.tab as string)
        const i = m.i as number
        if (!tab || !tab.pages[i]) return
        const pages = tab.pages.slice()
        pages[i] = { ...pages[i], a: m.a as string }
        this.tabs = this.tabs.map((t) => (t.id === tab.id ? { ...t, pages } : t))
        this.emit('page')
        this.emit('strokes')
        return
      }
      case 'view': {
        this.teacherView = { tab: m.tab as string, r: m.r as number[] }
        this.emit('view')
        return
      }
      case 'ptr': {
        this.pointer = m.tab ? { tab: m.tab as string, x: m.x as number, y: m.y as number, at: performance.now() } : null
        this.emit('ptr')
        return
      }
      case 'pres': {
        this.viewers = m.n as number
        this.emit('pres')
        return
      }
      case 'teacher': {
        this.teacherOnline = !!m.on
        this.emit('teacher')
        return
      }
      case 'roster': {
        this.roster = (m.p as RosterEntry[]) || []
        this.emit('roster')
        return
      }
      case 'me': {
        this.me = { s: m.s as MyStatus['s'], m: !!m.m, h: Number(m.h) || 0 }
        this.emit('me')
        return
      }
      case 'wait': {
        this.ready = false
        this.emit('me')
        return
      }
      case 'hand': {
        this.lastHand = { u: m.u as string, n: m.n as string, up: !!m.up }
        this.emit('hand')
        return
      }
      case 'end': {
        this.ended = true
        this.emit('end')
        return
      }
      case 'media': {
        this.emit('media')
        return
      }
      case 'rec': {
        this.recording = m.on === true
        this.emit('rec')
        return
      }
      case 'chatlog': {
        const raw = Array.isArray(m.m) ? m.m : []
        this.chat = raw
          .map(parseChatMessage)
          .filter((x): x is ChatMessage => !!x)
          .slice(-CHAT_KEEP)
        this.chatEvent = 'log'
        this.emit('chat')
        return
      }
      case 'chat': {
        const msg = parseChatMessage(m.m)
        if (!msg) return
        this.chat = [...this.chat, msg].slice(-CHAT_KEEP)
        this.chatEvent = 'msg'
        this.emit('chat')
        return
      }
      case 'chatblock': {
        const uids = Array.isArray(m.uids) ? m.uids.filter((x): x is string => typeof x === 'string') : []
        this.chatBlocked = new Set(uids)
        this.chatEvent = 'meta'
        this.emit('chat')
        return
      }
      case 'chatme': {
        this.chatMeBlocked = m.blocked === true
        this.chatEvent = 'meta'
        this.emit('chat')
        return
      }
      case 'chaterr': {
        const code = m.code
        if (code !== 'empty' && code !== 'too_long' && code !== 'throttled' && code !== 'blocked') return
        const retry = typeof m.retryInMs === 'number' && Number.isFinite(m.retryInMs) ? Math.max(0, m.retryInMs) : 0
        this.chatError = { code: code as ChatErrorCode, retryInMs: retry, at: Date.now() }
        this.emit('chaterr')
        return
      }
    }
  }
}
