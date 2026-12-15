/**
 * Teacher-side session recording, saved on the teacher's own device.
 * Nothing is uploaded, so recording adds no hosting cost.
 *
 *  - Video: the tab/window/screen the teacher picks (this tab is offered first).
 *  - Audio: whatever that tab plays (students who are allowed to speak) mixed
 *    with the teacher's own microphone (which a tab capture does not include).
 *  - While recording, chunks are written to the browser's private disk storage
 *    (OPFS) every 2 s, so an hour of video does not sit in memory and a crash
 *    does not lose it: the next visit offers to save the leftover file.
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
  /** Called when recording starts/stops for any reason (button, browser bar, error). */
  onChange?: (recording: boolean) => void
  /** Called with a message when something goes wrong. */
  onError?: (message: string) => void
}

export class SessionRecorder {
  recording = false
  startedAt = 0
  private opts: RecorderOptions
  private display: MediaStream | null = null
  private ctx: AudioContext | null = null
  private dest: MediaStreamAudioDestinationNode | null = null
  private connected = new Set<string>()
  private mr: MediaRecorder | null = null
  private poll: number | null = null
  private fileName = ''
  private writable: FileSystemWritableFileStream | null = null
  private chunks: Blob[] = []
  private writeChain: Promise<unknown> = Promise.resolve()
  private stopping: Promise<void> | null = null

  constructor(opts: RecorderOptions) {
    this.opts = opts
  }

  /** Must be called from a click (the browser asks what to share). */
  async start(): Promise<boolean> {
    if (this.recording) return true
    if (!recordingSupported()) {
      this.opts.onError?.('Recording needs Chrome, Edge, Firefox or Safari on a computer. Tablets and phones cannot record the screen.')
      return false
    }
    let display: MediaStream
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

    const mime = pickMime()
    this.fileName = `Empirica_${safeName(this.opts.title)}_${stamp()}.${extFor(mime || 'video/webm')}`

    // Mix: the captured tab's sound + the teacher's microphone.
    const ctx = new AudioContext()
    const dest = ctx.createMediaStreamDestination()
    for (const t of display.getAudioTracks()) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest)
    this.ctx = ctx
    this.dest = dest
    this.display = display
    this.connectMics()
    this.poll = window.setInterval(() => this.connectMics(), 2000)

    const stream = new MediaStream([...display.getVideoTracks(), ...dest.stream.getAudioTracks()])
    let mr: MediaRecorder
    try {
      mr = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
      })
    } catch {
      this.cleanup()
      this.opts.onError?.('This browser cannot record video. Try Chrome or Edge on a computer.')
      return false
    }

    // Disk-backed when possible (private storage), memory otherwise.
    this.writable = null
    this.chunks = []
    try {
      const dir = await recordingsDir()
      if (dir) {
        const fh = await dir.getFileHandle(this.fileName, { create: true })
        this.writable = await (fh as FileSystemFileHandle & { createWritable: () => Promise<FileSystemWritableFileStream> }).createWritable()
      }
    } catch {
      this.writable = null
    }

    mr.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return
      if (this.writable) {
        const w = this.writable
        this.writeChain = this.writeChain.then(() => w.write(ev.data)).catch(() => {
          // Disk full / storage revoked: keep going in memory.
          this.chunks.push(ev.data)
        })
      } else this.chunks.push(ev.data)
    }
    mr.onerror = () => {
      this.opts.onError?.('Recording stopped because of an error. What was recorded so far is being saved.')
      void this.stop()
    }
    // The browser's own "Stop sharing" button ends the capture.
    display.getVideoTracks()[0]?.addEventListener('ended', () => void this.stop())

    mr.start(2000)
    this.mr = mr
    this.recording = true
    this.startedAt = Date.now()
    this.opts.onChange?.(true)
    return true
  }

  private connectMics() {
    if (!this.ctx || !this.dest) return
    for (const t of this.opts.micTracks?.() ?? []) {
      if (t.readyState !== 'live' || this.connected.has(t.id)) continue
      this.connected.add(t.id)
      try {
        this.ctx.createMediaStreamSource(new MediaStream([t])).connect(this.dest)
      } catch {
        /* track ended meanwhile */
      }
    }
  }

  /** Stop and save the file to the device. Safe to call more than once. */
  stop(): Promise<void> {
    if (!this.recording) return this.stopping ?? Promise.resolve()
    if (this.stopping) return this.stopping
    this.stopping = (async () => {
      const mr = this.mr
      if (mr && mr.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          mr.addEventListener('stop', () => resolve(), { once: true })
          try {
            mr.stop()
          } catch {
            resolve()
          }
        })
      }
      await this.writeChain
      let file: Blob | null = null
      try {
        if (this.writable) {
          await this.writable.close()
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
      this.cleanup()
      this.opts.onChange?.(false)
    })()
    return this.stopping
  }

  private cleanup() {
    if (this.poll !== null) clearInterval(this.poll)
    this.poll = null
    this.display?.getTracks().forEach((t) => t.stop())
    this.display = null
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
  }
}
