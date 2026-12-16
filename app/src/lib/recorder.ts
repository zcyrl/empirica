/**
 * Teacher-side session recording, saved on the teacher's own device.
 * Nothing is uploaded, so recording adds no hosting cost.
 *
 *  - Video: on desktop, the tab/window/screen the teacher picks (this tab is
 *    offered first). On a device without screen capture (iPad), the board
 *    canvas itself is captured instead ("Record board").
 *  - Audio: whatever that tab plays (students who are allowed to speak) mixed
 *    with the teacher's own microphone (which a tab capture does not include).
 *    On the board path the teacher's mic + remote student voices are mixed.
 *  - While recording, chunks are written to the browser's private disk storage
 *    (OPFS) every 2 s, so an hour of video does not sit in memory and a crash
 *    does not lose it: the next visit offers to save the leftover file.
 *  - Board recording without a disk-backed file handle saves in 20-minute
 *    parts to keep iPad memory low.
 *  - Stopping (button, the browser's "Stop sharing", or ending the session)
 *    saves the file to the device's Downloads folder.
 *
 * Students are always told when a session is being recorded (callers send the
 * indicator); the Terms forbid recording by anyone else.
 */

export const recordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getDisplayMedia === 'function'

/** Canvas board capture (for devices without getDisplayMedia, e.g. iPad). */
export const boardRecordingSupported = () =>
  typeof window !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.captureStream === 'function'

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

const pickMime = () => MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
const extFor = (mime: string) => (mime.startsWith('video/mp4') ? 'mp4' : 'webm')
const DIR = 'empirica-recordings'
const SCREEN_VIDEO_BITS_PER_SECOND = 2_500_000
const BOARD_VIDEO_BITS_PER_SECOND = 1_000_000
/** Board split-save part length (memory protection when OPFS writes are unavailable). */
const BOARD_PART_MS = 20 * 60 * 1000

async function recordingsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const root = await navigator.storage?.getDirectory?.()
    return root ? await root.getDirectoryHandle(DIR, { create: true }) : null
  } catch {
    return null
  }
}

function saveToDevice(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser time to start the download before releasing the data.
  setTimeout(() => URL.revokeObjectURL(url), 120_000)
}

const safeName = (s: string) =>
  s
    .replace(/[^\p{L}\p{N} _.-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'session'

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
}

/** Recordings left in private storage by a crash or closed tab. */
export async function leftoverRecordings(): Promise<{ name: string; size: number }[]> {
  const dir = await recordingsDir()
  if (!dir) return []
  const out: { name: string; size: number }[] = []
  try {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind !== 'file' || name.endsWith('.part-active')) continue
      const file = await (handle as FileSystemFileHandle).getFile()
      if (file.size > 0) out.push({ name, size: file.size })
    }
  } catch {
    /* not supported */
  }
  return out
}

/** Save every leftover recording to the device, then remove it from private storage. */
export async function recoverLeftovers(): Promise<number> {
  const dir = await recordingsDir()
  if (!dir) return 0
  const items = await leftoverRecordings()
  for (const item of items) {
    const file = await (await dir.getFileHandle(item.name)).getFile()
    saveToDevice(file, item.name)
    setTimeout(() => void dir.removeEntry(item.name).catch(() => {}), 120_000)
  }
  return items.length
}

export interface RecorderOptions {
  /** Used for the file name, e.g. the session title. */
  title: string
  /** The teacher's live microphone track(s), polled so a mic turned on later is included. */
  micTracks?: () => MediaStreamTrack[]
  /**
   * Board mode: a canvas MediaStream instead of screen capture (used when
   * getDisplayMedia is unavailable, e.g. on iPad).
   */
  videoSource?: () => MediaStream | null
  /** Extra audio tracks (remote student voices), polled like micTracks. */
  extraAudio?: () => MediaStreamTrack[]
  /** Called when recording starts/stops for any reason (button, browser bar, error). */
  onChange?: (recording: boolean) => void
  /** Called with a message when something goes wrong. */
  onError?: (message: string) => void
  /** Board split mode: a 20-minute part was saved to the device. */
  onPartSaved?: (part: number) => void
}

/**
 * Resolve with the promise, or after `ms` regardless. Safari (iPad) can leave
 * MediaRecorder 'stop' and OPFS write/close promises pending forever; the
 * Stop button must still stop and save what was captured.
 */
function settleWithin<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    const t = setTimeout(() => resolve(undefined), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      () => {
        clearTimeout(t)
        resolve(undefined)
      },
    )
  })
}

const STOP_EVENT_TIMEOUT_MS = 4000
const DISK_TIMEOUT_MS = 5000
const STALL_CHECK_MS = 5000

function stopMediaRecorder(mr: MediaRecorder | null): Promise<void> {
  if (!mr || mr.state === 'inactive') return Promise.resolve()
  const stopped = new Promise<boolean>((resolve) => {
    mr.addEventListener('stop', () => resolve(true), { once: true })
    try {
      mr.stop()
    } catch {
      resolve(true)
    }
  })
  return settleWithin(stopped, STOP_EVENT_TIMEOUT_MS).then(async (done) => {
    if (done || mr.state === 'inactive') return
    // 'stop' never came: ask for whatever is buffered so it can still be saved.
    const flushed = new Promise<void>((resolve) => mr.addEventListener('dataavailable', () => resolve(), { once: true }))
    try {
      mr.requestData()
    } catch {
      return
    }
    await settleWithin(flushed, 1500)
  })
}

export class SessionRecorder {
  recording = false
  startedAt = 0
  private opts: RecorderOptions
  private display: MediaStream | null = null
  private recordStream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private connected = new Set<string>()
  private mr: MediaRecorder | null = null
  private poll: number | null = null
  private baseName = ''
  private fileName = ''
  private ext = 'webm'
  private mime = ''
  private boardMode = false
  private writable: FileSystemWritableFileStream | null = null
  private chunks: Blob[] = []
  private writeChain: Promise<unknown> = Promise.resolve()
  private stopping: Promise<void> | null = null
  /** Board mode without OPFS writes: save in timed parts rather than growing RAM. */
  private splitMode = false
  private part = 0
  private splitTimer: number | null = null
  private splitting: Promise<void> | null = null
  /** Bytes received from MediaRecorder (0 after a few seconds = stalled audio). */
  private bytes = 0
  private watchdog: number | null = null

  constructor(opts: RecorderOptions) {
    this.opts = opts
  }

  private fileNameFor(part: number) {
    return this.splitMode ? `${this.baseName}_part${part}.${this.ext}` : `${this.baseName}.${this.ext}`
  }

  private makeRecorder(): MediaRecorder {
    return new MediaRecorder(this.recordStream!, {
      ...(this.mime ? { mimeType: this.mime } : {}),
      videoBitsPerSecond: this.boardMode ? BOARD_VIDEO_BITS_PER_SECOND : SCREEN_VIDEO_BITS_PER_SECOND,
      audioBitsPerSecond: 128_000,
    })
  }

  private attachRecorder(mr: MediaRecorder, bucket: Blob[]) {
    mr.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return
      this.bytes += ev.data.size
      if (this.writable && !this.splitMode) {
        const w = this.writable
        this.writeChain = this.writeChain.then(() => w.write(ev.data)).catch(() => {
          // Disk full / storage revoked: keep going in memory.
          bucket.push(ev.data)
        })
      } else bucket.push(ev.data)
    }
    mr.onerror = () => {
      this.opts.onError?.('Recording stopped because of an error. What was recorded so far is being saved.')
      void this.stop()
    }
  }

  /** Must be called from a click when using screen capture (the browser asks what to share). */
  async start(): Promise<boolean> {
    if (this.recording) return true
    const boardMode = typeof this.opts.videoSource === 'function'
    if (!boardMode && !recordingSupported()) {
      this.opts.onError?.('Recording is not supported in this browser.')
      return false
    }
    let display: MediaStream
    if (boardMode) {
      const source = this.opts.videoSource!()
      if (!source || !source.getVideoTracks().some((t) => t.readyState === 'live')) {
        this.opts.onError?.('Could not capture the board. Try again.')
        return false
      }
      display = source
    } else {
      try {
        display = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
          audio: true,
          // Chromium hints: offer this tab first and include its sound.
          preferCurrentTab: true,
          selfBrowserSurface: 'include',
          surfaceSwitching: 'exclude',
          systemAudio: 'include',
        } as DisplayMediaStreamOptions)
      } catch (e) {
        const name = (e as { name?: string })?.name
        if (name !== 'NotAllowedError' && name !== 'AbortError')
          this.opts.onError?.('Could not start recording. Allow screen sharing for this site and try again.')
        return false
      }
    }

    const mime = pickMime()
    this.mime = mime
    this.ext = extFor(mime || 'video/webm')
    this.baseName = `Empirica_${safeName(this.opts.title)}_${stamp()}`
    this.fileName = `${this.baseName}.${this.ext}`
    this.boardMode = boardMode

    // Mix: the captured tab's sound (desktop) / remote student voices (board)
    // + the teacher's microphone.
    const ctx = new AudioContext()
    const dest = ctx.createMediaStreamDestination()
    // Silent keep-alive: with no mic or voices connected yet (board mode, mic
    // off) the mixed audio track carries no samples and MediaRecorder waits on
    // it forever: no data, and Stop never finishes. A muted constant source
    // keeps the track ticking.
    try {
      const silence = ctx.createGain()
      silence.gain.value = 0
      const keepAlive = ctx.createConstantSource()
      keepAlive.connect(silence).connect(dest)
      keepAlive.start()
    } catch {
      /* very old browser: mic/voices still connect below */
    }
    for (const t of display.getAudioTracks()) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest)
    this.ctx = ctx
    this.dest = dest
    this.display = display
    this.connectMics()
    this.poll = window.setInterval(() => this.connectMics(), 2000)

    const stream = new MediaStream([...display.getVideoTracks(), ...dest.stream.getAudioTracks()])
    this.recordStream = stream
    let mr: MediaRecorder
    try {
      mr = this.makeRecorder()
    } catch {
      this.cleanup()
      this.opts.onError?.(
        boardMode
          ? 'This browser cannot record the board. Try updating your browser.'
          : 'This browser cannot record video. Try Chrome or Edge on a computer.',
      )
      return false
    }

    // Disk-backed when possible (private storage), memory otherwise. Board
    // mode (iPad Safari) stays in memory and saves in parts: Safari's OPFS
    // writable streams can stall, which left Stop hanging.
    this.writable = null
    this.chunks = []
    if (!boardMode) {
      try {
        const dir = await recordingsDir()
        if (dir) {
          const fh = await dir.getFileHandle(this.fileName, { create: true })
          this.writable = await (fh as FileSystemFileHandle & { createWritable: () => Promise<FileSystemWritableFileStream> }).createWritable()
        }
      } catch {
        this.writable = null
      }
    }
    // iOS can start the mixing AudioContext suspended; a silent, stalled audio
    // track can keep MediaRecorder from finishing.
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    this.splitMode = boardMode && !this.writable
    this.part = 0
    this.mr = mr
    this.attachRecorder(mr, this.chunks)
    // The browser's own "Stop sharing" button ends a desktop screen capture.
    if (!boardMode) display.getVideoTracks()[0]?.addEventListener('ended', () => void this.stop())

    mr.start(2000)
    this.recording = true
    this.startedAt = Date.now()
    this.bytes = 0
    if (this.splitMode) this.scheduleSplit()
    // If the mixed audio never runs (iPad can keep the AudioContext suspended
    // or interrupted during a call), MediaRecorder records nothing at all.
    this.watchdog = window.setTimeout(() => {
      this.watchdog = null
      this.recoverStalledAudio()
    }, STALL_CHECK_MS)
    this.opts.onChange?.(true)
    return true
  }

  /** No data after a few seconds: record the video with the raw mic instead of the mix. */
  private recoverStalledAudio() {
    if (!this.boardMode || !this.recording || this.stopping || this.splitting || this.bytes > 0 || !this.display) return
    if (this.ctx?.state === 'running') return
    const old = this.mr
    const mic = (this.opts.micTracks?.() ?? []).filter((t) => t.readyState === 'live').slice(0, 1)
    this.recordStream = new MediaStream([...this.display.getVideoTracks(), ...mic])
    let next: MediaRecorder
    try {
      next = this.makeRecorder()
    } catch {
      return
    }
    if (old) {
      old.ondataavailable = null
      old.onerror = null
      void stopMediaRecorder(old)
    }
    this.chunks.length = 0
    this.mr = next
    this.attachRecorder(next, this.chunks)
    next.start(2000)
    this.opts.onError?.(
      mic.length
        ? "This device blocked mixing students' voices, so the recording has the board and your microphone only."
        : "This device blocked recording sound, so the recording has the board only.",
    )
  }

  private clearSplitTimer() {
    if (this.splitTimer !== null) clearTimeout(this.splitTimer)
    this.splitTimer = null
  }

  private scheduleSplit() {
    this.clearSplitTimer()
    if (!this.splitMode) return
    this.splitTimer = window.setTimeout(() => {
      this.splitTimer = null
      this.splitting = this.savePartAndContinue().finally(() => {
        this.splitting = null
      })
    }, BOARD_PART_MS)
  }

  /** Split mode: close + save the current part, then continue on the same stream. */
  private async savePartAndContinue(): Promise<void> {
    const mr = this.mr
    if (!mr || !this.recording) return
    const bucket = this.chunks
    this.mr = null
    await stopMediaRecorder(mr)
    this.part += 1
    const blob = new Blob(bucket, { type: mr.mimeType || this.mime || 'video/webm' })
    if (blob.size > 0) {
      saveToDevice(blob, this.fileNameFor(this.part))
      this.opts.onPartSaved?.(this.part)
    }
    if (!this.recording || this.stopping || !this.recordStream) {
      this.chunks = []
      return
    }
    this.chunks = []
    try {
      const next = this.makeRecorder()
      this.mr = next
      this.attachRecorder(next, this.chunks)
      next.start(2000)
    } catch {
      this.opts.onError?.('Recording stopped: the next part could not start. What was recorded so far was saved.')
      void this.stop()
      return
    }
    this.scheduleSplit()
  }

  private connectMics() {
    if (!this.ctx || !this.dest) return
    const add = (tracks: MediaStreamTrack[]) => {
      for (const t of tracks) {
        if (t.readyState !== 'live' || this.connected.has(t.id)) continue
        this.connected.add(t.id)
        try {
          this.ctx!.createMediaStreamSource(new MediaStream([t])).connect(this.dest!)
        } catch {
          /* track ended meanwhile */
        }
      }
    }
    add(this.opts.micTracks?.() ?? [])
    add(this.opts.extraAudio?.() ?? [])
  }

  /** Stop and save the file to the device. Safe to call more than once. */
  stop(): Promise<void> {
    if (!this.recording) return this.stopping ?? Promise.resolve()
    if (this.stopping) return this.stopping
    this.clearSplitTimer()
    this.stopping = (async () => {
      try {
        if (this.splitting) await this.splitting
        const mr = this.mr
        await stopMediaRecorder(mr)
        await settleWithin(this.writeChain, DISK_TIMEOUT_MS)
        if (this.splitMode) {
          if (mr) {
            this.part += 1
            const blob = new Blob(this.chunks, { type: mr.mimeType || this.mime || 'video/webm' })
            if (blob.size > 0) saveToDevice(blob, this.fileNameFor(this.part))
            else if (this.part === 1) this.opts.onError?.('The recording was empty, so nothing was saved.')
          }
        } else {
          let file: Blob | null = null
          try {
            if (this.writable) {
              const closed = await settleWithin(this.writable.close().then(() => true), DISK_TIMEOUT_MS)
              if (!closed) throw new Error('close timed out')
              const dir = await recordingsDir()
              const fh = dir ? await dir.getFileHandle(this.fileName) : null
              const onDisk = fh ? await fh.getFile() : null
              file = this.chunks.length && onDisk ? new Blob([onDisk, ...this.chunks], { type: onDisk.type }) : onDisk
              if (dir) setTimeout(() => void dir.removeEntry(this.fileName).catch(() => {}), 120_000)
            }
          } catch {
            file = null
          }
          if (!file) file = new Blob(this.chunks, { type: this.mr?.mimeType || 'video/webm' })
          if (file.size > 0) saveToDevice(file, this.fileName)
          else this.opts.onError?.('The recording was empty, so nothing was saved.')
        }
      } finally {
        this.cleanup()
        this.opts.onChange?.(false)
      }
    })()
    return this.stopping
  }

  private cleanup() {
    this.clearSplitTimer()
    if (this.watchdog !== null) clearTimeout(this.watchdog)
    this.watchdog = null
    this.bytes = 0
    if (this.poll !== null) clearInterval(this.poll)
    this.poll = null
    // Stops the display track (desktop) or the canvas stream's tracks (board).
    this.display?.getTracks().forEach((t) => t.stop())
    this.display = null
    this.recordStream = null
    void this.ctx?.close().catch(() => {})
    this.ctx = null
    this.dest = null
    this.connected.clear()
    this.mr = null
    this.writable = null
    this.chunks = []
    this.writeChain = Promise.resolve()
    this.recording = false
    this.stopping = null
    this.splitting = null
    this.splitMode = false
    this.part = 0
    this.boardMode = false
  }
}
