/**
 * Access matrix for the provider-neutral live routes (_live.ts), with a fake
 * D1 and a fake LiveRoom DO. Runs under plain Node (type stripping):
 *   node --test functions/api/_live.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleLiveRoute } from './_live.ts'

/* ───────────── fakes ───────────── */

function fakeDb(state) {
  const key = (room, user) => `${room}|${user}`
  const prepare = (sql) => {
    const stmt = {
      args: [],
      bind(...a) {
        stmt.args = a
        return stmt
      },
      async first() {
        const [a1, a2] = stmt.args
        if (sql.includes('SELECT 1 AS ok FROM live_join_requests')) {
          const row = state.joins.get(key(a1, a2))
          return row && row.status === 'approved' && row.expires_at > Date.now() ? { ok: 1 } : null
        }
        if (sql.includes('COUNT(*) AS n FROM live_join_requests')) return { n: state.approvedCount ?? 0 }
        if (sql.includes('SELECT room_name FROM live_join_requests')) {
          const rows = [...state.joins.values()].filter((r) => r.status === 'approved' && r.expires_at > Date.now())
          rows.sort((x, y) => (y.decided_at || 0) - (x.decided_at || 0))
          return rows[0] ? { room_name: rows[0].room_name } : null
        }
        if (sql.includes('FROM live_join_requests')) {
          const row = state.joins.get(key(a1, a2))
          return row ? { status: row.status, expires_at: row.expires_at, requested_at: row.requested_at } : null
        }
        if (sql.includes('COUNT(*) AS n FROM teacher_sessions')) return { n: 0 }
        if (sql.includes('FROM teacher_sessions')) return null
        return null
      },
      async all() {
        return { results: [] }
      },
      async run() {
        const args = stmt.args
        if (sql.includes('INSERT INTO live_join_requests')) {
          const [room, user, identity, teacherId, now, expires] = args
          state.joins.set(key(room, user), {
            room_name: room,
            user_id: user,
            identity,
            teacher_id: teacherId,
            status: 'pending',
            requested_at: now,
            decided_at: null,
            expires_at: expires,
          })
          return { meta: { changes: 1 } }
        }
        if (sql.includes('UPDATE live_join_requests')) {
          const status = sql.includes("status = 'approved'") ? 'approved' : 'declined'
          const [now, expires, room, identity] = args
          let changes = 0
          for (const row of state.joins.values()) {
            if (row.room_name === room && row.identity === identity && row.status === 'pending' && row.expires_at > now) {
              row.status = status
              row.decided_at = now
              row.expires_at = expires
              changes = 1
            }
          }
          return { meta: { changes } }
        }
        if (sql.includes('DELETE FROM live_join_requests')) {
          let changes = 0
          for (const [k, row] of state.joins) {
            if (row.room_name === args[0]) {
              state.joins.delete(k)
              changes++
            }
          }
          return { meta: { changes } }
        }
        if (sql.includes('INSERT INTO teacher_sessions')) return { meta: { changes: 1, last_row_id: 7 } }
        return { meta: { changes: 1 } }
      },
    }
    return stmt
  }
  return { prepare }
}

function fakeLiveNs(state) {
  const stub = {
    async fetch(input, init = {}) {
      const url = String(input)
      const method = init.method || 'GET'
      state.doCalls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers || {} })
      if (url.startsWith('https://live/media/config')) return Response.json({ configured: state.cfConfigured !== false })
      if (url.startsWith('https://live/info'))
        return Response.json({ teacher: state.teacherInDo !== false, ended: !!state.doEnded, recording: false, media: true, students: 0 })
      if (url.startsWith('https://live/person'))
        return Response.json({ status: state.doPersonStatus || 'approved', muted: true })
      if (url.startsWith('https://live/media/')) {
        if (state.doEnded) return Response.json({ error: 'This session has ended.', code: 'ended' }, { status: 409 })
        return Response.json({ ok: true })
      }
      if (url.startsWith('https://live/mic') && state.micConflict)
        return Response.json({ error: 'Another student is already speaking' }, { status: 409 })
      if (url.startsWith('https://live/attendees')) return Response.json({ attendees: [] })
      return Response.json({ ok: true })
    },
  }
  return { idFromName: (n) => n, get: () => stub }
}

function setup(overrides = {}) {
  const state = {
    joins: new Map(),
    approvedCount: 0,
    doCalls: [],
    cfConfigured: true,
    teacherInDo: true,
    doEnded: false,
    doPersonStatus: 'approved',
    micConflict: false,
    teacherRow: {
      id: 17,
      name: 'Teacher',
      plan: 'yearly',
      conference_mode: 'empirica',
      student_tier: 's15',
      override_unlimited: 0,
      plan_started_at: Date.now() - 1000,
      plan_expires_at: null,
      room_status: 'active',
    },
    access: null,
    ...overrides,
  }
  const env = { DB: fakeDb(state), LIVE: fakeLiveNs(state), LIVE_MEDIA_PROVIDER: 'cloudflare' }
  const usageLogs = []
  const audits = []
  const ctxFor = (user, teacher, request) => ({
    request,
    env,
    path: new URL(request.url).pathname,
    method: request.method,
    url: new URL(request.url),
    user,
    teacher,
    json: (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }),
    checkRate: async () => true,
    sameOrigin: () => true,
    clean: (s, max = 120) => (typeof s === 'string' ? s.replace(/[<>]/g, '').trim().slice(0, max) : ''),
    readJson: async (req) => JSON.parse((await req.text()) || '{}'),
    aliasFor: () => 'EMP-STU-1',
    liveTeacherRow: async () => state.teacherRow,
    studentRoomAccess: async (uid, room) => (state.access && state.access.roomName === room ? state.access : null),
    liveIdentity: async (role, uid) => `${role === 'teacher' ? 't' : 's'}_${uid}`,
    liveRoomName: (id) => `empirica-teacher-${id}`,
    isTeacherInRoom: async () => true,
    logRoomUsage: async (e) => usageLogs.push(e),
    auditAdmin: async (actor, action, target) => audits.push({ actor, action, target }),
    reapAbandonedSessions: async () => {},
    effectivePlanExpiresAt: (plan, startedAt, expiresAt) => expiresAt,
    livekitReady: true,
  })
  const teacherUser = { id: 'teacherUser', role: 'teacher', is_admin: 0, display_name: 'Teacher' }
  const studentUser = { id: 'stu1', role: 'student', is_admin: 0, display_name: 'Student One' }
  const accessFor = (teacherId = 17) => ({
    roomName: `empirica-teacher-${teacherId}`,
    teacherId,
    teacherUserId: 'teacherUser',
    teacherName: 'Teacher',
    maxVideoQuality: '720p',
    maxHeight: 720,
    maxBitrateBps: 900000,
    maxSessionMinutes: 60,
    maxStudents: 15,
  })
  const call = async (path, { method = 'GET', body, user, teacher, headers = {} } = {}) => {
    const request = new Request(`https://empirica.test${path}`, {
      method,
      headers: { ...(body && method !== 'GET' ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
    })
    const res = await handleLiveRoute(ctxFor(user || teacherUser, teacher ?? (user || teacherUser).role === 'teacher', request))
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }
  const seedJoin = (status, identity = 's_stu1', teacherId = 17, extra = {}) => {
    const now = Date.now()
    state.joins.set(`empirica-teacher-${teacherId}|stu1`, {
      room_name: `empirica-teacher-${teacherId}`,
      user_id: 'stu1',
      identity,
      teacher_id: teacherId,
      status,
      requested_at: now - 5000,
      decided_at: now - 1000,
      expires_at: now + 60_000,
      ...extra,
    })
  }
  return { state, env, usageLogs, audits, call, seedJoin, accessFor, teacherUser, studentUser }
}

/* ───────────── tests ───────────── */

test('teacher with no active plan gets 403 from config', async () => {
  const t = setup()
  t.state.teacherRow = { ...t.state.teacherRow, plan: null }
  const r = await t.call('/api/live/config', { user: t.teacherUser, teacher: true })
  assert.equal(r.status, 403)
})

test('teacher config on Cloudflare returns provider facts and a session id', async () => {
  const t = setup()
  const r = await t.call('/api/live/config', { user: t.teacherUser, teacher: true })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.provider, 'cloudflare')
  assert.equal(r.body.sessionId, 7)
  assert.equal(r.body.roomName, 'empirica-teacher-17')
})

test('unenrolled student join-request is 403', async () => {
  const t = setup()
  const r = await t.call('/api/live/join-request', {
    method: 'POST',
    user: t.studentUser,
    teacher: false,
    body: { roomName: 'empirica-teacher-17' },
  })
  assert.equal(r.status, 403)
})

test('the room cannot be chosen by the client: a room the server does not grant is 403', async () => {
  const t = setup()
  t.state.access = t.accessFor(17) // enrolled with teacher 17 only
  const r = await t.call('/api/live/join-request', {
    method: 'POST',
    user: t.studentUser,
    teacher: false,
    body: { roomName: 'empirica-teacher-99' },
  })
  assert.equal(r.status, 403)
  assert.equal(t.state.joins.size, 0)
})

test('pending student gets no media and no socket', async () => {
  const t = setup()
  t.state.access = t.accessFor()
  t.seedJoin('pending')
  const media = await t.call('/api/live/media/session', {
    method: 'POST',
    user: t.studentUser,
    teacher: false,
    body: { purpose: 'mic', roomName: 'empirica-teacher-17' },
  })
  assert.equal(media.status, 403)
  const sock = await t.call('/api/live/socket?roomName=empirica-teacher-17', { user: t.studentUser, teacher: false, headers: { Upgrade: 'websocket' } })
  assert.equal(sock.status, 403)
  assert.ok(!t.state.doCalls.some((c) => c.url.includes('/media/session')), 'no media reached the DO')
})

test('declined student sees declined, with no identity or token material', async () => {
  const t = setup()
  t.state.access = t.accessFor()
  t.seedJoin('declined')
  const r = await t.call('/api/live/join-status?roomName=empirica-teacher-17', { user: t.studentUser, teacher: false })
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'declined')
  assert.equal(r.body.identity, undefined)
  assert.equal(r.body.token, undefined)
})

test('approved student on Cloudflare gets provider + identity, never a token', async () => {
  const t = setup()
  t.state.access = t.accessFor()
  t.seedJoin('approved')
  const r = await t.call('/api/live/join-status?roomName=empirica-teacher-17', { user: t.studentUser, teacher: false })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.status, 'approved')
  assert.equal(r.body.provider, 'cloudflare')
  assert.equal(r.body.identity, 's_stu1')
  assert.equal(r.body.token, undefined)
})

test('ended class: media is refused by the authority (409 passthrough)', async () => {
  const t = setup()
  t.state.access = t.accessFor()
  t.seedJoin('approved')
  t.state.doEnded = true
  const r = await t.call('/api/live/media/session', {
    method: 'POST',
    user: t.studentUser,
    teacher: false,
    body: { purpose: 'recv', roomName: 'empirica-teacher-17' },
  })
  assert.equal(r.status, 409)
  assert.equal(r.body.code, 'ended')
})

test('a student calling teacher routes gets 403', async () => {
  const t = setup()
  t.state.access = t.accessFor()
  t.seedJoin('approved')
  for (const [path, method] of [
    ['/api/live/mic', 'POST'],
    ['/api/live/end', 'POST'],
    ['/api/live/recording', 'POST'],
    ['/api/live/attendees', 'GET'],
    ['/api/live/waiting/accept', 'POST'],
  ]) {
    const r = await t.call(path, { method, user: t.studentUser, teacher: false, body: { identity: 's_other', allowed: true, on: true } })
    assert.equal(r.status, 403, `${method} ${path} -> ${r.status}`)
  }
})

test('waiting accept approves in D1 and admits in the DO; cap blocks at the plan limit', async () => {
  const t = setup()
  t.seedJoin('pending')
  const r = await t.call('/api/live/waiting/accept', {
    method: 'POST',
    user: t.teacherUser,
    teacher: true,
    body: { identity: 's_stu1' },
  })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(t.state.doCalls.some((c) => c.url.includes('/admit')), 'DO admit called')
  assert.equal([...t.state.joins.values()][0].status, 'approved')

  const t2 = setup()
  t2.seedJoin('pending')
  t2.state.approvedCount = 15 // yearly s15 cap
  const blocked = await t2.call('/api/live/waiting/accept', {
    method: 'POST',
    user: t2.teacherUser,
    teacher: true,
    body: { identity: 's_stu1' },
  })
  assert.equal(blocked.status, 403)
  assert.ok(t2.usageLogs.some((e) => e.kind === 'limit_block'))
})

test('mic grant passes the DO 409 through (one speaker)', async () => {
  const t = setup()
  t.state.micConflict = true
  const r = await t.call('/api/live/mic', {
    method: 'POST',
    user: t.teacherUser,
    teacher: true,
    body: { identity: 's_stu1', allowed: true },
  })
  assert.equal(r.status, 409)
  assert.match(r.body.error, /already speaking/)
})

test('usage-ping records live_rt_ping on Cloudflare and live_ping on LiveKit', async () => {
  const t = setup()
  const r = await t.call('/api/live/usage-ping', {
    method: 'POST',
    user: t.teacherUser,
    teacher: true,
    body: { durationSec: 30, participants: 3 },
  })
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'cloudflare')
  assert.equal(t.usageLogs.at(-1).kind, 'live_rt_ping')

  const t2 = setup()
  t2.env.LIVE = undefined // no Realtime binding: falls back to LiveKit
  t2.env.LIVE_MEDIA_PROVIDER = 'livekit'
  const r2 = await t2.call('/api/live/usage-ping', {
    method: 'POST',
    user: t2.teacherUser,
    teacher: true,
    body: { durationSec: 30, participants: 3 },
  })
  assert.equal(r2.body.provider, 'livekit')
  assert.equal(t2.usageLogs.at(-1).kind, 'live_ping')
})

test('ipad endpoints explain the native share path (410)', async () => {
  const t = setup()
  const r = await t.call('/api/live/ipad', { method: 'POST', user: t.teacherUser, teacher: true, body: {} })
  assert.equal(r.status, 410)
})
