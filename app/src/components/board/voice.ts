/**
 * Board voice and video over the existing live-class LiveKit project.
 *
 *  - Teacher: publishes their microphone and camera into the board's main room,
 *    and joins a hidden listener connection for each unmuted student's speaker
 *    room.
 *  - Student: hidden, subscribe-only listener in the main room (hears and sees
 *    the teacher). When the teacher unmutes them, they may publish their own
 *    mic and camera into a private speaker room that only the teacher sees.
 *
 * Camera follows the same permission as the microphone: a muted student cannot
 * start either one. livekit-client is imported lazily, so the board never
 * downloads it unless voice is used.
 */
import type { LocalVideoTrack, RemoteTrack, RemoteVideoTrack, Room } from 'livekit-client'
import type { BoardMediaClient } from './media'
import { reportDiag } from '../../lib/diag'

type LK = typeof import('livekit-client')
let lkPromise: Promise<LK> | null = null
const loadLk = () => (lkPromise ??= import('livekit-client'))
const USAGE_PING_SEC = 60

interface VoiceGrant {
  url: string
  token: string
  allowCamera?: boolean
  maxBitrateBps?: number
}

async function grant(boardId: number, path: string, body?: unknown): Promise<VoiceGrant> {
  const res = await fetch(`/api/boards/${boardId}/voice${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const data = (await res.json().catch(() => ({}))) as Partial<VoiceGrant> & { error?: string }
  if (!res.ok || !data.url || !data.token) throw new Error(data.error || `Voice failed (${res.status})`)
  return {
    url: data.url,
    token: data.token,
    allowCamera: data.allowCamera,
    maxBitrateBps: data.maxBitrateBps,
  }
}

export class BoardVoice implements BoardMediaClient {
  /** Teacher: own microphone live. Student: own microphone live (speaker room). */
  micOn = false
  /** Teacher: own camera live. Student: own camera live (speaker room). */
  cameraOn = false
  /** Any microphone/camera operation in flight. */
  busy = false
  micBusy = false
  cameraBusy = false
  error: string | null = null
  /** Browser blocked autoplay; needs a tap to start sound. */
  needsUnlock = false
  /** Who is speaking right now: student uids (teacher view) or 'me'. */
  speaking = new Set<string>()

  private main: Room | null = null
  private speaker: Room | null = null
  private listeners = new Map<string, Room>()
  private pendingListen = new Set<string>()
  private wanted = new Set<string>()
  private audioEls = new Set<HTMLMediaElement>()
  /** Video elements by owner: 'self', 'teacher' or `student:<uid>`. */
  private videos = new Map<string, { el: HTMLVideoElement; track: LocalVideoTrack | RemoteVideoTrack }>()
  private subs = new Set<() => void>()
  private stopped = false
  /** Bumped when publishing is revoked, so an in-flight start cleans up. */
  private avEpoch = 0
  private readonly boardId: number
  private readonly role: 'teacher' | 'viewer'
  allowCamera: boolean
  private maxCameraBitrateBps = 300_000
  private pingTimer: number | null = null

  constructor(boardId: number, role: 'teacher' | 'viewer', allowCamera = true) {
    this.boardId = boardId
    this.role = role
    this.allowCamera = allowCamera
  }

  onChange(fn: () => void) {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }

  private changed() {
    this.subs.forEach((fn) => fn())
  }

  private fail(e: unknown, kind: 'microphone' | 'camera' = 'microphone') {
    const err = e as { name?: string; message?: string }
    const label = kind === 'camera' ? 'Camera' : 'Microphone'
    this.error =
      err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
        ? `${label} permission is blocked. Allow it in the browser address bar and try again.`
        : err?.name === 'NotFoundError'
          ? `No ${kind} was found on this device.`
          : err?.message || 'Voice failed.'
    reportDiag({ area: 'board', board: this.boardId, kind: `livekit.${this.role}.${kind}`, message: this.error, detail: err?.name })
    this.changed()
  }

  /** Attach a video track to a tile; the caller moves the element into place. */
  private setVideo(owner: string, track: LocalVideoTrack | RemoteVideoTrack) {
    this.clearVideo(owner)
    const el = track.attach() as HTMLVideoElement
    el.autoplay = true
    el.muted = true
    el.playsInline = true
    el.style.width = '100%'
    el.style.height = '100%'
    el.style.objectFit = 'cover'
    if (owner === 'self') el.style.transform = 'scaleX(-1)'
    this.videos.set(owner, { el, track })
    this.changed()
  }

  private clearVideo(owner: string) {
    const v = this.videos.get(owner)
    if (!v) return
    this.videos.delete(owner)
    v.el.remove()
    v.track.detach(v.el)
    this.changed()
  }

  /** The video element for a tile owner, or null while that camera is off. */
  getVideo(owner: string) {
    return this.videos.get(owner)?.el ?? null
  }

  private setLocalVideo(track: LocalVideoTrack | undefined) {
    if (track) this.setVideo('self', track)
    else this.clearVideo('self')
  }

  private async connect(path: string, body?: unknown, remoteOwner?: string): Promise<Room> {
    const lk = await loadLk()
    const g = await grant(this.boardId, path, body)
    if (typeof g.allowCamera === 'boolean') this.allowCamera = g.allowCamera
    if (typeof g.maxBitrateBps === 'number' && g.maxBitrateBps > 0) {
      this.maxCameraBitrateBps = g.maxBitrateBps
    }
    this.ensureUsagePing()
    const room = new lk.Room({ adaptiveStream: false, dynacast: false })
    room.on(lk.RoomEvent.TrackSubscribed, (track: RemoteTrack, publication) => {
      if (track.kind === 'video') {
        const video = publication.videoTrack
        if (remoteOwner && video && !publication.isMuted) this.setVideo(remoteOwner, video)
        return
      }
      if (track.kind !== 'audio') return
      const el = track.attach()
      el.style.display = 'none'
      document.body.appendChild(el)
      this.audioEls.add(el)
    })
    room.on(lk.RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      if (track.kind === 'video') {
        if (remoteOwner) this.clearVideo(remoteOwner)
        return
      }
      for (const el of track.detach()) {
        el.remove()
        this.audioEls.delete(el)
      }
    })
    // Turning a camera off mutes its publication rather than unpublishing it.
    room.on(lk.RoomEvent.TrackMuted, (publication) => {
      if (publication.kind === 'video' && remoteOwner) this.clearVideo(remoteOwner)
    })
    room.on(lk.RoomEvent.TrackUnmuted, (publication) => {
      if (publication.kind !== 'video' || !remoteOwner) return
      const track = publication.videoTrack
      if (track) this.setVideo(remoteOwner, track)
    })
    room.on(lk.RoomEvent.AudioPlaybackStatusChanged, () => {
      this.needsUnlock = !room.canPlaybackAudio
      this.changed()
    })
    await room.connect(g.url, g.token, { autoSubscribe: true })
    if (!room.canPlaybackAudio) {
      this.needsUnlock = true
      this.changed()
    }
    return room
  }

  micTracks(): MediaStreamTrack[] {
    const out: MediaStreamTrack[] = []
    for (const room of [this.main, this.speaker]) {
      if (!room) continue
      for (const pub of room.localParticipant.audioTrackPublications.values()) {
        const t = pub.track?.mediaStreamTrack
        if (t && t.readyState === 'live') out.push(t)
      }
    }
    return out
  }

  /** Remote audio tracks behind the hidden <audio> elements (student voices for the teacher). */
  remoteAudioTracks(): MediaStreamTrack[] {
    const out: MediaStreamTrack[] = []
    for (const el of this.audioEls) {
      const src = el.srcObject
      if (!(src instanceof MediaStream)) continue
      for (const t of src.getAudioTracks()) if (t.readyState === 'live') out.push(t)
    }
    return out
  }

  /** Call from a click: resumes audio that the browser blocked. */
  async unlock() {
    const rooms = [this.main, this.speaker, ...this.listeners.values()].filter(Boolean) as Room[]
    await Promise.all(rooms.map((r) => r.startAudio().catch(() => {})))
    this.needsUnlock = false
    this.changed()
  }

  /* ───────────── teacher ───────────── */

  async setTeacherMic(on: boolean) {
    if (this.busy) return
    this.busy = true
    this.micBusy = true
    this.error = null
    this.changed()
    try {
      if (!this.main && on) this.main = await this.connect('')
      await this.main?.localParticipant.setMicrophoneEnabled(on, { echoCancellation: true, noiseSuppression: true })
      this.micOn = on
      if (on) void this.unlock()
    } catch (e) {
      this.fail(e, 'microphone')
    } finally {
      this.busy = false
      this.micBusy = false
      this.changed()
    }
  }

  private ensureUsagePing() {
    if (this.role !== 'teacher' || this.pingTimer !== null || this.stopped) return
    this.pingTimer = window.setInterval(() => {
      if (this.stopped) return
      const participants = Math.max(1, 1 + this.listeners.size)
      const bytesPerSecPerUser = this.cameraOn ? Math.round(this.maxCameraBitrateBps / 8) : 6_000
      void fetch('/api/teacher/room/usage-ping', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: this.boardId,
          kind: 'board_ping',
          durationSec: USAGE_PING_SEC,
          participants,
          bytesEstimated: bytesPerSecPerUser * USAGE_PING_SEC * participants,
          quality: this.cameraOn ? '480p' : 'audio',
        }),
      }).catch(() => {})
    }, USAGE_PING_SEC * 1000)
  }

  private async clampCameraTrack(track?: LocalVideoTrack | null) {
    if (!track) return
    const mediaTrack = track.mediaStreamTrack
    const rawHeight = Number(mediaTrack?.getSettings?.().height || 0)
    if (mediaTrack && rawHeight > 480) {
      await mediaTrack
        .applyConstraints({ width: { max: 640 }, height: { max: 480 }, frameRate: { max: 20 } })
        .catch(() => {})
    }
    const sender = track.sender
    if (sender && typeof sender.getParameters === 'function') {
      try {
        const params = sender.getParameters()
        if (Array.isArray(params.encodings) && params.encodings.length > 0) {
          const scaleDown = rawHeight > 480 ? Math.max(1, rawHeight / 480) : 1
          params.encodings = params.encodings.map((enc) => ({
            ...enc,
            ...(scaleDown > 1
              ? { scaleResolutionDownBy: Math.max(enc.scaleResolutionDownBy ?? 1, scaleDown) }
              : {}),
            maxBitrate: Math.min(enc.maxBitrate ?? this.maxCameraBitrateBps, this.maxCameraBitrateBps),
          }))
          await sender.setParameters(params)
        }
      } catch {
        // Ignore locked sender parameters.
      }
    }
  }

  async setTeacherCamera(on: boolean) {
    if (this.busy) return
    if (on && !this.allowCamera) {
      this.error = 'Board camera requires a 3 Months or 1 Year plan.'
      this.changed()
      return
    }
    this.busy = true
    this.cameraBusy = true
    this.error = null
    this.changed()
    try {
      if (!this.main && on) this.main = await this.connect('')
      if (!this.main) return
      const pub = await this.main.localParticipant.setCameraEnabled(on, {
        resolution: { width: 640, height: 480, frameRate: 20 },
      })
      if (on) await this.clampCameraTrack(pub?.videoTrack)
      this.cameraOn = on
      this.setLocalVideo(on ? pub?.videoTrack : undefined)
    } catch (e) {
      this.cameraOn = false
      this.setLocalVideo(undefined)
      this.fail(e, 'camera')
    } finally {
      this.busy = false
      this.cameraBusy = false
      this.changed()
    }
  }

  /** Keep one hidden listener per unmuted, online student. */
  async syncListeners(uids: string[]) {
    if (this.role !== 'teacher' || this.stopped) return
    const want = new Set(uids)
    this.wanted = want
    for (const [uid, room] of this.listeners) {
      if (want.has(uid)) continue
      this.listeners.delete(uid)
      this.speaking.delete(uid)
      this.clearVideo(`student:${uid}`)
      void room.disconnect()
      // Belt and braces: also take the student's mic out of their room.
      void fetch(`/api/boards/${this.boardId}/voice/drop`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ u: uid }),
      }).catch(() => {})
      this.changed()
    }
    for (const uid of want) {
      if (this.listeners.has(uid) || this.pendingListen.has(uid)) continue
      this.pendingListen.add(uid)
      try {
        const lk = await loadLk()
        const room = await this.connect('/listen', { u: uid }, `student:${uid}`)
        room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
          if (speakers.length) this.speaking.add(uid)
          else this.speaking.delete(uid)
          this.changed()
        })
        // The student may have been muted while we were connecting.
        if (this.stopped || !this.wanted.has(uid)) {
          this.clearVideo(`student:${uid}`)
          void room.disconnect()
        } else this.listeners.set(uid, room)
      } catch (e) {
        this.fail(e)
      } finally {
        this.pendingListen.delete(uid)
      }
    }
  }

  /* ───────────── student ───────────── */

  async joinAudience() {
    if (this.main || this.busy) return
    this.busy = true
    try {
      this.main = await this.connect('', undefined, 'teacher')
    } catch (e) {
      this.fail(e)
    } finally {
      this.busy = false
      this.changed()
    }
  }

  private async ensureSpeaker(): Promise<Room> {
    if (this.speaker) return this.speaker
    const lk = await loadLk()
    const room = await this.connect('/speak')
    room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (speakers.length) this.speaking.add('me')
      else this.speaking.delete('me')
      this.changed()
    })
    this.speaker = room
    return room
  }

  /** A permission change during connect must not leave a camera/mic running. */
  private async abandonIfRevoked(room: Room, epoch: number) {
    if (!this.stopped && epoch === this.avEpoch) return false
    if (this.speaker === room) this.speaker = null
    await room.disconnect().catch(() => {})
    return true
  }

  async setStudentMic(on: boolean) {
    if (this.busy) return
    this.busy = true
    this.micBusy = true
    this.error = null
    this.changed()
    const epoch = this.avEpoch
    try {
      if (on) {
        const room = await this.ensureSpeaker()
        if (await this.abandonIfRevoked(room, epoch)) return
        await room.localParticipant.setMicrophoneEnabled(true, { echoCancellation: true, noiseSuppression: true })
        if (await this.abandonIfRevoked(room, epoch)) return
        this.micOn = true
      } else {
        await this.speaker?.localParticipant.setMicrophoneEnabled(false)
        this.micOn = false
        this.speaking.delete('me')
        await this.releaseSpeakerIfIdle()
      }
    } catch (e) {
      this.micOn = false
      await this.releaseSpeakerIfIdle()
      this.fail(e, 'microphone')
    } finally {
      this.busy = false
      this.micBusy = false
      this.changed()
    }
  }

  async setStudentCamera(on: boolean) {
    if (this.busy) return
    if (on && !this.allowCamera) {
      this.error = 'Board camera is disabled on the teacher’s current plan.'
      this.changed()
      return
    }
    this.busy = true
    this.cameraBusy = true
    this.error = null
    this.changed()
    const epoch = this.avEpoch
    try {
      if (on) {
        const room = await this.ensureSpeaker()
        if (await this.abandonIfRevoked(room, epoch)) return
        const pub = await room.localParticipant.setCameraEnabled(true, {
          resolution: { width: 640, height: 480, frameRate: 20 },
        })
        if (await this.abandonIfRevoked(room, epoch)) return
        await this.clampCameraTrack(pub?.videoTrack)
        this.cameraOn = true
        this.setLocalVideo(pub?.videoTrack)
      } else {
        await this.speaker?.localParticipant.setCameraEnabled(false)
        this.cameraOn = false
        this.setLocalVideo(undefined)
        await this.releaseSpeakerIfIdle()
      }
    } catch (e) {
      this.cameraOn = false
      this.setLocalVideo(undefined)
      await this.releaseSpeakerIfIdle()
      this.fail(e, 'camera')
    } finally {
      this.busy = false
      this.cameraBusy = false
      this.changed()
    }
  }

  /** Disconnect the private room once neither the mic nor the camera is live. */
  private async releaseSpeakerIfIdle() {
    if (this.micOn || this.cameraOn || !this.speaker) return
    const room = this.speaker
    this.speaker = null
    this.speaking.delete('me')
    await room.disconnect().catch(() => {})
    this.changed()
  }

  /** Teacher muted us (or we left): stop publishing mic and camera at once. */
  async leaveSpeaker() {
    this.avEpoch += 1
    const room = this.speaker
    this.speaker = null
    this.micOn = false
    this.cameraOn = false
    this.speaking.delete('me')
    this.setLocalVideo(undefined)
    if (room) await room.disconnect().catch(() => {})
    this.changed()
  }

  stop() {
    this.stopped = true
    this.avEpoch += 1
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    for (const r of [this.main, this.speaker, ...this.listeners.values()]) void r?.disconnect()
    this.main = this.speaker = null
    this.listeners.clear()
    for (const el of this.audioEls) el.remove()
    this.audioEls.clear()
    for (const { el, track } of this.videos.values()) {
      el.remove()
      track.detach(el)
    }
    this.videos.clear()
  }
}
