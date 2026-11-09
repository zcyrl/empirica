/**
 * Empirica Live Classroom API — standalone Node/Express service.
 *
 * This is the Node equivalent of `functions/api/[[route]].ts` for deployments
 * that run Express instead of Cloudflare Pages Functions. It deliberately does
 * NOT trust `role`, `identity`, or `roomName` from the browser:
 *
 *   - the session cookie is verified by asking the existing Empirica backend
 *     (`/api/auth/me`);
 *   - a teacher's room is looked up through `/api/teacher/room`;
 *   - a student's room access is checked against their enrollments returned by
 *     `/api/courses`.
 *
 * The LiveKit API secret never reaches the client.
 */
import 'dotenv/config'
import { createHash } from 'node:crypto'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import {
  AccessToken,
  DataPacket_Kind,
  RoomServiceClient,
  TrackSource,
} from 'livekit-server-sdk'

const PORT = Number(process.env.PORT || 8788)
const EMPIRICA_ORIGIN = (process.env.EMPIRICA_ORIGIN || 'http://127.0.0.1:8787').replace(/\/+$/, '')
const LIVEKIT_URL = (process.env.LIVEKIT_URL || '').trim().replace(/\/+$/, '')
const LIVEKIT_API_KEY = (process.env.LIVEKIT_API_KEY || '').trim()
const LIVEKIT_API_SECRET = (process.env.LIVEKIT_API_SECRET || '').trim()
const CORS_ORIGINS = (process.env.CORS_ORIGIN || EMPIRICA_ORIGIN)
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean)
const TOKEN_TTL_SECONDS = 2 * 60 * 60

if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
  console.error('Missing LIVEKIT_URL, LIVEKIT_API_KEY, or LIVEKIT_API_SECRET.')
  process.exit(1)
}

const wsUrl = LIVEKIT_URL.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:')
const roomClient = new RoomServiceClient(
  LIVEKIT_URL.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:'),
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
)

const CONTROL_TOPIC = 'empirica-control'
const SPEAKER_TOKEN_TTL = 10 * 60
const liveRoomName = (teacherId) => `empirica-teacher-${teacherId}`
/**
 * The audience room is permanently blind: students are `hidden` and cannot
 * publish. LiveKit cannot deliver a hidden publisher's track to the host's
 * client (the host has no participant object to attach it to), so approved
 * speaking happens in this one-at-a-time side room. The teacher joins as a
 * hidden, subscribe-only listener; the student sees no other student.
 */
const speakerRoomName = (teacherId) => `${liveRoomName(teacherId)}-speaker`
const teacherRoomId = (roomName) => {
  const match = /^empirica-teacher-(\d+)$/.exec(roomName)
  return match ? Number(match[1]) : null
}

const hashId = (...parts) => createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 24)
const teacherIdentity = (teacherId) => `t_${hashId('teacher-room', String(teacherId))}`
const teacherListenerIdentity = (teacherId) => `tl_${hashId('teacher-speaker', String(teacherId))}`
const studentIdentity = (userId) => `s_${hashId('student', String(userId))}`

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/* ─────────────────────────── session helpers ─────────────────────────── */

const sessionCache = new Map()
const SESSION_TTL_MS = 15_000
const SESSION_CACHE_MAX = 1000

function cacheSession(key, value) {
  if (sessionCache.size >= SESSION_CACHE_MAX) {
    const oldest = sessionCache.keys().next().value
    if (oldest) sessionCache.delete(oldest)
  }
  sessionCache.set(key, value)
}

async function fetchEmpirica(path, cookie) {
  const response = await fetch(`${EMPIRICA_ORIGIN}${path}`, {
    headers: { cookie, accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) return null
  return response.json()
}

async function sessionUser(req) {
  const cookie = req.headers.cookie
  if (!cookie) return null

  const cacheKey = createHash('sha256').update(cookie).digest('hex')
  const cached = sessionCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.user

  const user = await fetchEmpirica('/api/auth/me', cookie)
  if (!user?.id) return null
  cacheSession(cacheKey, { user, expiresAt: Date.now() + SESSION_TTL_MS })
  return user
}

async function requireSession(req, _res, next) {
  try {
    const user = await sessionUser(req)
    if (!user) throw new HttpError(401, 'Sign in to join the live classroom.')
    req.user = user
    req.sessionCookie = req.headers.cookie
    next()
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(503, 'Session verification failed.'))
  }
}

const contextCache = new Map()
const CONTEXT_CACHE_MAX = 1000

function cacheGet(key) {
  const hit = contextCache.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.value
  if (hit) contextCache.delete(key)
  return null
}

function cacheSet(key, value, ttlMs) {
  if (contextCache.size >= CONTEXT_CACHE_MAX) {
    const oldest = contextCache.keys().next().value
    if (oldest) contextCache.delete(oldest)
  }
  contextCache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

/** Teacher's room, resolved by the existing backend (never from the client). */
async function teacherContext(req) {
  const cacheKey = `teacher:${req.user.id}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  const data = await fetchEmpirica('/api/teacher/room', req.sessionCookie)
  if (!data?.room?.id) throw new HttpError(403, 'No Teacher Room is linked to this account.')
  const teacherId = Number(data.room.id)
  const context = {
    teacherId,
    roomName: liveRoomName(teacherId),
    teacherName: data.room.name || 'Teacher',
    active: data.plan?.active === true,
  }
  // Short cache keeps the 3-second attendee poll from hammering the main API.
  cacheSet(cacheKey, context, 30_000)
  return context
}

/** Student room access is verified against real course enrollments. */
async function studentContext(req, roomName) {
  const teacherId = teacherRoomId(roomName)
  if (!teacherId) throw new HttpError(400, 'Invalid classroom link.')

  const cacheKey = `student:${req.user.id}:${teacherId}`
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  const courses = await fetchEmpirica('/api/courses', req.sessionCookie)
  if (!Array.isArray(courses)) throw new HttpError(403, 'Could not verify your enrollment.')

  const enrolled = courses.some(
    (course) => Number(course.teacherId) === teacherId && course.enrolled === true,
  )
  if (!enrolled) throw new HttpError(403, 'You are not enrolled in this teacher’s class.')

  const teacherCourse = courses.find((course) => Number(course.teacherId) === teacherId)
  const context = {
    teacherId,
    roomName,
    teacherName: teacherCourse?.teacherName || 'Your teacher',
    teacherIdentity: teacherIdentity(teacherId),
  }
  cacheSet(cacheKey, context, 30_000)
  return context
}

/* ─────────────────────────── LiveKit helpers ─────────────────────────── */

function parseMetadata(raw) {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function normalizeSource(source) {
  if (typeof source === 'number') return source
  const value = String(source || '').toUpperCase()
  if (/^\d+$/.test(value)) return Number(value)
  return TrackSource[value] ?? TrackSource.UNKNOWN
}

function isMicTrack(track) {
  return normalizeSource(track.source) === TrackSource.MICROPHONE
}
function isCameraTrack(track) {
  return normalizeSource(track.source) === TrackSource.CAMERA
}
function isScreenTrack(track) {
  return normalizeSource(track.source) === TrackSource.SCREEN_SHARE
}

function attendeeFromParticipant(participant, now, speaking = false) {
  const metadata = parseMetadata(participant.metadata)
  const permission = participant.permission ?? {}
  const sources = Array.isArray(permission.canPublishSources) ? permission.canPublishSources : []
  const micAllowed =
    metadata.micAllowed === true ||
    (permission.canPublish === true &&
      (sources.length === 0 ||
        sources.some((source) => normalizeSource(source) === TrackSource.MICROPHONE)))

  const state = Number(participant.state)
  const status =
    state === 2 || state === 1 ? 'live' : state === 0 ? 'joining' : state === 3 ? 'left' : 'unknown'
  const joinedRaw = Number(participant.joinedAt ?? 0)
  const joinedAt = joinedRaw > 0 && joinedRaw < 1_000_000_000_000 ? joinedRaw * 1000 : joinedRaw
  const tracks = Array.isArray(participant.tracks) ? participant.tracks : []

  return {
    identity: participant.identity,
    name: participant.name || metadata.alias || 'Student',
    alias: typeof metadata.alias === 'string' ? metadata.alias : null,
    state: state === 0 ? 'JOINING' : state === 1 ? 'JOINED' : state === 2 ? 'ACTIVE' : 'DISCONNECTED',
    status,
    joinedAt: joinedAt || null,
    isPublisher: participant.isPublisher === true,
    micEnabled: speaking,
    cameraEnabled: tracks.some((track) => isCameraTrack(track) && track.muted !== true),
    screenShareEnabled: tracks.some((track) => isScreenTrack(track) && track.muted !== true),
    micAllowed,
    hidden: permission.hidden === true,
    handRaised: metadata.handRaised === true,
    handRaisedAt: typeof metadata.handRaisedAt === 'number' ? metadata.handRaisedAt : null,
    lastSeen: now,
  }
}

async function revokeMicPublish(roomName, identity) {
  await roomClient.updateParticipant(roomName, identity, {
    // The audience room is subscribe-only at all times. Permissions are
    // replaced atomically; `hidden: true` must be present in every update or
    // the student becomes visible to the rest of the room.
    permission: {
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
      canPublishSources: [],
      hidden: true,
    },
  })
}

async function updateMetadata(roomName, identity, currentMetadata, patch) {
  await roomClient.updateParticipant(roomName, identity, {
    metadata: JSON.stringify({ ...parseMetadata(currentMetadata), ...patch }),
  })
}

async function sendControl(roomName, payload, destinations) {
  await roomClient.sendData(
    roomName,
    new TextEncoder().encode(JSON.stringify(payload)),
    DataPacket_Kind.RELIABLE,
    { topic: CONTROL_TOPIC, destinationIdentities: destinations },
  )
}

async function muteMicTracks(roomName, participant) {
  const activeMicTracks = (participant.tracks || []).filter(
    (track) => isMicTrack(track) && track.muted !== true,
  )
  for (const track of activeMicTracks) {
    await roomClient.mutePublishedTrack(roomName, participant.identity, track.sid, true)
  }
  return activeMicTracks.length
}

async function teacherListenerToken(teacherId, user) {
  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: teacherListenerIdentity(teacherId),
    name: `${displayName(user)} (audio)`,
    metadata: JSON.stringify({ role: 'teacher-speaker-listener' }),
    ttl: TOKEN_TTL_SECONDS,
  })
  token.addGrant({
    room: speakerRoomName(teacherId),
    roomJoin: true,
    // Listen only: the student already hears the teacher from the main room.
    canPublish: false,
    canSubscribe: true,
    canPublishData: false,
    // Invisible to the approved student, who should see no other participants.
    hidden: true,
  })
  return token.toJwt()
}

async function removeSpeakerParticipant(teacherId, identity) {
  const room = speakerRoomName(teacherId)
  try {
    await roomClient.removeParticipant(room, identity)
  } catch {
    /* the student may not have connected to the side room */
  }
}

/* ─────────────────────────────── app ─────────────────────────────────── */

const app = express()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(
  helmet({
    contentSecurityPolicy: false,
    // The API is safe to load from the allowed origins; CORS still restricts
    // which origins may read responses with credentials.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true)
      callback(null, CORS_ORIGINS.includes(origin))
    },
    credentials: true,
  }),
)
app.use(express.json({ limit: '16kb' }))

/** CSRF defense for cookie-authenticated mutations. */
app.use((req, _res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin
    if (origin && !CORS_ORIGINS.includes(origin.replace(/\/+$/, ''))) {
      return next(new HttpError(403, 'Cross-origin request blocked.'))
    }
    const fetchSite = req.headers['sec-fetch-site']
    if (!origin && fetchSite && !['same-origin', 'same-site'].includes(fetchSite)) {
      return next(new HttpError(403, 'Cross-origin request blocked.'))
    }
  }
  next()
})

const tokenLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  message: { error: 'Too many token requests. Wait a minute and try again.' },
})
const actionLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  message: { error: 'Too many classroom actions. Wait a moment.' },
})

app.get('/healthz', (_req, res) => res.json({ ok: true }))

app.post('/api/livekit/token', requireSession, tokenLimiter, async (req, res) => {
  const role = req.body?.role
  if (role !== 'teacher' && role !== 'student') {
    throw new HttpError(400, 'role must be either "teacher" or "student".')
  }
  const userIsTeacher = req.user.role === 'teacher' || req.user.isAdmin === true
  if (role === 'teacher' && !userIsTeacher) {
    throw new HttpError(403, 'Forbidden — teacher account required.')
  }
  if (role === 'student' && req.user.role !== 'student') {
    throw new HttpError(403, 'Forbidden — student account required.')
  }

  if (role === 'teacher') {
    const teacher = await teacherContext(req)
    if (!teacher.active) throw new HttpError(403, 'Your room plan is not active.')
    if (req.body.roomName && req.body.roomName !== teacher.roomName) {
      throw new HttpError(403, 'This room does not belong to you.')
    }

    const identity = teacherIdentity(teacher.teacherId)
    if (req.body.identity && req.body.identity !== identity) {
      throw new HttpError(403, 'Identity must match the signed-in user.')
    }

    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: displayName(req.user),
      metadata: JSON.stringify({ role: 'teacher' }),
      ttl: TOKEN_TTL_SECONDS,
    })
    token.addGrant({
      room: teacher.roomName,
      roomJoin: true,
      roomAdmin: true,
      canPublish: true,
      canPublishSources: [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ],
      canSubscribe: true,
      canPublishData: true,
    })

    return res.json({
      token: await token.toJwt(),
      wsUrl,
      roomName: teacher.roomName,
      identity,
      role,
      teacherIdentity: identity,
      teacherName: displayName(req.user),
      speakerRoomName: speakerRoomName(teacher.teacherId),
      speakerToken: await teacherListenerToken(teacher.teacherId, req.user),
      expiresIn: TOKEN_TTL_SECONDS,
    })
  }

  const roomName = String(req.body.roomName || '').trim()
  if (!roomName) throw new HttpError(400, 'roomName is required.')
  const access = await studentContext(req, roomName)
  const identity = studentIdentity(req.user.id)
  if (req.body.identity && req.body.identity !== identity) {
    throw new HttpError(403, 'Identity must match the signed-in user.')
  }

  // Enforce waiting-room approval from the main backend before issuing a token.
  const joinStatus = await fetchEmpirica(
    `/api/livekit/join-status?roomName=${encodeURIComponent(roomName)}`,
    req.sessionCookie,
  )
  if (!joinStatus || joinStatus.status !== 'approved') {
    throw new HttpError(403, 'The teacher has not accepted your request yet.')
  }
  if (!joinStatus.teacherPresent) {
    throw new HttpError(409, 'The teacher has not joined the classroom yet.')
  }

  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name: displayName(req.user),
    metadata: JSON.stringify({
      role: 'student',
      alias: req.user.alias || identity.slice(0, 12),
      handRaised: false,
    }),
    ttl: TOKEN_TTL_SECONDS,
  })
  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: false,
    canSubscribe: true,
    // Students cannot publish data packets; backend endpoints handle hand
    // raising and teacher controls, so no student can broadcast to the room.
    canPublishData: false,
    hidden: true,
  })

  return res.json({
    token: await token.toJwt(),
    wsUrl,
    roomName,
    identity,
    role,
    teacherIdentity: access.teacherIdentity,
    teacherName: access.teacherName,
    speakerRoomName: speakerRoomName(access.teacherId),
    expiresIn: TOKEN_TTL_SECONDS,
  })
})

app.get('/api/livekit/participants', requireSession, async (req, res) => {
  if (req.user.role !== 'teacher' && req.user.isAdmin !== true) {
    throw new HttpError(403, 'Forbidden — teachers only.')
  }
  const teacher = await teacherContext(req)
  const participants = await roomClient.listParticipants(teacher.roomName)

  const speaking = new Set()
  try {
    const speakerParticipants = await roomClient.listParticipants(speakerRoomName(teacher.teacherId))
    for (const participant of speakerParticipants) {
      if ((participant.tracks || []).some((track) => isMicTrack(track) && track.muted !== true)) {
        speaking.add(participant.identity)
      }
    }
  } catch {
    /* no side room yet */
  }

  const ownIdentity = teacherIdentity(teacher.teacherId)
  const now = Date.now()
  const attendees = participants
    .filter((participant) => participant.identity !== ownIdentity)
    .map((participant) => attendeeFromParticipant(participant, now, speaking.has(participant.identity)))
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
  res.json({
    roomName: teacher.roomName,
    speakerRoomName: speakerRoomName(teacher.teacherId),
    attendees,
    serverTime: now,
  })
})

app.post('/api/livekit/participants/mute', requireSession, actionLimiter, async (req, res) => {
  if (req.user.role !== 'teacher' && req.user.isAdmin !== true) {
    throw new HttpError(403, 'Forbidden — teachers only.')
  }
  const teacher = await teacherContext(req)
  const identity = String(req.body?.identity || '')
  if (!identity.startsWith('s_')) throw new HttpError(400, 'Invalid student identity.')

  const participant = await roomClient.getParticipant(teacher.roomName, identity)
  const mutedTracks = await muteMicTracks(teacher.roomName, participant)
  await revokeMicPublish(teacher.roomName, identity)
  await removeSpeakerParticipant(teacher.teacherId, identity)
  await updateMetadata(teacher.roomName, identity, participant.metadata, {
    micAllowed: false,
    micAllowedAt: null,
    handRaised: false,
    handRaisedAt: null,
  })
  await sendControl(teacher.roomName, { type: 'mic-revoked', reason: 'teacher' }, [identity])
  res.json({ ok: true, mutedTracks })
})

app.post('/api/livekit/participants/permission', requireSession, actionLimiter, async (req, res) => {
  if (req.user.role !== 'teacher' && req.user.isAdmin !== true) {
    throw new HttpError(403, 'Forbidden — teachers only.')
  }
  const teacher = await teacherContext(req)
  const identity = String(req.body?.identity || '')
  const allowMic = req.body?.allowMic === true
  if (!identity.startsWith('s_')) throw new HttpError(400, 'Invalid student identity.')

  const participants = await roomClient.listParticipants(teacher.roomName)
  const participant = participants.find((item) => item.identity === identity)
  if (!participant) throw new HttpError(404, 'That student is no longer in the room.')

  if (allowMic) {
    const anotherSpeaker = participants.find(
      (item) => item.identity !== identity && parseMetadata(item.metadata).micAllowed === true,
    )
    if (anotherSpeaker) {
      throw new HttpError(409, 'Another student is already speaking. Revoke their mic first.')
    }
    // Remove a stale side-room connection from a student who closed the tab.
    try {
      const speakerParticipants = await roomClient.listParticipants(speakerRoomName(teacher.teacherId))
      for (const item of speakerParticipants) {
        if (item.identity.startsWith('s_') && item.identity !== identity) {
          await removeSpeakerParticipant(teacher.teacherId, item.identity)
        }
      }
    } catch {
      /* no side room yet */
    }
  }

  // The audience room stays subscribe-only in both directions of the grant.
  await revokeMicPublish(teacher.roomName, identity)
  if (!allowMic) {
    await muteMicTracks(teacher.roomName, participant)
    await removeSpeakerParticipant(teacher.teacherId, identity)
  }
  await updateMetadata(teacher.roomName, identity, participant.metadata, {
    micAllowed: allowMic,
    micAllowedAt: allowMic ? Date.now() : null,
    handRaised: false,
    handRaisedAt: null,
  })
  await sendControl(
    teacher.roomName,
    {
      type: 'mic-permission',
      allowed: allowMic,
      speakerRoom: speakerRoomName(teacher.teacherId),
    },
    [identity],
  )
  res.json({ ok: true, allowMic, speakerRoomName: speakerRoomName(teacher.teacherId) })
})

app.post('/api/livekit/speaker-token', requireSession, tokenLimiter, async (req, res) => {
  const roomName = String(req.body?.roomName || '').trim()

  if (req.user.role === 'teacher' || req.user.isAdmin === true) {
    const teacher = await teacherContext(req)
    return res.json({
      token: await teacherListenerToken(teacher.teacherId, req.user),
      wsUrl,
      roomName: speakerRoomName(teacher.teacherId),
      identity: teacherListenerIdentity(teacher.teacherId),
      role: 'teacher',
      expiresIn: TOKEN_TTL_SECONDS,
    })
  }

  if (req.user.role !== 'student') throw new HttpError(403, 'Forbidden — students only.')
  const access = await studentContext(req, roomName)
  const identity = studentIdentity(req.user.id)
  const participant = await roomClient.getParticipant(roomName, identity)
  if (parseMetadata(participant.metadata).micAllowed !== true) {
    throw new HttpError(403, 'Your teacher has not granted you microphone access.')
  }

  const room = speakerRoomName(access.teacherId)
  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name: displayName(req.user),
    metadata: JSON.stringify({
      role: 'student-speaker',
      alias: req.user.alias || identity.slice(0, 12),
    }),
    ttl: SPEAKER_TOKEN_TTL,
  })
  token.addGrant({
    room,
    roomJoin: true,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE],
    canSubscribe: false,
    canPublishData: false,
    // Must be visible so the teacher's listener can attach the mic track.
    hidden: false,
  })

  res.json({
    token: await token.toJwt(),
    wsUrl,
    roomName: room,
    identity,
    role: 'student',
    expiresIn: SPEAKER_TOKEN_TTL,
  })
})

app.post('/api/livekit/hand-raise', requireSession, actionLimiter, async (req, res) => {
  if (req.user.role !== 'student') throw new HttpError(403, 'Only students raise hands.')
  const roomName = String(req.body?.roomName || '').trim()
  const raised = req.body?.raised !== false
  const access = await studentContext(req, roomName)
  const identity = studentIdentity(req.user.id)
  const participant = await roomClient.getParticipant(roomName, identity)

  await updateMetadata(roomName, identity, participant.metadata, {
    handRaised: raised,
    handRaisedAt: raised ? Date.now() : null,
  })

  await sendControl(
    roomName,
    {
      type: 'hand-raise',
      identity,
      name: displayName(req.user),
      alias: req.user.alias || null,
      raised,
    },
    [access.teacherIdentity],
  ).catch(() => {
    /* Polling is authoritative; the instant toast is best-effort. */
  })

  res.json({ ok: true, handRaised: raised })
})

app.post('/api/livekit/room/end', requireSession, actionLimiter, async (req, res) => {
  if (req.user.role !== 'teacher' && req.user.isAdmin !== true) {
    throw new HttpError(403, 'Forbidden — teachers only.')
  }
  const teacher = await teacherContext(req)
  await roomClient.deleteRoom(teacher.roomName)
  await roomClient.deleteRoom(speakerRoomName(teacher.teacherId)).catch(() => {
    /* side room may not exist */
  })
  res.json({ ok: true })
})

function displayName(user) {
  return (
    user.displayName ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.alias ||
    'Empirica user'
  )
}

app.use((_req, res) => res.status(404).json({ error: 'Not found' }))

app.use((error, _req, res, _next) => {
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: error.message })
  }
  // LiveKit/Twirp errors are safe to surface as a short message; never include
  // the API secret or a stack trace.
  const message = error instanceof Error ? error.message : 'Unexpected classroom error.'
  console.error('[livekit]', message)
  res.status(502).json({ error: message })
})

app.listen(PORT, () => {
  console.log(`Empirica LiveKit API listening on http://127.0.0.1:${PORT}`)
  console.log(`Session origin: ${EMPIRICA_ORIGIN}`)
  console.log(`Allowed origins: ${CORS_ORIGINS.join(', ')}`)
})

export { app }
