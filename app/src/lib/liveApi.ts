import { api } from './api'

/**
 * Provider-neutral live-class API client (`/api/live/*`). The LiveKit stage
 * keeps using livekitApi.ts; the Cloudflare Realtime stage uses these.
 * `provider` in responses says which media path the class runs on.
 */
export type LiveProvider = 'cloudflare' | 'livekit'

export interface LiveConfigResponse {
  provider: LiveProvider
  roomName: string
  teacherId: number
  sessionId: number | null
  identity: string
  teacherName: string
  studentTier?: string
  maxStudents?: number | null
  maxVideoQuality?: '720p' | '1080p'
  maxHeight?: number
  maxBitrateBps?: number
  maxSessionMinutes?: number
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

export type LiveJoinStatus = 'pending' | 'approved' | 'declined' | 'expired' | 'none'

export interface LiveJoinResponse {
  status: LiveJoinStatus
  provider: LiveProvider | null
  teacherPresent: boolean
  roomName: string
  teacherName?: string
  requestedAt?: number
  identity?: string
  teacherIdentity?: string
  maxVideoQuality?: '720p' | '1080p'
  maxHeight?: number
  maxBitrateBps?: number
  maxSessionMinutes?: number
  expiresIn?: number
}

export function getLiveConfig(): Promise<LiveConfigResponse> {
  return api<LiveConfigResponse>('/api/live/config')
}

export function requestJoin(roomName: string): Promise<LiveJoinResponse> {
  return api<LiveJoinResponse>('/api/live/join-request', { method: 'POST', body: JSON.stringify({ roomName }) })
}

export function getJoinStatus(roomName: string): Promise<LiveJoinResponse> {
  return api<LiveJoinResponse>(`/api/live/join-status?roomName=${encodeURIComponent(roomName)}`)
}

export function listAttendees(): Promise<AttendeesResponse> {
  return api<AttendeesResponse>('/api/live/attendees')
}

export function acceptWaitingStudent(identity: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/live/waiting/accept', { method: 'POST', body: JSON.stringify({ identity }) })
}

export function declineWaitingStudent(identity: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/live/waiting/decline', { method: 'POST', body: JSON.stringify({ identity }) })
}

/** Grant/revoke the single-speaker mic. Revoke cuts media on the server at once. */
export function setStudentMic(identity: string, allowed: boolean): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/live/mic', { method: 'POST', body: JSON.stringify({ identity, allowed }) })
}

export function setHandRaised(roomName: string, raised: boolean): Promise<{ ok: boolean; handRaised: boolean }> {
  return api<{ ok: boolean; handRaised: boolean }>('/api/live/hand', {
    method: 'POST',
    body: JSON.stringify({ roomName, raised }),
  })
}

export function setLiveRecording(on: boolean): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/live/recording', { method: 'POST', body: JSON.stringify({ on }) })
}

export function endLiveClass(): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/live/end', { method: 'POST' })
}

export function leaveLiveRoomBeacon(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon('/api/live/leave', new Blob(['{}'], { type: 'application/json' }))
      return
    }
    void fetch('/api/live/leave', { method: 'POST', credentials: 'include', keepalive: true })
  } catch {
    /* best-effort beacon on tab close */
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
  return api<{ ok: boolean }>('/api/live/usage-ping', { method: 'POST', body: JSON.stringify(payload) })
}

/** The link a teacher shares with students (same shape as the LiveKit stage). */
export function studentClassLinkFallback(roomName: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${window.location.origin}${base}live/student/${encodeURIComponent(roomName)}`
}

/** Control-socket URL for this origin (same path in dev proxy and prod). */
export function liveSocketUrl(roomName?: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const qs = roomName ? `?roomName=${encodeURIComponent(roomName)}` : ''
  return `${proto}//${window.location.host}/api/live/socket${qs}`
}
