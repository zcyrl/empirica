/**
 * The board surface: two stacked canvases.
 *
 *  - base: page backgrounds, page images and committed strokes. Redrawn (once
 *    per animation frame at most) when the view or committed strokes change.
 *    Strokes are cached as Path2D in board units and drawn with a transform,
 *    so redraws stay cheap even on busy boards.
 *  - live: strokes being drawn right now, the laser pointer and the eraser
 *    cursor. Uses a low-latency (desynchronized) context where supported.
 *
 * Teacher input: pen / highlighter / eraser / laser / hand. Students can only
 * pan and zoom; doing so stops "follow teacher" until they turn it back on.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import {
  buildPath,
  docHeight,
  pageStyle,
  pageTops,
  type GridKind,
  strokeHit,
  uid,
  type BoardModel,
  type Stroke,
  type Tab,
  type Tool,
} from './model'
import type { BoardOps } from './ops'

export interface View {
  x: number
  y: number
  s: number
}

export interface BoardCanvasHandle {
  zoomBy: (f: number) => void
  fit: () => void
  scrollToPage: (i: number) => void
  zoomPercent: () => number
  /** Start a composite canvas capture of base + live layers (for board recording). */
  recordStream: (fps: number) => MediaStream | null
  stopRecordStream: () => void
}

interface Props {
  boardId: number
  model: BoardModel
  tabId: string | null
  ops: BoardOps | null // null for students
  tool: Tool
  color: string
  size: number
  follow: boolean
  dark: boolean
  onUserNavigate?: () => void
  onView?: (tab: string, r: number[]) => void
  onZoom?: (pct: number) => void
}

/* ───────────── page image cache (shared across tabs) ───────────── */

const images = new Map<string, { img: HTMLImageElement; ok: boolean; failed?: boolean }>()

function getImage(boardId: number, model: BoardModel, hash: string, onLoad: () => void) {
  let e = images.get(hash)
  if (!e) {
    const img = new Image()
    img.decoding = 'async'
    e = { img, ok: false }
    images.set(hash, e)
    const entry = e
    img.onload = () => {
      entry.ok = true
      onLoad()
    }
    img.onerror = () => {
      entry.failed = true
      // Retry once later (e.g. a transient network error).
      setTimeout(() => images.delete(hash), 4000)
    }
    img.src = model.localAssets.get(hash) ?? `/api/boards/${boardId}/assets/${hash}`
  }
  return e
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 8

const BoardCanvas = forwardRef<BoardCanvasHandle, Props>(function BoardCanvas(props, ref) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef(props)
  propsRef.current = props
  /** Offscreen composite canvas used only while a board recording is running. */
  const recRef = useRef<{
    canvas: HTMLCanvasElement
    ctx: CanvasRenderingContext2D
    stream: MediaStream
    last: number
    heartbeat: number | null
  } | null>(null)

  // Mutable rendering state lives in refs, so pointer moves never re-render React.
  const st = useRef({
    w: 0,
    h: 0,
    dpr: 1,
    views: new Map<string, View>(),
    paths: new Map<string, { len: number; path: Path2D }>(),
    baseDirty: true,
    liveDirty: true,
    raf: 0,
    // input
    pointers: new Map<number, { x: number; y: number; type: string }>(),
    mode: 'idle' as 'idle' | 'draw' | 'pan' | 'pinch' | 'erase' | 'laser',
    strokeId: null as string | null,
    strokeStart: 0,
    lastPt: null as [number, number] | null,
    panStart: null as { x: number; y: number; vx: number; vy: number } | null,
    pinch: null as { d: number; cx: number; cy: number; view: View } | null,
    penSeenAt: 0,
    /** The one pointer feeding the current draw/erase/laser gesture. */
    activeId: null as number | null,
    erased: [] as Stroke[],
    hover: null as [number, number] | null,
    space: false,
    laserTrail: [] as { x: number; y: number; t: number }[],
    lastPtrSend: 0,
    animTarget: null as View | null,
  })

  /* ───────────── view helpers ───────────── */

  const tabOf = (): Tab | undefined => propsRef.current.model.tab(propsRef.current.tabId)

  const fitView = (tab: Tab | undefined): View => {
    const { w } = st.current
    const margin = w < 640 ? 12 : 40
    const s = Math.max(0.05, (w - margin * 2) / 1000)
    void tab
    return { x: -margin / s, y: -margin / s, s }
  }

  const fitScale = () => fitView(undefined).s

  const getView = (): View => {
    const id = propsRef.current.tabId
    if (!id) return fitView(undefined)
    let v = st.current.views.get(id)
    if (!v) {
      v = fitView(tabOf())
      st.current.views.set(id, v)
    }
    return v
  }

  const clampView = (v: View): View => {
    const tab = tabOf()
    const { w, h } = st.current
    const fs = fitScale()
    const s = Math.min(fs * MAX_ZOOM, Math.max(fs * MIN_ZOOM, v.s))
    const docH = tab ? docHeight(tab) : 0
    const visW = w / s
    const visH = h / s
    const keep = 80 / s
    const x = Math.min(1000 - keep, Math.max(-visW + keep, v.x))
    const y = Math.min(Math.max(docH - keep, 0), Math.max(-visH + keep, v.y))
    return { x, y, s }
  }

  const setView = (v: View, user = true) => {
    const id = propsRef.current.tabId
    if (!id) return
    const next = clampView(v)
    st.current.views.set(id, next)
    st.current.baseDirty = true
    st.current.liveDirty = true
    schedule()
    if (user) {
      st.current.animTarget = null
      propsRef.current.onUserNavigate?.()
    }
    emitView()
  }

  const emitView = () => {
    const p = propsRef.current
    const v = getView()
    if (p.tabId && p.onView) p.onView(p.tabId, [v.x, v.y, st.current.w / v.s, st.current.h / v.s])
    p.onZoom?.(Math.round((v.s / fitScale()) * 100))
  }

  const toBoard = (cx: number, cy: number): [number, number] => {
    const v = getView()
    return [v.x + cx / v.s, v.y + cy / v.s]
  }

  const zoomAt = (f: number, cx: number, cy: number, user = true) => {
    const v = getView()
    const fs = fitScale()
    const s = Math.min(fs * MAX_ZOOM, Math.max(fs * MIN_ZOOM, v.s * f))
    const [bx, by] = [v.x + cx / v.s, v.y + cy / v.s]
    setView({ s, x: bx - cx / s, y: by - cy / s }, user)
  }

  /** Fit the teacher's visible rectangle into this screen (contain). */
  const followTarget = (): View | null => {
    const p = propsRef.current
    const tv = p.model.teacherView
    if (!tv || tv.tab !== p.tabId) return null
    const [rx, ry, rw, rh] = tv.r
    const { w, h } = st.current
    if (!w || !h || rw <= 0 || rh <= 0) return null
    const s = Math.min(w / rw, h / rh)
    return { s, x: rx + rw / 2 - w / (2 * s), y: ry + rh / 2 - h / (2 * s) }
  }

  /* ───────────── drawing ───────────── */

  const schedule = () => {
    if (st.current.raf) return
    st.current.raf = requestAnimationFrame(frame)
  }

  const pathOf = (s: Stroke) => {
    const c = st.current.paths.get(s.id)
    if (c && c.len === s.p.length) return c.path
    const path = buildPath(s.p)
    st.current.paths.set(s.id, { len: s.p.length, path })
    return path
  }

  const strokeStyle = (ctx: CanvasRenderingContext2D, s: Stroke, darkPage = false) => {
    ctx.strokeStyle = s.c
    ctx.lineWidth = s.w
    if (s.tool === 'hl') {
      // Multiply keeps text readable on light pages; it would vanish on dark ones.
      ctx.globalAlpha = darkPage ? 0.45 : 0.38
      ctx.globalCompositeOperation = darkPage ? 'source-over' : 'multiply'
      ctx.lineCap = 'butt'
      ctx.lineJoin = 'round'
    } else {
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
    }
  }

  /** Squares, ruled lines or dots, clipped to one page. */
  const drawPattern = (
    ctx: CanvasRenderingContext2D,
    kind: GridKind,
    size: number,
    darkPage: boolean,
    x: number,
    y: number,
    w: number,
    h: number,
    s: number,
    top: number,
    bottom: number,
  ) => {
    if (kind === 'none') return
    // Skip patterns that would be a solid smear when zoomed far out.
    if (size * s < 4) return
    const ink = darkPage ? '255, 255, 255' : '56, 132, 200'
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    const y0 = Math.max(y, Math.floor((top - y) / size) * size + y)
    const y1 = Math.min(y + h, bottom)
    if (kind === 'dots') {
      ctx.fillStyle = `rgba(${ink}, ${darkPage ? 0.32 : 0.45})`
      const r = Math.max(1.1 / s, size * 0.045)
      for (let gy = y0 === y ? y + size : y0; gy < y1; gy += size)
        for (let gx = x + size; gx < x + w; gx += size) {
          ctx.beginPath()
          ctx.arc(gx, gy, r, 0, Math.PI * 2)
          ctx.fill()
        }
    } else if (kind === 'lines') {
      ctx.lineWidth = 1.1 / s
      ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.22 : 0.3})`
      ctx.beginPath()
      for (let gy = y + size * 2; gy < y1; gy += size) {
        if (gy < y0) continue
        ctx.moveTo(x, gy)
        ctx.lineTo(x + w, gy)
      }
      ctx.stroke()
      // Margin line, like an exercise book.
      ctx.strokeStyle = darkPage ? 'rgba(255, 140, 140, 0.35)' : 'rgba(220, 70, 70, 0.4)'
      ctx.beginPath()
      ctx.moveTo(x + size * 3, y)
      ctx.lineTo(x + size * 3, y + h)
      ctx.stroke()
    } else {
      const major = size * 5
      ctx.lineWidth = 1 / s
      ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.1 : 0.16})`
      ctx.beginPath()
      for (let gx = size; gx < w; gx += size) {
        if (Math.abs(gx % major) < 0.01) continue
        ctx.moveTo(x + gx, y0)
        ctx.lineTo(x + gx, y1)
      }
      for (let gy = size; gy < h; gy += size) {
        if (Math.abs(gy % major) < 0.01 || y + gy < y0 || y + gy > y1) continue
        ctx.moveTo(x, y + gy)
        ctx.lineTo(x + w, y + gy)
      }
      ctx.stroke()
      ctx.lineWidth = 1.4 / s
      ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.2 : 0.34})`
      ctx.beginPath()
      for (let gx = major; gx < w; gx += major) {
        ctx.moveTo(x + gx, y0)
        ctx.lineTo(x + gx, y1)
      }
      for (let gy = major; gy < h; gy += major) {
        if (y + gy < y0 || y + gy > y1) continue
        ctx.moveTo(x, y + gy)
        ctx.lineTo(x + w, y + gy)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  const drawBase = () => {
    const canvas = baseRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })!
    const { w, h, dpr } = st.current
    const p = propsRef.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = p.dark ? '#1b1612' : '#e9e2d7'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const tab = tabOf()
    if (!tab) return
    const v = getView()
    const k = v.s * dpr
    ctx.setTransform(k, 0, 0, k, -v.x * k, -v.y * k)
    const top = v.y
    const bottom = v.y + h / v.s
    const left = v.x
    const right = v.x + w / v.s
    const tops = pageTops(tab)
    const style = pageStyle(tab)

    // Pages
    tab.pages.forEach((pg, i) => {
      const y0 = tops[i]
      if (y0 > bottom + pg.h || y0 + pg.h < top - pg.h) {
        return
      }
      // Preload neighbours even when just off-screen.
      if (pg.a) getImage(p.boardId, p.model, pg.a, () => markBase())
      if (y0 > bottom || y0 + pg.h < top) return
      ctx.fillStyle = p.dark ? 'rgba(0,0,0,0.45)' : 'rgba(60,40,20,0.12)'
      ctx.fillRect(3 / v.s, y0 + 4 / v.s, pg.w, pg.h)
      ctx.fillStyle = style.color
      ctx.fillRect(0, y0, pg.w, pg.h)
      if (pg.a) {
        const e = getImage(p.boardId, p.model, pg.a, () => markBase())
        if (e.ok) {
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(e.img, 0, y0, pg.w, pg.h)
        } else placeholder(ctx, pg.w, y0, pg.h, e.failed ? 'Page failed to load' : 'Loading page…')
      } else if (tab.kind === 'notes' || tab.kind === 'paper') {
        placeholder(ctx, pg.w, y0, pg.h, 'Preparing page…')
      }
      drawPattern(ctx, style.grid, style.size, style.dark, 0, y0, pg.w, pg.h, v.s, top, bottom)
      if (tab.pages.length > 1) {
        ctx.fillStyle = style.dark ? 'rgba(255,255,255,0.4)' : 'rgba(120,100,80,0.55)'
        ctx.font = `${11 / Math.max(v.s, 0.6)}px Inter, system-ui, sans-serif`
        ctx.textAlign = 'right'
        ctx.textBaseline = 'bottom'
        ctx.fillText(`${i + 1} / ${tab.pages.length}`, pg.w - 8, y0 + pg.h - 6)
      }
    })

    // Committed strokes, culled to the viewport.
    const list = p.model.strokes.get(tab.id) || []
    for (const s of list) {
      const g = p.model.geom.get(s.id)
      if (g && (g.maxX < left || g.minX > right || g.maxY < top || g.minY > bottom)) continue
      strokeStyle(ctx, s, style.dark)
      ctx.stroke(pathOf(s))
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  const placeholder = (ctx: CanvasRenderingContext2D, w: number, y0: number, h: number, text: string) => {
    ctx.fillStyle = '#f4f1ec'
    ctx.fillRect(0, y0, w, h)
    ctx.fillStyle = '#9a8c7d'
    ctx.font = '600 22px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, w / 2, y0 + h / 2)
  }

  const drawLive = () => {
    const canvas = liveRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { desynchronized: true } as CanvasRenderingContext2DSettings)!
    const { dpr, w, h } = st.current
    const p = propsRef.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!p.tabId) return
    const v = getView()
    const k = v.s * dpr
    ctx.setTransform(k, 0, 0, k, -v.x * k, -v.y * k)
    let animating = false

    for (const s of p.model.live.values()) {
      if (s.tab !== p.tabId || !s.p.length) continue
      strokeStyle(ctx, s)
      // The base canvas is behind, so multiply has nothing to blend with here.
      if (s.tool === 'hl') ctx.globalCompositeOperation = 'source-over'
      ctx.stroke(buildPath(s.p))
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'

    // Laser pointer (remote teacher pointer for students, local trail for the teacher).
    const now = performance.now()
    const trail = st.current.laserTrail
    while (trail.length && now - trail[0].t > 450) trail.shift()
    if (trail.length) animating = true
    const ptr = p.model.pointer
    const points =
      p.ops === null && ptr && ptr.tab === p.tabId && now - ptr.at < 4000 ? [{ x: ptr.x, y: ptr.y, t: ptr.at }] : []
    for (const pt of [...trail, ...points]) {
      const age = Math.min(1, (now - pt.t) / 450)
      const r = (points.includes(pt) ? 7 : 6 * (1 - age)) / v.s
      if (r <= 0) continue
      ctx.globalAlpha = points.includes(pt) ? 1 : 0.6 * (1 - age)
      ctx.fillStyle = '#ff3b30'
      ctx.shadowColor = 'rgba(255,59,48,0.9)'
      ctx.shadowBlur = 14
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.shadowBlur = 0
    ctx.globalAlpha = 1

    // Eraser cursor
    if (p.ops && p.tool === 'eraser' && st.current.hover) {
      const [hx, hy] = st.current.hover
      ctx.lineWidth = 1.5 / v.s
      const t = tabOf()
      ctx.strokeStyle = (t ? pageStyle(t).dark : p.dark) ? 'rgba(255,255,255,0.8)' : 'rgba(40,30,20,0.7)'
      ctx.setLineDash([4 / v.s, 3 / v.s])
      ctx.beginPath()
      ctx.arc(hx, hy, p.size, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }
    void w
    void h
    if (animating) {
      st.current.liveDirty = true
      schedule()
    }
  }

  /** Draw the two stacked board canvases into the recording canvas. */
  const drawRecordFrame = () => {
    const rec = recRef.current
    const base = baseRef.current
    const live = liveRef.current
    if (!rec || !base || !live) return
    const ctx = rec.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(base, 0, 0, rec.canvas.width, rec.canvas.height)
    ctx.drawImage(live, 0, 0, rec.canvas.width, rec.canvas.height)
    rec.last = performance.now()
  }

  const stopRecordStreamInternal = () => {
    const rec = recRef.current
    if (!rec) return
    recRef.current = null
    if (rec.heartbeat !== null) window.clearInterval(rec.heartbeat)
    for (const t of rec.stream.getTracks()) {
      try {
        t.stop()
      } catch {
        /* already stopped */
      }
    }
    rec.canvas.width = 0
    rec.canvas.height = 0
  }

  const frame = () => {
    st.current.raf = 0
    // Smoothly ease toward the teacher's viewport while following.
    const target = st.current.animTarget
    if (target && propsRef.current.tabId) {
      const v = getView()
      const t = 0.35
      const next = { x: v.x + (target.x - v.x) * t, y: v.y + (target.y - v.y) * t, s: v.s + (target.s - v.s) * t }
      const done =
        Math.abs(next.x - target.x) * next.s < 0.5 &&
        Math.abs(next.y - target.y) * next.s < 0.5 &&
        Math.abs(next.s - target.s) / target.s < 0.002
      st.current.views.set(propsRef.current.tabId, done ? target : next)
      st.current.baseDirty = st.current.liveDirty = true
      if (done) st.current.animTarget = null
      else st.current.raf = requestAnimationFrame(frame)
      propsRef.current.onZoom?.(Math.round(((done ? target : next).s / fitScale()) * 100))
    }
    const baseDirty = st.current.baseDirty
    const liveDirty = st.current.liveDirty
    if (baseDirty) {
      st.current.baseDirty = false
      drawBase()
    }
    if (liveDirty) {
      st.current.liveDirty = false
      drawLive()
    }
    if (recRef.current) {
      // Only while recording: composite on any change, plus a 1 s heartbeat
      // so the captured video keeps producing frames on a quiet board.
      const now = performance.now()
      if (baseDirty || liveDirty || now - recRef.current.last >= 900) drawRecordFrame()
    }
  }

  const markBase = () => {
    st.current.baseDirty = true
    schedule()
  }
  const markLive = () => {
    st.current.liveDirty = true
    schedule()
  }

  /* ───────────── imperative API ───────────── */

  useImperativeHandle(ref, () => ({
    zoomBy: (f) => zoomAt(f, st.current.w / 2, st.current.h / 2),
    fit: () => setView(fitView(tabOf())),
    scrollToPage: (i) => {
      const tab = tabOf()
      if (!tab) return
      const v = getView()
      const tops = pageTops(tab)
      setView({ ...v, y: (tops[i] ?? 0) - 24 / v.s })
    },
    zoomPercent: () => Math.round((getView().s / fitScale()) * 100),
    recordStream: (fps) => {
      const existing = recRef.current
      if (existing) return existing.stream
      const { w, h, dpr } = st.current
      if (!w || !h) return null
      const scale = Math.min(dpr || window.devicePixelRatio || 1, 2)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      const stream = canvas.captureStream(fps)
      const heartbeat = window.setInterval(() => schedule(), 1000)
      recRef.current = { canvas, ctx, stream, last: 0, heartbeat }
      st.current.baseDirty = true
      st.current.liveDirty = true
      schedule()
      return stream
    },
    stopRecordStream: stopRecordStreamInternal,
  }))

  /* ───────────── size / model subscriptions ───────────── */

  useEffect(() => {
    const wrap = wrapRef.current!
    const resize = () => {
      // The observer can fire once more after React has detached the canvases
      // (e.g. the board just ended and the page switched to the ended notice).
      const base = baseRef.current
      const live = liveRef.current
      if (!base || !live || !wrap.isConnected) return
      const r = wrap.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
      const prevW = st.current.w
      st.current.w = r.width
      st.current.h = r.height
      st.current.dpr = dpr
      for (const c of [base, live]) {
        c.width = Math.round(r.width * dpr)
        c.height = Math.round(r.height * dpr)
        c.style.width = `${r.width}px`
        c.style.height = `${r.height}px`
      }
      if (recRef.current) {
        const scale = Math.min(dpr, 2)
        recRef.current.canvas.width = Math.max(1, Math.round(r.width * scale))
        recRef.current.canvas.height = Math.max(1, Math.round(r.height * scale))
        recRef.current.last = 0
      }
      // Keep the same content in view when the window width changes.
      if (prevW && prevW !== r.width) {
        for (const [id, v] of st.current.views) st.current.views.set(id, { ...v, s: (v.s * r.width) / prevW })
      }
      if (propsRef.current.follow && propsRef.current.ops === null) {
        const t = followTarget()
        if (t && propsRef.current.tabId) st.current.views.set(propsRef.current.tabId, t)
      }
      st.current.baseDirty = st.current.liveDirty = true
      frame()
      emitView()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(wrap)
    resize()
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const m = props.model
    const offs = [
      m.on('strokes', () => {
        // Forget cached paths for strokes that no longer exist.
        if (st.current.paths.size > m.geom.size + 64)
          for (const id of st.current.paths.keys()) if (!m.geom.has(id)) st.current.paths.delete(id)
        markBase()
      }),
      m.on('page', markBase),
      m.on('tabs', markBase),
      m.on('live', markLive),
      m.on('ptr', markLive),
      m.on('view', () => {
        const p = propsRef.current
        if (p.ops === null && p.follow) {
          const t = followTarget()
          if (t) {
            st.current.animTarget = t
            schedule()
          }
        }
      }),
    ]
    return () => offs.forEach((f) => f())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.model])

  // Tab switch / follow toggled / theme: redraw and resync.
  useEffect(() => {
    if (props.follow && props.ops === null) {
      const t = followTarget()
      if (t && props.tabId) st.current.views.set(props.tabId, t)
    }
    st.current.baseDirty = st.current.liveDirty = true
    schedule()
    emitView()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tabId, props.follow, props.dark])

  useEffect(markLive, [props.tool, props.size])

  /* ───────────── input ───────────── */

  useEffect(() => {
    const wrap = wrapRef.current!
    const local = (e: { clientX: number; clientY: number }) => {
      const r = wrap.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top] as [number, number]
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const [cx, cy] = local(e)
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? st.current.h : 1
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * unit * 0.0025), cx, cy)
      } else {
        const v = getView()
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit
        const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit
        setView({ ...v, x: v.x + dx / v.s, y: v.y + dy / v.s })
      }
    }

    const startPinch = () => {
      const pts = [...st.current.pointers.values()]
      if (pts.length < 2) return
      const [a, b] = pts
      st.current.pinch = {
        d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        view: { ...getView() },
      }
      st.current.mode = 'pinch'
    }

    const cancelStroke = () => {
      const p = propsRef.current
      const id = st.current.strokeId
      if (!id || !p.ops) return
      p.ops.op({ t: 's1', id })
      p.ops.op({ t: 'del', ids: [id] })
      st.current.strokeId = null
    }

    const sendPtr = (bx: number, by: number, force = false) => {
      const p = propsRef.current
      if (!p.ops || !p.tabId) return
      const now = performance.now()
      st.current.laserTrail.push({ x: bx, y: by, t: now })
      markLive()
      if (force || now - st.current.lastPtrSend > 24) {
        st.current.lastPtrSend = now
        p.ops.op({ t: 'ptr', tab: p.tabId, x: bx, y: by }, { volatile: true, local: false })
      }
    }

    const onDown = (e: PointerEvent) => {
      const p = propsRef.current
      const [cx, cy] = local(e)
      st.current.pointers.set(e.pointerId, { x: cx, y: cy, type: e.pointerType })
      if (e.pointerType === 'pen') st.current.penSeenAt = performance.now()
      try {
        wrap.setPointerCapture(e.pointerId)
      } catch {
        /* pointer already gone */
      }

      // Apple Pencil always wins over a resting palm: a palm that landed first
      // put the board in pan/pinch, which used to swallow the pen stroke.
      if (e.pointerType === 'pen' && (st.current.mode === 'pan' || st.current.mode === 'pinch')) {
        st.current.pinch = null
        st.current.panStart = null
        st.current.mode = 'idle'
        wrap.style.cursor = ''
      }
      const activeType =
        st.current.activeId != null ? st.current.pointers.get(st.current.activeId)?.type : undefined
      // Touches during a pen/mouse gesture are the palm: ignore them completely
      // (they used to cancel the stroke and start a pinch mid-writing).
      if (e.pointerType === 'touch' && activeType && activeType !== 'touch') return
      const touches = [...st.current.pointers.values()].filter((x) => x.type === 'touch')
      if (e.pointerType === 'touch' && touches.length >= 2) {
        // Second finger: abandon a just-started touch stroke and pinch instead.
        if (st.current.mode === 'draw') cancelStroke()
        if (st.current.mode === 'erase') st.current.erased = []
        st.current.activeId = null
        startPinch()
        return
      }
      if (st.current.mode !== 'idle') return

      // Once a pen has been used, fingers only pan/zoom (like Notes'
      // "Only Draw with Apple Pencil"), so a resting palm never draws.
      const palm = e.pointerType === 'touch' && st.current.penSeenAt > 0
      const pan =
        !p.ops ||
        !p.tabId ||
        p.tool === 'hand' ||
        st.current.space ||
        e.button === 1 ||
        palm ||
        (e.pointerType === 'mouse' && e.button !== 0)
      if (pan) {
        const v = getView()
        st.current.mode = 'pan'
        st.current.panStart = { x: cx, y: cy, vx: v.x, vy: v.y }
        wrap.style.cursor = 'grabbing'
        return
      }
      const [bx, by] = toBoard(cx, cy)
      st.current.activeId = e.pointerId
      if (p.tool === 'pen' || p.tool === 'hl') {
        const id = uid()
        st.current.mode = 'draw'
        st.current.strokeId = id
        st.current.strokeStart = performance.now()
        st.current.lastPt = [bx, by]
        p.ops!.op({ t: 's0', id, tab: p.tabId, tool: p.tool, c: p.color, w: p.size })
        p.ops!.op({ t: 'sp', id, p: [round(bx), round(by)] })
      } else if (p.tool === 'eraser') {
        st.current.mode = 'erase'
        st.current.erased = []
        eraseAt(bx, by)
      } else if (p.tool === 'laser') {
        st.current.mode = 'laser'
        sendPtr(bx, by, true)
      }
    }

    const eraseAt = (bx: number, by: number) => {
      const p = propsRef.current
      if (!p.ops || !p.tabId) return
      const list = p.model.strokes.get(p.tabId) || []
      const hit: Stroke[] = []
      for (const s of list) {
        const g = p.model.geom.get(s.id)
        if (g && strokeHit(s, g, bx, by, p.size)) hit.push(s)
      }
      if (!hit.length) return
      st.current.erased.push(...hit)
      p.ops.op({ t: 'del', ids: hit.map((s) => s.id) })
    }

    const onMove = (e: PointerEvent) => {
      const p = propsRef.current
      const [cx, cy] = local(e)
      const known = st.current.pointers.get(e.pointerId)
      if (known) {
        known.x = cx
        known.y = cy
      }
      const mode = st.current.mode

      if (mode === 'idle') {
        if (p.ops && (e.pointerType === 'mouse' || e.pointerType === 'pen')) {
          const [bx, by] = toBoard(cx, cy)
          st.current.hover = [bx, by]
          if (p.tool === 'eraser') markLive()
          // A mouse laser follows the cursor without clicking.
          if (p.tool === 'laser' && e.pointerType === 'mouse') sendPtr(bx, by)
        }
        return
      }
      if (!known) return

      if (mode === 'pan' && st.current.panStart) {
        const ps = st.current.panStart
        const v = getView()
        setView({ ...v, x: ps.vx - (cx - ps.x) / v.s, y: ps.vy - (cy - ps.y) / v.s })
        return
      }
      if (mode === 'pinch' && st.current.pinch) {
        const pts = [...st.current.pointers.values()]
        if (pts.length < 2) return
        const [a, b] = pts
        const pi = st.current.pinch
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        const s = pi.view.s * (d / pi.d)
        const bx = pi.view.x + pi.cx / pi.view.s
        const by = pi.view.y + pi.cy / pi.view.s
        setView({ s, x: bx - mx / s, y: by - my / s })
        return
      }

      // Other fingers/palm moving while the pen writes must not add points.
      if (e.pointerId !== st.current.activeId) return
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      const samples = events.length ? events : [e]

      if (mode === 'draw' && st.current.strokeId && p.ops) {
        const out: number[] = []
        const minStep = 0.6 / getView().s
        for (const ev of samples) {
          const [bx, by] = toBoard(...local(ev))
          const last = st.current.lastPt
          if (last && Math.hypot(bx - last[0], by - last[1]) < minStep) continue
          st.current.lastPt = [bx, by]
          out.push(round(bx), round(by))
        }
        if (out.length) p.ops.op({ t: 'sp', id: st.current.strokeId, p: out })
        return
      }
      if (mode === 'erase') {
        for (const ev of samples) {
          const [bx, by] = toBoard(...local(ev))
          st.current.hover = [bx, by]
          eraseAt(bx, by)
        }
        markLive()
        return
      }
      if (mode === 'laser') {
        const [bx, by] = toBoard(cx, cy)
        sendPtr(bx, by)
      }
    }

    const onUp = (e: PointerEvent) => {
      const p = propsRef.current
      st.current.pointers.delete(e.pointerId)
      const mode = st.current.mode
      if (mode === 'pinch') {
        if (st.current.pointers.size < 2) {
          st.current.pinch = null
          // Lifting one finger of a pinch should not start drawing or panning.
          st.current.mode = st.current.pointers.size ? 'pan' : 'idle'
          const rest = [...st.current.pointers.values()][0]
          if (rest) {
            const v = getView()
            st.current.panStart = { x: rest.x, y: rest.y, vx: v.x, vy: v.y }
          }
        }
        return
      }
      const gesture = mode === 'draw' || mode === 'erase' || mode === 'laser'
      if (gesture) {
        // Only the pointer that started the stroke ends it; a palm lifting
        // mid-stroke is ignored, and the pen lifting ends the stroke even while
        // the palm still rests (it used to stay "drawing" and block the next one).
        if (e.pointerId !== st.current.activeId) return
      } else if (st.current.pointers.size) return
      if (mode === 'draw' && st.current.strokeId && p.ops && p.tabId) {
        const id = st.current.strokeId
        const tab = p.tabId
        p.ops.op({ t: 's1', id })
        const s = p.model.findStroke(id)
        if (s) p.ops.record(tab, { kind: 'add', strokes: [s] })
      } else if (mode === 'erase' && p.ops && p.tabId) {
        p.ops.record(p.tabId, { kind: 'del', strokes: st.current.erased })
        st.current.erased = []
      } else if (mode === 'laser' && e.pointerType !== 'mouse') {
        p.ops?.op({ t: 'ptr', tab: null }, { volatile: true, local: false })
      }
      st.current.mode = 'idle'
      st.current.activeId = null
      st.current.strokeId = null
      st.current.panStart = null
      st.current.lastPt = null
      wrap.style.cursor = ''
    }

    const onLeave = (e: PointerEvent) => {
      const p = propsRef.current
      if (e.pointerType === 'mouse') {
        st.current.hover = null
        markLive()
        if (p.tool === 'laser' && p.ops) p.ops.op({ t: 'ptr', tab: null }, { volatile: true, local: false })
      }
    }

    const keyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        st.current.space = true
        wrap.style.cursor = 'grab'
      }
    }
    const keyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        st.current.space = false
        wrap.style.cursor = ''
      }
    }

    // iPadOS Scribble turns Pencil writing into text input and steals the
    // stroke (pointercancel mid-word); touch-action alone does not stop it.
    // Cancelling the touch events does; pointer events still fire.
    const blockTouch = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
    }
    wrap.addEventListener('touchstart', blockTouch, { passive: false })
    wrap.addEventListener('touchmove', blockTouch, { passive: false })
    wrap.addEventListener('wheel', onWheel, { passive: false })
    wrap.addEventListener('pointerdown', onDown)
    wrap.addEventListener('pointermove', onMove)
    wrap.addEventListener('pointerup', onUp)
    wrap.addEventListener('pointercancel', onUp)
    wrap.addEventListener('pointerleave', onLeave)
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    return () => {
      stopRecordStreamInternal()
      wrap.removeEventListener('touchstart', blockTouch)
      wrap.removeEventListener('touchmove', blockTouch)
      wrap.removeEventListener('wheel', onWheel)
      wrap.removeEventListener('pointerdown', onDown)
      wrap.removeEventListener('pointermove', onMove)
      wrap.removeEventListener('pointerup', onUp)
      wrap.removeEventListener('pointercancel', onUp)
      wrap.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cursor =
    !props.ops || props.tool === 'hand'
      ? 'grab'
      : props.tool === 'eraser'
        ? 'none'
        : props.tool === 'laser'
          ? 'crosshair'
          : 'crosshair'

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 touch-none select-none overflow-clip"
      style={{ cursor, WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
      data-testid="board-surface"
    >
      <canvas ref={baseRef} className="absolute inset-0" />
      <canvas ref={liveRef} className="pointer-events-none absolute inset-0" />
    </div>
  )
})

const round = (n: number) => Math.round(n * 10) / 10

export default BoardCanvas
