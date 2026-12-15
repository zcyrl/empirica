import { api } from './api'

/**
 * Live classroom API client.
 *
 * By default this talks to the same Cloudflare Pages Function that powers the
 * rest of Empirica (`/api/livekit/*`). If the LiveKit endpoints are deployed
 * as a separate Node service, set `VITE_LIVEKIT_API_URL` to its origin, e.g.
 * `https://live-api.empirica.example` and make sure it allows credentials.
 */
const LIVEKIT_BASE = ((import.meta.env.VITE_LIVEKIT_API_URL as string | undefined) ?? '').replace(/\/+$/, '')

async function livekitRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!LIVEKIT_BASE) return api<T>(`/api/livekit${path}`, init)

  const response = await fetch(`${LIVEKIT_BASE}/api/livekit${path}`, {
    ...init,
    credentials: 'include',
    headers: init.body
      ? { 'content-type': 'application/json', ...(init.headers || {}) }
      : init.headers,
  })

  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const body = (await response.json()) as { error?: string }
      if (body?.error) message = body.error
    } catch {
      /* keep the status message */
    }
    throw new Error(message)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export type LiveClassRole = 'teacher' | 'student'

export interface LiveTokenResponse {
  token: string
  wsUrl: string
  roomName: string
  identity: string
  role: LiveClassRole
  teacherIdentity: string
  teacherName: string
  teacherId?: number
  sessionId?: number | null
  /** Side room used for the one-at-a-time approved speaker. */
  speakerRoomName?: string
  /** Teacher-only: subscribe-only listener token for the side room. */
  speakerToken?: string
  maxVideoQuality?: '720p' | '1080p'
  maxHeight?: number
  maxBitrateBps?: number
  maxSessionMinutes?: number
  maxStudents?: number | null
  studentTier?: string
  expiresIn: number
}

export interface SpeakerTokenResponse {
  token: string
  wsUrl: string
  roomName: string
  identity: string
  role: LiveClassRole
  expiresIn: number
}

export interface LiveAttendee {
  identity: string
  name: string
  alias: string | null
  state: string
  status: 'live' | 'joining' | 'left' | 'unknown'
  joinedAt: number | null
  isPublisher: boolean
  micEnabled: boolean
  cameraEnabled: boolean
  screenShareEnabled: boolean
  micAllowed: boolean
  hidden: boolean
  handRaised: boolean
  handRaisedAt: number | null
  lastSeen: number
}

export interface WaitingStudent {
  identity: string
  name: string
  alias: string
  requestedAt: number
}

export interface AttendeesResponse {
  roomName: string
  attendees: LiveAttendee[]
  waiting: WaitingStudent[]
  serverTime: number
}

export type JoinRequestStatus = 'pending' | 'approved' | 'declined' | 'expired' | 'none'

export interface JoinRequestResponse {
  status: JoinRequestStatus
  teacherPresent: boolean
  roomName: string
  teacherName?: string
  requestedAt?: number
}

export interface JoinStatusResponse extends JoinRequestResponse {
  /** Set by the provider-neutral /api/live/join-status (Realtime stage gate). */
  provider?: string
  token?: string
  wsUrl?: string
  identity?: string
  teacherIdentity?: string
  teacherName?: string
  speakerRoomName?: string
  expiresIn?: number
}

export function getLiveToken(input: {
  roomName?: string
  role: LiveClassRole
}): Promise<LiveTokenResponse> {
  return livekitRequest<LiveTokenResponse>('/token', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function listAttendees(): Promise<AttendeesResponse> {
  return livekitRequest<AttendeesResponse>('/participants', { method: 'GET' })
}

/** Ask the teacher to admit this student into the live room. */
export function requestJoin(roomName: string): Promise<JoinRequestResponse> {
  return livekitRequest<JoinRequestResponse>('/join-request', {
    method: 'POST',
    body: JSON.stringify({ roomName }),
  })
}

/** Poll the waiting room. An approved request returns a LiveKit token once the teacher is present. */
export function getJoinStatus(roomName: string): Promise<JoinStatusResponse> {
  return livekitRequest<JoinStatusResponse>(
    `/join-status?roomName=${encodeURIComponent(roomName)}`,
    { method: 'GET' },
  )
}

export interface ScreenIngress {
  ok: boolean
  ingressId: string
  url: string
  streamKey: string
  participantIdentity: string
  roomName: string
}

/** Create/reuse an RTMP ingress for an iPad screen broadcaster. */
export function createScreenIngress(): Promise<ScreenIngress> {
  return livekitRequest<ScreenIngress>('/ingress', { method: 'POST' })
}

export function stopScreenIngress(): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/ingress/stop', { method: 'POST' })
}

export function acceptWaitingStudent(identity: string): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/waiting/accept', {
    method: 'POST',
    body: JSON.stringify({ identity }),
  })
}

export function declineWaitingStudent(identity: string): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/waiting/decline', {
    method: 'POST',
    body: JSON.stringify({ identity }),
  })
}

/** Fetch a short-lived token for the private speaker side room. */
export function getSpeakerToken(roomName: string): Promise<SpeakerTokenResponse> {
  return livekitRequest<SpeakerTokenResponse>('/speaker-token', {
    method: 'POST',
    body: JSON.stringify({ roomName }),
  })
}

export function setStudentMicPermission(identity: string, allowMic: boolean): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/participants/permission', {
    method: 'POST',
    body: JSON.stringify({ identity, allowMic }),
  })
}

export function muteStudent(identity: string): Promise<{ ok: boolean; mutedTracks: number }> {
  return livekitRequest<{ ok: boolean; mutedTracks: number }>('/participants/mute', {
    method: 'POST',
    body: JSON.stringify({ identity }),
  })
}

export function setHandRaised(roomName: string, raised: boolean): Promise<{ ok: boolean; handRaised: boolean }> {
  return livekitRequest<{ ok: boolean; handRaised: boolean }>('/hand-raise', {
    method: 'POST',
    body: JSON.stringify({ roomName, raised }),
  })
}

export function endLiveClass(): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/room/end', { method: 'POST' })
}

export function leaveLiveRoomBeacon(): void {
  const url = `${LIVEKIT_BASE}/api/livekit/room/leave`
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(url, new Blob(['{}'], { type: 'application/json' }))
      return
    }
    void fetch(url, { method: 'POST', credentials: 'include', keepalive: true })
  } catch {
    // Best-effort beacon on tab close
  }
}

export interface LiveUsagePingPayload {
  roomName?: string
  durationSec?: number
  participants?: number
  bytesEstimated?: number
  quality?: string
  downscaledFromHeight?: number
  sourceLabel?: string
}

export function sendLiveUsagePing(payload: LiveUsagePingPayload): Promise<{ ok: boolean }> {
  return livekitRequest<{ ok: boolean }>('/usage-ping', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** The link a teacher shares with students. */
export function studentClassLink(roomName: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${window.location.origin}${base}live/student/${encodeURIComponent(roomName)}`
}
