/**
 * WebSocket link to the board's Durable Object.
 *
 * - Reconnects with backoff; the server re-sends the full state on connect.
 * - The teacher's messages sent while offline are queued and replayed after
 *   the fresh state arrives, so nothing drawn during a blip is lost.
 * - Measures round-trip time with the keepalive, which Cloudflare answers at the
 *   edge without waking the board room.
 */
import type { BoardModel } from './model'

export type LinkStatus = 'connecting' | 'open' | 'closed' | 'ended' | 'denied'

type Msg = Record<string, unknown> & { t: string }

export class BoardSocket {
  status: LinkStatus = 'connecting'
  rtt: number | null = null
  capNotice: string | null = null
  private ws: WebSocket | null = null
  private queue: string[] = []
  private retry = 0
  private stopped = false
  private denied = false
  private timers: number[] = []
  private reconnectTimer: number | null = null
  private kaSentAt: number | null = null
  private listeners = new Set<() => void>()
  private readonly url: string
  private readonly model: BoardModel

  constructor(boardId: number, model: BoardModel) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    this.url = `${proto}://${location.host}/api/boards/${boardId}/ws`
    this.model = model
  }

  onChange(fn: () => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private setStatus(s: LinkStatus) {
    this.status = s
    this.listeners.forEach((fn) => fn())
  }

  start() {
    this.stopped = false
    this.connect()
    // Keepalive answered at the edge; also used to measure RTT without waking the object.
    this.timers.push(window.setInterval(() => this.probe(), 20000))
  }

  stop() {
    this.stopped = true
    this.timers.forEach((t) => clearInterval(t))
    this.timers = []
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.ws?.close(1000, 'leaving')
    this.ws = null
  }

  private connect() {
    if (this.stopped) return
    this.setStatus('connecting')
    this.kaSentAt = null
    const ws = new WebSocket(this.url)
    this.ws = ws
    let gotInit = false
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return
      let m: Msg
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      if (m.t === 'pong') {
        const sent = Number(m.n)
        if (Number.isFinite(sent)) {
          this.rtt = Math.round(performance.now() - sent)
          this.listeners.forEach((fn) => fn())
        }
        return
      }
      if (m.t === 'ka') {
        if (this.kaSentAt !== null) {
          this.rtt = Math.round(performance.now() - this.kaSentAt)
          this.kaSentAt = null
          this.listeners.forEach((fn) => fn())
        }
        return
      }
      if (m.t === 'cap') {
        const cap = Number(m.maxStudents)
        this.capNotice = Number.isFinite(cap) && cap > 0
          ? `Board student limit reached (max ${cap} admitted students on this plan).`
          : 'Board student limit reached for this plan.'
        this.listeners.forEach((fn) => fn())
        return
      }
      this.model.apply(m)
      if (m.t === 'init') {
        gotInit = true
        this.retry = 0
        this.setStatus('open')
        // Replay whatever the teacher did while disconnected.
        const pending = this.queue
        this.queue = []
        for (const raw of pending) {
          this.model.apply(JSON.parse(raw))
          ws.send(raw)
        }
        this.probe()
      }
      if (m.t === 'end') this.setStatus('ended')
      // Declined or removed by the teacher: stop here until the student asks again.
      if (m.t === 'me' && (m.s === 'denied' || m.s === 'removed')) {
        this.denied = true
        this.setStatus('denied')
      }
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      this.ws = null
      if (e.code === 4000 || this.model.ended) return this.setStatus('ended')
      if (e.code === 4001 || e.code === 4002 || this.denied) return this.setStatus('denied')
      if (this.stopped) return
      // A refused upgrade (403/409) closes before init; retry slowly.
      this.setStatus('closed')
      const delay = Math.min(5000, 300 * 2 ** this.retry) * (gotInit ? 1 : 1.5)
      this.retry += 1
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay)
    }
  }

  /** Ask again after being declined/removed (opens a fresh request). */
  askAgain() {
    this.denied = false
    this.model.me = null
    this.ws?.close(1000, 'retry')
    this.ws = null
    this.connect()
  }

  private probe() {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    if (this.kaSentAt !== null) {
      if (performance.now() - this.kaSentAt <= 20000) return
      this.kaSentAt = null
    }
    this.kaSentAt = performance.now()
    this.ws.send('{"t":"ka"}')
  }

  /**
   * Send a teacher operation. It is applied locally first by the caller, so
   * the teacher never waits on the network. While offline it is queued.
   */
  send(m: Msg, opts: { volatile?: boolean } = {}) {
    const raw = JSON.stringify(m)
    if (this.ws?.readyState === WebSocket.OPEN && this.status === 'open') this.ws.send(raw)
    else if (!opts.volatile) this.queue.push(raw)
  }
}
