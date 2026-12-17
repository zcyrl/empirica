/**
 * BoardOps stroke batching (Stage 1 of the usage plan).
 *
 *   node --test app/tests/board-ops.test.ts
 *
 * The teacher's ink is applied locally at once, but stroke points (`sp`) are
 * sent to the board room in batches, so the Durable Object receives a few
 * messages per second instead of one per pointer move. Any other operation
 * flushes queued points first, so the order the room sees never changes.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoardOps, type BoardTimers } from '../src/components/board/ops.ts'

type Msg = Record<string, unknown> & { t: string }

/** Deterministic fake clock implementing BoardTimers. */
class FakeClock implements BoardTimers {
  now = 0
  private seq = 0
  private tasks = new Map<number, { at: number; fn: () => void; every: number | null }>()
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.seq
    this.tasks.set(id, { at: this.now + ms, fn, every: null })
    return id
  }
  clearTimeout(id: number) {
    this.tasks.delete(id)
  }
  setInterval(fn: () => void, ms: number) {
    const id = ++this.seq
    this.tasks.set(id, { at: this.now + ms, fn, every: ms })
    return id
  }
  clearInterval(id: number) {
    this.tasks.delete(id)
  }
  pending() {
    return this.tasks.size
  }
  advance(ms: number) {
    const end = this.now + ms
    for (;;) {
      let next: [number, { at: number; fn: () => void; every: number | null }] | null = null
      for (const e of this.tasks) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e
      if (!next) break
      const [id, t] = next
      this.now = t.at
      if (t.every === null) this.tasks.delete(id)
      else t.at += t.every
      t.fn()
    }
    this.now = end
  }
}

function setup(opts: { batchMs?: number; awakeMs?: number } = {}) {
  const applied: Msg[] = []
  const sent: { m: Msg; volatile: boolean }[] = []
  const model = { apply: (m: Msg) => void applied.push(m), strokes: new Map() }
  const socket = { send: (m: Msg, o?: { volatile?: boolean }) => void sent.push({ m, volatile: !!o?.volatile }) }
  const clock = new FakeClock()
  const ops = new BoardOps(model as never, socket as never, {
    timers: clock,
    now: () => clock.now,
    ...(opts.batchMs !== undefined ? { batchMs: opts.batchMs } : {}),
    ...(opts.awakeMs !== undefined ? { awakeMs: opts.awakeMs } : {}),
  })
  const types = () => sent.map((s) => s.m.t)
  return { ops, applied, sent, clock, types }
}

test('points are drawn locally at once but sent as one batch after 40 ms', () => {
  const t = setup()
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.points('a', [1, 1])
  t.ops.points('a', [2, 2, 3, 3])
  // Local model already has every point.
  assert.deepEqual(
    t.applied.filter((m) => m.t === 'sp').map((m) => m.p),
    [
      [1, 1],
      [2, 2, 3, 3],
    ],
  )
  // Nothing but s0 has gone out yet.
  assert.deepEqual(t.types(), ['s0'])
  t.clock.advance(39)
  assert.deepEqual(t.types(), ['s0'])
  t.clock.advance(1)
  assert.deepEqual(t.types(), ['s0', 'sp'])
  assert.deepEqual(t.sent[1].m, { t: 'sp', id: 'a', p: [1, 1, 2, 2, 3, 3] })
  assert.equal(t.sent[1].volatile, false, 'stroke points must survive a reconnect (never volatile)')
})

test('the default batch interval is 40 ms and can be changed', () => {
  const t = setup({ batchMs: 100 })
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.points('a', [1, 1])
  t.clock.advance(99)
  assert.deepEqual(t.types(), ['s0'])
  t.clock.advance(1)
  assert.deepEqual(t.types(), ['s0', 'sp'])
})

test('any other operation flushes queued points first, so order never changes', () => {
  const t = setup()
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.points('a', [1, 1, 2, 2])
  t.ops.op({ t: 's1', id: 'a' })
  assert.deepEqual(t.types(), ['s0', 'sp', 's1'])
  assert.deepEqual(t.sent[1].m, { t: 'sp', id: 'a', p: [1, 1, 2, 2] })
  // The flushed batch is not sent a second time by the old timer.
  t.clock.advance(1000)
  assert.deepEqual(t.types(), ['s0', 'sp', 's1'])
})

test('volatile messages (laser pointer) also flush queued points first', () => {
  const t = setup()
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.points('a', [5, 5])
  t.ops.op({ t: 'ptr', tab: 'T', x: 1, y: 1 }, { volatile: true, local: false })
  assert.deepEqual(t.types(), ['s0', 'sp', 'ptr'])
  assert.equal(t.sent[2].volatile, true)
  // local:false is still honoured: the pointer was not applied to the model.
  assert.equal(t.applied.filter((m) => m.t === 'ptr').length, 0)
})

test('points for a different stroke flush the previous stroke first', () => {
  const t = setup()
  t.ops.points('a', [1, 1])
  t.ops.points('b', [9, 9])
  assert.deepEqual(t.sent.map((s) => s.m), [{ t: 'sp', id: 'a', p: [1, 1] }])
  t.clock.advance(40)
  assert.deepEqual(
    t.sent.map((s) => s.m),
    [
      { t: 'sp', id: 'a', p: [1, 1] },
      { t: 'sp', id: 'b', p: [9, 9] },
    ],
  )
})

test('a large batch is sent at once instead of waiting (300 numbers)', () => {
  const t = setup()
  const big = Array.from({ length: 300 }, (_, i) => i)
  t.ops.points('a', big)
  assert.equal(t.sent.length, 1)
  assert.deepEqual(t.sent[0].m, { t: 'sp', id: 'a', p: big })
  t.clock.advance(1000)
  assert.equal(t.sent.length, 1)
})

test('flush() sends right away and dispose() flushes and stops every timer', () => {
  const t = setup()
  t.ops.points('a', [1, 1])
  t.ops.flush()
  assert.deepEqual(t.types(), ['sp'])
  t.ops.flush() // nothing queued: no empty message
  assert.deepEqual(t.types(), ['sp'])
  t.ops.op({ t: 's0', id: 'b', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.points('b', [2, 2])
  t.ops.dispose()
  assert.deepEqual(t.types(), ['sp', 's0', 'sp'])
  assert.equal(t.clock.pending(), 0, 'no timers left after dispose')
  t.clock.advance(60_000)
  assert.deepEqual(t.types(), ['sp', 's0', 'sp'])
})

test('empty point lists are ignored', () => {
  const t = setup()
  t.ops.points('a', [])
  t.clock.advance(100)
  assert.equal(t.sent.length, 0)
  assert.equal(t.applied.length, 0)
})

test('while a stroke is open and quiet, a ping keeps the room awake every 4 s', () => {
  const t = setup()
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.clock.advance(3999)
  assert.deepEqual(t.types(), ['s0'])
  t.clock.advance(1)
  assert.deepEqual(t.types(), ['s0', 'ping'])
  const ping = t.sent[1]
  assert.equal(ping.volatile, true)
  assert.equal(typeof ping.m.n, 'number')
  t.clock.advance(4000)
  assert.deepEqual(t.types(), ['s0', 'ping', 'ping'])
  // Closing the stroke stops the keep-awake pings.
  t.ops.op({ t: 's1', id: 'a' })
  t.clock.advance(20_000)
  assert.deepEqual(t.types(), ['s0', 'ping', 'ping', 's1'])
})

test('no keep-awake ping while ink is flowing, and none without an open stroke', () => {
  const t = setup()
  t.clock.advance(20_000)
  assert.equal(t.sent.length, 0, 'idle board: no pings at all')
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  for (let i = 0; i < 200; i++) {
    t.ops.points('a', [i, i])
    t.clock.advance(50)
  }
  assert.equal(t.types().filter((x) => x === 'ping').length, 0)
})

test('deleting the open stroke (cancel) also stops the keep-awake pings', () => {
  const t = setup()
  t.ops.op({ t: 's0', id: 'a', tab: 'T', tool: 'pen', c: '#000000', w: 2 })
  t.ops.op({ t: 'del', ids: ['a'] })
  t.clock.advance(20_000)
  assert.deepEqual(t.types(), ['s0', 'del'])
})
