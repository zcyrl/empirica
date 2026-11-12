/**
 * Teacher-side operations: apply locally first (zero-latency for the teacher),
 * then send to the relay. Keeps a per-tab undo/redo history.
 */
import type { BoardModel, Stroke } from './model'
import type { BoardSocket } from './socket'

type Msg = Record<string, unknown> & { t: string }
type Entry = { kind: 'add' | 'del'; strokes: Stroke[] }

const HISTORY = 200

export class BoardOps {
  private history = new Map<string, { undo: Entry[]; redo: Entry[] }>()
  private listeners = new Set<() => void>()
  readonly model: BoardModel
  readonly socket: BoardSocket

  constructor(model: BoardModel, socket: BoardSocket) {
    this.model = model
    this.socket = socket
  }

  op(m: Msg, opts?: { volatile?: boolean; local?: boolean }) {
    if (opts?.local !== false) this.model.apply(m)
    this.socket.send(m, opts)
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
