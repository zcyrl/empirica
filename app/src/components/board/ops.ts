/**
 * Teacher-side operations: apply locally first (zero-latency for the teacher),
 * then send to the relay. Keeps a per-tab undo/redo history.
 * Stroke points are batched every 40 ms so the Durable Object receives far fewer messages.
 */
import type { BoardModel, Stroke } from './model'
import type { BoardSocket } from './socket'

type Msg = Record<string, unknown> & { t: string }
type Entry = { kind: 'add' | 'del'; strokes: Stroke[] }

const HISTORY = 200
const MAX_BATCH = 300

/** Timer functions BoardOps uses (injectable for tests; defaults to window/global timers). */
export interface BoardTimers {
  setTimeout(fn: () => void, ms: number): number
  clearTimeout(id: number): void
  setInterval(fn: () => void, ms: number): number
  clearInterval(id: number): void
}
export interface BoardOpsOptions {
  /** How long stroke points wait before being sent together (default 40 ms). */
  batchMs?: number
  /** While a stroke is open and nothing was sent for this long, send a ping (default 4000 ms). */
  awakeMs?: number
  timers?: BoardTimers
  /** Monotonic clock in ms; must match `performance.now()` because the ping's `n` is echoed back in `pong` and the socket measures RTT from it. */
  now?: () => number
}

const defaultTimers: BoardTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms) as unknown as number,
  clearTimeout: (id) => globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms) as unknown as number,
  clearInterval: (id) => globalThis.clearInterval(id as unknown as ReturnType<typeof setInterval>),
}

export class BoardOps {
  private history = new Map<string, { undo: Entry[]; redo: Entry[] }>()
  private listeners = new Set<() => void>()
  private readonly batchMs: number
  private readonly awakeMs: number
  private readonly timers: BoardTimers
  private readonly now: () => number
  private queuedId: string | null = null
  private queued: number[] = []
  private batchTimer: number | null = null
  private openStroke: string | null = null
  private lastSentAt = 0
  private awakeTimer: number | null = null
  readonly model: BoardModel
  readonly socket: BoardSocket

  constructor(model: BoardModel, socket: BoardSocket, opts: BoardOpsOptions = {}) {
    this.model = model
    this.socket = socket
    this.batchMs = opts.batchMs ?? 40
    this.awakeMs = opts.awakeMs ?? 4000
    this.timers = opts.timers ?? defaultTimers
    this.now = opts.now ?? (() => globalThis.performance.now())
  }

  private send(m: Msg, opts?: { volatile?: boolean; local?: boolean }) {
    this.socket.send(m, opts)
    this.lastSentAt = this.now()
  }

  points(id: string, p: number[]) {
    if (p.length === 0) return
    this.model.apply({ t: 'sp', id, p })
    if (this.queuedId !== null && this.queuedId !== id) this.flush()
    this.queuedId = id
    for (const n of p) this.queued.push(n)
    if (this.queued.length >= MAX_BATCH) {
      this.flush()
      return
    }
    if (this.batchTimer === null) {
      this.batchTimer = this.timers.setTimeout(() => {
        this.batchTimer = null
        this.flush()
      }, this.batchMs)
    }
  }

  flush() {
    if (this.batchTimer !== null) {
      this.timers.clearTimeout(this.batchTimer)
      this.batchTimer = null
    }
    if (this.queued.length === 0) return
    const m = { t: 'sp', id: this.queuedId, p: this.queued }
    this.queued = []
    this.queuedId = null
    this.send(m)
  }

  private startAwake() {
    if (this.awakeTimer !== null) return
    this.awakeTimer = this.timers.setInterval(() => {
      if (this.openStroke && this.now() - this.lastSentAt >= this.awakeMs) {
        this.send({ t: 'ping', n: this.now() }, { volatile: true })
      }
    }, this.awakeMs)
  }

  private stopAwake() {
    if (this.awakeTimer === null) return
    this.timers.clearInterval(this.awakeTimer)
    this.awakeTimer = null
  }

  op(m: Msg, opts?: { volatile?: boolean; local?: boolean }) {
    this.flush()
    if (opts?.local !== false) this.model.apply(m)
    this.send(m, opts)
    if (m.t === 's0' && typeof m.id === 'string') {
      this.openStroke = m.id
      this.startAwake()
    } else if (
      (m.t === 's1' && m.id === this.openStroke) ||
      (m.t === 'del' && Array.isArray(m.ids) && m.ids.includes(this.openStroke))
    ) {
      this.openStroke = null
      this.stopAwake()
    }
  }

  dispose() {
    this.flush()
    if (this.batchTimer !== null) {
      this.timers.clearTimeout(this.batchTimer)
      this.batchTimer = null
    }
    this.stopAwake()
    this.openStroke = null
  }

  onHistory(fn: () => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private h(tab: string) {
    let h = this.history.get(tab)
    if (!h) this.history.set(tab, (h = { undo: [], redo: [] }))
    return h
  }

  record(tab: string, entry: Entry) {
    if (!entry.strokes.length) return
    const h = this.h(tab)
    h.undo.push(entry)
    if (h.undo.length > HISTORY) h.undo.shift()
    h.redo = []
    this.listeners.forEach((fn) => fn())
  }

  canUndo(tab: string | null) {
    return !!tab && this.h(tab).undo.length > 0
  }

  canRedo(tab: string | null) {
    return !!tab && this.h(tab).redo.length > 0
  }

  private run(entry: Entry, reverse: boolean) {
    const add = (entry.kind === 'add') !== reverse
    if (add) this.op({ t: 'add', s: entry.strokes })
    else this.op({ t: 'del', ids: entry.strokes.map((s) => s.id) })
  }

  undo(tab: string | null) {
    if (!tab) return
    const h = this.h(tab)
    const e = h.undo.pop()
    if (!e) return
    this.run(e, true)
    h.redo.push(e)
    this.listeners.forEach((fn) => fn())
  }

  redo(tab: string | null) {
    if (!tab) return
    const h = this.h(tab)
    const e = h.redo.pop()
    if (!e) return
    this.run(e, false)
    h.undo.push(e)
    this.listeners.forEach((fn) => fn())
  }

  clearTab(tab: string) {
    const strokes = this.model.strokes.get(tab) || []
    if (!strokes.length) return
    this.record(tab, { kind: 'del', strokes: strokes.slice() })
    this.op({ t: 'clear', tab })
  }

  dropHistory(tab: string) {
    this.history.delete(tab)
  }
}
