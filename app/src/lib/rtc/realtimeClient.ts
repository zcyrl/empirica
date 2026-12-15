/**
 * Browser transport for Cloudflare Realtime SFU media, shared by board
 * voice/camera (voice-cf.ts, base `/api/boards/:id/media`) and live classes
 * (base `/api/live/media`). The browser never talks to Cloudflare's API:
 * every step is a POST to our Pages endpoints, where the room's Durable
 * Object (admission, mute, ownership) decides what may happen.
 *
 *  - One send-only PeerConnection per published purpose (mic, cam, screen,
 *    screenaudio). Turning a device off closes its connection.
 *  - One receive-only connection (RealtimeReceiver), opened only when the
 *    server says there is something to receive (the SFU expires unused
 *    sessions). It asks "sync me"; the server answers with exactly the
 *    tracks this person may receive, plus an SDP offer when that changed.
 */
export type MediaPurpose = 'mic' | 'cam' | 'screen' | 'screenaudio' | 'recv'

export interface PulledTrack {
  mid: string
  kind: 'audio' | 'video'
  owner: string
  /** Generic source purpose ('mic' | 'cam' | 'screen' | 'screenaudio'). */
  name?: string
}

export class MediaApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface MediaCall {
  <T = Record<string, unknown>>(op: string, body: Record<string, unknown>, opts?: { keepalive?: boolean }): Promise<T>
}

/**
 * POST helper bound to one media base URL (board or live). `baseBody` is
 * merged under every request body (live students send `roomName` so Pages
 * validates enrollment/approval for the exact room they opened).
 */
export function mediaCall(baseUrl: string, baseBody?: Record<string, unknown>): MediaCall {
  return async (op, body, opts = {}) => {
    let res: Response
    try {
      res = await fetch(`${baseUrl}/${op}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(baseBody ? { ...baseBody, ...body } : body),
        // Lets "turn off" reach the server even while the page is closing.
        keepalive: opts.keepalive,
      })
    } catch {
      throw new MediaApiError('You appear to be offline. Media will reconnect automatically.', 0, 'offline')
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const msg = typeof data.error === 'string' ? data.error : `Media request failed (${res.status})`
      throw new MediaApiError(msg, res.status, typeof data.code === 'string' ? data.code : undefined)
    }
    return data as never
  }
}

/** Open one SFU session for a purpose through our authority. */
export async function openMediaSession(
  call: MediaCall,
  purpose: MediaPurpose,
): Promise<{ sid: string; pc: RTCPeerConnection }> {
  const data = await call<{ sessionId?: string; iceServers?: RTCIceServer[] }>('session', { purpose })
  if (!data.sessionId) throw new MediaApiError('Media service returned no session.', 502)
  const pc = new RTCPeerConnection({
    iceServers: Array.isArray(data.iceServers) ? data.iceServers : [],
    bundlePolicy: 'max-bundle',
  })
  return { sid: data.sessionId, pc }
}

export interface PublishEncoding {
  maxBitrate: number
  maxFramerate?: number
  scaleResolutionDownBy?: number
}

const CONNECT_TIMEOUT_MS = 20_000

/**
 * Publish one local track on an already-open session: offer → server push →
 * answer → re-applied caps → wait for connection. Throws MediaApiError on
 * failure; the caller owns (and on failure closes) the PeerConnection.
 */
export async function publishMediaTrack(
  call: MediaCall,
  sid: string,
  pc: RTCPeerConnection,
  track: MediaStreamTrack,
  encoding: PublishEncoding,
): Promise<RTCRtpTransceiver> {
  const tr = pc.addTransceiver(track, {
    direction: 'sendonly',
    sendEncodings: [
      {
        maxBitrate: encoding.maxBitrate,
        ...(encoding.maxFramerate ? { maxFramerate: encoding.maxFramerate } : {}),
        ...(encoding.scaleResolutionDownBy ? { scaleResolutionDownBy: encoding.scaleResolutionDownBy } : {}),
      },
    ],
  })
  await pc.setLocalDescription(await pc.createOffer())
  const mid = tr.mid
  const sdp = pc.localDescription?.sdp
  if (!mid || !sdp) throw new MediaApiError('Could not prepare the connection.', 0)
  const res = await call<{ sdp?: string }>('push', { sessionId: sid, mid, sdp })
  if (!res.sdp) throw new MediaApiError('Media service returned no answer.', 502)
  await pc.setRemoteDescription({ type: 'answer', sdp: res.sdp })
  await capSender(tr.sender, encoding.maxBitrate, encoding.maxFramerate)
  await waitConnected(pc, CONNECT_TIMEOUT_MS)
  return tr
}

export interface PullResult {
  tracks?: PulledTrack[]
  sdp?: string | null
  pending?: number
  available?: number
}

/** Ask the server what this session may receive now (no sessionId = peek). */
export function pullTracks(call: MediaCall, sessionId?: string): Promise<PullResult> {
  return call<PullResult>('pull', sessionId ? { sessionId } : {})
}

/** Accept the server's SDP offer for newly pulled tracks. */
export async function answerPull(call: MediaCall, sid: string, pc: RTCPeerConnection, sdp: string): Promise<void> {
  await pc.setRemoteDescription({ type: 'offer', sdp })
  const answer = await pc.createAnswer()
  await pc.setLocalDescription(answer)
  await call('answer', { sessionId: sid, sdp: pc.localDescription?.sdp ?? answer.sdp })
}

/** Tell the server a published/received session is done (best effort). */
export function unpushMedia(call: MediaCall, sid: string): void {
  void call('unpush', { sessionId: sid }, { keepalive: true }).catch(() => {})
}

/** Feature-detect screen capture (never sniff the user agent). */
export function canUseDisplayMedia(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

export function scaleFor(track: MediaStreamTrack, maxHeight: number) {
  const h = Number(track.getSettings?.().height || 0)
  return h > maxHeight ? h / maxHeight : 1
}

/** Re-apply caps after negotiation (some browsers reset encodings). */
export async function capSender(sender: RTCRtpSender, maxBitrate: number, maxFramerate?: number) {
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
export function waitConnected(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.connectionState === 'connected') return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new MediaApiError('Could not connect. Your network may be blocking it — try another Wi-Fi or mobile data.', 0, 'ice_timeout'))
    }, timeoutMs)
    const check = () => {
      if (pc.connectionState === 'connected') {
        cleanup()
        resolve()
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanup()
        reject(new MediaApiError('Could not connect. Your network may be blocking it — try another Wi-Fi or mobile data.', 0, 'ice_failed'))
      }
    }
    const cleanup = () => {
      clearTimeout(timer)
      pc.removeEventListener('connectionstatechange', check)
    }
    pc.addEventListener('connectionstatechange', check)
  })
}

/* ───────────── receiving ───────────── */

const SAFETY_SYNC_MS = 45_000
const MAX_RETRY_MS = 30_000
/** Rebuild the receive connection once this many dead transceivers pile up. */
const MAX_DEAD_TRANSCEIVERS = 40

interface RecvLink {
  sid: string
  pc: RTCPeerConnection
  tracks: Map<string, PulledTrack>
  dead: number
}

export interface ReceiverHooks {
  /** Received video streams changed; read them via streamFor(). */
  onChange?: () => void
  /** 'connecting' | 'live' | 'reconnecting' | 'offline' (for a status badge). */
  onState?: (state: 'connecting' | 'live' | 'reconnecting' | 'offline') => void
}

/**
 * The receive side shared by live classes: peek → open → pull → attach,
 * with the board client's self-healing (nudges via resync(), 45 s safety
 * poll, backoff rebuilds, stale-session replacement). Audio tracks are
 * played through hidden <audio> elements here; video tracks are exposed
 * as MediaStreams keyed `${owner}:${name}` for the caller to display.
 */
export class RealtimeReceiver {
  needsUnlock = false
  /** Video streams by `${owner}:${name}` (e.g. 'teacher:screen'). */
  readonly streams = new Map<string, MediaStream>()

  private readonly call: MediaCall
  private readonly hooks: ReceiverHooks
  private link: RecvLink | null = null
  private starting: Promise<RecvLink | null> | null = null
  private stopped = false
  private syncing = false
  private syncAgain = false
  private syncTimer: number | null = null
  private retryTimer: number | null = null
  private retryDelay = 1_000
  private pendingRetries = 0
  private quickRebuilds = 0
  private safetyTimer: number | null = null
  private everLive = false
  private audioEls = new Map<string, { el: HTMLAudioElement; id: string }>()
  private videoIds = new Map<string, string>() // stream key -> track id

  constructor(call: MediaCall, hooks: ReceiverHooks = {}) {
    this.call = call
    this.hooks = hooks
  }

  private changed() {
    if (!this.stopped) this.hooks.onChange?.()
  }

  private state(s: 'connecting' | 'live' | 'reconnecting' | 'offline') {
    if (!this.stopped) this.hooks.onState?.(s)
  }

  /** Currently pulled tracks (for usage estimates). */
  pulledTracks(): PulledTrack[] {
    return this.link ? [...this.link.tracks.values()] : []
  }

  streamFor(owner: string, name: string): MediaStream | null {
    return this.streams.get(`${owner}:${name}`) ?? null
  }

  start() {
    this.resync()
  }

  /** Server nudge / visibility / network back: re-sync what we receive. */
  resync() {
    if (this.stopped || this.syncTimer !== null) return
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null
      void this.sync()
    }, 50)
  }

  async unlock() {
    await Promise.all([...this.audioEls.values()].map((a) => a.el.play().catch(() => {})))
    this.needsUnlock = [...this.audioEls.values()].some((a) => a.el.paused)
    this.changed()
  }

  private async ensureLink(): Promise<RecvLink | null> {
    if (this.stopped) return null
    if (this.link) return this.link
    if (this.starting) return this.starting
    this.starting = (async () => {
      try {
        const { sid, pc } = await openMediaSession(this.call, 'recv')
        if (this.stopped) {
          pc.close()
          return null
        }
        const link: RecvLink = { sid, pc, tracks: new Map(), dead: 0 }
        pc.ontrack = () => this.attachAll(link)
        pc.onconnectionstatechange = () => {
          if (this.link !== link) return
          if (pc.connectionState === 'failed') this.rebuild('failed')
        }
        this.link = link
        this.retryDelay = 1_000
        this.startSafety()
        if (!this.everLive) this.state('connecting')
        return link
      } catch (e) {
        if (e instanceof MediaApiError && (e.code === 'not_configured' || e.status === 403 || e.status === 409)) return null
        this.scheduleRetry()
        return null
      } finally {
        this.starting = null
      }
    })()
    return this.starting
  }

  private rebuild(reason: string) {
    const old = this.link
    this.link = null
    if (old) {
      old.pc.ontrack = null
      old.pc.onconnectionstatechange = null
      try {
        old.pc.close()
      } catch {
        /* closed */
      }
      for (const [mid, info] of old.tracks) this.detachMid(mid, info)
    }
    this.state('reconnecting')
    this.changed()
    if ((reason === 'stale' || reason === 'compact') && this.quickRebuilds < 3) {
      this.quickRebuilds += 1
      this.resync()
    } else this.scheduleRetry()
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer !== null) return
    const wait = this.retryDelay
    this.retryDelay = Math.min(MAX_RETRY_MS, this.retryDelay * 2)
    this.state(this.everLive ? 'reconnecting' : 'connecting')
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null
      void this.ensureLink().then((l) => l && this.resync())
    }, wait)
  }

  private startSafety() {
    if (this.safetyTimer !== null) return
    this.safetyTimer = window.setInterval(() => this.resync(), SAFETY_SYNC_MS)
  }

  private async sync() {
    if (this.stopped) return
    if (this.syncing) {
      this.syncAgain = true
      return
    }
    this.syncing = true
    try {
      if (!this.link) {
        // Open the receive connection only when there is something to
        // receive: the SFU expires sessions that are never used.
        const peek = await pullTracks(this.call)
        if (!peek.available) {
          this.startSafety()
          this.state(this.everLive ? 'live' : 'connecting')
          return
        }
      }
      const link = await this.ensureLink()
      if (!link || this.link !== link) return
      const res = await pullTracks(this.call, link.sid)
      if (this.link !== link) return
      const next = new Map<string, PulledTrack>()
      for (const t of res.tracks ?? []) if (t && typeof t.mid === 'string') next.set(t.mid, t)
      for (const [mid, prev] of link.tracks) {
        const now = next.get(mid)
        if (!now || now.owner !== prev.owner || now.kind !== prev.kind || now.name !== prev.name) {
          this.detachMid(mid, prev)
          if (!now) link.dead += 1
        }
      }
      link.tracks = next
      if (res.sdp) await answerPull(this.call, link.sid, link.pc, res.sdp)
      this.attachAll(link)
      this.retryDelay = 1_000
      this.quickRebuilds = 0
      this.everLive = true
      this.state('live')
      if (link.dead > MAX_DEAD_TRANSCEIVERS) this.rebuild('compact')
      if (res.pending && this.pendingRetries < 5) {
        this.pendingRetries += 1
        window.setTimeout(() => this.resync(), 1_500)
      } else if (!res.pending) this.pendingRetries = 0
    } catch (e) {
      if (e instanceof MediaApiError && e.code === 'stale_session') this.rebuild('stale')
      else if (e instanceof MediaApiError && (e.status === 403 || e.status === 409)) {
        /* not admitted / ended: the room UI handles that state */
        this.state('offline')
      } else if (e instanceof MediaApiError && e.status === 429) window.setTimeout(() => this.resync(), 5_000)
      else this.scheduleRetry()
    } finally {
      this.syncing = false
      if (this.syncAgain) {
        this.syncAgain = false
        this.resync()
      }
    }
  }

  private attachAll(link: RecvLink) {
    if (this.link !== link || this.stopped) return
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
        const key = `${info.owner}:${info.name || 'cam'}`
        if (this.videoIds.get(key) === track.id && this.streams.has(key)) continue
        this.streams.set(key, new MediaStream([track]))
        this.videoIds.set(key, track.id)
        changed = true
      }
    }
    if (changed) this.changed()
  }

  private detachMid(mid: string, info?: PulledTrack) {
    const a = this.audioEls.get(mid)
    if (a) {
      a.el.pause()
      a.el.srcObject = null
      a.el.remove()
      this.audioEls.delete(mid)
    }
    if (info?.kind === 'video') {
      const key = `${info.owner}:${info.name || 'cam'}`
      this.streams.delete(key)
      this.videoIds.delete(key)
      this.changed()
    }
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    const link = this.link
    this.link = null
    if (link) {
      link.pc.ontrack = null
      link.pc.onconnectionstatechange = null
      try {
        link.pc.close()
      } catch {
        /* closed */
      }
      unpushMedia(this.call, link.sid)
    }
    for (const t of [this.syncTimer, this.retryTimer]) if (t !== null) clearTimeout(t)
    if (this.safetyTimer !== null) clearInterval(this.safetyTimer)
    this.syncTimer = this.retryTimer = this.safetyTimer = null
    for (const a of this.audioEls.values()) {
      a.el.pause()
      a.el.srcObject = null
      a.el.remove()
    }
    this.audioEls.clear()
    this.streams.clear()
    this.videoIds.clear()
  }
}
