/**
 * Export a board session to files the teacher owns: an annotated PDF (page
 * image + writing composited per page) and a backup ZIP (page images plus
 * board.json with tabs/strokes, re-importable later). Everything is rendered
 * from data the client already holds; the server copies are never touched.
 *
 * Rendering mirrors BoardCanvas.drawBase: same page style, same stroke paint
 * (pen round caps; highlighter multiply on light pages), page-local export at
 * 2000px wide. Committed strokes only — a stroke still being drawn is not
 * part of the record yet.
 */
import { buildPath, geomOf, pageStyle, pageTops, type BoardModel, type Stroke, type Tab } from './model'

const EXPORT_W = 2000

export interface ExportSource {
  tab: Tab
  strokes: Stroke[]
  /** Resolve a content-addressed page image URL for one page hash. */
  assetUrl: (hash: string) => string
  /** Teacher's locally cached rendered pages (object URLs), when available. */
  localAssets?: Map<string, string>
}

async function fetchAssetBlob(source: ExportSource, hash: string): Promise<Blob | null> {
  try {
    const url = source.localAssets?.get(hash) ?? source.assetUrl(hash)
    const res = await fetch(url, { credentials: 'include' })
    return res.ok ? await res.blob() : null
  } catch {
    return null
  }
}

type BlobCache = Map<string, Blob | null>

async function cachedBlob(cache: BlobCache, source: ExportSource, hash: string): Promise<Blob | null> {
  if (!cache.has(hash)) cache.set(hash, await fetchAssetBlob(source, hash))
  return cache.get(hash) ?? null
}

/** Stroke paint identical to BoardCanvas.strokeStyle. */
function applyStrokeStyle(ctx: CanvasRenderingContext2D, s: { tool: 'pen' | 'hl'; c: string; w: number }, darkPage: boolean) {
  ctx.strokeStyle = s.c
  ctx.lineWidth = s.w
  if (s.tool === 'hl') {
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

/** Page pattern in board units, full-page version of BoardCanvas.drawPattern. */
function drawExportPattern(
  ctx: CanvasRenderingContext2D,
  tab: Tab,
  w: number,
  h: number,
  scale: number,
) {
  const style = pageStyle(tab)
  if (style.grid === 'none') return
  const { grid: kind, size, dark: darkPage } = style
  const ink = darkPage ? '255, 255, 255' : '56, 132, 200'
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  ctx.clip()
  if (kind === 'dots') {
    ctx.fillStyle = `rgba(${ink}, ${darkPage ? 0.32 : 0.45})`
    const r = Math.max(1.1 / scale, size * 0.045)
    for (let gy = size; gy < h; gy += size)
      for (let gx = size; gx < w; gx += size) {
        ctx.beginPath()
        ctx.arc(gx, gy, r, 0, Math.PI * 2)
        ctx.fill()
      }
  } else if (kind === 'lines') {
    ctx.lineWidth = 1.1 / scale
    ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.22 : 0.3})`
    ctx.beginPath()
    for (let gy = size * 2; gy < h; gy += size) {
      ctx.moveTo(0, gy)
      ctx.lineTo(w, gy)
    }
    ctx.stroke()
    ctx.strokeStyle = darkPage ? 'rgba(255, 140, 140, 0.35)' : 'rgba(220, 70, 70, 0.4)'
    ctx.beginPath()
    ctx.moveTo(size * 3, 0)
    ctx.lineTo(size * 3, h)
    ctx.stroke()
  } else {
    const major = size * 5
    ctx.lineWidth = 1 / scale
    ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.1 : 0.16})`
    ctx.beginPath()
    for (let gx = size; gx < w; gx += size) {
      if (Math.abs(gx % major) < 0.01) continue
      ctx.moveTo(gx, 0)
      ctx.lineTo(gx, h)
    }
    for (let gy = size; gy < h; gy += size) {
      if (Math.abs(gy % major) < 0.01) continue
      ctx.moveTo(0, gy)
      ctx.lineTo(w, gy)
    }
    ctx.stroke()
    ctx.lineWidth = 1.4 / scale
    ctx.strokeStyle = `rgba(${ink}, ${darkPage ? 0.2 : 0.34})`
    ctx.beginPath()
    for (let gx = major; gx < w; gx += major) {
      ctx.moveTo(gx, 0)
      ctx.lineTo(gx, h)
    }
    for (let gy = major; gy < h; gy += major) {
      ctx.moveTo(0, gy)
      ctx.lineTo(w, gy)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** Render one page (image + pattern + its strokes) at export resolution. */
export async function renderExportPageFrom(
  source: ExportSource,
  pageIndex: number,
  cache: BlobCache = new Map(),
): Promise<HTMLCanvasElement> {
  const { tab, strokes } = source
  const pg = tab.pages[pageIndex]
  const scale = EXPORT_W / pg.w
  const canvas = document.createElement('canvas')
  canvas.width = EXPORT_W
  canvas.height = Math.max(1, Math.round(pg.h * scale))
  const ctx = canvas.getContext('2d', { alpha: false })!
  const style = pageStyle(tab)
  const top = pageTops(tab)[pageIndex] ?? 0

  ctx.fillStyle = pg.a ? '#f4f1ec' : style.color
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  if (pg.a) {
    const blob = await cachedBlob(cache, source, pg.a)
    if (blob) {
      const url = URL.createObjectURL(blob)
      try {
        const img = new Image()
        img.decoding = 'async'
        img.src = url
        await img.decode()
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      } catch {
        /* keep the blank placeholder fill */
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  }

  // Pattern + strokes in board units, page-local (y shifted by the page top).
  ctx.setTransform(scale, 0, 0, scale, 0, -top * scale)
  drawExportPattern(ctx, tab, pg.w, pg.h, scale)
  for (const s of strokes) {
    const g = geomOf(s)
    if (g.maxX < 0 || g.minX > pg.w || g.maxY < top || g.minY > top + pg.h) continue
    applyStrokeStyle(ctx, s, style.dark)
    ctx.stroke(buildPath(s.p))
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  return canvas
}

export async function renderExportPage(
  boardId: number,
  model: BoardModel,
  tab: Tab,
  pageIndex: number,
  cache: BlobCache = new Map(),
): Promise<HTMLCanvasElement> {
  return renderExportPageFrom(
    {
      tab,
      strokes: model.strokes.get(tab.id) || [],
      assetUrl: (hash) => `/api/boards/${boardId}/assets/${hash}`,
      localAssets: model.localAssets,
    },
    pageIndex,
    cache,
  )
}

async function buildPdf(
  entries: Array<{ source: ExportSource; pageIndex: number }>,
  cache: BlobCache,
): Promise<Blob> {
  if (!entries.length) throw new Error('No pages selected to export.')
  const { jsPDF } = await import('jspdf')
  const A4 = { short: 595.28, long: 841.89 } // pt
  let doc: InstanceType<typeof jsPDF> | null = null
  for (const { source, pageIndex } of entries) {
    const pg = source.tab.pages[pageIndex]
    if (!pg) continue
    const landscape = pg.w >= pg.h
    const pageW = landscape ? A4.long : A4.short
    const pageH = landscape ? A4.short : A4.long
    if (!doc) doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
    else doc.addPage('a4', landscape ? 'landscape' : 'portrait')
    const canvas = await renderExportPageFrom(source, pageIndex, cache)
    const img = canvas.toDataURL('image/jpeg', 0.88)
    // Fit preserving aspect, centred on the (white) page.
    const fit = Math.min(pageW / canvas.width, pageH / canvas.height)
    const w = canvas.width * fit
    const h = canvas.height * fit
    doc.addImage(img, 'JPEG', (pageW - w) / 2, (pageH - h) / 2, w, h)
    // Let the UI breathe between pages on long documents.
    await new Promise((r) => requestAnimationFrame(r))
  }
  if (!doc) throw new Error('No pages selected to export.')
  return doc.output('blob')
}

/** Annotated PDF of selected pages from one note/tab (zero-based indices, in order). */
export async function exportPagesPdf(source: ExportSource, pageIndices: number[]): Promise<Blob> {
  const pages = pageIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < source.tab.pages.length)
  if (!pages.length) throw new Error('No pages selected to export.')
  return buildPdf(
    pages.map((pageIndex) => ({ source, pageIndex })),
    new Map(),
  )
}

/** Annotated PDF of the given tabs (in order). jsPDF loads lazily, on click. */
export async function exportTabsPdf(boardId: number, model: BoardModel, tabs: Tab[]): Promise<Blob> {
  const entries: Array<{ source: ExportSource; pageIndex: number }> = []
  for (const tab of tabs) {
    const source: ExportSource = {
      tab,
      strokes: model.strokes.get(tab.id) || [],
      assetUrl: (hash) => `/api/boards/${boardId}/assets/${hash}`,
      localAssets: model.localAssets,
    }
    for (let i = 0; i < tab.pages.length; i++) entries.push({ source, pageIndex: i })
  }
  return buildPdf(entries, new Map())
}

/* ── ZIP (store-only, CRC32) — small enough to hand-roll, no dependency ── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

export function createZip(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder()
  const now = new Date()
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | Math.floor(now.getSeconds() / 2)
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) |
    (((now.getMonth() + 1) & 15) << 5) |
    (now.getDate() & 31)
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const nameB = enc.encode(e.name)
    const crc = crc32(e.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // UTF-8 filenames
    local.setUint16(8, 0, true) // stored
    local.setUint16(10, dosTime, true)
    local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, e.data.length, true)
    local.setUint32(22, e.data.length, true)
    local.setUint16(26, nameB.length, true)
    chunks.push(new Uint8Array(local.buffer), nameB, e.data)

    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true)
    cen.setUint16(4, 20, true)
    cen.setUint16(6, 20, true)
    cen.setUint16(8, 0x0800, true)
    cen.setUint16(10, 0, true)
    cen.setUint16(12, dosTime, true)
    cen.setUint16(14, dosDate, true)
    cen.setUint32(16, crc, true)
    cen.setUint32(20, e.data.length, true)
    cen.setUint32(24, e.data.length, true)
    cen.setUint16(28, nameB.length, true)
    cen.setUint32(42, offset, true)
    central.push(new Uint8Array(cen.buffer), nameB)
    offset += 30 + nameB.length + e.data.length
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, cdSize, true)
  end.setUint32(16, offset, true)
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(offset + cdSize + 22)
  let p = 0
  for (const part of parts) {
    out.set(part, p)
    p += part.length
  }
  return out
}

const EXT_BY_TYPE: Record<string, string> = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
}

/** Backup ZIP: board.json (tabs + strokes) and every page image by hash. */
export async function exportBoardBackup(boardId: number, model: BoardModel, title: string): Promise<Blob> {
  const cache: BlobCache = new Map()
  const seen = new Set<string>()
  const entries: ZipEntry[] = []
  for (const tab of model.tabs) {
    const source: ExportSource = {
      tab,
      strokes: model.strokes.get(tab.id) || [],
      assetUrl: (hash) => `/api/boards/${boardId}/assets/${hash}`,
      localAssets: model.localAssets,
    }
    for (const pg of tab.pages) {
      if (!pg.a || seen.has(pg.a)) continue
      seen.add(pg.a)
      const blob = await cachedBlob(cache, source, pg.a)
      if (!blob) throw new Error('A page image could not be downloaded for the backup.')
      const ext = EXT_BY_TYPE[blob.type] ?? 'bin'
      entries.push({ name: `pages/${pg.a}.${ext}`, data: new Uint8Array(await blob.arrayBuffer()) })
    }
  }
  const strokes: Record<string, unknown> = {}
  for (const [tabId, list] of model.strokes) strokes[tabId] = list
  const meta = {
    format: 'empirica-board-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    boardId,
    title,
    active: model.active,
    tabs: model.tabs,
    strokes,
  }
  entries.unshift({
    name: 'board.json',
    data: new TextEncoder().encode(JSON.stringify(meta, null, 2)),
  })
  return new Blob([createZip(entries) as BlobPart], { type: 'application/zip' })
}

export function sanitizeFileName(name: string, fallback: string): string {
  const clean = name
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return clean || fallback
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}
