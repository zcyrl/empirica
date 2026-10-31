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
  /** Side room used for the one-at-a-time approved speaker. */
  speakerRoomName?: string
  /** Teacher-only: subscribe-only listener token for the side room. */
  speakerToken?: string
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

export interface AttendeesResponse {
  roomName: string
  attendees: LiveAttendee[]
  serverTime: number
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

/** The link a teacher shares with students. */
export function studentClassLink(roomName: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${window.location.origin}${base}live/student/${encodeURIComponent(roomName)}`
}
