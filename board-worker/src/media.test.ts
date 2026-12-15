/**
 * Access rules and state transitions for board voice/camera on Cloudflare
 * Realtime. Runs the real module against Node's SQLite and a fake SFU that
 * records every call, so the tests see exactly what reaches Cloudflare.
 *
 *   node --test board-worker/src/media.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { BoardMedia, checkPublishOffer, livePolicy, parseSdpMedia, type Caller, type MediaResult, type Purpose } from './media.ts'

/* ───────────── fakes ───────────── */

const ENV = {
  CF_REALTIME_APP_ID: 'app123',
  CF_REALTIME_APP_TOKEN: 'secret-token',
  CF_TURN_KEY_ID: 'turnkey',
  CF_TURN_KEY_API_TOKEN: 'turn-secret',
}

const offer = (kind: 'audio' | 'video', mid = '0', dir = 'sendonly') =>
  `v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=${kind} 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:${mid}\r\na=${dir}\r\n`
const ANSWER = 'v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'

interface Call {
  method: string
  path: string
  body: Record<string, unknown> | null
  auth: string | null
}

class FakeSfu {
  calls: Call[] = []
  private n = 0
  private midSeq = new Map<string, number>()
  /** Hook to run while a request is "in flight" (to simulate races). */
  during: ((c: Call) => void | Promise<void>) | null = null
  failNextPull = false

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url)
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    const headers = new Headers(init.headers)
    const call: Call = { method: init.method || 'GET', path: u.pathname, body, auth: headers.get('authorization') }
    this.calls.push(call)
    if (this.during) await this.during(call)

    if (u.pathname.includes('/turn/keys/')) {
      return Response.json(
        { iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] },
        { status: 201 },
      )
    }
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
      if (tracks[0]?.location === 'local') {
        return Response.json({
          requiresImmediateRenegotiation: false,
          sessionDescription: { type: 'answer', sdp: ANSWER },
          tracks: tracks.map((t) => ({ mid: t.mid, trackName: t.trackName })),
        })
      }
      if (this.failNextPull) {
        this.failNextPull = false
        return Response.json({ errorCode: 'retryable_transient_error' }, { status: 503 })
      }
      return Response.json({
        requiresImmediateRenegotiation: true,
        sessionDescription: { type: 'offer', sdp: 'v=0\r\no=- 5 6 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' },
        tracks: tracks.map((t) => {
          const next = (this.midSeq.get(sid) ?? 0) + 1
          this.midSeq.set(sid, next)
          return { sessionId: t.sessionId, trackName: t.trackName, mid: `r${next}` }
        }),
      })
    }
    if (op === '/renegotiate') return Response.json({})
    if (op === '/tracks/close') return Response.json({ requiresImmediateRenegotiation: false, tracks: [] })
    if (op === '') return Response.json({ tracks: [], dataChannels: [] })
    return Response.json({ errorCode: 'not_found' }, { status: 404 })
  }

  closes() {
    return this.calls
      .filter((c) => c.path.endsWith('/tracks/close'))
      .map((c) => ({ sid: c.path.split('/')[5], mids: ((c.body?.tracks as { mid: string }[]) || []).map((t) => t.mid), force: c.body?.force }))
  }
  pullsBy(sid: string) {
    return this.calls
      .filter((c) => c.path.endsWith(`/sessions/${sid}/tracks/new`) && (c.body?.tracks as Record<string, unknown>[])?.[0]?.location === 'remote')
      .flatMap((c) => c.body!.tracks as Record<string, unknown>[])
  }
}

interface Person {
  status: string
  muted: boolean
}

function setup(env: Record<string, string> = ENV) {
  const db = new DatabaseSync(':memory:')
  const sql = {
    exec<T>(q: string, ...b: unknown[]) {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  }
  const people = new Map<string, Person>()
  const online = new Set<string>()
  const nudges: string[] = []
  let ended = false
  const sfu = new FakeSfu()
  const media = new BoardMedia(
    sql,
    env,
    {
      person: (uid) => people.get(uid) ?? null,
      online: (uid) => online.has(uid),
      ended: () => ended,
      nudge: (t) => nudges.push(t),
    },
    { fetch: sfu.fetch },
  )
  const teacher: Caller = { uid: 'teacher-1', role: 'teacher', allowCamera: true }
  const student = (uid: string, allowCamera = true): Caller => ({ uid, role: 'viewer', allowCamera })
  const admit = (uid: string, muted = true) => {
    people.set(uid, { status: 'approved', muted })
    online.add(uid)
  }
  return { db, sql, media, sfu, people, online, nudges, teacher, student, admit, end: () => (ended = true) }
}

const ok = (r: MediaResult) => {
  if (!r.ok) assert.fail(`expected ok, got ${r.status} ${r.error}`)
  return r.body
}
const err = (r: MediaResult, status: number, code?: string) => {
  assert.equal(r.ok, false, 'expected an error')
  if (r.ok) return
  assert.equal(r.status, status, r.error)
  if (code) assert.equal(r.code, code)
}

async function session(t: { media: BoardMedia }, c: Caller, purpose: Purpose) {
  return ok(await t.media.handle('session', c, { purpose })).sessionId as string
}
async function publish(t: { media: BoardMedia }, c: Caller, purpose: Exclude<Purpose, 'recv'>) {
  const sid = await session(t, c, purpose)
  ok(await t.media.handle('push', c, { sessionId: sid, mid: '0', sdp: offer(purpose === 'mic' || purpose === 'screenaudio' ? 'audio' : 'video') }))
  return sid
}

/* ───────────── livePolicy (live video classes) ───────────── */
/* In live-policy facts, `muted` means "not the approved speaker". */

function setupLive() {
  const db = new DatabaseSync(':memory:')
  const sql = {
    exec<T>(q: string, ...b: unknown[]) {
      const rows = db.prepare(q).all(...(b as never[])) as T[]
      return { toArray: () => rows }
    },
  }
  const people = new Map<string, Person>()
  const online = new Set<string>()
  const nudges: string[] = []
  let ended = false
  const sfu = new FakeSfu()
  const facts = {
    person: (uid: string) => people.get(uid) ?? null,
    online: (uid: string) => online.has(uid),
    ended: () => ended,
    nudge: (t: string) => nudges.push(t),
  }
  const media = new BoardMedia(sql, ENV, facts, { fetch: sfu.fetch, policy: livePolicy(facts) })
  const teacher: Caller = { uid: 'teacher-1', role: 'teacher', allowCamera: true }
  const student = (uid: string): Caller => ({ uid, role: 'viewer', allowCamera: true })
  // admitted student; muted=true unless they are the current speaker
  const admit = (uid: string, muted = true) => {
    people.set(uid, { status: 'approved', muted })
    online.add(uid)
  }
  return { db, sql, media, sfu, people, online, nudges, teacher, student, admit, end: () => (ended = true) }
}

test('live: a student may publish mic only — cam and screen sessions are refused', async () => {
  const t = setupLive()
  t.admit('s1', false) // current speaker
  err(await t.media.handle('session', t.student('s1'), { purpose: 'cam' }), 403, 'purpose_denied')
  err(await t.media.handle('session', t.student('s1'), { purpose: 'screen' }), 403, 'purpose_denied')
  err(await t.media.handle('session', t.student('s1'), { purpose: 'screenaudio' }), 403, 'purpose_denied')
  ok(await t.media.handle('session', t.student('s1'), { purpose: 'mic' }))
  ok(await t.media.handle('session', t.student('s1'), { purpose: 'recv' }))
  assert.equal(t.sfu.calls.filter((c) => c.path.endsWith('/sessions/new')).length, 2)
})

test('live: teacher mic, cam, screen and screen-audio coexist (one per purpose)', async () => {
  const t = setupLive()
  await publish(t, t.teacher, 'mic')
  await publish(t, t.teacher, 'cam')
  await publish(t, t.teacher, 'screen')
  await publish(t, t.teacher, 'screenaudio')
  const names = t.sql.exec<{ name: string }>(`SELECT name FROM media_pubs WHERE uid = 'teacher-1' ORDER BY name`).toArray().map((r) => r.name)
  assert.deepEqual(names, ['cam', 'mic', 'screen', 'screenaudio'])
})

test('live: a screen connection cannot publish audio (and vice versa)', async () => {
  const t = setupLive()
  const sid = await session(t, t.teacher, 'screen')
  const r = await t.media.handle('push', t.teacher, { sessionId: sid, mid: '0', sdp: offer('audio') })
  err(r, 400)
  if (!r.ok) assert.match(r.error, /screen sharing only/)
  const sid2 = await session(t, t.teacher, 'screenaudio')
  const r2 = await t.media.handle('push', t.teacher, { sessionId: sid2, mid: '0', sdp: offer('video') })
  err(r2, 400)
  if (!r2.ok) assert.match(r2.error, /screen audio only/)
})

test('live: a student receives only the teacher’s tracks — never another student’s', async () => {
  const t = setupLive()
  t.admit('a', false)
  t.admit('b', true)
  await publish(t, t.teacher, 'mic')
  await publish(t, t.teacher, 'cam')
  await publish(t, t.teacher, 'screen')
  await publish(t, t.teacher, 'screenaudio')
  await publish(t, t.student('a'), 'mic')
  const bRecv = await session(t, t.student('b'), 'recv')
  const res = ok(await t.media.handle('pull', t.student('b'), { sessionId: bRecv }))
  const tracks = res.tracks as { owner: string }[]
  assert.equal(tracks.length, 4)
  assert.ok(tracks.every((x) => x.owner === 'teacher'))
})

test('live: the teacher pulls only the current speaker’s mic', async () => {
  const t = setupLive()
  t.admit('a', false)
  t.admit('b', false)
  await publish(t, t.student('a'), 'mic')
  await publish(t, t.student('b'), 'mic')
  t.people.get('b')!.muted = true // b is no longer the speaker (row not yet revoked)
  const recv = await session(t, t.teacher, 'recv')
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  assert.deepEqual((res.tracks as { owner: string }[]).map((x) => x.owner), ['student:a'])
})

test('live: revoking the speaker closes their push and the teacher’s pull at once', async () => {
  const t = setupLive()
  t.admit('a', false)
  const aMic = await publish(t, t.student('a'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  const pulls = (res.tracks as { mid: string }[]).map((x) => x.mid)
  assert.equal(pulls.length, 1)
  t.people.get('a')!.muted = true
  await t.media.revokeStudent('a')
  const closes = t.sfu.closes()
  assert.ok(closes.some((c) => c.sid === aMic && c.force === true), 'speaker source closed on the SFU')
  const teacherClose = closes.find((c) => c.sid === recv)
  assert.ok(teacherClose && pulls.every((m) => teacherClose.mids.includes(m)), 'teacher pull closed')
  const left = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  assert.deepEqual(left.tracks, [])
})

test('live: a speaker who went offline is not pulled', async () => {
  const t = setupLive()
  t.admit('a', false)
  await publish(t, t.student('a'), 'mic')
  t.online.delete('a')
  assert.equal(ok(await t.media.handle('pull', t.teacher, {})).available, 0)
})

test('live: an ended room gives media to nobody', async () => {
  const t = setupLive()
  t.admit('a', false)
  t.end()
  err(await t.media.handle('session', t.teacher, { purpose: 'screen' }), 409, 'ended')
  err(await t.media.handle('session', t.student('a'), { purpose: 'mic' }), 409, 'ended')
  assert.equal(t.sfu.calls.length, 0)
})

test('live: no uid reaches Cloudflare and published track names stay generic', async () => {
  const t = setupLive()
  t.admit('live-student-XYZ', false)
  await publish(t, t.teacher, 'screen')
  await publish(t, t.student('live-student-XYZ'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  const generic = new Set(['mic', 'cam', 'screen', 'screenaudio'])
  for (const c of t.sfu.calls) {
    const blob = c.path + JSON.stringify(c.body ?? {})
    assert.ok(!blob.includes('live-student-XYZ'), `uid leaked in ${c.path}`)
    assert.ok(!blob.includes('teacher-1'), `uid leaked in ${c.path}`)
    const tracks = (c.body?.tracks as Record<string, unknown>[]) || []
    for (const tr of tracks) if (typeof tr.trackName === 'string') assert.ok(generic.has(tr.trackName), `non-generic trackName ${tr.trackName}`)
  }
})

/* ───────────── configuration ───────────── */

test('without Realtime secrets every media call is refused and nothing is sent', async () => {
  const t = setup({})
  assert.equal(t.media.configured, false)
  assert.deepEqual(ok(await t.media.handle('config', t.teacher, {})), { configured: false })
  err(await t.media.handle('session', t.teacher, { purpose: 'mic' }), 503, 'not_configured')
  await t.media.revokeStudent('s1')
  await t.media.endAll()
  assert.equal(t.sfu.calls.length, 0)
})

test('the app token goes only in the Authorization header, and no user id reaches Cloudflare', async () => {
  const t = setup()
  t.admit('student-uid-ABC', false)
  await publish(t, t.teacher, 'mic')
  const recv = await session(t, t.student('student-uid-ABC'), 'recv')
  ok(await t.media.handle('pull', t.student('student-uid-ABC'), { sessionId: recv }))
  await publish(t, t.student('student-uid-ABC'), 'mic')
  for (const c of t.sfu.calls) {
    const blob = c.path + JSON.stringify(c.body ?? {})
    assert.ok(!blob.includes('student-uid-ABC'), `user id leaked in ${c.path}`)
    assert.ok(!blob.includes('teacher-1'), `teacher id leaked in ${c.path}`)
    assert.ok(!blob.includes('secret-token'), 'token leaked into a URL or body')
    assert.ok(c.auth === 'Bearer secret-token' || c.auth === 'Bearer turn-secret')
  }
})

/* ───────────── admission ───────────── */

test('a student who was never admitted gets no session and no SFU call', async () => {
  const t = setup()
  t.people.set('s1', { status: 'pending', muted: true })
  err(await t.media.handle('session', t.student('s1'), { purpose: 'recv' }), 403, 'not_admitted')
  t.people.delete('s1')
  err(await t.media.handle('session', t.student('s1'), { purpose: 'recv' }), 403, 'not_admitted')
  t.people.set('s1', { status: 'denied', muted: true })
  err(await t.media.handle('pull', t.student('s1'), { sessionId: 'sess00000001' }), 403, 'not_admitted')
  assert.equal(t.sfu.calls.length, 0)
})

test('an ended board gives media to nobody, teacher included', async () => {
  const t = setup()
  t.end()
  err(await t.media.handle('session', t.teacher, { purpose: 'mic' }), 409, 'ended')
  assert.equal(t.sfu.calls.length, 0)
})

/* ───────────── permission to speak ───────────── */

test('a muted student cannot open a mic or camera connection', async () => {
  const t = setup()
  t.admit('s1', true)
  err(await t.media.handle('session', t.student('s1'), { purpose: 'mic' }), 403, 'muted')
  err(await t.media.handle('session', t.student('s1'), { purpose: 'cam' }), 403, 'muted')
  // Receiving the teacher is still fine.
  ok(await t.media.handle('session', t.student('s1'), { purpose: 'recv' }))
  assert.equal(t.sfu.calls.filter((c) => c.path.endsWith('/sessions/new')).length, 1)
})

test('a student muted after opening a mic connection cannot push into it', async () => {
  const t = setup()
  t.admit('s1', false)
  const sid = await session(t, t.student('s1'), 'mic')
  t.people.get('s1')!.muted = true
  err(await t.media.handle('push', t.student('s1'), { sessionId: sid, mid: '0', sdp: offer('audio') }), 403, 'muted')
  assert.equal(t.sfu.calls.filter((c) => c.path.endsWith('/tracks/new')).length, 0)
})

test('mute during an in-flight push closes the new track and refuses it', async () => {
  const t = setup()
  t.admit('s1', false)
  const sid = await session(t, t.student('s1'), 'mic')
  t.sfu.during = async (c) => {
    if (c.path.endsWith('/tracks/new')) {
      t.people.get('s1')!.muted = true
      await t.media.revokeStudent('s1')
    }
  }
  err(await t.media.handle('push', t.student('s1'), { sessionId: sid, mid: '0', sdp: offer('audio') }), 403)
  t.sfu.during = null
  assert.ok(t.sfu.closes().some((c) => c.sid === sid && c.mids.includes('0') && c.force === true))
  assert.equal(t.sql.exec(`SELECT * FROM media_pubs`).toArray().length, 0)
})

test('camera uses the plan rule: locked plans cannot open a camera connection', async () => {
  const t = setup()
  t.admit('s1', false)
  err(await t.media.handle('session', t.student('s1', false), { purpose: 'cam' }), 403, 'camera_locked')
  err(await t.media.handle('session', { ...t.teacher, allowCamera: false }, { purpose: 'cam' }), 403, 'camera_locked')
  ok(await t.media.handle('session', t.student('s1', false), { purpose: 'mic' }))
})

test('a mic connection cannot publish video, and one offer cannot carry extra tracks', async () => {
  const t = setup()
  const sid = await session(t, t.teacher, 'mic')
  err(await t.media.handle('push', t.teacher, { sessionId: sid, mid: '0', sdp: offer('video') }), 400)
  const two = offer('audio', '0') + 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\na=sendonly\r\n'
  err(await t.media.handle('push', t.teacher, { sessionId: sid, mid: '0', sdp: two }), 400)
  err(await t.media.handle('push', t.teacher, { sessionId: sid, mid: '1', sdp: offer('audio', '0') }), 400)
  err(await t.media.handle('push', t.teacher, { sessionId: sid, mid: '../x', sdp: offer('audio') }), 400)
  assert.equal(t.sfu.calls.filter((c) => c.path.endsWith('/tracks/new')).length, 0)
})

/* ───────────── blind classroom ───────────── */

test('a student pulls only the teacher, never another student, even an unmuted one', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', false)
  const teacherMic = await publish(t, t.teacher, 'mic')
  const teacherCam = await publish(t, t.teacher, 'cam')
  const aMic = await publish(t, t.student('a'), 'mic')
  await publish(t, t.student('a'), 'cam')

  const bRecv = await session(t, t.student('b'), 'recv')
  const res = ok(await t.media.handle('pull', t.student('b'), { sessionId: bRecv }))
  const owners = (res.tracks as { owner: string }[]).map((x) => x.owner)
  assert.deepEqual(owners.sort(), ['teacher', 'teacher'])
  const sources = t.sfu.pullsBy(bRecv).map((p) => p.sessionId).sort()
  assert.deepEqual(sources, [teacherCam, teacherMic].sort())
  assert.ok(!sources.includes(aMic))
})

test('a student cannot act on another person’s session id', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', false)
  const aMic = await session(t, t.student('a'), 'mic')
  const teacherRecv = await session(t, t.teacher, 'recv')
  err(await t.media.handle('push', t.student('b'), { sessionId: aMic, mid: '0', sdp: offer('audio') }), 409, 'stale_session')
  err(await t.media.handle('pull', t.student('b'), { sessionId: teacherRecv }), 409, 'stale_session')
  err(await t.media.handle('unpush', t.student('b'), { sessionId: aMic }), 409, 'stale_session')
  // Same uid but pretending to be the teacher is not the same owner either.
  err(await t.media.handle('pull', { uid: 'teacher-1', role: 'viewer', allowCamera: true }, { sessionId: teacherRecv }), 403)
})

test('the teacher receives unmuted, online students only', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', false)
  t.admit('c', false)
  await publish(t, t.student('a'), 'mic')
  await publish(t, t.student('b'), 'mic')
  await publish(t, t.student('c'), 'mic')
  t.people.get('b')!.muted = true // muted in the DB, row not yet revoked
  t.online.delete('c') // went offline
  const recv = await session(t, t.teacher, 'recv')
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  assert.deepEqual((res.tracks as { owner: string }[]).map((x) => x.owner), ['student:a'])
  assert.equal(typeof res.sdp, 'string')
  ok(await t.media.handle('answer', t.teacher, { sessionId: recv, sdp: ANSWER }))

  // c comes back online: the next sync adds them, and nothing is pulled twice.
  t.online.add('c')
  const res2 = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  assert.deepEqual((res2.tracks as { owner: string }[]).map((x) => x.owner).sort(), ['student:a', 'student:c'])
  assert.equal(t.sfu.pullsBy(recv).length, 2)
})

/* ───────────── mute cuts media on the server ───────────── */

test('muting a student force-closes their tracks and the teacher’s pulls of them', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', false)
  const aMic = await publish(t, t.student('a'), 'mic')
  const aCam = await publish(t, t.student('a'), 'cam')
  const bMic = await publish(t, t.student('b'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  const aPulls = (res.tracks as { mid: string; owner: string }[]).filter((x) => x.owner === 'student:a').map((x) => x.mid)
  assert.equal(aPulls.length, 2)

  t.people.get('a')!.muted = true
  t.nudges.length = 0
  await t.media.revokeStudent('a')

  const closes = t.sfu.closes()
  assert.ok(closes.some((c) => c.sid === aMic && c.force === true), 'student mic closed on the SFU')
  assert.ok(closes.some((c) => c.sid === aCam && c.force === true), 'student camera closed on the SFU')
  const teacherClose = closes.find((c) => c.sid === recv)
  assert.ok(teacherClose && aPulls.every((m) => teacherClose.mids.includes(m)), 'teacher pulls of A closed')
  assert.ok(!closes.some((c) => c.sid === bMic), 'B is untouched')
  assert.ok(t.nudges.includes('teacher'))

  const left = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  assert.deepEqual((left.tracks as { owner: string }[]).map((x) => x.owner), ['student:b'])
  // A's old session ids are gone: pushing into them again is refused.
  err(await t.media.handle('push', t.student('a'), { sessionId: aMic, mid: '0', sdp: offer('audio') }), 409)
})

test('mute racing a teacher pull: the pull is closed again and not reported', async () => {
  const t = setup()
  t.admit('a', false)
  await publish(t, t.student('a'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  t.sfu.during = (c) => {
    if (c.path.endsWith(`/sessions/${recv}/tracks/new`)) t.people.get('a')!.muted = true
  }
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  t.sfu.during = null
  assert.deepEqual(res.tracks, [])
  assert.equal(res.sdp, null)
  assert.ok(t.sfu.closes().some((c) => c.sid === recv && c.mids.includes('r1')))
})

test('a removed student loses their receive session too', async () => {
  const t = setup()
  t.admit('a', false)
  await publish(t, t.teacher, 'mic')
  const recv = await session(t, t.student('a'), 'recv')
  ok(await t.media.handle('pull', t.student('a'), { sessionId: recv }))
  t.people.set('a', { status: 'removed', muted: true })
  await t.media.revokeAll('a')
  assert.ok(t.sfu.closes().some((c) => c.sid === recv && c.mids.length > 0))
  assert.equal(t.sql.exec(`SELECT * FROM media_sessions WHERE uid = 'a'`).toArray().length, 0)
})

/* ───────────── lifecycle ───────────── */

test('a reload replaces the old session, closing its tracks and the pulls of them', async () => {
  const t = setup()
  t.admit('a', true)
  const oldMic = await publish(t, t.teacher, 'mic')
  const aRecv = await session(t, t.student('a'), 'recv')
  ok(await t.media.handle('pull', t.student('a'), { sessionId: aRecv }))
  const newMic = await publish(t, t.teacher, 'mic')
  assert.notEqual(oldMic, newMic)
  assert.ok(t.sfu.closes().some((c) => c.sid === oldMic))
  assert.ok(t.sfu.closes().some((c) => c.sid === aRecv), 'the student’s pull of the old mic is closed')
  const res = ok(await t.media.handle('pull', t.student('a'), { sessionId: aRecv }))
  assert.equal((res.tracks as unknown[]).length, 1)
  assert.equal(t.sfu.pullsBy(aRecv).at(-1)!.sessionId, newMic)
})

test('turning a device off (unpush) closes it and nudges the listeners', async () => {
  const t = setup()
  t.admit('a', true)
  const cam = await publish(t, t.teacher, 'cam')
  t.nudges.length = 0
  ok(await t.media.handle('unpush', t.teacher, { sessionId: cam }))
  assert.ok(t.sfu.closes().some((c) => c.sid === cam && c.mids.includes('0')))
  assert.ok(t.nudges.includes('students'))
  err(await t.media.handle('push', t.teacher, { sessionId: cam, mid: '0', sdp: offer('video') }), 409)
})

test('ending the session closes every track for everyone and clears all state', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', true)
  const tMic = await publish(t, t.teacher, 'mic')
  const aMic = await publish(t, t.student('a'), 'mic')
  const tRecv = await session(t, t.teacher, 'recv')
  ok(await t.media.handle('pull', t.teacher, { sessionId: tRecv }))
  const bRecv = await session(t, t.student('b'), 'recv')
  ok(await t.media.handle('pull', t.student('b'), { sessionId: bRecv }))

  t.end()
  await t.media.endAll()
  const closed = new Set(t.sfu.closes().map((c) => c.sid))
  for (const sid of [tMic, aMic, tRecv, bRecv]) assert.ok(closed.has(sid), `${sid} closed`)
  for (const table of ['media_sessions', 'media_pubs', 'media_pulls'])
    assert.equal(t.sql.exec(`SELECT * FROM ${table}`).toArray().length, 0, table)
  err(await t.media.handle('session', t.teacher, { purpose: 'mic' }), 409, 'ended')
})

test('a failed pull leaves no half-recorded tracks', async () => {
  const t = setup()
  t.admit('a', true)
  await publish(t, t.teacher, 'mic')
  const recv = await session(t, t.student('a'), 'recv')
  t.sfu.failNextPull = true
  err(await t.media.handle('pull', t.student('a'), { sessionId: recv }), 503)
  assert.equal(t.sql.exec(`SELECT * FROM media_pulls`).toArray().length, 0)
  const res = ok(await t.media.handle('pull', t.student('a'), { sessionId: recv }))
  assert.equal((res.tracks as unknown[]).length, 1)
})

test('TURN credentials are fetched server-side and cached; STUN is the fallback', async () => {
  const t = setup()
  const a = ok(await t.media.handle('session', t.teacher, { purpose: 'recv' }))
  const b = ok(await t.media.handle('session', t.teacher, { purpose: 'mic' }))
  assert.equal((a.iceServers as { username?: string }[])[0].username, 'u')
  assert.deepEqual(a.iceServers, b.iceServers)
  assert.equal(t.sfu.calls.filter((c) => c.path.includes('/turn/')).length, 1)

  const noTurn = setup({ CF_REALTIME_APP_ID: 'x', CF_REALTIME_APP_TOKEN: 'y' })
  const c = ok(await noTurn.media.handle('session', noTurn.teacher, { purpose: 'recv' }))
  assert.match(JSON.stringify(c.iceServers), /stun:stun\.cloudflare\.com/)
})

test('Realtime API failures never surface as 401/403 to the browser', async () => {
  const t = setup()
  const media = new BoardMedia(t.sql, ENV, { person: () => null, online: () => false, ended: () => false, nudge: () => {} }, {
    fetch: async () => Response.json({ errorCode: 'unauthorized' }, { status: 401 }),
  })
  err(await media.handle('session', t.teacher, { purpose: 'mic' }), 502)
  const down = new BoardMedia(t.sql, ENV, { person: () => null, online: () => false, ended: () => false, nudge: () => {} }, {
    fetch: async () => {
      throw new Error('network down')
    },
  })
  err(await down.handle('session', t.teacher, { purpose: 'mic' }), 504, 'timeout')
})

test('per-person rate limit stops a runaway client', async () => {
  const t = setup()
  let last: MediaResult | null = null
  for (let i = 0; i < 95; i++) last = await t.media.handle('pull', t.teacher, { sessionId: 'nope0000' })
  err(last!, 429)
})

/* ───────────── SDP helpers ───────────── */

test('SDP parser reads type, mid, direction and port', () => {
  const sdp = offer('audio', '0') + 'm=video 0 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\na=inactive\r\n'
  assert.deepEqual(parseSdpMedia(sdp), [
    { type: 'audio', mid: '0', direction: 'sendonly', port: 9 },
    { type: 'video', mid: '1', direction: 'inactive', port: 0 },
  ])
  assert.equal(checkPublishOffer(sdp, '0', 'audio'), null)
  assert.notEqual(checkPublishOffer(offer('audio', '0', 'recvonly'), '0', 'audio'), null)
  assert.notEqual(checkPublishOffer('garbage', '0', 'audio'), null)
})

/* ───────────── expired sessions (found against the real SFU) ───────────── */

test('pull without a session only reports what is available, opening nothing', async () => {
  const t = setup()
  t.admit('a', false)
  assert.equal(ok(await t.media.handle('pull', t.teacher, {})).available, 0)
  assert.equal(ok(await t.media.handle('pull', t.student('a'), {})).available, 0)
  await publish(t, t.teacher, 'mic')
  await publish(t, t.student('a'), 'mic')
  assert.equal(ok(await t.media.handle('pull', t.teacher, {})).available, 1)
  assert.equal(ok(await t.media.handle('pull', t.student('a'), {})).available, 1)
  t.people.get('a')!.muted = true
  assert.equal(ok(await t.media.handle('pull', t.teacher, {})).available, 0, 'a muted student is not available')
  t.people.set('x', { status: 'pending', muted: true })
  err(await t.media.handle('pull', t.student('x'), {}), 403, 'not_admitted')
  const calls = t.sfu.calls.filter((c) => c.path.endsWith('/sessions/new')).length
  assert.equal(calls, 2, 'peeking opened no sessions')
})

test('an SFU session that expired unused becomes stale_session (409), not a 502', async () => {
  const t = setup()
  t.admit('a', false)
  await publish(t, t.student('a'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  const real = t.sfu.fetch
  const media = new BoardMedia(t.sql, ENV, {
    person: (u) => t.people.get(u) ?? null,
    online: (u) => t.online.has(u),
    ended: () => false,
    nudge: () => {},
  }, {
    fetch: async (url, init) =>
      String(url).includes(`/sessions/${recv}/`)
        ? Response.json({ errorCode: 'session_error', errorDescription: 'session expired' }, { status: 400 })
        : real(url, init),
  })
  err(await media.handle('pull', t.teacher, { sessionId: recv }), 409, 'stale_session')
  assert.equal(t.sql.exec(`SELECT * FROM media_sessions WHERE sid = ?`, recv).toArray().length, 0, 'the dead session is forgotten')
  err(await media.handle('answer', t.teacher, { sessionId: recv, sdp: ANSWER }), 409, 'stale_session')
})

test('mute while the teacher’s pull is in flight: source cut at once, no deadlock, nothing leaks', async () => {
  const t = setup()
  t.admit('a', false)
  t.admit('b', false)
  const aMic = await publish(t, t.student('a'), 'mic')
  await publish(t, t.student('b'), 'mic')
  const recv = await session(t, t.teacher, 'recv')
  let revoke: Promise<void> | null = null
  let sourceClosedDuringPull = false
  t.sfu.during = async (c) => {
    if (c.path.endsWith(`/sessions/${recv}/tracks/new`) && !revoke) {
      t.people.get('a')!.muted = true
      // The Durable Object fires revocation without awaiting it.
      revoke = t.media.revokeStudent('a')
      await new Promise((r) => setTimeout(r, 5))
      sourceClosedDuringPull = t.sfu.closes().some((x) => x.sid === aMic)
    }
  }
  const res = ok(await t.media.handle('pull', t.teacher, { sessionId: recv }))
  t.sfu.during = null
  await revoke
  assert.ok(sourceClosedDuringPull, 'A was cut at the source while the teacher pull was still running')
  assert.deepEqual((res.tracks as { owner: string }[]).map((x) => x.owner), ['student:b'])
  const rows = t.sql.exec<{ owner: string }>(`SELECT owner FROM media_pulls`).toArray().map((r) => r.owner)
  assert.deepEqual(rows, ['student:b'])
})
