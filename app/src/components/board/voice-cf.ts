/**
 * Board voice and camera over Cloudflare Realtime SFU.
 *
 * The browser never talks to Cloudflare's API: every step goes through
 * `/api/boards/:id/media/*`, where the board's Durable Object checks admission,
 * mute state and ownership and decides which tracks each person may receive.
 *
 *  - One send-only PeerConnection per device (mic, camera). Turning a device
 *    off (or being muted) closes it, so nothing is left running.
 *  - One receive-only PeerConnection. The client asks "sync me" and the server
 *    answers with exactly what it may receive (students: the teacher only;
 *    teacher: unmuted, online students) plus an SDP offer when that changed.
 *  - The server nudges over the board socket when something changes; a slow
 *    safety poll and automatic reconnects cover missed nudges and bad networks.
 *
 * Bandwidth caps protect the free egress tier: Opus mono ≤ 32 kbps, teacher
 * camera ≤ 720p/24 fps/900 kbps, student camera ≤ 360p/20 fps/300 kbps.
 */
import { mediaErrorMessage, type BoardMediaClient } from './media'
import { reportDiag } from '../../lib/diag'

type Purpose = 'mic' | 'cam' | 'recv'
interface PulledTrack {
  mid: string
  kind: 'audio' | 'video'
  owner: string
}

const AUDIO_MAX_BITRATE = 32_000
const VIDEO = {
  teacher: { width: 1280, height: 720, fps: 24, bitrate: 900_000 },
  viewer: { width: 640, height: 360, fps: 20, bitrate: 300_000 },
} as const
const SAFETY_SYNC_MS = 45_000
const CONNECT_TIMEOUT_MS = 20_000
const MAX_RETRY_MS = 30_000
/** Rebuild the receive connection once this many dead transceivers pile up. */
const MAX_DEAD_TRANSCEIVERS = 40

class MediaError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

interface SendLink {
  purpose: 'mic' | 'cam'
  sid: string
  pc: RTCPeerConnection
  track: MediaStreamTrack
}

interface RecvLink {
  sid: string
  pc: RTCPeerConnection
  tracks: Map<string, PulledTrack>
  dead: number
}

export class BoardRealtime implements BoardMediaClient {
  micOn = false
  cameraOn = false
  busy = false
  micBusy = false
  cameraBusy = false
  error: string | null = null
  needsUnlock = false
  speaking = new Set<string>()
  allowCamera: boolean

  private readonly boardId: number
  private readonly role: 'teacher' | 'viewer'
  private subs = new Set<() => void>()
  private stopped = false
  private send: { mic: SendLink | null; cam: SendLink | null } = { mic: null, cam: null }
  private recv: RecvLink | null = null
  private recvStarting: Promise<RecvLink | null> | null = null
  /** Bumped when publishing is revoked, so an in-flight start cleans up. */
  private avEpoch = 0
  private syncing = false
  private syncAgain = false
  private syncTimer: number | null = null
  private retryTimer: number | null = null
  private retryDelay = 1_000
  private pendingRetries = 0
  /** Immediate rebuilds in a row (reset by a good sync), so a loop cannot spin. */
  private quickRebuilds = 0
  private safetyTimer: number | null = null
  private levelTimer: number | null = null
  private pingTimer: number | null = null
  private audienceSize = 0
  /** Received audio by mid; `id` is the track id, in case the SFU reuses a mid. */
  private audioEls = new Map<string, { el: HTMLAudioElement; id: string }>()
  /** Video tiles by owner: 'self', 'teacher' or `student:<uid>`. */
  private videos = new Map<string, { el: HTMLVideoElement; mid: string | null; id: string }>()
  private onVisible = () => {
    if (document.visibilityState === 'visible') this.resync()
  }
  private onOnline = () => this.resync()

  constructor(boardId: number, role: 'teacher' | 'viewer', allowCamera = true) {
    this.boardId = boardId
    this.role = role
    this.allowCamera = allowCamera
    document.addEventListener('visibilitychange', this.onVisible)
    window.addEventListener('online', this.onOnline)
  }

  onChange(fn: () => void) {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }

  private changed() {
    if (!this.stopped) this.subs.forEach((fn) => fn())
  }

  private fail(e: unknown, kind: 'microphone' | 'camera' = 'microphone') {
    if (this.stopped) return
    this.error = e instanceof MediaError ? e.message : mediaErrorMessage(e, kind)
    this.diag(`${kind}.error`, this.error, e)
    this.changed()
  }

  /** Tell the operator's session log what went wrong in this browser. */
  private diag(kind: string, message: string, e?: unknown) {
    const err = e as { name?: string; code?: string; status?: number } | undefined
    reportDiag({
      area: 'board',
      board: this.boardId,
      kind: `${this.role}.${kind}`,
      message,
      detail: err ? `name=${err.name ?? ''} code=${err.code ?? ''} status=${err.status ?? ''}` : undefined,
    })
  }

  getVideo(owner: string) {
    return this.videos.get(owner)?.el ?? null
  }

  /* ───────────── server calls ───────────── */

  private async call<T = Record<string, unknown>>(
    op: string,
    body: Record<string, unknown>,
    opts: { keepalive?: boolean } = {},
  ): Promise<T> {
    let res: Response
    try {
      res = await fetch(`/api/boards/${this.boardId}/media/${op}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        // Lets "turn off" reach the server even while the page is closing.
        keepalive: opts.keepalive,
      })
    } catch {
      throw new MediaError('You appear to be offline. Voice will reconnect automatically.', 0, 'offline')
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const msg = typeof data.error === 'string' ? data.error : `Voice failed (${res.status})`
      throw new MediaError(msg, res.status, typeof data.code === 'string' ? data.code : undefined)
    }
    return data as T
  }

  private async openSession(purpose: Purpose) {
    const data = await this.call<{ sessionId?: string; iceServers?: RTCIceServer[] }>('session', { purpose })
    if (!data.sessionId) throw new MediaError('Voice service returned no session.', 502)
    const pc = new RTCPeerConnection({
      iceServers: Array.isArray(data.iceServers) ? data.iceServers : [],
      bundlePolicy: 'max-bundle',
    })
    return { sid: data.sessionId, pc }
  }

  /* ───────────── publishing (mic / camera) ───────────── */

  private async capture(purpose: 'mic' | 'cam'): Promise<MediaStreamTrack> {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new MediaError('This browser cannot use a microphone or camera here. Try Chrome, Edge or Safari.', 0)
    if (purpose === 'mic') {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      })
      return stream.getAudioTracks()[0]
    }
    const cap = VIDEO[this.role]
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: cap.width, max: cap.width },
        height: { ideal: cap.height, max: cap.height },
        frameRate: { ideal: cap.fps, max: cap.fps },
      },
    })
    const track = stream.getVideoTracks()[0]
    try {
      track.contentHint = 'motion'
    } catch {
      /* not supported */
    }
    return track
  }

  /** Capture first (the click is the permission gesture), then publish. */
  private async publish(purpose: 'mic' | 'cam', epoch: number): Promise<void> {
    const track = await this.capture(purpose)
    let link: SendLink | null = null
    try {
      if (this.revoked(epoch)) throw new MediaError('', 0, 'revoked')
      const { sid, pc } = await this.openSession(purpose)
      link = { purpose, sid, pc, track }
      if (this.revoked(epoch)) throw new MediaError('', 0, 'revoked')
      const cap = VIDEO[this.role]
      const tr = pc.addTransceiver(track, {
        direction: 'sendonly',
        sendEncodings:
          purpose === 'mic'
            ? [{ maxBitrate: AUDIO_MAX_BITRATE }]
            : [
                {
                  maxBitrate: cap.bitrate,
                  maxFramerate: cap.fps,
                  scaleResolutionDownBy: scaleFor(track, cap.height),
                },
              ],
      })
      await pc.setLocalDescription(await pc.createOffer())
      const mid = tr.mid
      const sdp = pc.localDescription?.sdp
      if (!mid || !sdp) throw new MediaError('Could not prepare the connection.', 0)
      const res = await this.call<{ sdp?: string }>('push', { sessionId: sid, mid, sdp })
      if (!res.sdp) throw new MediaError('Voice service returned no answer.', 502)
      if (this.revoked(epoch)) throw new MediaError('', 0, 'revoked')
      await pc.setRemoteDescription({ type: 'answer', sdp: res.sdp })
      await capSender(tr.sender, purpose === 'mic' ? AUDIO_MAX_BITRATE : cap.bitrate, purpose === 'cam' ? cap.fps : undefined)
      this.watchSend(link)
      await waitConnected(pc, CONNECT_TIMEOUT_MS)
      if (this.revoked(epoch)) throw new MediaError('', 0, 'revoked')
      this.send[purpose] = link
      track.onended = () => {
        // The device was unplugged or the OS revoked permission.
        if (this.send[purpose] === link) void this.closeSend(purpose, true)
      }
    } catch (e) {
      if (link) this.disposeSend(link, true)
      else track.stop()
      throw e
    }
  }

  private revoked(epoch: number) {
    return this.stopped || epoch !== this.avEpoch
  }

  private watchSend(link: SendLink) {
    link.pc.onconnectionstatechange = () => {
      if (link.pc.connectionState !== 'failed' || this.send[link.purpose] !== link) return
      this.diag(`${link.purpose}.dropped`, 'Send connection failed')
      void this.closeSend(link.purpose, true).then(() => {
        this.error =
          link.purpose === 'mic'
            ? 'Your microphone connection dropped. Tap the mic to try again.'
            : 'Your camera connection dropped. Tap the camera to try again.'
        this.changed()
      })
    }
  }

  private disposeSend(link: SendLink, tellServer: boolean) {
    link.track.onended = null
    link.track.stop()
    link.pc.onconnectionstatechange = null
    try {
      link.pc.close()
    } catch {
      /* closed */
    }
    if (tellServer) void this.call('unpush', { sessionId: link.sid }, { keepalive: true }).catch(() => {})
  }

  private async closeSend(purpose: 'mic' | 'cam', tellServer: boolean) {
    const link = this.send[purpose]
    this.send[purpose] = null
    if (purpose === 'mic') {
      this.micOn = false
      this.speaking.delete('me')
    } else {
      this.cameraOn = false
      this.clearVideo('self')
    }
    if (link) this.disposeSend(link, tellServer)
    this.changed()
  }

  private async toggle(purpose: 'mic' | 'cam', on: boolean) {
    if (this.busy || this.stopped) return
    if (purpose === 'cam' && on && !this.allowCamera) {
      this.error =
        this.role === 'teacher'
          ? 'Board camera requires a 3 Months or 1 Year plan.'
          : 'Board camera is disabled on the teacher’s current plan.'
      this.changed()
      return
    }
    this.busy = true
    if (purpose === 'mic') this.micBusy = true
    else this.cameraBusy = true
    this.error = null
    this.changed()
    const epoch = this.avEpoch
    try {
      if (on) {
        if (!this.send[purpose]) await this.publish(purpose, epoch)
        if (purpose === 'mic') {
          this.micOn = true
          this.startLevels()
          this.ensureUsagePing()
          void this.unlock()
        } else {
          this.cameraOn = true
          this.setVideo('self', new MediaStream([this.send.cam!.track]), null)
          this.ensureUsagePing()
        }
        // Catch up on what we should receive (students: the teacher).
        this.resync()
      } else await this.closeSend(purpose, true)
    } catch (e) {
      if (!(e instanceof MediaError && e.code === 'revoked')) this.fail(e, purpose === 'mic' ? 'microphone' : 'camera')
      if (purpose === 'mic') this.micOn = false
      else this.cameraOn = false
    } finally {
      this.busy = false
      this.micBusy = false
      this.cameraBusy = false
      this.changed()
    }
  }

  setTeacherMic(on: boolean) {
    return this.toggle('mic', on)
  }
  setTeacherCamera(on: boolean) {
    return this.toggle('cam', on)
  }
  setStudentMic(on: boolean) {
    return this.toggle('mic', on)
  }
  setStudentCamera(on: boolean) {
    return this.toggle('cam', on)
  }

  /** Teacher muted us (the server has already cut our tracks): stop now. */
  async leaveSpeaker() {
    this.avEpoch += 1
    await Promise.all([this.closeSend('mic', true), this.closeSend('cam', true)])
  }

  /* ───────────── receiving ───────────── */

  async joinAudience() {
    this.resync()
  }

  /** Teacher: the server already knows who is unmuted; just re-sync. */
  async syncListeners(_uids: string[]) {
    if (this.role !== 'teacher' || this.stopped) return
    this.resync()
  }

  micTracks(): MediaStreamTrack[] {
    const t = this.send.mic?.track
    return t && t.readyState === 'live' ? [t] : []
  }

  setAudienceSize(n: number) {
    this.audienceSize = Math.max(0, Math.floor(n) || 0)
  }

  private async ensureRecv(): Promise<RecvLink | null> {
    if (this.stopped) return null
    if (this.recv) return this.recv
    if (this.recvStarting) return this.recvStarting
    this.recvStarting = (async () => {
      try {
        const { sid, pc } = await this.openSession('recv')
        if (this.stopped) {
          pc.close()
          return null
        }
        const link: RecvLink = { sid, pc, tracks: new Map(), dead: 0 }
        pc.ontrack = () => this.attachAll(link)
        pc.onconnectionstatechange = () => {
          if (this.recv !== link) return
          if (pc.connectionState === 'failed') {
            this.diag('recv.failed', 'Receive connection failed; rebuilding')
            this.rebuildRecv('failed')
          }
        }
        this.recv = link
        this.retryDelay = 1_000
        this.startSafetyTimer()
        this.ensureUsagePing()
        return link
      } catch (e) {
        if (e instanceof MediaError && (e.code === 'not_configured' || e.status === 403 || e.status === 409)) {
          // Not admitted / ended / voice off: nothing to retry until the page changes.
          if (e.code !== 'not_admitted') this.fail(e)
          return null
        }
        this.scheduleRetry()
        return null
      } finally {
        this.recvStarting = null
      }
    })()
    return this.recvStarting
  }

  private rebuildRecv(reason: string) {
    const old = this.recv
    this.recv = null
    if (old) {
      old.pc.ontrack = null
      old.pc.onconnectionstatechange = null
      try {
        old.pc.close()
      } catch {
        /* closed */
      }
      for (const mid of old.tracks.keys()) this.detachMid(mid)
    }
    this.changed()
    // An expired or compacted session is replaced at once; a failed network backs off.
    if ((reason === 'stale' || reason === 'compact') && this.quickRebuilds < 3) {
      this.quickRebuilds += 1
      this.resync()
    } else this.scheduleRetry()
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer !== null) return
    const wait = this.retryDelay
    this.retryDelay = Math.min(MAX_RETRY_MS, this.retryDelay * 2)
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null
      void this.ensureRecv().then((l) => l && this.resync())
    }, wait)
  }

  private startSafetyTimer() {
    if (this.safetyTimer !== null) return
    this.safetyTimer = window.setInterval(() => this.resync(), SAFETY_SYNC_MS)
  }

  /** Ask the server what we should receive now (coalesced, one at a time). */
  resync() {
    if (this.stopped) return
    if (this.syncTimer !== null) return
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null
      void this.sync()
    }, 50)
  }

  private async sync() {
    if (this.stopped) return
    if (this.syncing) {
      this.syncAgain = true
      return
    }
    this.syncing = true
    try {
      if (!this.recv) {
        // Open the receive connection only when there is something to receive:
        // the SFU expires sessions that are never used.
        const peek = await this.call<{ available?: number }>('pull', {})
        if (!peek.available) {
          this.startSafetyTimer()
          return
        }
      }
      const link = await this.ensureRecv()
      if (!link || this.recv !== link) return
      const res = await this.call<{ tracks?: PulledTrack[]; sdp?: string | null; pending?: number }>('pull', {
        sessionId: link.sid,
      })
      if (this.recv !== link) return
      const next = new Map<string, PulledTrack>()
      for (const t of res.tracks ?? []) if (t && typeof t.mid === 'string') next.set(t.mid, t)
      // Forget tracks the server stopped (muted student, camera off, …).
      for (const [mid, prev] of link.tracks) {
        const now = next.get(mid)
        if (!now || now.owner !== prev.owner || now.kind !== prev.kind) {
          this.detachMid(mid)
          if (!now) link.dead += 1
        }
      }
      link.tracks = next
      if (res.sdp) {
        await link.pc.setRemoteDescription({ type: 'offer', sdp: res.sdp })
        const answer = await link.pc.createAnswer()
        await link.pc.setLocalDescription(answer)
        await this.call('answer', { sessionId: link.sid, sdp: link.pc.localDescription?.sdp ?? answer.sdp })
      }
      this.attachAll(link)
      this.retryDelay = 1_000
      this.quickRebuilds = 0
      if (link.dead > MAX_DEAD_TRANSCEIVERS) this.rebuildRecv('compact')
      // The publisher may still be connecting: try the missing tracks shortly.
      if (res.pending && this.pendingRetries < 5) {
        this.pendingRetries += 1
        window.setTimeout(() => this.resync(), 1_500)
      } else if (!res.pending) this.pendingRetries = 0
    } catch (e) {
      if (e instanceof MediaError && e.code === 'stale_session') this.rebuildRecv('stale')
      else if (e instanceof MediaError && (e.status === 403 || e.status === 409)) {
        /* not admitted / ended: the page handles that state */
      } else if (e instanceof MediaError && e.status === 429) window.setTimeout(() => this.resync(), 5_000)
      else this.scheduleRetry()
    } finally {
      this.syncing = false
      if (this.syncAgain) {
        this.syncAgain = false
        this.resync()
      }
    }
  }

  /** Attach every received track to an audio element or a video tile. */
  private attachAll(link: RecvLink) {
    if (this.recv !== link || this.stopped) return
    let changed = false
    for (const tr of link.pc.getTransceivers()) {
      const mid = tr.mid
      if (!mid) continue
      const info = link.tracks.get(mid)
      const track = tr.receiver.track
      if (!info || !track) continue
      if (info.kind === 'audio') {
        const cur = this.audioEls.get(mid)
        if (cur && cur.id === track.id) continue
        if (cur) this.detachMid(mid)
        const el = new Audio()
        el.autoplay = true
        el.srcObject = new MediaStream([track])
        el.style.display = 'none'
        document.body.appendChild(el)
        this.audioEls.set(mid, { el, id: track.id })
        el.play().catch(() => {
          this.needsUnlock = true
          this.changed()
        })
        changed = true
      } else {
        const cur = this.videos.get(info.owner)
        if (cur && cur.mid === mid && cur.id === track.id) continue
        this.setVideo(info.owner, new MediaStream([track]), mid)
        changed = true
      }
    }
    if (changed) {
      this.startLevels()
      this.changed()
    }
  }

  private detachMid(mid: string) {
    const a = this.audioEls.get(mid)
    if (a) {
      a.el.pause()
      a.el.srcObject = null
      a.el.remove()
      this.audioEls.delete(mid)
    }
    for (const [owner, v] of this.videos) if (v.mid === mid) this.clearVideo(owner)
  }

  private setVideo(owner: string, stream: MediaStream, mid: string | null) {
    this.clearVideo(owner)
    const el = document.createElement('video')
    el.autoplay = true
    el.muted = true
    el.playsInline = true
    el.style.width = '100%'
    el.style.height = '100%'
    el.style.objectFit = 'cover'
    if (owner === 'self') el.style.transform = 'scaleX(-1)'
    el.srcObject = stream
    this.videos.set(owner, { el, mid, id: stream.getVideoTracks()[0]?.id ?? '' })
    void el.play().catch(() => {})
    this.changed()
  }

  private clearVideo(owner: string) {
    const v = this.videos.get(owner)
    if (!v) return
    this.videos.delete(owner)
    v.el.pause()
    v.el.srcObject = null
    v.el.remove()
    this.changed()
  }

  /** Call from a click: resumes audio that the browser blocked. */
  async unlock() {
    await Promise.all([...this.audioEls.values()].map((a) => a.el.play().catch(() => {})))
    this.needsUnlock = [...this.audioEls.values()].some((a) => a.el.paused)
    this.changed()
  }

  /* ───────────── speaking indicators ───────────── */

  private startLevels() {
    if (this.levelTimer !== null || this.stopped) return
    this.levelTimer = window.setInterval(() => void this.readLevels(), 300)
  }

  private async readLevels() {
    const next = new Set<string>()
    const recv = this.recv
    if (recv && this.role === 'teacher') {
      for (const tr of recv.pc.getTransceivers()) {
        const info = tr.mid ? recv.tracks.get(tr.mid) : undefined
        if (!info || info.kind !== 'audio') continue
        const src = tr.receiver.getSynchronizationSources?.()[0]
        // Browsers disagree on the clock behind `timestamp`; accept either.
        const age = src ? Math.min(Math.abs(performance.now() - src.timestamp), Math.abs(Date.now() - src.timestamp)) : Infinity
        if (src && (src.audioLevel ?? 0) > 0.03 && age < 1000)
          next.add(info.owner.replace(/^student:/, ''))
      }
    }
    const mic = this.send.mic
    if (mic && this.role === 'viewer') {
      try {
        const stats = await mic.pc.getSenders()[0]?.getStats()
        stats?.forEach((r) => {
          const level = (r as { type?: string; kind?: string; audioLevel?: number })
          if (level.type === 'media-source' && level.kind === 'audio' && (level.audioLevel ?? 0) > 0.03) next.add('me')
        })
      } catch {
        /* closed */
      }
    }
    const same = next.size === this.speaking.size && [...next].every((x) => this.speaking.has(x))
    if (!same) {
      this.speaking = next
      this.changed()
    }
  }

  /* ───────────── usage accounting (teacher) ───────────── */

  private ensureUsagePing() {
    if (this.role !== 'teacher' || this.pingTimer !== null || this.stopped) return
    this.pingTimer = window.setInterval(() => {
      if (this.stopped || (!this.micOn && !this.cameraOn && !this.recv?.tracks.size)) return
      const students = Math.max(0, this.audienceSize)
      // Egress: the teacher's mic/camera to every student, plus students the teacher receives.
      const perStudentBps = (this.micOn ? AUDIO_MAX_BITRATE : 0) + (this.cameraOn ? VIDEO.teacher.bitrate : 0)
      let inboundBps = 0
      for (const t of this.recv?.tracks.values() ?? [])
        inboundBps += t.kind === 'audio' ? AUDIO_MAX_BITRATE : VIDEO.viewer.bitrate
      const bytes = Math.round(((perStudentBps * students + inboundBps) / 8) * 30)
      void fetch('/api/teacher/room/usage-ping', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: this.boardId,
          kind: 'board_rt_ping',
          durationSec: 30,
          participants: students + 1,
          bytesEstimated: bytes,
          quality: this.cameraOn ? '720p' : 'audio',
        }),
      }).catch(() => {})
    }, 30_000)
  }

  /* ───────────── teardown ───────────── */

  stop() {
    if (this.stopped) return
    this.avEpoch += 1
    for (const purpose of ['mic', 'cam'] as const) {
      const link = this.send[purpose]
      this.send[purpose] = null
      if (link) this.disposeSend(link, true)
    }
    this.stopped = true
    const recv = this.recv
    this.recv = null
    if (recv) {
      recv.pc.ontrack = null
      recv.pc.onconnectionstatechange = null
      try {
        recv.pc.close()
      } catch {
        /* closed */
      }
      // Tidy the server's records (best effort; the SFU also times it out).
      void this.call('unpush', { sessionId: recv.sid }, { keepalive: true }).catch(() => {})
    }
    for (const t of [this.syncTimer, this.retryTimer]) if (t !== null) clearTimeout(t)
    for (const t of [this.safetyTimer, this.levelTimer, this.pingTimer]) if (t !== null) clearInterval(t)
    this.syncTimer = this.retryTimer = this.safetyTimer = this.levelTimer = this.pingTimer = null
    document.removeEventListener('visibilitychange', this.onVisible)
    window.removeEventListener('online', this.onOnline)
    for (const a of this.audioEls.values()) {
      a.el.pause()
      a.el.srcObject = null
      a.el.remove()
    }
    this.audioEls.clear()
    for (const v of this.videos.values()) {
      v.el.pause()
      v.el.srcObject = null
      v.el.remove()
    }
    this.videos.clear()
    this.micOn = this.cameraOn = false
    this.speaking.clear()
  }
}

/* ───────────── helpers ───────────── */

function scaleFor(track: MediaStreamTrack, maxHeight: number) {
  const h = Number(track.getSettings?.().height || 0)
  return h > maxHeight ? h / maxHeight : 1
}

/** Re-apply caps after negotiation (some browsers reset encodings). */
async function capSender(sender: RTCRtpSender, maxBitrate: number, maxFramerate?: number) {
  try {
    const params = sender.getParameters()
    if (!params.encodings?.length) params.encodings = [{}]
    params.encodings = params.encodings.map((enc) => ({
      ...enc,
      maxBitrate: Math.min(enc.maxBitrate ?? maxBitrate, maxBitrate),
      ...(maxFramerate ? { maxFramerate: Math.min(enc.maxFramerate ?? maxFramerate, maxFramerate) } : {}),
    }))
    await sender.setParameters(params)
  } catch {
    /* parameters locked; the encodings set at addTransceiver still apply */
  }
}

/** Resolve once ICE/DTLS is up; reject on failure or timeout. */
function waitConnected(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.connectionState === 'connected') return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new MediaError('Could not connect voice. Your network may be blocking it — try another Wi‑Fi or mobile data.', 0, 'ice_timeout'))
    }, timeoutMs)
    const check = () => {
      if (pc.connectionState === 'connected') {
        cleanup()
        resolve()
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanup()
        reject(new MediaError('Could not connect voice. Your network may be blocking it — try another Wi‑Fi or mobile data.', 0, 'ice_failed'))
      }
    }
    const cleanup = () => {
      clearTimeout(timer)
      pc.removeEventListener('connectionstatechange', check)
    }
    pc.addEventListener('connectionstatechange', check)
  })
}
