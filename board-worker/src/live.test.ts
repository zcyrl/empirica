/**
 * LiveRoomCore routing/privacy rules against a fake SFU + fake sockets.
 *   node --test board-worker/src/live.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { LiveRoomCore, type LiveSocket } from './live.ts'

const ENV = { CF_REALTIME_APP_ID: 'app123', CF_REALTIME_APP_TOKEN: 'secret-token' }
const ANSWER_SDP = 'v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'
const offer = (kind: 'audio' | 'video', mid = '0') =>
  `v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=${kind} 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:${mid}\r\na=sendonly\r\n`

class FakeSfu {
  calls: { method: string; path: string; body: Record<string, unknown> | null }[] = []
  private n = 0
  private mids = new Map<string, number>()
  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url)
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    this.calls.push({ method: init.method || 'GET', path: u.pathname, body })
    const m = u.pathname.match(/^\/v1\/apps\/([^/]+)\/sessions\/(new|[^/]+)(\/.*)?$/)
    if (!m) return Response.json({ errorCode: 'not_found' }, { status: 404 })
    if (m[2] === 'new') {
      this.n += 1
      return Response.json({ sessionId: `sess${String(this.n).padStart(8, '0')}` }, { status: 201 })
    }
    const sid = m[2]
    const op = m[3] || ''
    if (op === '/tracks/new') {
      const tracks = (body?.tracks as Record<string, unknown>[]) || []
      if (tracks[0]?.location === 'local')
        return Response.json({ sessionDescription: { type: 'answer', sdp: ANSWER_SDP }, tracks: tracks.map((t) => ({ mid: t.mid, trackName: t.trackName })) })
      return Response.json({
        sessionDescription: { type: 'offer', sdp: ANSWER_SDP },
        tracks: tracks.map((t) => {
          const next = (this.mids.get(sid) ?? 0) + 1
          this.mids.set(sid, next)
          return { sessionId: t.sessionId, trackName: t.trackName, mid: `r${next}` }
        }),
      })
    }
    if (op === '/renegotiate') return Response.json({})
    if (op === '/tracks/close') return Response.json({ tracks: [] })
    if (op === '') return Response.json({ tracks: [] })
    return Response.json({ errorCode: 'not_found' }, { status: 404 })
  }
  closes() {
    return this.calls
      .filter((c) => c.path.endsWith('/tracks/close'))
      .map((c) => ({ sid: c.path.split('/')[5], mids: ((c.body?.tracks as { mid: string }[]) || []).map((t) => t.mid), force: c.body?.force }))
  }
}

class FakeSocket implements LiveSocket {
  readyState = 1
  sent: Record<string, unknown>[] = []
  closed: [number, string] | null = null
  attachment: unknown = null
  deserializeAttachment() {
    return this.attachment
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }
  close(code = 1000, reason = '') {
    this.closed = [code, reason]
    this.readyState = 3
  }
  find(t: string) {
    return this.sent.filter((m) => m.t === t)
  }
  clear() {
    this.sent = []
  }
}

function setup(withMedia = true) {
  const db = new DatabaseSync(':memory:')
  const sql = {
    exec<T>(q: string, ...b: unknown[]) {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  }
  const sfu = new FakeSfu()
  const sockets: FakeSocket[] = []
  const logs: string[] = []
  // BoardMedia is constructed inside the core with the global fetch unless we
  // swap it: patch via the env-less path is not possible, so instead the core
  // accepts the same opts pattern through a subclass-free trick — we replace
  // global fetch during media calls in tests that need the SFU.
  const core = new LiveRoomCore(sql, withMedia ? ENV : {}, {
    allSockets: () => sockets,
    log: (ev) => logs.push(ev),
  })
  const connect = (role: 'teacher' | 'viewer', uid: string, name = '', alias = '') => {
    const ws = new FakeSocket()
    ws.attachment = { role, uid, name, alias }
    sockets.push(ws)
    core.handleConnect(ws, { role, uid, name, alias })
    return ws
  }
  return { core, sql, sockets, sfu, logs, connect }
}

const teacher = (uid = 't_teacherhash') => ({ uid, role: 'teacher' as const, allowCamera: true })
const learner = (uid: string) => ({ uid, role: 'viewer' as const, allowCamera: false })

async function withSfu<T>(sfu: FakeSfu, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch
  globalThis.fetch = sfu.fetch as typeof fetch
  try {
    return await fn()
  } finally {
    globalThis.fetch = real
  }
}

test('an unadmitted student socket is closed with no messages at all', () => {
  const t = setup(false)
  t.connect('teacher', 't_teacherhash')
  const ws = t.connect('viewer', 's_waiting')
  assert.deepEqual(ws.closed, [4003, 'Not admitted'])
  assert.equal(ws.sent.length, 0)
})

test('admitted students get teacher presence and their own mic state; teacher gets attendees', () => {
  const t = setup(false)
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a', 'Student A', 'EMP-STU-1')
  const aws = t.connect('viewer', 's_a', 'Student A', 'EMP-STU-1')
  assert.deepEqual(aws.find('teacher'), [{ t: 'teacher', present: true }])
  assert.deepEqual(aws.find('mic'), [{ t: 'mic', allowed: false }])
  const lists = tws.find('attendees')
  const last = lists[lists.length - 1] as { list: { identity: string; status: string }[] }
  assert.deepEqual(last.list.map((x) => x.identity), ['s_a'])
  assert.equal(last.list[0].status, 'live')
})

test('hand-raise reaches only the teacher — other students see nothing', () => {
  const t = setup(false)
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a')
  t.core.admit('s_b')
  const aws = t.connect('viewer', 's_a')
  const bws = t.connect('viewer', 's_b')
  tws.clear()
  aws.clear()
  bws.clear()
  const r = t.core.hand('s_b', true)
  assert.equal(r.ok, true)
  assert.deepEqual(tws.find('hand'), [{ t: 'hand', uid: 's_b', up: true }])
  assert.equal(aws.sent.length, 0, 'student A must not learn about B')
  assert.equal(bws.find('hand').length, 0)
})

test('only one speaker: second grant is 409, revoke frees the mic and cuts media', async () => {
  const t = setup()
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a')
  t.core.admit('s_b')
  const aws = t.connect('viewer', 's_a')
  t.connect('viewer', 's_b')
  await withSfu(t.sfu, async () => {
    // Before any grant A cannot even open a mic session (not the speaker).
    const early = await t.core.mediaHandle('session', learner('s_a'), { purpose: 'mic' })
    assert.equal(early.ok, false)
    aws.clear()
    const grant = await t.core.mic('s_a', true)
    assert.equal(grant.ok, true)
    assert.deepEqual(aws.find('mic'), [{ t: 'mic', allowed: true }])
    // Granted: A publishes a mic through the media authority.
    const sess = await t.core.mediaHandle('session', learner('s_a'), { purpose: 'mic' })
    assert.equal(sess.ok, true)
    const sid = (sess.ok ? sess.body.sessionId : '') as string
    const pushed = await t.core.mediaHandle('push', learner('s_a'), { sessionId: sid, mid: '0', sdp: offer('audio') })
    assert.equal(pushed.ok, true)
    // Teacher recv pulls A's mic.
    const recvSess = await t.core.mediaHandle('session', teacher(), { purpose: 'recv' })
    const recvSid = recvSess.ok ? (recvSess.body.sessionId as string) : ''
    const pulled = await t.core.mediaHandle('pull', teacher(), { sessionId: recvSid })
    assert.equal(pulled.ok && (pulled.body.tracks as unknown[]).length, 1)

    const second = await t.core.mic('s_b', true)
    assert.equal(second.ok, false)
    if (!second.ok) assert.equal(second.status, 409)

    aws.clear()
    const revoke = await t.core.mic('s_a', false)
    assert.equal(revoke.ok, true)
    assert.deepEqual(aws.find('mic'), [{ t: 'mic', allowed: false }])
    assert.ok(t.sfu.closes().some((c) => c.sid === sid && c.force === true), 'A cut on the SFU at revoke')
    assert.ok(t.sfu.closes().some((c) => c.sid === recvSid), 'teacher pull of A closed')

    // Now B can be granted.
    assert.equal((await t.core.mic('s_b', true)).ok, true)
  })
  assert.ok(tws.find('attendees').length > 0)
})

test('remove closes the student socket and revokes all their media', async () => {
  const t = setup()
  t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a')
  const aws = t.connect('viewer', 's_a')
  await withSfu(t.sfu, async () => {
    await t.core.mic('s_a', true)
    const sess = await t.core.mediaHandle('session', learner('s_a'), { purpose: 'mic' })
    const sid = sess.ok ? (sess.body.sessionId as string) : ''
    await t.core.mediaHandle('push', learner('s_a'), { sessionId: sid, mid: '0', sdp: offer('audio') })
    aws.clear()
    await t.core.remove('s_a')
    assert.deepEqual(aws.closed, [4002, 'Removed by the teacher'])
    assert.deepEqual(aws.find('mic'), [{ t: 'mic', allowed: false }])
    assert.ok(t.sfu.closes().some((c) => c.sid === sid && c.force === true))
  })
  assert.deepEqual(t.core.attendees(), [])
})

test('recording flag broadcasts to teacher and admitted students only', () => {
  const t = setup(false)
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a')
  const aws = t.connect('viewer', 's_a')
  tws.clear()
  aws.clear()
  t.core.setRecording(true)
  assert.deepEqual(tws.find('recording'), [{ t: 'recording', on: true }])
  assert.deepEqual(aws.find('recording'), [{ t: 'recording', on: true }])
})

test('teacher disconnect tells students; end closes every socket and clears admission', async () => {
  const t = setup()
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a')
  const aws = t.connect('viewer', 's_a')
  tws.readyState = 3 // a closed socket leaves getWebSockets() in the real DO
  t.core.handleDisconnect(tws)
  assert.deepEqual(aws.find('teacher').at(-1), { t: 'teacher', present: false })

  // Teacher returns (fresh connect), then ends the class.
  const tws2 = t.connect('teacher', 't_teacherhash')
  aws.clear()
  await withSfu(t.sfu, async () => {
    await t.core.end()
  })
  assert.deepEqual(aws.find('ended'), [{ t: 'ended' }])
  assert.deepEqual(aws.closed, [4000, 'Class ended'])
  assert.equal(tws2.closed?.[0], 4000)
  assert.deepEqual(t.core.attendees(), [])
  assert.equal(t.core.info().ended, true)
  // A new teacher connect starts a fresh class.
  t.connect('teacher', 't_teacherhash')
  assert.equal(t.core.info().ended, false)
})

test('the socket cannot change state: only ping is answered', () => {
  const t = setup(false)
  const ws = t.connect('teacher', 't_teacherhash')
  ws.clear()
  t.core.handleMessage(ws, { t: 'mic', uid: 's_a', allowed: true })
  t.core.handleMessage(ws, { t: 'end' })
  assert.equal(ws.sent.length, 0)
  t.core.handleMessage(ws, { t: 'ping', n: 7 })
  assert.deepEqual(ws.find('pong'), [{ t: 'pong', n: 7 }])
})

test('attendees list carries mic state for the speaker only', async () => {
  const t = setup()
  t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a', 'A')
  t.core.admit('s_b', 'B')
  t.connect('viewer', 's_a', 'A')
  t.connect('viewer', 's_b', 'B')
  await withSfu(t.sfu, async () => {
    await t.core.mic('s_a', true)
    const sess = await t.core.mediaHandle('session', learner('s_a'), { purpose: 'mic' })
    const sid = sess.ok ? (sess.body.sessionId as string) : ''
    await t.core.mediaHandle('push', learner('s_a'), { sessionId: sid, mid: '0', sdp: offer('audio') })
  })
  const list = t.core.attendees()
  const a = list.find((x) => x.identity === 's_a')!
  const b = list.find((x) => x.identity === 's_b')!
  assert.equal(a.micAllowed, true)
  assert.equal(a.micEnabled, true)
  assert.equal(b.micAllowed, false)
  assert.equal(b.micEnabled, false)
  assert.equal(b.cameraEnabled, false)
})


test('waking after hibernation restores socket roles from attachments', () => {
  const t = setup(false)
  const tws = t.connect('teacher', 't_teacherhash')
  t.core.admit('s_a', 'Student A', 'EMP-STU-1')
  const aws = t.connect('viewer', 's_a', 'Student A', 'EMP-STU-1')
  tws.clear()
  aws.clear()

  // Simulate a DO wake-up: same SQLite + WebSockets, brand-new in-memory core.
  const woke = new LiveRoomCore(t.sql, {}, { allSockets: () => t.sockets, log: () => {} })
  assert.equal(woke.info().teacher, true)
  assert.equal(woke.attendees()[0]?.status, 'live')

  woke.setRecording(true)
  assert.deepEqual(tws.find('recording'), [{ t: 'recording', on: true }])
  assert.deepEqual(aws.find('recording'), [{ t: 'recording', on: true }])

  tws.clear()
  aws.clear()
  tws.readyState = 3 // the DO removes/closes the socket before webSocketClose runs
  woke.handleDisconnect(tws)
  assert.deepEqual(aws.find('teacher').at(-1), { t: 'teacher', present: false })
})
