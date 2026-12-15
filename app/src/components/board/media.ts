/**
 * The interface the board page uses for voice and camera, whichever provider
 * serves them (Cloudflare Realtime by default, LiveKit as the fallback).
 */
export interface BoardMediaClient {
  micOn: boolean
  cameraOn: boolean
  busy: boolean
  micBusy: boolean
  cameraBusy: boolean
  error: string | null
  needsUnlock: boolean
  /** Who is speaking right now: student uids (teacher view) or 'me'. */
  speaking: Set<string>
  allowCamera: boolean

  onChange(fn: () => void): () => unknown
  /** The video element for a tile owner ('self', 'teacher', `student:<uid>`), or null. */
  getVideo(owner: string): HTMLVideoElement | null
  unlock(): Promise<void>

  setTeacherMic(on: boolean): Promise<void>
  setTeacherCamera(on: boolean): Promise<void>
  /** Teacher: the unmuted, online students right now. */
  syncListeners(uids: string[]): Promise<void>

  joinAudience(): Promise<void>
  setStudentMic(on: boolean): Promise<void>
  setStudentCamera(on: boolean): Promise<void>
  /** Teacher muted us: stop publishing at once. */
  leaveSpeaker(): Promise<void>

  /** The server says what we receive changed (optional per provider). */
  resync?(): void
  /** Teacher: admitted students online, for usage accounting. */
  setAudienceSize?(n: number): void
  /** This device's live microphone track(s), for mixing into a local recording. */
  micTracks?(): MediaStreamTrack[]
  /** Remote voice track(s) this client receives (teacher: unmuted students), for board recording. */
  remoteAudioTracks?(): MediaStreamTrack[]
  stop(): void
}

/** A friendly message for getUserMedia / playback errors. */
export function mediaErrorMessage(e: unknown, kind: 'microphone' | 'camera' = 'microphone'): string {
  const err = e as { name?: string; message?: string }
  const label = kind === 'camera' ? 'Camera' : 'Microphone'
  if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError')
    return `${label} permission is blocked. Allow it in the browser address bar and try again.`
  if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') return `No ${kind} was found on this device.`
  if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError')
    return `Your ${kind} is being used by another app. Close it and try again.`
  if (err?.name === 'OverconstrainedError') return `Your ${kind} does not support the required settings.`
  if (err?.name === 'SecurityError') return `${label} access needs a secure (https) page.`
  return err?.message || 'Voice failed.'
}
