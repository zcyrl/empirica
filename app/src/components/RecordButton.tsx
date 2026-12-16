/**
 * Teacher-only "Record" control. Records on this device (see lib/recorder.ts),
 * tells the caller so students can be notified, and offers to save a recording
 * left behind by a crash.
 */
import { useEffect, useRef, useState } from 'react'
import { Circle, Square, Download } from 'lucide-react'
import { cn } from '../lib/cn'
import {
  SessionRecorder,
  boardRecordingSupported,
  leftoverRecordings,
  recordingSupported,
  recoverLeftovers,
} from '../lib/recorder'
import { useToastStore } from '../store/toastStore'

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`
}

export interface BoardRecordingSource {
  /** A MediaStream of the board canvas (created on the click). */
  stream: () => MediaStream | null
  /** Stop board capturing (clears the composite canvas / its tracks). */
  stop: () => void
  /** Remote voices to mix in (students' audio tracks). */
  extraAudio?: () => MediaStreamTrack[]
}

export default function RecordButton({
  title,
  micTracks,
  boardSource,
  onRecordingChange,
  dark = false,
}: {
  title: string
  micTracks?: () => MediaStreamTrack[]
  /**
   * Canvas board recording for devices without screen capture (iPad): the
   * button shows "Record board" and records the board + mic + student voices.
   * Desktop browsers with getDisplayMedia keep the screen-capture path.
   */
  boardSource?: BoardRecordingSource
  /**
   * Students must be told: send the indicator from here. Return false (or a
   * promise of false) when starting if they could not be told; recording then
   * stops at once.
   */
  onRecordingChange: (on: boolean) => void | boolean | Promise<void | boolean>
  dark?: boolean
}) {
  const push = useToastStore((s) => s.push)
  const [on, setOn] = useState(false)
  const [saving, setSaving] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [leftovers, setLeftovers] = useState(0)
  const changeRef = useRef(onRecordingChange)
  changeRef.current = onRecordingChange
  const micRef = useRef(micTracks)
  micRef.current = micTracks
  const boardRef = useRef(boardSource)
  boardRef.current = boardSource
  const indicatorFailedRef = useRef(false)

  const canScreen = recordingSupported()
  const canBoard = !!boardSource && boardRecordingSupported()
  const boardMode = !canScreen && canBoard

  const recRef = useRef<SessionRecorder | null>(null)
  if (!recRef.current)
    recRef.current = new SessionRecorder({
      title,
      micTracks: () => micRef.current?.() ?? [],
      // Only on devices without screen capture: desktop recording stays on getDisplayMedia.
      ...(canScreen
        ? {}
        : {
            videoSource: () => boardRef.current?.stream() ?? null,
            extraAudio: () => boardRef.current?.extraAudio?.() ?? [],
          }),
      onChange: (rec) => {
        setOn(rec)
        if (!rec) boardRef.current?.stop()
        void Promise.resolve(changeRef.current(rec))
          .catch(() => false)
          .then((told) => {
            if (rec && told === false) {
              indicatorFailedRef.current = true
              push('Recording stopped: students could not be told it was being recorded. Try again.', 'err')
              void recRef.current?.stop()
            }
          })
        if (!rec) {
          if (indicatorFailedRef.current) indicatorFailedRef.current = false
          else push('Recording saved to this device (Downloads).')
        }
      },
      onError: (m) => push(m, 'err'),
      onPartSaved: (part) => push(`Part ${part} saved`),
    })

  useEffect(() => {
    void leftoverRecordings().then((l) => setLeftovers(l.length))
    const rec = recRef.current!
    const save = () => void rec.stop()
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      // Leaving the page (End session, navigation) saves what was recorded.
      void rec.stop()
    }
  }, [])

  useEffect(() => {
    if (!on) return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])

  if (!canScreen && !canBoard) return null
  const rec = recRef.current

  const toggle = () => {
    if (on) {
      if (saving) return
      setSaving(true)
      void rec.stop().finally(() => setSaving(false))
    } else {
      void rec.start().then((ok) => {
        if (!ok) boardRef.current?.stop()
      })
    }
  }

  const base = 'font-ui flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold transition-colors cursor-pointer'
  return (
    <>
      {leftovers > 0 && !on && (
        <button
          type="button"
          onClick={() => void recoverLeftovers().then(() => setLeftovers(0))}
          className={cn(base, dark ? 'border border-white/10 text-amber-200 hover:bg-white/5' : 'border border-amber-500/40 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300')}
          title="A recording was interrupted (tab closed or crashed). Save it to this device."
        >
          <Download size={14} /> <span className="hidden sm:inline">Save interrupted recording</span>
        </button>
      )}
      <button
        type="button"
        data-testid="record"
        aria-pressed={on}
        onClick={toggle}
        title={
          on
            ? 'Stop and save the recording to this device'
            : boardMode
              ? 'Record the board and voices to this iPad. Students see that it is being recorded.'
              : 'Record this session to this device. Students see that it is being recorded.'
        }
        className={cn(
          base,
          on ? 'bg-red-600 text-white hover:bg-red-500' : dark ? 'border border-white/10 text-white/75 hover:bg-white/5' : 'border-border hover:bg-surface-2 border',
        )}
      >
        {on ? <Square size={12} fill="currentColor" /> : <Circle size={12} className="text-red-500" fill="currentColor" />}
        {on && saving ? (
          <span>Saving…</span>
        ) : on ? (
          <>
            <span className="hidden sm:inline">Stop · {fmt(now - rec.startedAt)}</span>
            <span className="sm:hidden">{fmt(now - rec.startedAt)}</span>
          </>
        ) : boardMode ? (
          <span>Record board</span>
        ) : (
          <span className="hidden sm:inline">Record</span>
        )}
      </button>
    </>
  )
}
