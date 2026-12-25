/**
 * Course notes Library — one Durable Object per teacher (`notes-<teacherId>`).
 *
 * Saved notes are first-class documents owned by the teacher. They live in
 * their own SQLite-backed Durable Object (assets + tab + strokes), completely
 * separate from the 500 MB live-board storage budget. A board session started
 * from a note references these assets instead of copying page images, and the
 * teacher can save their writing back to the same note when they finish.
 *
 * Reached only through the Pages API binding or the board worker; no public
 * route. Everything is teacher-scoped by the Durable Object id.
 */

import { DurableObject } from 'cloudflare:workers'

interface Page {
  w: number
  h: number
  a?: string | null
}
interface Tab {
  id: string
  kind: 'whiteboard' | 'notes' | 'paper' | 'graph'
  title: string
  bg?: string
  gs?: number
  pc?: string
  pages: Page[]
}
interface Stroke {
  id: string
  tab: string
  tool: 'pen' | 'hl'
  c: string
  w: number
  p: number[]
}

interface NotesEnv {
  [key: string]: unknown
}

interface NoteRow {
  [key: string]: SqlStorageValue
  id: string
  course_id: number
  title: string
  tab: string
  strokes: string
  page_count: number
  stroke_count: number
  cover_hash: string | null
  created: number
  updated: number
}

interface NoteMeta {
  id: string
  courseId: number
  title: string
  pageCount: number
  strokeCount: number
  coverHash: string | null
  created: number
  updated: number
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const HASH_RE = /^[a-f0-9]{64}$/
const COLOR_RE = /^#[0-9a-fA-F]{6}$/
const BG_PATTERNS = new Set(['none', 'grid', 'lines', 'dots'])
const ASSET_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg'])
const MAX_PAGES = 800
const MAX_STROKES = 50_000
const MAX_ASSET_BYTES = 2_000_000
const MAX_BODY_BYTES = 14_000_000
/** Per-teacher library cap. All teachers share one free 5 GB pool, and one object stops at 1 GB. */
const MAX_LIBRARY_BYTES = 500 * 1024 * 1024

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

function cleanTitle(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[<>]/g, '').trim().slice(0, 200) : ''
}

function cleanTab(raw: unknown): Tab | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
  if (o.kind !== 'whiteboard' && o.kind !== 'notes' && o.kind !== 'paper' && o.kind !== 'graph') return null
  const title = typeof o.title === 'string' ? o.title.replace(/[<>]/g, '').slice(0, 120) : ''
  if (!Array.isArray(o.pages) || o.pages.length > MAX_PAGES) return null
  const pages: Page[] = []
  for (const pg of o.pages) {
    if (!pg || typeof pg !== 'object') return null
    const q = pg as Record<string, unknown>
    if (!finite(q.w) || !finite(q.h) || q.w <= 0 || q.h <= 0 || q.w > 10000 || q.h > 20000) return null
    const a = typeof q.a === 'string' && HASH_RE.test(q.a) ? q.a : null
    pages.push({ w: q.w, h: q.h, a })
  }
  const tab: Tab = { id: o.id, kind: o.kind, title, pages }
  if (typeof o.bg === 'string' && BG_PATTERNS.has(o.bg)) tab.bg = o.bg
  if (finite(o.gs) && o.gs >= 10 && o.gs <= 100) tab.gs = Math.round(o.gs)
  if (typeof o.pc === 'string' && COLOR_RE.test(o.pc)) tab.pc = o.pc.toLowerCase()
  return tab
}

function cleanStrokes(raw: unknown, tabId: string): Stroke[] | null {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > MAX_STROKES) return null
  const out: Stroke[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null
    const o = item as Record<string, unknown>
    if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
    if (typeof o.tab !== 'string' || o.tab !== tabId) return null
    if (o.tool !== 'pen' && o.tool !== 'hl') return null
    if (typeof o.c !== 'string' || !COLOR_RE.test(o.c)) return null
    if (!finite(o.w) || o.w <= 0 || o.w > 200) return null
    if (!Array.isArray(o.p) || o.p.length % 2 !== 0 || o.p.length > 40_000) return null
    const p: number[] = new Array(o.p.length)
    for (let i = 0; i < o.p.length; i++) {
      const v = o.p[i]
      if (!finite(v) || Math.abs(v) > 1e6) return null
      p[i] = Math.round(v * 10) / 10
    }
    out.push({ id: o.id, tab: tabId, tool: o.tool, c: o.c, w: o.w, p })
  }
  return out
}

function metaOf(row: NoteRow): NoteMeta {
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    pageCount: row.page_count,
    strokeCount: row.stroke_count,
    coverHash: row.cover_hash,
    created: row.created,
    updated: row.updated,
  }
}

function fullOf(row: NoteRow) {
  let tab: Tab | null = null
  let strokes: Stroke[] = []
  try {
    tab = JSON.parse(row.tab) as Tab
  } catch {
    tab = null
  }
  try {
    strokes = JSON.parse(row.strokes) as Stroke[]
  } catch {
    strokes = []
  }
  return { ...metaOf(row), tab, strokes }
}

export class NotesRoom extends DurableObject<NotesEnv> {
  private sql: SqlStorage

  constructor(ctx: DurableObjectState, env: NotesEnv) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.ensureSchema()
  }

  private ensureSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        course_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        tab TEXT NOT NULL,
        strokes TEXT NOT NULL DEFAULT '[]',
        page_count INTEGER NOT NULL DEFAULT 0,
        stroke_count INTEGER NOT NULL DEFAULT 0,
        cover_hash TEXT,
        created INTEGER NOT NULL,
        updated INTEGER NOT NULL
      )
    `)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS notes_course ON notes(course_id)`)
    this.sql.exec(`CREATE INDEX IF NOT EXISTS notes_updated ON notes(updated)`)
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS assets (
        hash TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        data BLOB NOT NULL,
        created INTEGER NOT NULL
      )
    `)
  }

  private async body(request: Request): Promise<Record<string, unknown> | null> {
    const declared = Number(request.headers.get('content-length') || 0)
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return null
    if (!text.trim()) return {}
    try {
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      return parsed as Record<string, unknown>
    } catch {
      return null
    }
  }

  private row(id: string): NoteRow | null {
    const rows = this.sql.exec<NoteRow>(`SELECT * FROM notes WHERE id = ?`, id).toArray()
    return rows[0] ?? null
  }

  private cleanOrphanAssets() {
    const referenced = new Set<string>()
    for (const row of this.sql.exec<{ tab: string }>(`SELECT tab FROM notes`)) {
      try {
        const tab = JSON.parse(row.tab) as Tab
        for (const pg of tab.pages || []) if (pg.a) referenced.add(pg.a)
      } catch {
        /* ignore malformed tab */
      }
    }
    for (const { hash } of this.sql.exec<{ hash: string }>(`SELECT hash FROM assets`).toArray()) {
      if (!referenced.has(hash)) this.sql.exec(`DELETE FROM assets WHERE hash = ?`, hash)
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname

    if (path === '/list' && request.method === 'GET') {
      const courseFilter = Number(url.searchParams.get('courseId'))
      const rows =
        Number.isSafeInteger(courseFilter) && courseFilter > 0
          ? this.sql
              .exec<NoteRow>(`SELECT * FROM notes WHERE course_id = ? ORDER BY updated DESC, id`, courseFilter)
              .toArray()
          : this.sql.exec<NoteRow>(`SELECT * FROM notes ORDER BY updated DESC, id`).toArray()
      return Response.json(rows.map(metaOf))
    }

    if (path === '/notes' && request.method === 'POST') {
      const body = await this.body(request)
      if (!body) return Response.json({ error: 'Invalid request.' }, { status: 400 })
      const courseId = Number(body.courseId)
      const title = cleanTitle(body.title)
      if (!Number.isSafeInteger(courseId) || courseId <= 0 || !title)
        return Response.json({ error: 'Course and title are required.' }, { status: 400 })
      const tab = cleanTab(body.tab ?? { id: 'note', kind: 'notes', title, pages: [] })
      if (!tab) return Response.json({ error: 'Invalid note pages.' }, { status: 400 })
      const strokes = cleanStrokes(body.strokes, tab.id)
      if (!strokes) return Response.json({ error: 'Invalid note strokes.' }, { status: 400 })
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      const now = Date.now()
      const cover = tab.pages.find((p) => p.a)?.a ?? null
      this.sql.exec(
        `INSERT INTO notes (id, course_id, title, tab, strokes, page_count, stroke_count, cover_hash, created, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        courseId,
        title,
        JSON.stringify(tab),
        JSON.stringify(strokes),
        tab.pages.length,
        strokes.length,
        cover,
        now,
        now,
      )
      return Response.json(fullOf(this.row(id)!))
    }

    const noteMatch = path.match(/^\/notes\/([A-Za-z0-9_-]{1,40})$/)
    if (noteMatch) {
      const id = noteMatch[1]
      if (request.method === 'GET') {
        const row = this.row(id)
        if (!row) return Response.json({ error: 'Note not found.' }, { status: 404 })
        return Response.json(fullOf(row))
      }
      if (request.method === 'PUT') {
        const row = this.row(id)
        if (!row) return Response.json({ error: 'Note not found.' }, { status: 404 })
        const body = await this.body(request)
        if (!body) return Response.json({ error: 'Invalid request.' }, { status: 400 })
        const courseId = body.courseId === undefined ? row.course_id : Number(body.courseId)
        const title = body.title === undefined ? row.title : cleanTitle(body.title)
        if (!Number.isSafeInteger(courseId) || courseId <= 0 || !title)
          return Response.json({ error: 'Course and title are required.' }, { status: 400 })
        const tab = body.tab === undefined ? JSON.parse(row.tab) : cleanTab(body.tab)
        if (!tab) return Response.json({ error: 'Invalid note pages.' }, { status: 400 })
        const strokes = body.strokes === undefined ? JSON.parse(row.strokes) : cleanStrokes(body.strokes, tab.id)
        if (!strokes) return Response.json({ error: 'Invalid note strokes.' }, { status: 400 })
        const cover = tab.pages.find((p: Page) => p.a)?.a ?? null
        this.sql.exec(
          `UPDATE notes SET course_id = ?, title = ?, tab = ?, strokes = ?, page_count = ?, stroke_count = ?,
             cover_hash = ?, updated = ? WHERE id = ?`,
          courseId,
          title,
          JSON.stringify(tab),
          JSON.stringify(strokes),
          tab.pages.length,
          strokes.length,
          cover,
          Date.now(),
          id,
        )
        this.cleanOrphanAssets()
        return Response.json(fullOf(this.row(id)!))
      }
      if (request.method === 'DELETE') {
        const row = this.row(id)
        if (!row) return Response.json({ error: 'Note not found.' }, { status: 404 })
        this.sql.exec(`DELETE FROM notes WHERE id = ?`, id)
        this.cleanOrphanAssets()
        return Response.json({ ok: true })
      }
      return Response.json({ error: 'Method not allowed.' }, { status: 405 })
    }

    if (path === '/assets/missing' && request.method === 'POST') {
      const body = await this.body(request)
      if (!body || !Array.isArray(body.hashes)) return Response.json({ error: 'Invalid request.' }, { status: 400 })
      const hashes = body.hashes.filter((h): h is string => typeof h === 'string' && HASH_RE.test(h)).slice(0, 1000)
      const missing: string[] = []
      for (const hash of hashes) {
        const found = this.sql.exec<{ hash: string }>(`SELECT hash FROM assets WHERE hash = ?`, hash).toArray()
        if (!found.length) missing.push(hash)
      }
      return Response.json({ missing })
    }

    if (path === '/assets' && request.method === 'POST') {
      const mime = (request.headers.get('content-type') || '').split(';')[0].trim()
      if (!ASSET_TYPES.has(mime)) return Response.json({ error: 'Unsupported image type.' }, { status: 415 })
      const buf = await request.arrayBuffer()
      if (buf.byteLength === 0 || buf.byteLength > MAX_ASSET_BYTES)
        return Response.json({ error: 'Page image is too large.' }, { status: 413 })
      const digest = await crypto.subtle.digest('SHA-256', buf)
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      const used = this.sql.exec<{ b: number }>(`SELECT COALESCE(SUM(size), 0) AS b FROM assets`).one().b
      const known = this.sql.exec(`SELECT 1 FROM assets WHERE hash = ?`, hash).toArray().length > 0
      if (!known && used + buf.byteLength > MAX_LIBRARY_BYTES)
        return Response.json(
          { error: 'Your notes library is full (500 MB). Delete notes you no longer need, then try again.' },
          { status: 413 },
        )
      const cur = this.sql.exec(
        `INSERT OR IGNORE INTO assets (hash, mime, size, data, created) VALUES (?, ?, ?, ?, ?)`,
        hash,
        mime,
        buf.byteLength,
        buf,
        Date.now(),
      )
      return Response.json({ hash, added: cur.rowsWritten > 0 ? buf.byteLength : 0 })
    }

    const assetMatch = path.match(/^\/assets\/([a-f0-9]{64})$/)
    if (assetMatch && request.method === 'GET') {
      const rows = this.sql
        .exec<{ mime: string; data: ArrayBuffer }>(`SELECT mime, data FROM assets WHERE hash = ?`, assetMatch[1])
        .toArray()
      if (!rows.length) return new Response('Not found', { status: 404 })
      return new Response(rows[0].data, {
        headers: {
          'content-type': rows[0].mime,
          'cache-control': 'private, max-age=31536000, immutable',
        },
      })
    }

    if (path === '/info' && request.method === 'GET') {
      const notes = this.sql.exec<{ n: number | null }>(`SELECT COUNT(*) AS n FROM notes`).one()?.n ?? 0
      const bytes = this.sql.exec<{ b: number | null }>(`SELECT COALESCE(SUM(size), 0) AS b FROM assets`).one()?.b ?? 0
      return Response.json({ notes, bytes })
    }

    return new Response('Not found', { status: 404 })
  }
}
