/**
 * Board session page (/board/:id) — full screen, no app chrome.
 *
 * The teacher writes; enrolled students watch live and follow the teacher's
 * tab and viewport (they may browse freely and jump back with "Follow").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crosshair,
  Hand,
  Loader2,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  PenLine,
  Power,
  Download,
  FileText,
  Layers,
  Archive,
  Share2,
  Users,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
} from 'lucide-react'
import { api } from '../lib/api'
import { shareSessionLink } from '../lib/share'
import { cn } from '../lib/cn'
import { useToastStore } from '../store/toastStore'
import { useThemeStore } from '../store/themeStore'
import { useAuthStore } from '../store/authStore'
import Splash from '../components/Splash'
import BoardCanvas, { type BoardCanvasHandle } from '../components/board/BoardCanvas'
import BoardToolbar, {
  ERASER_SIZES,
  HL_COLORS,
  HL_SIZES,
  PEN_COLORS,
  PEN_SIZES,
  ViewerZoom,
  type PageLook,
} from '../components/board/BoardToolbar'
import StudentsPanel from '../components/board/StudentsPanel'
import CameraDock from '../components/board/CameraDock'
import ChatPanel from '../components/chat/ChatPanel'
import { CHAT_COOLDOWN_MS, type ChatMessage } from '../components/chat/types'
import { BoardVoice } from '../components/board/voice'
import { BoardRealtime } from '../components/board/voice-cf'
import { redeemInviteFromUrl } from '../lib/invite'
import RecordButton from '../components/RecordButton'
import type { BoardMediaClient } from '../components/board/media'
import { chime } from '../components/board/chime'
import BoardTabs from '../components/board/BoardTabs'
import RadialMenu, { type LaunchKind } from '../components/board/RadialMenu'
import { BoardModel, PAGE_W, SLIDE_H, isDark, pageStyle, uid, type Tab, type Tool } from '../components/board/model'
import { BoardSocket, type LinkStatus } from '../components/board/socket'
import { BoardOps } from '../components/board/ops'
import { MAX_PAGES, NOTES_ACCEPT, PAPER_ACCEPT, planImport } from '../components/board/importers'
import { downloadBlob, exportBoardBackup, exportPagesPdf, exportTabsPdf, sanitizeFileName } from '../components/board/export'
import PageRangeDialog from '../components/board/PageRangeDialog'

interface BoardMeta {
  id: number
  title: string
  startsAt: number
  endsAt: number
  startedAt: number | null
  endedAt: number | null
  endedReason?: string | null
  teacherName: string
  role: 'teacher' | 'viewer'
  status: 'waiting' | 'live' | 'ended'
  configured: boolean
  /** A voice provider is configured, so the board has voice and camera. */
  voice: boolean
  /** Which provider serves voice: Cloudflare Realtime (default) or LiveKit. */
  media?: 'cloudflare' | 'livekit' | null
  /** Viewer joined through an invite link. */
  guest?: boolean
  /** Teacher only: signed invite and share links. */
  links?: { inviteUrl: string; shareUrl: string } | null
  allowCamera?: boolean
  maxStudents?: number | null
  maxSessionMinutes?: number
  /** Saved Library note attached to this board (teacher only). */
  noteId?: string | null
  noteTitle?: string | null
  noteTabId?: string | null
}

const fmt = (ts: number) =>
  new Date(ts).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

async function sha256Hex(blob: Blob) {
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

export default function BoardRoom() {
  const { id: idParam } = useParams()
  const id = Number(idParam)
  const push = useToastStore((s) => s.push)
  const [meta, setMeta] = useState<BoardMeta | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      // Opened from an invite link: record the grant first (once), then load.
      const inviteError = await redeemInviteFromUrl({ kind: 'board', id })
      if (inviteError) push(inviteError, 'err')
      let m = await api<BoardMeta>(`/api/boards/${id}`)
      // Opening your own board starts (or resumes) it.
      if (m.role === 'teacher' && m.status !== 'live') {
        await api(`/api/teacher/sessions/${id}/start`, { method: 'POST' })
        m = { ...m, status: 'live', startedAt: Date.now(), endedAt: null }
      }
      setMeta(m)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open this board.')
    }
  }, [id, push])

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) setError('Board not found.')
    else void load()
  }, [id, load])

  // Students wait here until the teacher starts the board.
  useEffect(() => {
    if (!meta || meta.role !== 'viewer' || meta.status !== 'waiting') return
    const t = window.setInterval(() => void load(), 4000)
    return () => clearInterval(t)
  }, [meta, load])

  if (error) return <Notice title="Board unavailable" text={error} />
  if (!meta) return <Splash />
  if (!meta.configured)
    return <Notice title="Board service offline" text="The realtime board is not configured on this deployment yet." />
  if (meta.status === 'waiting')
    return (
      <Notice
        title={meta.title}
        text={`Waiting for ${meta.teacherName} to open the board. Scheduled ${fmt(meta.startsAt)}. This page opens it automatically.`}
        waiting
      />
    )
  if (meta.status === 'ended')
    return (
      <Notice
        title={meta.title}
        text={
          meta.endedReason === 'host_absent'
            ? 'This board session closed automatically because the teacher was away for more than 15 minutes.'
            : 'This board session has ended.'
        }
      />
    )
  return <LiveBoard meta={meta} onEnded={() => setMeta({ ...meta, status: 'ended' })} push={push} />
}

/**
 * Header action that sits icon-only and expands to reveal its label on
 * hover/focus (max-width transition), keeping the header compact.
 */
function HeaderActionBtn({
  label,
  title,
  onClick,
  disabled,
  hasPopup,
  expanded,
  hideOnMobile,
  className,
  children,
}: {
  label: string
  title: string
  onClick: () => void
  disabled?: boolean
  hasPopup?: boolean
  expanded?: boolean
  hideOnMobile?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={label}
      aria-haspopup={hasPopup ? 'menu' : undefined}
      aria-expanded={hasPopup ? expanded : undefined}
      className={cn(
        'group font-ui hover:bg-surface-2 flex h-8 shrink-0 items-center justify-center rounded-lg px-2 text-[12px] font-semibold transition-colors disabled:opacity-60',
        hideOnMobile && 'max-sm:hidden',
        className,
      )}
    >
      <span className="flex shrink-0 items-center">{children}</span>
      <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-focus-within:ml-1.5 group-focus-within:max-w-24 group-focus-within:opacity-100 group-hover:ml-1.5 group-hover:max-w-24 group-hover:opacity-100">
        {label}
      </span>
    </button>
  )
}

/* ─────────────────────────────── live board ─────────────────────────────── */

function LiveBoard({
  meta,
  onEnded,
  push,
}: {
  meta: BoardMeta
  onEnded: () => void
  push: (t: string, k?: 'ok' | 'err') => void
}) {
  const teacher = meta.role === 'teacher'
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const exportIntentRef = useRef<string | null>(null)
  const theme = useThemeStore((s) => s.resolvedTheme)
  const dark = theme === 'dark' || theme === 'midnight'
  const myAvatar = useAuthStore((s) => s.user?.avatarUrl ?? null)

  const conn = useMemo(() => {
    const model = new BoardModel(meta.role)
    const socket = new BoardSocket(meta.id, model)
    const ops = teacher ? new BoardOps(model, socket) : null
    const voice: BoardMediaClient | null = !meta.voice
      ? null
      : meta.media === 'livekit'
        ? new BoardVoice(meta.id, meta.role, meta.allowCamera ?? true)
        : new BoardRealtime(meta.id, meta.role, meta.allowCamera ?? true)
    return { model, socket, ops, voice }
  }, [meta.allowCamera, meta.id, meta.media, meta.role, meta.voice, teacher])
  const { model, socket, ops, voice } = conn

  const canvasRef = useRef<BoardCanvasHandle>(null)
  const recordingRef = useRef(false)
  const [, setTick] = useState(0)
  const rerender = useCallback(() => setTick((n) => n + 1), [])
  const [link, setLink] = useState<{ status: LinkStatus; rtt: number | null }>({ status: 'connecting', rtt: null })

  // Tools (teacher)
  const [tool, setToolState] = useState<Tool>('pen')
  const [colors, setColors] = useState({ pen: PEN_COLORS[0], hl: HL_COLORS[0] })
  const [sizes, setSizes] = useState({ pen: PEN_SIZES[1], hl: HL_SIZES[1], eraser: ERASER_SIZES[1] })
  const [zoom, setZoom] = useState(100)
  const [importing, setImporting] = useState<{ title: string; done: number; total: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportPagesOpen, setExportPagesOpen] = useState(false)
  const [pendingLeave, setPendingLeave] = useState<'exit' | 'end' | null>(null)
  const [savingNote, setSavingNote] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState<Tab | null>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [copied, setCopied] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const fileMode = useRef<'notes' | 'paper'>('notes')

  // Students
  const [follow, setFollow] = useState(true)
  const [localTab, setLocalTab] = useState<string | null>(null)

  // Left panel: teacher has Students + Chat tabs; students only ever get Chat.
  const [panelOpen, setPanelOpenState] = useState(false)
  const panelOpenRef = useRef(false)
  const setPanelOpen = useCallback((v: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof v === 'function' ? v(panelOpenRef.current) : v
    panelOpenRef.current = next
    setPanelOpenState(next)
  }, [])
  const [panelTab, setPanelTabState] = useState<'students' | 'chat'>('students')
  const panelTabRef = useRef<'students' | 'chat'>('students')
  const setPanelTab = useCallback((t: 'students' | 'chat') => {
    panelTabRef.current = t
    setPanelTabState(t)
  }, [])
  const [unread, setUnread] = useState(0)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const knownWaiting = useRef<Set<string> | null>(null)

  // Opening the chat clears its unread count.
  useEffect(() => {
    const visible = teacher ? panelOpen && panelTab === 'chat' : panelOpen
    if (visible) setUnread(0)
  }, [teacher, panelOpen, panelTab])

  /* ---- connection lifecycle ---- */
  useEffect(() => {
    const offs = [
      model.on('tabs', rerender),
      model.on('pres', () => {
        voice?.setAudienceSize?.(model.viewers)
        rerender()
      }),
      // The server changed what this client may receive (mute, camera, reload…).
      model.on('media', () => voice?.resync?.()),
      model.on('rec', () => {
        if (!teacher && model.recording) push('Your teacher is recording this session.')
        rerender()
      }),
      model.on('teacher', rerender),
      model.on('ready', () => {
        // A brand-new board starts with one clean whiteboard.
        if (teacher && model.tabs.length === 0) addBlank('whiteboard')
        // After a socket reconnect, catch up on anything missed.
        voice?.resync?.()
        // The board forgets the recording flag when the teacher disconnects; say it again.
        if (teacher && recordingRef.current) socket.send({ t: 'rec', on: true })
        rerender()
      }),
      model.on('end', () => {
        if (!teacher) onEnded()
      }),
      socket.onChange(() => {
        setLink({ status: socket.status, rtt: socket.rtt })
        if (socket.capNotice) {
          const cap = socket.capNotice
          socket.capNotice = null
          push(cap, 'err')
        }
      }),
      ops ? ops.onHistory(rerender) : () => {},
      voice ? voice.onChange(rerender) : () => {},
      model.on('roster', () => {
        // Tell the teacher about new join requests.
        const waiting = model.roster.filter((r) => r.s === 'pending')
        const seen = knownWaiting.current
        const fresh = seen ? waiting.filter((r) => !seen.has(r.u)) : []
        knownWaiting.current = new Set(waiting.map((r) => r.u))
        if (fresh.length) {
          chime('join')
          push(
            fresh.length === 1 ? `${fresh[0].n} is asking to join the board.` : `${fresh.length} students are asking to join.`,
          )
        }
        rerender()
      }),
      model.on('hand', () => {
        const h = model.lastHand
        if (h?.up) {
          chime('hand')
          push(`✋ ${h.n} raised their hand`)
        }
      }),
      model.on('me', () => {
        const prev = lastMe.current
        const me = model.me
        lastMe.current = me ? { ...me } : null
        if (prev && me && prev.s === 'approved' && me.s === 'approved' && prev.m !== me.m) {
          if (me.m) {
            void voice?.leaveSpeaker()
            push('Your teacher muted your microphone and camera.')
          } else push(voice ? 'Your teacher unmuted you — tap “Unmute” to speak.' : 'Your teacher unmuted you.')
        }
        rerender()
      }),
      model.on('chat', () => {
        // Only a newly posted message notifies; chatlog history stays quiet.
        if (model.chatEvent === 'msg') {
          const m = model.chat[model.chat.length - 1]
          if (m && !m.mine) {
            const visible = teacher ? panelOpenRef.current && panelTabRef.current === 'chat' : panelOpenRef.current
            if (!visible) {
              setUnread((n) => n + 1)
              const preview = m.text.replace(/\s+/g, ' ').trim().slice(0, 80)
              push(`${m.from.name}: ${preview}`)
            }
          }
        }
        rerender()
      }),
      model.on('chaterr', () => {
        const err = model.chatError
        if (err) {
          if (err.code === 'throttled') setCooldownUntil(Date.now() + (err.retryInMs || CHAT_COOLDOWN_MS))
          else if (err.code === 'too_long') push('That message is too long (500 characters max).', 'err')
          else if (err.code === 'empty') push('Write a message first.', 'err')
        }
        rerender()
      }),
    ]
    socket.start()
    // Closing or reloading the tab releases mic/camera on the server at once
    // (keepalive requests), instead of waiting for the SFU to time them out.
    const release = () => {
      ops?.flush()
      voice?.stop()
    }
    window.addEventListener('pagehide', release)
    return () => {
      window.removeEventListener('pagehide', release)
      offs.forEach((f) => f())
      ops?.dispose()
      socket.stop()
      voice?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn])

  useEffect(() => {
    if (link.status === 'ended' && !teacher) onEnded()
  }, [link.status, teacher, onEnded])

  // Keep server-side host heartbeat active every minute while the teacher has the board open; stamp leave on unload.
  useEffect(() => {
    if (!teacher) return
    const beat = () => {
      void api(`/api/teacher/sessions/${meta.id}/heartbeat`, { method: 'POST' }).catch(() => {})
    }
    const sendLeave = () => {
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon(`/api/teacher/sessions/${meta.id}/leave`, new Blob(['{}'], { type: 'application/json' }))
        }
      } catch {
        // Ignore on unload
      }
    }
    const id = window.setInterval(beat, 60_000)
    window.addEventListener('pagehide', sendLeave)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('pagehide', sendLeave)
      sendLeave()
    }
  }, [meta.id, teacher])

  // iPadOS opens its copy/paste/cut popover on a long press or Apple Pencil
  // selection. The board has no selectable content, so suppress it while the
  // board is open; drawing must never be interrupted by that menu.
  useEffect(() => {
    const noMenu = (e: Event) => e.preventDefault()
    const noSelection = () => {
      const sel = document.getSelection()
      if (sel && !sel.isCollapsed) sel.removeAllRanges()
    }
    document.addEventListener('contextmenu', noMenu)
    document.addEventListener('selectstart', noMenu)
    document.addEventListener('selectionchange', noSelection)
    return () => {
      document.removeEventListener('contextmenu', noMenu)
      document.removeEventListener('selectstart', noMenu)
      document.removeEventListener('selectionchange', noSelection)
    }
  }, [])

  const lastMe = useRef<typeof model.me>(null)
  const me = model.me
  const admitted = teacher || me?.s === 'approved'

  /* ---- voice ---- */
  // Teacher listens to every unmuted, online student (each in a private room).
  const unmutedKey = model.roster
    .filter((r) => r.s === 'approved' && r.on && !r.m)
    .map((r) => r.u)
    .sort()
    .join(',')
  useEffect(() => {
    if (teacher && voice) void voice.syncListeners(unmutedKey ? unmutedKey.split(',') : [])
  }, [teacher, voice, unmutedKey])
  // Students hear the teacher as soon as they are admitted.
  useEffect(() => {
    if (!teacher && voice && admitted && model.ready) void voice.joinAudience()
  }, [teacher, voice, admitted, model.ready])

  const raiseHand = (up: boolean) => {
    socket.send({ t: 'hand', up }, { volatile: true })
    if (model.me) {
      model.me = { ...model.me, h: up ? Date.now() : 0 }
      rerender()
    }
  }

  /* ---- chat ---- */
  const sendChat = (text: string): boolean => {
    if (socket.status !== 'open') return false
    socket.send({ t: 'chat', text }, { volatile: true })
    if (!teacher) setCooldownUntil(Date.now() + CHAT_COOLDOWN_MS)
    return true
  }
  const blockChat = (uid: string, on: boolean) => {
    if (!teacher) return
    const name = model.roster.find((r) => r.u === uid)?.n || 'Student'
    socket.send({ t: 'chatblock', u: uid, on }, { volatile: true })
    push(on ? `Blocked ${name} from chat` : `Unblocked ${name}`)
  }
  const avatarFor = (m: ChatMessage): string | null => {
    if (m.mine) return myAvatar
    if (m.from.role === 'teacher') return `/api/boards/${meta.id}/avatar/teacher`
    if (teacher && m.from.uid) return `/api/boards/${meta.id}/avatar/${encodeURIComponent(m.from.uid)}`
    return null
  }

  /* ---- which tab is on screen ---- */
  const teacherTab = model.active
  const shownTab = teacher ? model.active : follow ? model.active : (localTab ?? model.active)
  const currentTab = model.tab(shownTab)

  const selectTab = (tabId: string) => {
    if (teacher) ops!.op({ t: 'act', id: tabId })
    else if (tabId === model.active) {
      setFollow(true)
      setLocalTab(null)
    } else {
      setFollow(false)
      setLocalTab(tabId)
    }
    rerender()
  }

  /* ---- export (teacher): downloads render from the client model ---- */
  const exportPdf = async (scope: 'tab' | 'all') => {
    if (exporting) return
    const tabs = scope === 'tab' ? (currentTab ? [currentTab] : []) : model.tabs
    if (!tabs.length) return push('Nothing to export yet.', 'err')
    setExporting(true)
    try {
      const blob = await exportTabsPdf(meta.id, model, tabs)
      const base = sanitizeFileName(scope === 'tab' ? currentTab?.title || meta.title : meta.title, 'board-export')
      downloadBlob(blob, `${base}.pdf`)
      push('Board exported as PDF.')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Export failed.', 'err')
    } finally {
      setExporting(false)
    }
  }

  const exportBackup = async () => {
    if (exporting) return
    if (!model.tabs.length) return push('Nothing to export yet.', 'err')
    setExporting(true)
    try {
      const blob = await exportBoardBackup(meta.id, model, meta.title)
      downloadBlob(blob, `${sanitizeFileName(meta.title, 'board-export')}-backup.zip`)
      push('Board backup downloaded.')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Export failed.', 'err')
    } finally {
      setExporting(false)
    }
  }

  const exportCurrentPages = async (indices: number[]) => {
    if (!currentTab || exporting) return
    setExporting(true)
    try {
      const blob = await exportPagesPdf(
        {
          tab: currentTab,
          strokes: model.strokes.get(currentTab.id) || [],
          assetUrl: (hash) => `/api/boards/${meta.id}/assets/${hash}`,
          localAssets: model.localAssets,
        },
        indices,
      )
      downloadBlob(blob, `${sanitizeFileName(currentTab.title || meta.title, 'board-export')}-pages.pdf`)
      push(`Exported ${indices.length} page${indices.length === 1 ? '' : 's'} as PDF.`)
      setExportPagesOpen(false)
    } catch (e) {
      push(e instanceof Error ? e.message : 'Export failed.', 'err')
    } finally {
      setExporting(false)
    }
  }

  // Arrived from a session-row Export menu (?export=pdf-tab|pdf-all|zip): run it
  // once the board data has loaded, then strip the param.
  useEffect(() => {
    const intent = searchParams.get('export')
    if (!teacher || !intent || !model.ready || exportIntentRef.current === intent) return
    exportIntentRef.current = intent
    setSearchParams({}, { replace: true })
    if (intent === 'pdf-tab') void exportPdf('tab')
    else if (intent === 'pdf-all') void exportPdf('all')
    else if (intent === 'zip') void exportBackup()
    else push('Unknown export format.', 'err')
  })

  // Floating export menu: close on any outside press.
  useEffect(() => {
    if (!exportMenuOpen) return
    const close = (e: PointerEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) setExportMenuOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [exportMenuOpen])

  /* ---- teacher viewport broadcast (throttled) ---- */
  const lastView = useRef<{ tab: string; r: number[] } | null>(null)
  const viewTimer = useRef<number | null>(null)
  const onView = useCallback(
    (tab: string, r: number[]) => {
      if (!ops) return
      lastView.current = { tab, r: r.map((n) => Math.round(n * 10) / 10) }
      if (viewTimer.current) return
      viewTimer.current = window.setTimeout(() => {
        viewTimer.current = null
        if (lastView.current) ops.op({ t: 'view', ...lastView.current }, { volatile: true, local: false })
      }, 40)
    },
    [ops],
  )
  // Re-announce the viewport after a reconnect.
  useEffect(() => {
    if (link.status === 'open' && ops && lastView.current)
      ops.op({ t: 'view', ...lastView.current }, { volatile: true, local: false })
  }, [link.status, ops])

  /* ---- tools ---- */
  const setTool = (t: Tool) => setToolState(t)
  const color = tool === 'hl' ? colors.hl : colors.pen
  const size = tool === 'hl' ? sizes.hl : tool === 'eraser' ? sizes.eraser : sizes.pen
  const setColor = (c: string) => setColors((s) => (tool === 'hl' ? { ...s, hl: c } : { ...s, pen: c }))
  const setSize = (n: number) =>
    setSizes((s) => (tool === 'hl' ? { ...s, hl: n } : tool === 'eraser' ? { ...s, eraser: n } : { ...s, pen: n }))

  /* ---- board colour / grid (blank tabs only) ---- */
  const blankTab = currentTab && (currentTab.kind === 'whiteboard' || currentTab.kind === 'graph') ? currentTab : null
  const look: PageLook | null = blankTab
    ? (() => {
        const st = pageStyle(blankTab)
        return { color: st.color, grid: st.grid, size: st.size }
      })()
    : null
  const changePage = (patch: Partial<PageLook>) => {
    if (!ops || !blankTab || !look) return
    const next = { ...look, ...patch }
    ops.op({ t: 'tabu', tab: { ...blankTab, pc: next.color, bg: next.grid, gs: next.size } })
    // Keep the pen visible when switching between light and dark boards.
    if (patch.color) {
      const dark = isDark(patch.color)
      setColors((c) =>
        dark && isDark(c.pen) ? { ...c, pen: '#ffffff' } : !dark && c.pen === '#ffffff' ? { ...c, pen: PEN_COLORS[0] } : c,
      )
    }
  }

  /* ---- tabs: create / close ---- */
  function addBlank(kind: 'whiteboard' | 'graph') {
    if (!ops) return
    const count = model.tabs.filter((t) => t.kind === kind).length
    const base = kind === 'graph' ? 'Graph paper' : 'Whiteboard'
    const tab: Tab = {
      id: uid(8),
      kind,
      title: count ? `${base} ${count + 1}` : base,
      bg: kind === 'graph' ? 'grid' : undefined,
      pages: [{ w: PAGE_W, h: SLIDE_H }],
    }
    ops.op({ t: 'tab+', tab })
    ops.op({ t: 'act', id: tab.id })
  }

  const addPage = () => {
    if (!ops || !currentTab) return
    if (currentTab.pages.length >= MAX_PAGES) return push(`A tab can hold up to ${MAX_PAGES} pages.`, 'err')
    const tab = { ...currentTab, pages: [...currentTab.pages, { w: PAGE_W, h: SLIDE_H }] }
    ops.op({ t: 'tabu', tab })
    requestAnimationFrame(() => canvasRef.current?.scrollToPage(tab.pages.length - 1))
  }

  const uploadPage = async (tabId: string, i: number, blob: Blob) => {
    const hash = await sha256Hex(blob)
    // Show it on the teacher's screen immediately from local memory.
    model.localAssets.set(hash, URL.createObjectURL(blob))
    model.apply({ t: 'page', tab: tabId, i, a: hash })
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(`/api/boards/${meta.id}/assets`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': blob.type },
          body: blob,
        })
        if (!res.ok) {
          const err = new Error(
            (await res.json().catch(() => null))?.error || `Upload failed (${res.status})`,
          ) as Error & { fatal?: boolean }
          if (res.status === 413) err.fatal = true // too large / storage limit — retrying cannot help
          throw err
        }
        const evicted = Number(res.headers.get('x-board-evicted') || 0)
        if (evicted > 0)
          push(`Board storage was full — removed ${evicted} oldest ended board${evicted === 1 ? '' : 's'} to make space.`)
        break
      } catch (e) {
        if ((e as { fatal?: boolean })?.fatal || attempt >= 3) throw e
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
      }
    }
    // The tab may have been closed while uploading.
    if (model.tab(tabId)) ops!.op({ t: 'page', tab: tabId, i, a: hash }, { local: false })
  }

  const importFiles = async (files: File[], mode: 'notes' | 'paper') => {
    if (!ops || !files.length) return
    let plans
    try {
      setImporting({ title: files[0].name, done: 0, total: 0 })
      plans = await planImport(files, mode)
    } catch (e) {
      setImporting(null)
      return push(e instanceof Error ? e.message : 'Could not open that file.', 'err')
    }
    for (const plan of plans) {
      if (model.tabs.length >= 24) {
        push('You can have up to 24 tabs open. Close one first.', 'err')
        break
      }
      const tab: Tab = { id: uid(8), kind: mode, title: plan.title, pages: plan.pages.map((p) => ({ ...p, a: null })) }
      ops.op({ t: 'tab+', tab })
      ops.op({ t: 'act', id: tab.id })
      setImporting({ title: plan.title, done: 0, total: plan.pages.length })
      // Render sequentially (CPU) while uploads run in parallel (network).
      const uploads: Promise<void>[] = []
      let failed = false
      for (let i = 0; i < plan.pages.length; i++) {
        if (!model.tab(tab.id)) break
        try {
          const blob = await plan.render(i)
          uploads.push(
            uploadPage(tab.id, i, blob).catch(() => {
              failed = true
            }),
          )
          if (uploads.length >= 5) await uploads.shift()
        } catch {
          failed = true
        }
        setImporting({ title: plan.title, done: i + 1, total: plan.pages.length })
      }
      await Promise.all(uploads)
      plan.dispose()
      if (failed) push(`Some pages of “${plan.title}” could not be shared. Check your connection and try again.`, 'err')
    }
    setImporting(null)
  }

  const onLaunch = (k: LaunchKind) => {
    if (k === 'whiteboard' || k === 'graph') return addBlank(k)
    fileMode.current = k
    const input = fileRef.current!
    input.accept = k === 'paper' ? PAPER_ACCEPT : NOTES_ACCEPT
    input.multiple = k === 'notes'
    input.value = ''
    input.click()
  }

  const closeTab = (tab: Tab) => {
    if (!ops) return
    ops.op({ t: 'tab-', id: tab.id })
    ops.dropHistory(tab.id)
    setClosing(null)
  }

  /* ---- keyboard shortcuts ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const t = model.tabs[Number(e.key) - 1]
        if (t) {
          e.preventDefault()
          selectTab(t.id)
        }
        return
      }
      if (mod && k === 'z' && ops) {
        e.preventDefault()
        if (e.shiftKey) ops.redo(model.active)
        else ops.undo(model.active)
        return
      }
      if (mod && k === 'y' && ops) {
        e.preventDefault()
        ops.redo(model.active)
        return
      }
      if (mod) return
      if (k === '+' || k === '=') canvasRef.current?.zoomBy(1.2)
      else if (k === '-') canvasRef.current?.zoomBy(1 / 1.2)
      else if (k === '0') canvasRef.current?.fit()
      else if (ops) {
        const map: Record<string, Tool> = { h: 'hand', p: 'pen', m: 'hl', e: 'eraser', l: 'laser' }
        if (map[k]) setToolState(map[k])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /* ---- misc ---- */
  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }

  // Invite: any signed-in account can ask to join (still admitted by you).
  // Share: a preview link for your own students. Both are signed by the server.
  const [links, setLinks] = useState(meta.links ?? null)
  const copyInvite = async () => {
    const url = links?.inviteUrl
    if (!url) {
      push('Invite links are not available right now.', 'err')
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
      push('Invite link copied. Anyone signed in can ask to join; you admit them.')
    } catch {
      push(url)
    }
  }

  const resetInvite = async () => {
    if (!window.confirm('Reset the invite link? Every invite link you shared stops working, and guests who have not been admitted lose access.')) return
    try {
      setLinks(await api<{ inviteUrl: string; shareUrl: string }>(`/api/boards/${meta.id}/invite/reset`, { method: 'POST' }))
      push('Invite link reset. Copy the new one with Invite.')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not reset the invite link.', 'err')
    }
  }

  const shareBoard = () => {
    void shareSessionLink({
      path: links?.shareUrl ?? `/share/board/${meta.id}`,
      title: `${meta.title} — Live Board · Empirica`,
      text: `Join ${meta.teacherName}'s live interactive board session on Empirica:`,
    })
  }

  const endSession = async () => {
    try {
      await api(`/api/teacher/sessions/${meta.id}/end`, { method: 'POST' })
      push('Board session ended.')
      navigate('/teacher/live')
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not end the session.', 'err')
    }
  }

  const libraryNoteTab = teacher && meta.noteTabId ? model.tab(meta.noteTabId) : undefined

  const requestLeave = (action: 'exit' | 'end') => {
    if (teacher && meta.noteId && libraryNoteTab) {
      setPendingLeave(action)
      return
    }
    if (action === 'end') void endSession()
    else navigate('/teacher/live')
  }

  const finishLeave = async (save: boolean) => {
    if (!pendingLeave) return
    const action = pendingLeave
    setSavingNote(true)
    try {
      if (save) {
        if (!meta.noteId) throw new Error('This board is not linked to a saved note.')
        const tab = meta.noteTabId ? model.tab(meta.noteTabId) : undefined
        if (!tab) throw new Error('The saved note tab is no longer open.')
        await api(`/api/teacher/notes/${encodeURIComponent(meta.noteId)}`, {
          method: 'PUT',
          body: JSON.stringify({
            tab,
            strokes: model.strokes.get(tab.id) || [],
            boardId: meta.id,
          }),
        })
        push('Changes saved to the Library note.')
      }
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not save the note.', 'err')
      setSavingNote(false)
      return
    }
    setSavingNote(false)
    setPendingLeave(null)
    if (action === 'end') void endSession()
    else navigate('/teacher/live')
  }

  // Warn before closing the tab mid-import.
  useEffect(() => {
    if (!importing) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [importing])

  const offline = link.status === 'closed' || (link.status === 'connecting' && model.ready)
  const latencyTone =
    link.rtt === null ? 'bg-muted' : link.rtt < 120 ? 'bg-emerald-500' : link.rtt < 300 ? 'bg-amber-500' : 'bg-red-500'

  return (
    <div
      className="bg-bg text-text board-no-callout fixed inset-0 flex flex-col"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* ── Header ── */}
      <header className="border-border bg-surface/90 relative z-30 flex h-14 shrink-0 items-center gap-2 border-b px-2 backdrop-blur sm:px-3">
        {teacher ? (
          <button
            type="button"
            onClick={() => requestLeave('exit')}
            aria-label="Leave board"
            title="Back to sessions (asks to save note changes)"
            className="hover:bg-surface-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <Link
            to="/live-sessions"
            aria-label="Leave board"
            title="Leave board"
            className="hover:bg-surface-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          >
            <ArrowLeft size={18} />
          </Link>
        )}
        <div className="hidden min-w-0 shrink-0 flex-col md:flex md:max-w-[200px]">
          <span className="truncate text-[14px] leading-tight font-semibold">{meta.title}</span>
          <span className="font-ui text-muted flex items-center gap-1.5 text-[11px]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" /> Live board · {meta.teacherName}
          </span>
        </div>
        <span className="bg-border mx-1 hidden h-7 w-px shrink-0 md:block" />

        <BoardTabs
          tabs={model.tabs}
          current={shownTab}
          teacherTab={teacherTab}
          canClose={teacher}
          onSelect={selectTab}
          onClose={(tid) => {
            const t = model.tab(tid)
            if (t) setClosing(t)
          }}
        />

        <div className="flex shrink-0 items-center gap-1">
          <span
            className="font-ui text-muted hidden items-center gap-1.5 px-1.5 text-[11.5px] tabular-nums sm:flex"
            title={link.rtt !== null ? `Round trip to the board server: ${link.rtt} ms` : 'Measuring latency…'}
            data-testid="board-latency"
          >
            <span className={cn('h-2 w-2 rounded-full', latencyTone)} />
            {link.rtt !== null ? `${link.rtt} ms` : '—'}
          </span>
          {teacher && (
            <RecordButton
              title={meta.title}
              micTracks={() => voice?.micTracks?.() ?? []}
              boardSource={{
                stream: () => canvasRef.current?.recordStream(15) ?? null,
                stop: () => canvasRef.current?.stopRecordStream(),
                extraAudio: () => voice?.remoteAudioTracks?.() ?? [],
              }}
              onRecordingChange={(on) => {
                recordingRef.current = on
                // No recording without the students' indicator: if the board
                // link isn't open the message cannot be sent, so stop at once.
                if (socket.status !== 'open') return on ? false : undefined
                socket.send({ t: 'rec', on })
              }}
            />
          )}
          {teacher && (
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className="font-ui border-border hover:bg-surface-2 flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[12px] font-semibold tabular-nums"
              title="Students in the board (only you can see this)"
              data-testid="board-viewers"
            >
              <Users size={14} /> {model.viewers}
            </button>
          )}
          {!teacher && admitted && (
            <button
              type="button"
              onClick={() => {
                setFollow((f) => !f)
                setLocalTab(null)
              }}
              aria-pressed={follow}
              className={cn(
                'font-ui flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold transition-colors',
                follow ? 'bg-emerald-600 text-white' : 'border-border hover:bg-surface-2 border',
              )}
              title="Follow the teacher's tab and view"
            >
              <Crosshair size={14} />
              <span className="hidden sm:inline">{follow ? 'Following' : 'Follow teacher'}</span>
            </button>
          )}
          {teacher && (
            <>
              <div ref={exportMenuRef} className="relative">
                <HeaderActionBtn
                  label={exporting ? 'Exporting…' : 'Export'}
                  title="Export this board (PDF or backup file)"
                  onClick={() => setExportMenuOpen((v) => !v)}
                  disabled={exporting}
                  hasPopup
                  expanded={exportMenuOpen}
                >
                  {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                </HeaderActionBtn>
                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export format"
                    className="animate-context-menu border-border bg-surface/95 absolute top-full right-0 z-30 mt-2 w-[256px] rounded-2xl border p-1.5 shadow-2xl backdrop-blur"
                    style={{ transformOrigin: 'top right' }}
                  >
                    <p className="font-ui text-muted px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide uppercase">
                      Export as
                    </p>
                    {[
                      {
                        Icon: FileText,
                        label: 'PDF — this tab',
                        desc: 'Current tab, with your writing',
                        act: () => void exportPdf('tab'),
                      },
                      {
                        Icon: Layers,
                        label: 'PDF — all tabs',
                        desc: 'Every tab, in order',
                        act: () => void exportPdf('all'),
                      },
                      {
                        Icon: FileText,
                        label: 'PDF — choose pages…',
                        desc: 'Pick pages from this tab, with your writing',
                        act: () => setExportPagesOpen(true),
                      },
                      {
                        Icon: Archive,
                        label: 'Backup (.zip)',
                        desc: 'Page images + writing data',
                        act: () => void exportBackup(),
                      },
                    ].map(({ Icon, label, desc, act }) => (
                      <button
                        key={label}
                        type="button"
                        role="menuitem"
                        disabled={exporting}
                        onClick={() => {
                          setExportMenuOpen(false)
                          act()
                        }}
                        className="font-ui hover:bg-surface-2 flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors disabled:opacity-50"
                      >
                        <Icon size={16} className="text-accent mt-0.5 shrink-0" />
                        <span>
                          <span className="block text-[12.5px] font-semibold">{label}</span>
                          <span className="text-muted block text-[11.5px]">{desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <HeaderActionBtn
                label="Share"
                title="Share board link (with WhatsApp preview banner)"
                onClick={shareBoard}
              >
                <Share2 size={14} />
              </HeaderActionBtn>
              <HeaderActionBtn
                label={copied ? 'Copied' : 'Invite'}
                title="Copy the student link"
                onClick={copyInvite}
                hideOnMobile
              >
                {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              </HeaderActionBtn>
            </>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
            className="hover:bg-surface-2 hidden h-8 w-8 items-center justify-center rounded-lg sm:flex"
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          {teacher && (
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              className="font-ui bg-danger/90 hover:bg-danger flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-semibold text-white"
            >
              <Power size={14} /> <span className="hidden sm:inline">End</span>
            </button>
          )}
        </div>
      </header>

      {/* ── Board ── */}
      <div className="relative flex-1 overflow-clip">
        {/* Progressive blur strips: a thin band of backdrop blur that fades out
            away from the header/toolbar edges, so pages sliding under the
            chrome soften instead of hitting a hard edge. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 backdrop-blur-[6px]"
          style={{
            maskImage: 'linear-gradient(to bottom, black, transparent)',
            WebkitMaskImage: 'linear-gradient(to bottom, black, transparent)',
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 backdrop-blur-[6px]"
          style={{
            maskImage: 'linear-gradient(to top, black, transparent)',
            WebkitMaskImage: 'linear-gradient(to top, black, transparent)',
          }}
        />
        <BoardCanvas
          ref={canvasRef}
          boardId={meta.id}
          model={model}
          tabId={shownTab}
          ops={ops}
          tool={teacher ? tool : 'hand'}
          color={color}
          size={size}
          follow={!teacher && follow}
          dark={dark}
          onUserNavigate={teacher ? undefined : () => setFollow(false)}
          onView={teacher ? onView : undefined}
          onZoom={setZoom}
        />

        {!teacher && !admitted && link.status !== 'ended' && (me || link.status === 'denied') && (
          <div className="bg-bg absolute inset-0 z-40 flex items-center justify-center p-6" data-testid="waiting-screen">
            <div className="border-border bg-surface rounded-card w-full max-w-sm border p-7 text-center shadow-xl">
              {me?.s === 'denied' || me?.s === 'removed' || link.status === 'denied' ? (
                <>
                  <PenLine size={28} className="text-muted mx-auto mb-3" />
                  <h2 className="text-[19px] font-semibold">
                    {me?.s === 'removed' ? 'You were removed from the board' : 'Your request was declined'}
                  </h2>
                  <p className="font-ui text-muted mt-2 text-[13px]">
                    {me?.s === 'removed'
                      ? `${meta.teacherName} removed you from this board. You can ask to join again.`
                      : `${meta.teacherName} didn't let you in this time. You can ask again.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => socket.askAgain()}
                    className="font-ui bg-accent hover:bg-accent-hover dark:text-bg mt-5 inline-flex rounded-lg px-4 py-2 text-[13px] font-semibold text-white"
                  >
                    Ask to join again
                  </button>
                </>
              ) : (
                <>
                  <Loader2 size={28} className="text-accent mx-auto mb-3 animate-spin" />
                  <h2 className="text-[19px] font-semibold">Waiting for {meta.teacherName} to let you in</h2>
                  <p className="font-ui text-muted mt-2 text-[13px]">
                    {model.teacherOnline
                      ? 'Your teacher has been notified. This page opens the board as soon as you are admitted.'
                      : `${meta.teacherName} isn't on the board right now — your request will be waiting for them.`}
                  </p>
                  <span
                    className={cn(
                      'font-ui mt-4 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold',
                      model.teacherOnline
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-surface-2 text-muted',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', model.teacherOnline ? 'bg-emerald-500' : 'bg-muted')} />
                    {model.teacherOnline ? 'Teacher is on the board' : 'Teacher is away'}
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {!model.ready && link.status !== 'ended' && admitted && (
          <div className="bg-bg/70 absolute inset-0 z-10 flex items-center justify-center backdrop-blur-sm">
            <div className="font-ui text-muted flex items-center gap-2 text-[13px]">
              <Loader2 size={16} className="animate-spin" /> Connecting to the board…
            </div>
          </div>
        )}

        {model.ready && !currentTab && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
            <div>
              <PenLine size={30} className="text-muted/60 mx-auto mb-3" />
              <p className="text-[16px] font-semibold">
                {teacher ? 'Open something to start teaching' : `${meta.teacherName} hasn't opened anything yet`}
              </p>
              <p className="font-ui text-muted mt-1 text-[13px]">
                {teacher ? 'Use the green tab on the right to open a whiteboard, notes or a past paper.' : 'The board will appear here.'}
              </p>
            </div>
          </div>
        )}

        {offline && (
          <div className="font-ui absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-[12px] font-semibold text-amber-700 backdrop-blur dark:text-amber-300">
            <WifiOff size={14} /> Reconnecting… {teacher ? 'your writing is saved and will sync.' : ''}
          </div>
        )}

        {!teacher && model.recording && (
          <div
            role="status"
            className="font-ui absolute top-3 right-3 z-20 flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11.5px] font-semibold text-white shadow-lg"
            title="Your teacher is recording this session on their device"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Recording
          </div>
        )}
        {!teacher && model.ready && !model.teacherOnline && (
          <div className="font-ui border-border bg-surface/90 absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-full border px-3 py-1.5 text-[12px] font-medium backdrop-blur">
            {meta.teacherName} is away — the board will update when they return.
          </div>
        )}

        {!teacher && !follow && model.ready && (
          <button
            type="button"
            onClick={() => {
              setFollow(true)
              setLocalTab(null)
            }}
            className="font-ui absolute bottom-[calc(14px+env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-[12.5px] font-semibold text-white shadow-lg hover:bg-emerald-500"
          >
            <Crosshair size={15} /> Back to teacher
          </button>
        )}

        {voice?.needsUnlock && admitted && (
          <button
            type="button"
            onClick={() => void voice.unlock()}
            className="font-ui absolute top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-lg"
          >
            <Volume2 size={15} /> Tap to turn on sound
          </button>
        )}
        {voice?.error && (
          <div className="font-ui absolute top-14 left-1/2 z-20 max-w-[min(92%,420px)] -translate-x-1/2 rounded-xl border border-red-500/40 bg-red-500/12 px-3 py-2 text-center text-[12px] font-medium text-red-700 backdrop-blur dark:text-red-300">
            {voice.error}
          </div>
        )}

        {!teacher && model.ready && admitted && me && (
          <div className="absolute right-3 bottom-[calc(14px+env(safe-area-inset-bottom))] z-20 flex items-center gap-2">
            {voice && (
              <div
                data-testid="student-voice-bar"
                className="border-border bg-surface/95 absolute right-0 bottom-[60px] z-20 flex items-center gap-1 rounded-2xl border p-1 shadow-xl backdrop-blur sm:static sm:z-auto sm:items-center sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none"
              >
                <button
                  type="button"
                  data-testid="student-mic"
                  disabled={me.m || voice.busy}
                  onClick={() => void voice.setStudentMic(!voice.micOn)}
                  title={me.m ? 'Raise your hand to ask to speak' : voice.micOn ? 'Mute yourself' : 'Unmute and speak'}
                  className={cn(
                    'font-ui flex h-11 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold transition-colors disabled:cursor-not-allowed sm:shadow-lg',
                    me.m
                      ? 'text-muted opacity-80 sm:border sm:border-border sm:bg-surface/95'
                      : voice.micOn
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'animate-pulse bg-emerald-600 text-white hover:bg-emerald-500',
                    voice.speaking.has('me') && 'ring-2 ring-emerald-300',
                  )}
                >
                  {voice.micOn ? <Mic size={16} /> : <MicOff size={16} />}
                  {me.m ? 'Muted' : voice.micOn ? 'Mute' : 'Unmute'}
                </button>
                <button
                  type="button"
                  data-testid="student-camera"
                  disabled={me.m || voice.busy || meta.allowCamera === false}
                  onClick={() => void voice.setStudentCamera(!voice.cameraOn)}
                  title={
                    meta.allowCamera === false
                      ? 'Board camera requires 3 Months or 1 Year plan'
                      : me.m
                        ? 'Your teacher has muted your camera'
                        : voice.cameraOn
                          ? 'Turn off your camera'
                          : 'Turn on your camera'
                  }
                  className={cn(
                    'font-ui flex h-11 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold transition-colors disabled:cursor-not-allowed sm:shadow-lg',
                    me.m || meta.allowCamera === false
                      ? 'text-muted opacity-80 sm:border sm:border-border sm:bg-surface/95'
                      : voice.cameraOn
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'text-text hover:bg-surface-2 sm:border sm:border-border sm:bg-surface/95',
                  )}
                >
                  {voice.cameraOn ? <Video size={16} /> : <VideoOff size={16} />}
                  <span className="hidden sm:inline">
                    {meta.allowCamera === false
                      ? 'Cam locked'
                      : voice.cameraBusy
                        ? 'Connecting…'
                        : me.m
                          ? 'Muted'
                          : voice.cameraOn
                            ? 'Camera on'
                            : 'Camera'}
                  </span>
                </button>
              </div>
            )}
            <button
              type="button"
              data-testid="student-chat-hand"
              onClick={() => setPanelOpen((v) => !v)}
              aria-label="Chat"
              aria-pressed={panelOpen}
              title="Chat"
              className="font-ui border-border bg-surface/95 hover:bg-surface-2 relative flex h-11 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold shadow-lg"
            >
              <MessageCircle size={16} />
              <span className="hidden sm:inline">Chat</span>
              {unread > 0 && (
                <span className="font-ui absolute -top-1.5 -right-1.5 min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[10px] leading-[18px] font-bold text-white tabular-nums">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>
            <button
              type="button"
              data-testid="raise-hand"
              aria-pressed={me.h > 0}
              onClick={() => raiseHand(!me.h)}
              className={cn(
                'font-ui flex h-11 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold shadow-lg transition-colors',
                me.h ? 'bg-amber-500 text-white hover:bg-amber-400' : 'border-border bg-surface/95 hover:bg-surface-2 border',
              )}
            >
              {me.h ? <span className="text-[16px] leading-none">✋</span> : <Hand size={16} />}
              {me.h ? 'Lower hand' : 'Raise hand'}
            </button>
          </div>
        )}

        {voice && admitted && (
          <CameraDock
            voice={voice}
            title={teacher ? 'Class cameras' : 'Cameras'}
            tiles={
              teacher
                ? [
                    { owner: 'self', label: 'You', avatarUrl: myAvatar },
                    ...model.roster
                      .filter((r) => r.s === 'approved' && r.on)
                      .map((r) => ({
                        owner: `student:${r.u}`,
                        label: r.n,
                        avatarUrl: `/api/boards/${meta.id}/avatar/${encodeURIComponent(r.u)}`,
                      })),
                  ]
                : [
                    {
                      owner: 'teacher',
                      label: meta.teacherName,
                      avatarUrl: `/api/boards/${meta.id}/avatar/teacher`,
                    },
                    { owner: 'self', label: 'You', avatarUrl: myAvatar },
                  ]
            }
          />
        )}

        {importing && (
          <div className="font-ui border-border bg-surface/95 absolute top-3 left-3 z-20 flex max-w-[calc(100%-24px)] items-center gap-2.5 rounded-xl border px-3 py-2 text-[12px] shadow-lg backdrop-blur">
            <Loader2 size={15} className="text-accent shrink-0 animate-spin" />
            <span className="truncate">
              {importing.total ? (
                <>
                  Sharing <b>{importing.title}</b> — page {importing.done} of {importing.total}
                </>
              ) : (
                <>Opening {importing.title}…</>
              )}
            </span>
          </div>
        )}

        {teacher ? (
          <>
            <BoardToolbar
              tool={tool}
              setTool={setTool}
              color={color}
              setColor={setColor}
              size={size}
              setSize={setSize}
              zoom={zoom}
              onZoomIn={() => canvasRef.current?.zoomBy(1.2)}
              onZoomOut={() => canvasRef.current?.zoomBy(1 / 1.2)}
              onFit={() => canvasRef.current?.fit()}
              canUndo={ops!.canUndo(shownTab)}
              canRedo={ops!.canRedo(shownTab)}
              onUndo={() => ops!.undo(shownTab)}
              onRedo={() => ops!.redo(shownTab)}
              onClear={() => shownTab && ops!.clearTab(shownTab)}
              onAddPage={currentTab && (currentTab.kind === 'whiteboard' || currentTab.kind === 'graph') ? addPage : null}
              page={look}
              onPage={changePage}
              micOn={voice?.micOn ?? false}
              micBusy={voice?.busy ?? false}
              onToggleMic={voice ? () => void voice.setTeacherMic(!voice.micOn) : undefined}
              cameraOn={voice?.cameraOn ?? false}
              cameraBusy={voice?.cameraBusy ?? false}
              cameraLocked={meta.allowCamera === false}
              onToggleCamera={voice ? () => void voice.setTeacherCamera(!voice.cameraOn) : undefined}
            />
            <RadialMenu onPick={onLaunch} busy={!!importing} />
            <StudentsPanel
              mode="teacher"
              roster={model.roster}
              open={panelOpen}
              setOpen={setPanelOpen}
              voice={!!voice}
              speaking={voice?.speaking ?? new Set()}
              onAdmit={(u) => ops!.op(u ? { t: 'admit', u } : { t: 'admit', all: true }, { local: false })}
              onDeny={(u) => ops!.op({ t: 'deny', u }, { local: false })}
              onRemove={(u) => ops!.op({ t: 'remove', u }, { local: false })}
              onMute={(u, m) => ops!.op(u ? { t: 'mute', u, m } : { t: 'mute', all: true, m }, { local: false })}
              onLower={(u) => ops!.op(u ? { t: 'lower', u } : { t: 'lower', all: true }, { local: false })}
              onResetInvite={links ? () => void resetInvite() : undefined}
              tab={panelTab}
              setTab={setPanelTab}
              unread={unread}
              chat={
                <ChatPanel
                  messages={model.chat}
                  onSend={sendChat}
                  avatarFor={avatarFor}
                  canBlock
                  blocked={model.chatBlocked}
                  onBlock={blockChat}
                  disabledReason={link.status !== 'open' ? 'Reconnecting…' : null}
                />
              }
            />
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              data-testid="board-file-input"
              onChange={(e) => {
                const files = Array.from(e.target.files || [])
                void importFiles(files, fileMode.current)
              }}
            />
          </>
        ) : (
          <>
            <ViewerZoom
              zoom={zoom}
              onIn={() => canvasRef.current?.zoomBy(1.2)}
              onOut={() => canvasRef.current?.zoomBy(1 / 1.2)}
              onFit={() => {
                canvasRef.current?.fit()
              }}
            />
            {admitted && (
              <StudentsPanel
                mode="student"
                roster={[]}
                open={panelOpen}
                setOpen={setPanelOpen}
                voice={!!voice}
                speaking={voice?.speaking ?? new Set()}
                onAdmit={() => {}}
                onDeny={() => {}}
                onRemove={() => {}}
                onMute={() => {}}
                onLower={() => {}}
                tab="chat"
                setTab={() => {}}
                unread={unread}
                chat={
                  <ChatPanel
                    messages={model.chat}
                    onSend={sendChat}
                    avatarFor={avatarFor}
                    disabledReason={
                      model.chatMeBlocked
                        ? 'Your teacher turned off chat for you in this session.'
                        : link.status !== 'open'
                          ? 'Reconnecting…'
                          : null
                    }
                    cooldownUntil={cooldownUntil}
                  />
                }
              />
            )}
          </>
        )}
      </div>

      {closing && (
        <Confirm
          title={`Close “${closing.title}”?`}
          text="The tab and everything written on it will be removed for you and your students."
          action="Close tab"
          onCancel={() => setClosing(null)}
          onConfirm={() => closeTab(closing)}
        />
      )}
      {confirmEnd && (
        <Confirm
          title="End this board session?"
          text="Students will be disconnected. Your board is kept, and opening the session again resumes it."
          action="End session"
          onCancel={() => setConfirmEnd(false)}
          onConfirm={() => {
            setConfirmEnd(false)
            requestLeave('end')
          }}
        />
      )}
      {exportPagesOpen && currentTab && (
        <PageRangeDialog
          pageCount={currentTab.pages.length}
          title="Export board pages"
          busy={exporting}
          onCancel={() => setExportPagesOpen(false)}
          onExport={(indices) => void exportCurrentPages(indices)}
        />
      )}
      {pendingLeave && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"
          onClick={() => !savingNote && setPendingLeave(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-note-title"
            className="border-border bg-surface w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="save-note-title" className="text-[17px] font-semibold">
              Save changes to this note?
            </h2>
            <p className="font-ui text-muted mt-1.5 text-[13px]">
              {meta.noteTitle ? `“${meta.noteTitle}”` : 'This note'} will be updated in your Library, including your
              writing, and will open like this next time.
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={savingNote}
                onClick={() => setPendingLeave(null)}
                className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingNote}
                onClick={() => void finishLeave(false)}
                className="font-ui border-border hover:bg-surface-2 rounded-lg border px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50"
              >
                Don&apos;t save
              </button>
              <button
                type="button"
                disabled={savingNote}
                onClick={() => void finishLeave(true)}
                className="bg-accent hover:bg-accent-hover font-ui dark:text-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
              >
                {savingNote && <Loader2 size={13} className="animate-spin" />}
                {savingNote ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Confirm(p: { title: string; text: string; action: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={p.onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        className="border-border bg-surface w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-[17px] font-semibold">{p.title}</h2>
        <p className="font-ui text-muted mt-1.5 text-[13px]">{p.text}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={p.onCancel}
            className="font-ui hover:bg-surface-2 rounded-lg px-3 py-2 text-[12.5px] font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={p.onConfirm}
            className="font-ui bg-danger rounded-lg px-3 py-2 text-[12.5px] font-semibold text-white"
          >
            {p.action}
          </button>
        </div>
      </div>
    </div>
  )
}

function Notice({ title, text, waiting }: { title: string; text: string; waiting?: boolean }) {
  return (
    <div className="bg-bg flex h-dvh items-center justify-center p-6">
      <div className="border-border bg-surface/80 rounded-card w-full max-w-md border p-7 text-center">
        {waiting ? (
          <Clock size={28} className="text-accent mx-auto mb-3" />
        ) : (
          <PenLine size={28} className="text-muted mx-auto mb-3" />
        )}
        <h1 className="text-[22px] font-semibold">{title}</h1>
        <p className="font-ui text-muted mt-2 text-[13.5px]">{text}</p>
        <Link
          to="/dashboard"
          className="font-ui bg-accent hover:bg-accent-hover dark:text-bg mt-5 inline-flex rounded-lg px-4 py-2 text-[13px] font-semibold text-white"
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  )
}
