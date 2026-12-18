/**
 * Turn a teacher's file into board pages.
 *
 * Every page is rasterised on the teacher's device to a WebP image, so students
 * never download the original file (and never need pdf.js). Pages are
 * produced one at a time: the first page is on screen and uploading while the
 * rest are still rendering.
 */
import { PAGE_W, type Page } from './model'

export const NOTES_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.txt,.md,.markdown,application/pdf,image/png,image/jpeg,image/webp,image/gif,image/bmp,text/plain,text/markdown'
export const PAPER_ACCEPT = '.pdf,application/pdf'

export const MAX_FILE_BYTES = 200 * 1024 * 1024
export const MAX_PAGES = 800
// 1500px page width (~170 dpi on A4) stays crisp at normal reading zoom and
// when exported, while cutting a 249-page, 117 MB PDF note set to about 30 MB
// (compared with more from the old 1800px / q0.82 setting).
const RENDER_PX = 1500
const MAX_ASSET = 1_400_000

export type FileKind = 'pdf' | 'image' | 'text'

export interface ImportPlan {
  title: string
  pages: Page[]
  /** Render page i to an encoded image. */
  render: (i: number) => Promise<Blob>
  dispose: () => void
}

export function classify(file: File): FileKind | null {
  const name = file.name.toLowerCase()
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf'
  if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type) || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) return 'image'
  if (file.type === 'text/plain' || file.type === 'text/markdown' || /\.(txt|md|markdown)$/.test(name)) return 'text'
  return null
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Untitled'

async function isPdf(file: File) {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  return String.fromCharCode(...head) === '%PDF-'
}

async function encode(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  const toBlob = (type: string, q: number): Promise<Blob> =>
    canvas instanceof HTMLCanvasElement
      ? new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, q))
      : canvas.convertToBlob({ type, quality: q })
  for (const q of [0.75, 0.62, 0.48]) {
    const b = await toBlob('image/webp', q)
    // Safari < 17 silently falls back to PNG for WebP; use JPEG there.
    if (b.type !== 'image/webp') {
      const j = await toBlob('image/jpeg', q)
      if (j.size <= MAX_ASSET) return j
      continue
    }
    if (b.size <= MAX_ASSET) return b
  }
  return toBlob('image/jpeg', 0.4)
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

/* ─────────────────────────────── PDF ─────────────────────────────── */

async function loadPdfJs() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

async function planPdf(file: File): Promise<ImportPlan> {
  if (!(await isPdf(file))) throw new Error(`${file.name} is not a valid PDF file.`)
  const pdfjs = await loadPdfJs()
  const data = new Uint8Array(await file.arrayBuffer())
  const base = `${import.meta.env.BASE_URL}pdfjs/`
  // pdf.js 6: the loading task owns the document and its worker; destroy it
  // to free both.
  const task = pdfjs.getDocument({
    data,
    enableXfa: false,
    // Same-origin support files (see pdfjsAssets in vite.config.ts). If
    // WebAssembly is unavailable, pdf.js falls back to its JS decoders.
    wasmUrl: `${base}wasm/`,
    standardFontDataUrl: `${base}standard_fonts/`,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    iccUrl: `${base}iccs/`,
  })
  let doc: Awaited<typeof task.promise>
  try {
    doc = await task.promise
  } catch (e) {
    void task.destroy()
    const name = (e as { name?: string })?.name
    throw new Error(
      name === 'PasswordException'
        ? `${file.name} is password-protected. Remove the password and try again.`
        : `${file.name} could not be opened as a PDF.`,
    )
  }
  if (doc.numPages > MAX_PAGES) {
    void task.destroy()
    throw new Error(`${file.name} has ${doc.numPages} pages; the board supports up to ${MAX_PAGES}.`)
  }
  const sizes = await Promise.all(
    Array.from({ length: doc.numPages }, async (_, i) => {
      const page = await doc.getPage(i + 1)
      const vp = page.getViewport({ scale: 1 })
      return { w: PAGE_W, h: Math.round((PAGE_W * vp.height) / vp.width) }
    }),
  )
  return {
    title: baseName(file.name),
    pages: sizes,
    async render(i) {
      const page = await doc.getPage(i + 1)
      const vp1 = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: RENDER_PX / vp1.width })
      const canvas = makeCanvas(vp.width, vp.height)
      const ctx = canvas.getContext('2d', { alpha: false })!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise
      page.cleanup()
      const blob = await encode(canvas)
      canvas.width = canvas.height = 0
      return blob
    },
    dispose: () => void task.destroy(),
  }
}

/* ────────────────────────────── images ───────────────────────────── */

async function planImages(files: File[]): Promise<ImportPlan> {
  const bitmaps = await Promise.all(
    files.map(async (f) => {
      try {
        return await createImageBitmap(f)
      } catch {
        throw new Error(`${f.name} could not be opened as an image.`)
      }
    }),
  )
  return {
    title: files.length === 1 ? baseName(files[0].name) : `${files.length} images`,
    pages: bitmaps.map((b) => ({ w: PAGE_W, h: Math.round((PAGE_W * b.height) / b.width) })),
    async render(i) {
      const b = bitmaps[i]
      const scale = Math.min(1, RENDER_PX / b.width)
      const canvas = makeCanvas(b.width * scale, b.height * scale)
      const ctx = canvas.getContext('2d', { alpha: false })!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(b, 0, 0, canvas.width, canvas.height)
      const blob = await encode(canvas)
      canvas.width = canvas.height = 0
      return blob
    },
    dispose: () => bitmaps.forEach((b) => b.close()),
  }
}

/* ─────────────────────────────── text ────────────────────────────── */

async function planText(file: File): Promise<ImportPlan> {
  const text = (await file.text()).replace(/\r\n?/g, '\n').slice(0, 400_000)
  const md = /\.(md|markdown)$/i.test(file.name) || file.type === 'text/markdown'
  const PAGE_H = 1414 // A4 proportions
  const scale = RENDER_PX / PAGE_W
  const margin = 70
  const width = PAGE_W - margin * 2

  // Lay out lines once (in board units) using a measuring canvas.
  const measure = makeCanvas(10, 10).getContext('2d')!
  type Line = { text: string; size: number; bold: boolean; gap: number }
  const lines: Line[] = []
  for (const raw of text.split('\n')) {
    let size = 19
    let bold = false
    let body = raw
    if (md) {
      const h = raw.match(/^(#{1,3})\s+(.*)$/)
      if (h) {
        size = [34, 27, 22][h[1].length - 1]
        bold = true
        body = h[2]
      }
      body = body.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^\s*[-*]\s+/, '• ')
    }
    measure.font = `${bold ? 700 : 400} ${size}px Inter, system-ui, sans-serif`
    if (!body.trim()) {
      lines.push({ text: '', size, bold, gap: size * 0.8 })
      continue
    }
    let cur = ''
    for (const word of body.split(/(\s+)/)) {
      const next = cur + word
      if (measure.measureText(next).width > width && cur.trim()) {
        lines.push({ text: cur.trimEnd(), size, bold, gap: size * 1.5 })
        cur = word.trimStart()
      } else cur = next
    }
    lines.push({ text: cur, size, bold, gap: size * (bold ? 1.7 : 1.5) })
  }
  const pagesOfLines: Line[][] = [[]]
  let y = margin
  for (const l of lines) {
    if (y + l.gap > PAGE_H - margin) {
      pagesOfLines.push([])
      y = margin
    }
    pagesOfLines[pagesOfLines.length - 1].push(l)
    y += l.gap
  }
  if (pagesOfLines.length > MAX_PAGES) pagesOfLines.length = MAX_PAGES

  return {
    title: baseName(file.name),
    pages: pagesOfLines.map(() => ({ w: PAGE_W, h: PAGE_H })),
    async render(i) {
      const canvas = makeCanvas(PAGE_W * scale, PAGE_H * scale)
      const ctx = canvas.getContext('2d', { alpha: false })!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.scale(scale, scale)
      ctx.fillStyle = '#1f2328'
      ctx.textBaseline = 'top'
      let yy = margin
      for (const l of pagesOfLines[i]) {
        ctx.font = `${l.bold ? 700 : 400} ${l.size}px Inter, system-ui, sans-serif`
        ctx.fillText(l.text, margin, yy)
        yy += l.gap
      }
      return encode(canvas)
    },
    dispose: () => {},
  }
}

/** Build an import plan for the chosen files (one tab per call). */
export async function planImport(files: File[], mode: 'notes' | 'paper'): Promise<ImportPlan[]> {
  const plans: ImportPlan[] = []
  const images: File[] = []
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) throw new Error(`${f.name} is larger than 200 MB.`)
    const kind = classify(f)
    if (mode === 'paper' && kind !== 'pdf') throw new Error('Past papers must be PDF files.')
    if (!kind)
      throw new Error(
        `${f.name}: unsupported file type. Use PDF, an image (PNG, JPG, WebP, GIF), or text (TXT, MD). Export Word or PowerPoint files to PDF first.`,
      )
    if (kind === 'pdf') plans.push(await planPdf(f))
    else if (kind === 'image') images.push(f)
    else plans.push(await planText(f))
  }
  if (images.length) plans.push(await planImages(images))
  return plans
}
