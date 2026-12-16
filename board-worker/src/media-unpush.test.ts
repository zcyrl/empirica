/**
 * Turning a device off (unpush) must answer at once and must not hold the
 * listeners' sessions while the SFU is slow to close tracks.
 *
 *   node --test board-worker/src/media-unpush.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { BoardMedia, type Caller, type MediaResult, type Purpose } from './media.ts'

const ENV = { CF_REALTIME_APP_ID: 'app123', CF_REALTIME_APP_TOKEN: 'secret-token' }
const offer = (kind: 'audio' | 'video', mid = '0') =>
  `v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=${kind} 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:${mid}\r\na=sendonly\r\n`
const ANSWER = 'v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'

/** Fake SFU whose `/tracks/close` can be held open; honours AbortSignal like fetch. */
class SlowCloseSfu {
  closes: { sid: string; mids: string[] }[] = []
  private n = 0
  private mid = 0
  /** While set, close calls wait for release() (or their abort signal). */
  private hold: Promise<void> | null = null
  private releaseHold: (() => void) | null = null

  block() {
    this.hold = new Promise((r) => (this.releaseHold = r))
  }
  release() {
    this.releaseHold?.()
    this.hold = null
  }

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url)
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    const m = u.pathname.match(/^\/v1\/apps\/([^/]+)\/sessions\/(new|[^/]+)(\/.*)?$/)
    if (!m) return Response.json({ errorCode: 'not_found' }, { status: 404 })
    if (m[2] === 'new') return Response.json({ sessionId: `sess${String(++this.n).padStart(8, '0')}` }, { status: 201 })
    const sid = m[2]
    const op = m[3] || ''
    if (op === '/tracks/new') {
      const tracks = (body?.tracks as Record<string, unknown>[]) || []
      if (tracks[0]?.location === 'local')
        return Response.json({
          sessionDescription: { type: 'answer', sdp: ANSWER },
          tracks: tracks.map((t) => ({ mid: t.mid, trackName: t.trackName })),
        })
      return Response.json({
        requiresImmediateRenegotiation: true,
        sessionDescription: { type: 'offer', sdp: ANSWER },
        tracks: tracks.map((t) => ({ sessionId: t.sessionId, trackName: t.trackName, mid: `r${++this.mid}` })),
      })
    }
    if (op === '/tracks/close') {
      this.closes.push({ sid, mids: ((body?.tracks as { mid: string }[]) || []).map((t) => t.mid) })
      if (this.hold) {
        const signal = init.signal
        await new Promise<void>((resolve, reject) => {
          if (signal?.aborted) return reject(signal.reason)
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
          void this.hold!.then(resolve)
        })
      }
      return Response.json({ requiresImmediateRenegotiation: false, tracks: [] })
    }
    if (op === '/renegotiate') return Response.json({})
    if (op === '') return Response.json({ tracks: [] })
    return Response.json({ errorCode: 'not_found' }, { status: 404 })
  }
}

interface Opts {
  defer?: boolean
  closeTimeoutMs?: number
}

function setup(o: Opts = {}) {
  const db = new DatabaseSync(':memory:')
  const sql = {
    exec<T>(q: string, ...b: unknown[]) {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  }
  const people = new Map<string, { status: string; muted: boolean }>()
  const online = new Set<string>()
  const nudges: string[] = []
  const deferred: { p: Promise<unknown>; label: string }[] = []
  const logs: { ev: string; fields: Record<string, unknown> }[] = []
  const sfu = new SlowCloseSfu()
  const media = new BoardMedia(
    sql,
    ENV,
    {
      person: (uid) => people.get(uid) ?? null,
      online: (uid) => online.has(uid),
      ended: () => false,
      nudge: (t) => nudges.push(t),
    },
    {
      fetch: sfu.fetch,
      ...(o.defer ? { defer: (p: Promise<unknown>, label: string) => void deferred.push({ p, label }) } : {}),
      log: (ev: string, fields: Record<string, unknown>) => void logs.push({ ev, fields }),
      ...(o.closeTimeoutMs !== undefined ? { closeTimeoutMs: o.closeTimeoutMs } : {}),
    },
  )
  const teacher: Caller = { uid: 'teacher-1', role: 'teacher', allowCamera: true }
  const student = (uid: string): Caller => ({ uid, role: 'viewer', allowCamera: true })
  const admit = (uid: string, muted = true) => {
    people.set(uid, { status: 'approved', muted })
    online.add(uid)
  }
  const rows = (q: string, ...b: unknown[]) => sql.exec<Record<string, unknown>>(q, ...b).toArray()
  return { media, sfu, nudges, deferred, logs, teacher, student, admit, rows }
}

const ok = (r: MediaResult) => {
  if (!r.ok) assert.fail(`expected ok, got ${r.status} ${r.error}`)
  return r.body
}
async function session(t: { media: BoardMedia }, c: Caller, purpose: Purpose) {
  return ok(await t.media.handle('session', c, { purpose })).sessionId as string
}
async function publish(t: { media: BoardMedia }, c: Caller, purpose: 'mic' | 'cam') {
  const sid = await session(t, c, purpose)
  ok(await t.media.handle('push', c, { sessionId: sid, mid: '0', sdp: offer(purpose === 'mic' ? 'audio' : 'video') }))
  return sid
}
/** Resolves with the value, or rejects if it takes longer than `ms`. */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms))),
  ])
}

test('with a defer hook, unpush answers before the SFU finishes closing', async () => {
  const t = setup({ defer: true })
  t.admit('a', true)
  const mic = await publish(t, t.teacher, 'mic')
  const aRecv = await session(t, t.student('a'), 'recv')
  const pulled = ok(await t.media.handle('pull', t.student('a'), { sessionId: aRecv }))
  assert.equal((pulled.tracks as unknown[]).length, 1)
  t.nudges.length = 0

  t.sfu.block()
  ok(await within(t.media.handle('unpush', t.teacher, { sessionId: mic }), 300, 'unpush'))

  // State is forgotten and listeners are told before the SFU answers.
  assert.equal(t.rows(`SELECT * FROM media_sessions WHERE sid = ?`, mic).length, 0)
  assert.equal(t.rows(`SELECT * FROM media_pubs WHERE sid = ?`, mic).length, 0)
  assert.equal(t.rows(`SELECT * FROM media_pulls WHERE src_sid = ?`, mic).length, 0)
  assert.ok(t.nudges.includes('students'))
  assert.ok(t.deferred.length >= 1, 'the SFU closes were handed to the defer hook')

  t.sfu.release()
  await within(Promise.all(t.deferred.map((d) => d.p)), 1000, 'deferred closes')
  assert.ok(t.sfu.closes.some((c) => c.sid === mic && c.mids.includes('0')), 'own track closed')
  assert.ok(t.sfu.closes.some((c) => c.sid === aRecv && c.mids.length === 1), "listener's pull closed")
  // The session is gone: acting on it again is refused.
  const again = await t.media.handle('push', t.teacher, { sessionId: mic, mid: '0', sdp: offer('audio') })
  assert.equal(again.ok, false)
})

test('without a defer hook, unpush still closes before answering (unchanged behaviour)', async () => {
  const t = setup()
  t.admit('a', true)
  const cam = await publish(t, t.teacher, 'cam')
  ok(await t.media.handle('unpush', t.teacher, { sessionId: cam }))
  assert.ok(t.sfu.closes.some((c) => c.sid === cam && c.mids.includes('0')))
  assert.ok(t.nudges.includes('students'))
})

test('a slow SFU close is capped by closeTimeoutMs, not retried, and logged', async () => {
  const t = setup({ defer: true, closeTimeoutMs: 50 })
  const mic = await publish(t, t.teacher, 'mic')
  t.sfu.block() // never released: only the timeout can end the close
  const started = Date.now()
  ok(await within(t.media.handle('unpush', t.teacher, { sessionId: mic }), 300, 'unpush'))
  await within(Promise.all(t.deferred.map((d) => d.p)), 1000, 'deferred closes')
  assert.ok(Date.now() - started < 1000)
  assert.equal(t.sfu.closes.filter((c) => c.sid === mic).length, 1, 'a timed-out close is not retried')
  const log = t.logs.find((l) => l.ev === 'media.close')
  assert.ok(log, 'media.close is logged')
  assert.equal(typeof log!.fields.ms, 'number')
  assert.equal(log!.fields.ok, false)
  assert.equal(log!.fields.code, 'timeout')
  assert.equal(log!.fields.n, 1)
  t.sfu.release()
})

test('a successful close is logged with its duration and track count', async () => {
  const t = setup({ defer: true })
  const mic = await publish(t, t.teacher, 'mic')
  ok(await t.media.handle('unpush', t.teacher, { sessionId: mic }))
  await Promise.all(t.deferred.map((d) => d.p))
  const log = t.logs.find((l) => l.ev === 'media.close')
  assert.ok(log, 'media.close is logged')
  assert.equal(log!.fields.ok, true)
  assert.equal(log!.fields.n, 1)
  assert.equal(typeof log!.fields.ms, 'number')
  // No SFU ids in the log line.
  assert.ok(!JSON.stringify(log!.fields).includes(mic))
})

test("a student's mic off does not hold up the teacher's next pull", async () => {
  const t = setup({ defer: true, closeTimeoutMs: 100 })
  t.admit('a', false) // unmuted: may publish, the teacher receives it
  const aMic = await publish(t, t.student('a'), 'mic')
  const tRecv = await session(t, t.teacher, 'recv')
  const first = ok(await t.media.handle('pull', t.teacher, { sessionId: tRecv }))
  assert.equal((first.tracks as unknown[]).length, 1)

  t.sfu.block() // the SFU hangs on every close
  ok(await within(t.media.handle('unpush', t.student('a'), { sessionId: aMic }), 300, 'student unpush'))
  const next = ok(await within(t.media.handle('pull', t.teacher, { sessionId: tRecv }), 1000, 'teacher pull'))
  assert.equal((next.tracks as unknown[]).length, 0)
  await within(Promise.all(t.deferred.map((d) => d.p)), 1000, 'deferred closes')
  t.sfu.release()
})
