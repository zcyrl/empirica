/**
 * Board voice over the existing live-class LiveKit project.
 *
 *  - Teacher: publishes their microphone into the board's main room, and joins
 *    a hidden listener connection for each unmuted student's speaker room.
 *  - Student: hidden, subscribe-only listener in the main room (hears the
 *    teacher). When the teacher unmutes them, they may publish their own mic
 *    into a private speaker room that only the teacher listens to.
 *
 * livekit-client is imported lazily, so the board never downloads it unless
 * voice is used.
 */
import type { Room, RemoteTrack } from 'livekit-client'

type LK = typeof import('livekit-client')
let lkPromise: Promise<LK> | null = null
const loadLk = () => (lkPromise ??= import('livekit-client'))

interface VoiceGrant {
  url: string
  token: string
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
  return { url: data.url, token: data.token }
}

export class BoardVoice {
  /** Teacher: own microphone live. Student: own microphone live (speaker room). */
  micOn = false
  busy = false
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
  private subs = new Set<() => void>()
  private stopped = false
  private readonly boardId: number
  private readonly role: 'teacher' | 'viewer'

  constructor(boardId: number, role: 'teacher' | 'viewer') {
    this.boardId = boardId
    this.role = role
  }

  onChange(fn: () => void) {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }

  private changed() {
    this.subs.forEach((fn) => fn())
  }

  private fail(e: unknown) {
    const err = e as { name?: string; message?: string }
    this.error =
      err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
        ? 'Microphone permission is blocked. Allow it in the browser address bar and try again.'
        : err?.name === 'NotFoundError'
          ? 'No microphone was found on this device.'
          : err?.message || 'Voice failed.'
    this.changed()
  }

  private async connect(path: string, body?: unknown): Promise<Room> {
    const lk = await loadLk()
    const g = await grant(this.boardId, path, body)
    const room = new lk.Room({ adaptiveStream: false, dynacast: false })
    room.on(lk.RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind !== 'audio') return
      const el = track.attach()
      el.style.display = 'none'
      document.body.appendChild(el)
      this.audioEls.add(el)
    })
    room.on(lk.RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      for (const el of track.detach()) {
        el.remove()
        this.audioEls.delete(el)
      }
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
    this.error = null
    this.changed()
    try {
      if (!this.main && on) this.main = await this.connect('')
      await this.main?.localParticipant.setMicrophoneEnabled(on, { echoCancellation: true, noiseSuppression: true })
      this.micOn = on
      if (on) void this.unlock()
    } catch (e) {
      this.fail(e)
    } finally {
      this.busy = false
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
        const room = await this.connect('/listen', { u: uid })
        room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
          if (speakers.length) this.speaking.add(uid)
          else this.speaking.delete(uid)
          this.changed()
        })
        // The student may have been muted while we were connecting.
        if (this.stopped || !this.wanted.has(uid)) void room.disconnect()
        else this.listeners.set(uid, room)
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
      this.main = await this.connect('')
    } catch (e) {
      this.fail(e)
    } finally {
      this.busy = false
      this.changed()
    }
  }

  async setStudentMic(on: boolean) {
    if (this.busy) return
    this.busy = true
    this.error = null
    this.changed()
    try {
      if (on) {
        if (!this.speaker) {
          const lk = await loadLk()
          this.speaker = await this.connect('/speak')
          this.speaker.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
            if (speakers.length) this.speaking.add('me')
            else this.speaking.delete('me')
            this.changed()
          })
        }
        await this.speaker.localParticipant.setMicrophoneEnabled(true, { echoCancellation: true, noiseSuppression: true })
        this.micOn = true
      } else {
        await this.leaveSpeaker()
      }
    } catch (e) {
      await this.leaveSpeaker()
      this.fail(e)
    } finally {
      this.busy = false
      this.changed()
    }
  }

  /** Teacher muted us (or we muted ourselves): stop publishing at once. */
  async leaveSpeaker() {
    const room = this.speaker
    this.speaker = null
    this.micOn = false
    this.speaking.delete('me')
    if (room) await room.disconnect().catch(() => {})
    this.changed()
  }

  stop() {
    this.stopped = true
    for (const r of [this.main, this.speaker, ...this.listeners.values()]) void r?.disconnect()
    this.main = this.speaker = null
    this.listeners.clear()
    for (const el of this.audioEls) el.remove()
    this.audioEls.clear()
  }
}
