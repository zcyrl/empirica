/**
 * Teacher course-notes Library API (`/api/teacher/notes[...]`).
 *
 * Notes themselves live in a per-teacher NotesRoom Durable Object (SQLite
 * storage: metadata + page images + tab model + strokes), deliberately separate
 * from the 500 MB board-session storage budget. This file authenticates the
 * teacher (done by the main router), checks course ownership in D1, proxies
 * notes to the Durable Object, and copies any newly imported page images from
 * the board session when a note is saved back.
 */

import { readJson } from './_http.js'
import type { Env } from './[[route]]'
import { boardStub } from './_board'

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => Response
type CheckRate = (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>

interface NotesCtx {
  request: Request
  env: Env
  path: string
  method: string
  json: Json
  checkRate: CheckRate
  teacherId: number
}

interface NotePage {
  w: number
  h: number
  a?: string | null
}
interface NoteTab {
  id: string
  kind: string
  title: string
  pages: NotePage[]
}
export interface LibraryNote {
  id: string
  courseId: number
  title: string
  tab: NoteTab
  strokes: unknown[]
  pageCount: number
  strokeCount: number
  coverHash: string | null
  created: number
  updated: number
  courseName?: string | null
}

const NOTE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const HASH_RE = /^[a-f0-9]{64}$/
const ASSET_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg'])
const MAX_NOTE_JSON_BYTES = 14_000_000

export const notesStub = (env: Env, teacherId: number) => {
  const ns = env.NOTES!
  const stub = ns.get(ns.idFromName(`notes-${teacherId}`))
  return {
    fetch(input: string, init: RequestInit = {}): Promise<Response> {
      return stub.fetch(input, init)
    },
  }
}

export async function fetchNote(env: Env, teacherId: number, noteId: string): Promise<LibraryNote | null> {
  if (!env.NOTES || !NOTE_ID_RE.test(noteId)) return null
  try {
    const res = await notesStub(env, teacherId).fetch(`https://notes/notes/${noteId}`)
    if (!res.ok) return null
    return (await res.json()) as LibraryNote
  } catch {
    return null
  }
}

async function ownedCourse(env: Env, teacherId: number, courseId: number): Promise<{ id: number; name: string } | null> {
  if (!Number.isSafeInteger(courseId) || courseId <= 0) return null
  return (
    (await env.DB.prepare('SELECT id, name FROM courses WHERE id = ?1 AND teacher_id = ?2')
      .bind(courseId, teacherId)
      .first<{ id: number; name: string }>()) ?? null
  )
}

async function courseNames(env: Env, teacherId: number): Promise<Map<number, string>> {
  const { results } = await env.DB.prepare('SELECT id, name FROM courses WHERE teacher_id = ?1')
    .bind(teacherId)
    .all<{ id: number; name: string }>()
  return new Map((results || []).map((r) => [r.id, r.name]))
}

function cleanNoteTitle(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[<>]/g, '').trim().slice(0, 200) : ''
}

export async function handleNotesRoute(ctx: NotesCtx): Promise<Response> {
  const { request, env, path, method, json, checkRate, teacherId } = ctx
  if (!env.NOTES) return json({ error: 'The notes library is not configured on this deployment yet.' }, 503)
  const stub = notesStub(env, teacherId)

  if (path === '/api/teacher/notes') {
    if (method === 'GET') {
      let res: Response
      try {
        res = await stub.fetch('https://notes/list')
      } catch {
        return json({ error: 'Could not load the notes library. Try again.' }, 502)
      }
      if (!res.ok) return json({ error: 'Could not load the notes library. Try again.' }, 502)
      const list = (await res.json()) as LibraryNote[]
      const names = await courseNames(env, teacherId)
      return json(list.map((n) => ({ ...n, courseName: names.get(n.courseId) ?? null })))
    }
    if (method === 'POST') {
      const body = await readJson(request, 2_000_000)
      const course = await ownedCourse(env, teacherId, Number(body.courseId))
      if (!course) return json({ error: 'Choose one of your courses.' }, 403)
      const title = cleanNoteTitle(body.title)
      if (!title) return json({ error: 'Give the note a title.' }, 400)
      let res: Response
      try {
        res = await stub.fetch('https://notes/notes', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            courseId: course.id,
            title,
            tab: body.tab ?? { id: 'note', kind: 'notes', title, pages: [] },
            strokes: body.strokes ?? [],
          }),
        })
      } catch {
        return json({ error: 'Could not save the note. Try again.' }, 502)
      }
      const data = await res.json().catch(() => ({ error: 'Could not save the note.' }))
      return json(data, res.status, { 'cache-control': 'no-store' })
    }
    return json({ error: 'Method not allowed.' }, 405)
  }

  const assetMatch = path.match(/^\/api\/teacher\/notes\/([A-Za-z0-9_-]{1,40})\/assets(?:\/([a-f0-9]{64}))?$/)
  if (assetMatch) {
    const noteId = assetMatch[1]
    const hash = assetMatch[2]
    if (hash) {
      if (method !== 'GET') return json({ error: 'Method not allowed.' }, 405)
      let res: Response
      try {
        res = await stub.fetch(`https://notes/assets/${hash}`)
      } catch {
        return json({ error: 'Page not found.' }, 404)
      }
      if (!res.ok) return json({ error: 'Page not found.' }, 404)
      return new Response(res.body, {
        headers: {
          'content-type': res.headers.get('content-type') || 'application/octet-stream',
          'cache-control': 'private, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
          'cross-origin-resource-policy': 'same-origin',
        },
      })
    }
    if (method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
    if (!(await checkRate(env, `note-asset:user:${teacherId}`, 1500, 10 * 60 * 1000)))
      return json({ error: 'Too many page uploads. Please wait a moment.' }, 429)
    const note = await fetchNote(env, teacherId, noteId)
    if (!note) return json({ error: 'Note not found.' }, 404)
    const mime = (request.headers.get('content-type') || '').split(';')[0].trim()
    if (!ASSET_TYPES.has(mime)) return json({ error: 'Unsupported image type.' }, 415)
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 2_000_000) return json({ error: 'Page image is too large.' }, 413)
    const buf = await request.arrayBuffer()
    if (buf.byteLength === 0 || buf.byteLength > 2_000_000) return json({ error: 'Page image is too large.' }, 413)
    let res: Response
    try {
      res = await stub.fetch('https://notes/assets', {
        method: 'POST',
        headers: { 'content-type': mime },
        body: buf,
      })
    } catch {
      return json({ error: 'Could not store the page. Try again.' }, 502)
    }
    const data = await res.json().catch(() => ({ error: 'Could not store the page.' }))
    return json(data, res.status, { 'cache-control': 'no-store' })
  }

  const noteMatch = path.match(/^\/api\/teacher\/notes\/([A-Za-z0-9_-]{1,40})$/)
  if (noteMatch) {
    const noteId = noteMatch[1]
    if (method === 'GET') {
      const note = await fetchNote(env, teacherId, noteId)
      if (!note) return json({ error: 'Note not found.' }, 404)
      const course = await ownedCourse(env, teacherId, note.courseId)
      return json({ ...note, courseName: course?.name ?? null })
    }
    if (method === 'DELETE') {
      let res: Response
      try {
        res = await stub.fetch(`https://notes/notes/${noteId}`, { method: 'DELETE' })
      } catch {
        return json({ error: 'Could not delete the note. Try again.' }, 502)
      }
      const data = await res.json().catch(() => ({ error: 'Could not delete the note.' }))
      return json(data, res.status)
    }
    if (method === 'PUT') {
      const body = await readJson(request, MAX_NOTE_JSON_BYTES)
      const existing = await fetchNote(env, teacherId, noteId)
      if (!existing) return json({ error: 'Note not found.' }, 404)
      const courseId = body.courseId === undefined ? existing.courseId : Number(body.courseId)
      const course = await ownedCourse(env, teacherId, courseId)
      if (!course) return json({ error: 'Choose one of your courses.' }, 403)
      const title = body.title === undefined ? existing.title : cleanNoteTitle(body.title)
      if (!title) return json({ error: 'Give the note a title.' }, 400)
      const tab = (body.tab === undefined ? existing.tab : body.tab) as NoteTab
      const strokes = body.strokes === undefined ? existing.strokes : body.strokes

      // If saved from a board session, copy any page images that were newly
      // rendered there into the note's own asset store.
      const boardId = Number(body.boardId)
      if (Number.isSafeInteger(boardId) && boardId > 0 && tab && Array.isArray(tab.pages)) {
        const own = await env.DB.prepare(
          `SELECT id FROM teacher_sessions WHERE id = ?1 AND teacher_id = ?2 AND kind = 'board'`,
        )
          .bind(boardId, teacherId)
          .first<{ id: number }>()
        if (own) {
          const hashes = Array.from(
            new Set(tab.pages.map((p) => p?.a).filter((h): h is string => typeof h === 'string' && HASH_RE.test(h))),
          )
          if (hashes.length) {
            try {
              const missingRes = await stub.fetch('https://notes/assets/missing', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ hashes }),
              })
              const { missing } = (await missingRes.json()) as { missing?: string[] }
              for (const hash of missing || []) {
                try {
                  const direct = await boardStub(env, boardId).fetch(`https://board/assets/${hash}`, {
                    headers: { 'x-board-role': 'teacher' },
                  })
                  if (!direct.ok) continue
                  const blob = await direct.blob()
                  const mime = (direct.headers.get('content-type') || 'image/webp').split(';')[0].trim()
                  await stub.fetch('https://notes/assets', {
                    method: 'POST',
                    headers: { 'content-type': mime },
                    body: blob,
                  })
                } catch {
                  /* page already present or unavailable; keep saving metadata */
                }
              }
            } catch {
              /* best effort: pages already in the note remain served from the NotesRoom */
            }
          }
        }
      }

      let res: Response
      try {
        res = await stub.fetch(`https://notes/notes/${noteId}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ courseId: course.id, title, tab, strokes }),
        })
      } catch {
        return json({ error: 'Could not save the note. Try again.' }, 502)
      }
      const data = await res.json().catch(() => ({ error: 'Could not save the note.' }))
      return json(data, res.status, { 'cache-control': 'no-store' })
    }
    return json({ error: 'Method not allowed.' }, 405)
  }

  return json({ error: 'Not found.' }, 404)
}
