/**
 * Homework API: assign, hand in, mark.
 *
 *   Student  /api/me/homework[...]        list, tick off, files, submit, unsubmit
 *   Teacher  /api/teacher/homework[...]   assign, attach, edit, delete, see work, mark, storage
 *
 * The main router authenticates the user (and resolves the teacher's room)
 * before calling in. Rules and SQL are in _homework-rules.js.
 */

import { readJson } from './_http.js'
import { accessibleCourseIds, courseAccess, type CourseAccessResult } from './_access'
import type { Env } from './[[route]]'
import {
  ADD_LINKS_SQL,
  ANSWER_MAX_CHARS,
  CLEAR_LINKS_SQL,
  COMPLETE_SQL,
  ENSURE_DRAFT_SQL,
  FEEDBACK_MAX_CHARS,
  FILE_READY_SQL,
  HOMEWORK_LIMITS,
  HOMEWORK_SCHEMA,
  MARK_MAX_CHARS,
  MATERIALS_SQL,
  RECOUNT_STORAGE_SQL,
  REMOVE_FILE_SQL,
  RESERVE_FILE_SQL,
  RESERVE_MATERIAL_SQL,
  REVIEW_SQL,
  STALE_UPLOAD_MS,
  SUBMIT_SQL,
  TAKE_BACK_SQL,
  USAGE_SQL,
  cleanFileName,
  cleanLongText,
  parseDueAt,
  parseLinks,
  reserveError,
  sniffHomeworkFile,
} from './_homework-rules.js'

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => Response

export interface HomeworkCtx {
  request: Request
  env: Env
  path: string
  method: string
  json: Json
  clean: (s: unknown, max?: number) => string
  checkRate: (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>
  notify: (userId: string, type: string, title: string, body: string | null, link: string | null) => Promise<void>
  background: (promise: Promise<unknown>) => void
  user: { id: string; is_admin: number; is_anonymous?: number }
}
interface StudentCtx extends HomeworkCtx {
  courseAccessDenied: (access: CourseAccessResult) => Response | null
}
interface TeacherCtx extends HomeworkCtx {
  teacherId: number
}

interface SubmissionRow {
  homework_id: number
  user_id: string
  status: 'draft' | 'submitted' | 'returned' | 'graded'
  answer: string | null
  submitted_at: number | null
  late: number
  mark: string | null
  feedback: string | null
  reviewed_at: number | null
  reviewed_by: string | null
}
interface StoredFile {
  id: string
  name: string
  mime: string
  size: number
}
interface FileRow extends StoredFile {
  homework_id: number
  user_id: string
}
interface MaterialRow extends StoredFile {
  homework_id: number
  url: string | null
}

const UPLOAD_RE = /^\/api\/(?:me\/homework\/\d+\/files|(?:teacher|assistant)\/homework\/\d+\/materials)$/

/** Raw file uploads skip the shared JSON size/flood limits; they have their own. */
export const isHomeworkUpload = (path: string, method: string) => method === 'POST' && UPLOAD_RE.test(path)

/* ───────────────────────────── storage ───────────────────────────── */

let schemaReady = false
export async function ensureHomeworkSchema(env: Env): Promise<void> {
  if (schemaReady) return
  await env.DB.batch(HOMEWORK_SCHEMA.map((sql) => env.DB.prepare(sql)))
  schemaReady = true
}

function filesStub(env: Env, homeworkId: number) {
  const ns = env.HOMEWORK!
  const stub = ns.get(ns.idFromName(`homework-${homeworkId}`))
  return { fetch: (path: string, init: RequestInit = {}): Promise<Response> => stub.fetch(`https://homework${path}`, init) }
}

async function removeStoredFiles(env: Env, homeworkId: number, ids: string[]): Promise<boolean> {
  if (!ids.length) return true
  if (!env.HOMEWORK) return false
  try {
    const res = await filesStub(env, homeworkId).fetch('/remove', { method: 'POST', body: JSON.stringify({ ids }) })
    return res.ok
  } catch {
    return false
  }
}

/** Erase every stored file of these homeworks. False if any could not be erased. */
async function wipeHomeworkFiles(env: Env, homeworkIds: number[]): Promise<boolean> {
  for (const id of homeworkIds) {
    if (!env.HOMEWORK) return false
    try {
      const res = await filesStub(env, id).fetch('/wipe', { method: 'POST' })
      if (!res.ok) return false
    } catch {
      return false
    }
  }
  return true
}

const homeworkRowDeletes = (env: Env, where: string, bind: number) =>
  [
    `DELETE FROM homework_files WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
    `DELETE FROM homework_submissions WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
    `DELETE FROM homework_materials WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
    `DELETE FROM homework_storage WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
    `DELETE FROM homework_completions WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
    `DELETE FROM homework WHERE ${where}`,
  ].map((sql) => env.DB.prepare(sql).bind(bind))

async function deleteHomeworkWhere(env: Env, where: 'id = ?1' | 'course_id = ?1', bind: number): Promise<boolean> {
  await ensureHomeworkSchema(env)
  const { results } = await env.DB.prepare(
    `SELECT homework_id FROM homework_storage WHERE homework_id IN (SELECT id FROM homework WHERE ${where})`,
  )
    .bind(bind)
    .all<{ homework_id: number }>()
  // Bytes first: if that fails the rows stay, so nothing is orphaned and it can be retried.
  if (!(await wipeHomeworkFiles(env, (results || []).map((r) => r.homework_id)))) return false
  await env.DB.batch(homeworkRowDeletes(env, where, bind))
  return true
}

/** All homework of a course (course deletion). */
export const deleteCourseHomework = (env: Env, courseId: number) => deleteHomeworkWhere(env, 'course_id = ?1', courseId)

/** Everything a student handed in (account deletion). */
export async function deleteUserHomework(env: Env, userId: string): Promise<boolean> {
  await ensureHomeworkSchema(env)
  const { results } = await env.DB.prepare('SELECT id, homework_id FROM homework_files WHERE user_id = ?1')
    .bind(userId)
    .all<{ id: string; homework_id: number }>()
  const byHomework = new Map<number, string[]>()
  for (const f of results || []) byHomework.set(f.homework_id, [...(byHomework.get(f.homework_id) || []), f.id])
  for (const [homeworkId, ids] of byHomework) if (!(await removeStoredFiles(env, homeworkId, ids))) return false
  await env.DB.batch([
    env.DB.prepare('DELETE FROM homework_files WHERE user_id = ?1').bind(userId),
    env.DB.prepare('DELETE FROM homework_submissions WHERE user_id = ?1').bind(userId),
    env.DB.prepare('DELETE FROM homework_completions WHERE user_id = ?1').bind(userId),
    ...[...byHomework.keys()].map((id) => env.DB.prepare(RECOUNT_STORAGE_SQL).bind(id)),
  ])
  return true
}

/** The student's own hand-ins for the "download my data" export. */
export async function exportUserHomework(env: Env, userId: string) {
  await ensureHomeworkSchema(env)
  const submissions = await env.DB.prepare(
    `SELECT s.homework_id, h.title, s.status, s.answer, s.submitted_at, s.late, s.mark, s.feedback, s.reviewed_at
     FROM homework_submissions s LEFT JOIN homework h ON h.id = s.homework_id WHERE s.user_id = ?1`,
  )
    .bind(userId)
    .all()
  const files = await env.DB.prepare(
    'SELECT homework_id, name, mime, size, created_at FROM homework_files WHERE user_id = ?1 AND ready = 1',
  )
    .bind(userId)
    .all()
  return { submissions: submissions.results, files: files.results }
}

/* ───────────────────────────── shared ────────────────────────────── */

const mapFile = (f: FileRow) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })

const mapSubmission = (s: SubmissionRow, files: FileRow[]) => ({
  status: s.status,
  answer: s.answer,
  submittedAt: s.submitted_at,
  late: s.late === 1,
  mark: s.mark,
  feedback: s.feedback,
  reviewedAt: s.reviewed_at,
  files: files.map(mapFile),
})

/** Worksheets and links set with each homework, keyed by homework id. */
export async function homeworkMaterials(env: Env, homeworkIds: number[]) {
  const byHomework = new Map<number, { id: string; name: string; url: string | null; mime: string; size: number }[]>()
  if (!homeworkIds.length) return byHomework
  const { results } = await env.DB.prepare(MATERIALS_SQL).bind(JSON.stringify(homeworkIds)).all<MaterialRow>()
  for (const m of results || [])
    byHomework.set(m.homework_id, [
      ...(byHomework.get(m.homework_id) || []),
      { id: m.id, name: m.name, url: m.url, mime: m.mime ?? '', size: m.size },
    ])
  return byHomework
}

async function serveMaterial(ctx: HomeworkCtx, homeworkId: number, id: string): Promise<Response> {
  const file = await ctx.env.DB.prepare(
    'SELECT * FROM homework_materials WHERE id = ?1 AND homework_id = ?2 AND ready = 1 AND url IS NULL',
  )
    .bind(id, homeworkId)
    .first<MaterialRow>()
  return serveFile(ctx, homeworkId, file, new URL(ctx.request.url).searchParams.has('download'))
}

/** Check an uploaded file; a Response is the reason it was refused. */
async function readUpload(ctx: HomeworkCtx): Promise<Response | { buf: ArrayBuffer; name: string; mime: string }> {
  const { request, env, json, user } = ctx
  if (!(await ctx.checkRate(env, `homework-file:user:${user.id}`, 60, 10 * 60 * 1000)))
    return json({ error: 'Too many uploads. Please wait a few minutes.' }, 429)
  const tooBig = () => json({ error: `Each file can be up to ${HOMEWORK_LIMITS.fileBytes / 1_000_000} MB.` }, 413)
  if (Number(request.headers.get('content-length') || 0) > HOMEWORK_LIMITS.fileBytes) return tooBig()
  const buf = await request.arrayBuffer()
  if (buf.byteLength > HOMEWORK_LIMITS.fileBytes) return tooBig()
  if (buf.byteLength === 0) return json({ error: 'This file is empty.' }, 400)
  const name = cleanFileName(new URL(request.url).searchParams.get('name'))
  const mime = sniffHomeworkFile(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)), name)
  if (!mime) return json({ error: 'Attach a PDF, a photo (JPG, PNG, WebP) or a Word document (.docx).' }, 415)
  return { buf, name, mime }
}

async function storeFile(env: Env, homeworkId: number, id: string, buf: ArrayBuffer): Promise<boolean> {
  try {
    return (await filesStub(env, homeworkId).fetch(`/files/${id}`, { method: 'PUT', body: buf })).ok
  } catch (err) {
    console.error('homework upload failed', err)
    return false
  }
}

/** Attach a worksheet to a homework. The caller has checked who may do this. */
async function addMaterial(ctx: HomeworkCtx, homeworkId: number): Promise<Response> {
  const { env, json } = ctx
  if (!env.HOMEWORK) return json({ error: 'File uploads are not available yet. Add a link instead.' }, 503)
  const upload = await readUpload(ctx)
  if (upload instanceof Response) return upload
  const { buf, name, mime } = upload
  const now = Date.now()

  const stale = await env.DB.prepare('SELECT id FROM homework_materials WHERE homework_id = ?1 AND ready = 0 AND created_at < ?2')
    .bind(homeworkId, now - STALE_UPLOAD_MS)
    .all<{ id: string }>()
  const staleIds = (stale.results || []).map((r) => r.id)
  if (staleIds.length && (await removeStoredFiles(env, homeworkId, staleIds)))
    await env.DB.batch(staleIds.map((id) => env.DB.prepare('DELETE FROM homework_materials WHERE id = ?1').bind(id)))

  const id = crypto.randomUUID().replace(/-/g, '')
  const L = HOMEWORK_LIMITS
  const [reserved] = await env.DB.batch([
    env.DB.prepare(RESERVE_MATERIAL_SQL).bind(
      homeworkId, id, name, mime, buf.byteLength, now, L.materialFiles, L.materialBytes, L.teacherBytes, L.platformBytes,
    ),
    env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId),
  ])
  if (!reserved.meta.changes) {
    const used = await env.DB.prepare(
      'SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM homework_materials WHERE homework_id = ?1 AND url IS NULL',
    )
      .bind(homeworkId)
      .first<{ n: number; bytes: number }>()
    if ((used?.n ?? 0) >= L.materialFiles) return json({ error: `You can attach up to ${L.materialFiles} files. Add a link for the rest.` }, 413)
    if ((used?.bytes ?? 0) + buf.byteLength > L.materialBytes)
      return json({ error: `Files for one homework can total up to ${L.materialBytes / 1_000_000} MB. Add a link instead.` }, 413)
    return json({ error: 'Homework storage is full. Delete old homework to free space, or add a link instead.' }, 507)
  }

  const stored = await storeFile(env, homeworkId, id, buf)
  if (!stored || !(await env.DB.prepare('UPDATE homework_materials SET ready = 1 WHERE id = ?1').bind(id).run()).meta.changes) {
    await removeStoredFiles(env, homeworkId, [id])
    await env.DB.batch([
      env.DB.prepare('DELETE FROM homework_materials WHERE id = ?1').bind(id),
      env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId),
    ])
    return json({ error: 'Could not store the file. Try again.' }, 502)
  }
  return json({ id, name, url: null, mime, size: buf.byteLength })
}

async function serveFile(ctx: HomeworkCtx, homeworkId: number, file: StoredFile | null, download: boolean): Promise<Response> {
  const { env, json } = ctx
  if (!file || !env.HOMEWORK) return json({ error: 'File not found.' }, 404)
  let res: Response
  try {
    res = await filesStub(env, homeworkId).fetch(`/files/${file.id}`)
  } catch {
    return json({ error: 'Could not open the file. Try again.' }, 502)
  }
  if (!res.ok) return json({ error: 'File not found.' }, 404)
  const inline = !download && (file.mime.startsWith('image/') || file.mime === 'application/pdf')
  const ascii = file.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')
  const headers: Record<string, string> = {
    'content-type': file.mime,
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'SAMEORIGIN',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
  }
  // The browser's PDF viewer does not work under a strict policy.
  if (file.mime !== 'application/pdf') headers['content-security-policy'] = "default-src 'none'; frame-ancestors 'none'"
  return new Response(res.body, { headers })
}

/* ───────────────────────────── student ───────────────────────────── */

export async function handleStudentHomework(ctx: StudentCtx): Promise<Response> {
  const { request, env, path, method, json, user } = ctx
  await ensureHomeworkSchema(env)

  if (path === '/api/me/homework') {
    if (method !== 'GET') return json({ error: 'Method not allowed.' }, 405)
    const allowed = user.is_admin === 1 ? null : await accessibleCourseIds(env, user.id)
    const [homework, submissions, files] = await env.DB.batch([
      env.DB.prepare(
        `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.course_id,
                c.name AS course_name, t.name AS teacher_name, hc.completed_at
         FROM homework h
         JOIN courses c ON c.id = h.course_id
         JOIN teachers t ON t.id = c.teacher_id
         LEFT JOIN homework_completions hc ON hc.homework_id = h.id AND hc.user_id = ?1
         WHERE h.course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?1)
         ORDER BY COALESCE(h.due_at, h.created_at) ASC`,
      ).bind(user.id),
      env.DB.prepare('SELECT * FROM homework_submissions WHERE user_id = ?1').bind(user.id),
      env.DB.prepare('SELECT * FROM homework_files WHERE user_id = ?1 AND ready = 1 ORDER BY created_at, id').bind(user.id),
    ])
    const subs = new Map((submissions.results as unknown as SubmissionRow[]).map((s) => [s.homework_id, s]))
    const allFiles = files.results as unknown as FileRow[]
    const materials = await homeworkMaterials(env, (homework.results as { id: number }[]).map((r) => r.id))
    return json(
      (homework.results as Record<string, unknown>[])
        .filter((r) => !allowed || allowed.has(r.course_id as number))
        .map((r) => {
          const sub = subs.get(r.id as number)
          return {
            id: r.id,
            title: r.title,
            description: r.description,
            dueAt: r.due_at,
            createdAt: r.created_at,
            courseId: r.course_id,
            courseName: r.course_name,
            teacherName: r.teacher_name,
            completed: r.completed_at !== null,
            completedAt: r.completed_at,
            materials: materials.get(r.id as number) ?? [],
            submission: sub ? mapSubmission(sub, allFiles.filter((f) => f.homework_id === r.id)) : null,
          }
        }),
    )
  }

  const m = path.match(/^\/api\/me\/homework\/(\d+)\/(toggle|submit|unsubmit|files|materials)(?:\/([a-f0-9]{32}))?$/)
  if (!m || (m[3] && m[2] !== 'files' && m[2] !== 'materials')) return json({ error: 'Not found' }, 404)
  const homeworkId = Number(m[1])
  const action = m[2]
  const fileId = m[3]

  const hw = await env.DB.prepare(
    'SELECT h.id, h.course_id, h.due_at FROM homework h WHERE h.id = ?1 AND h.course_id IN (SELECT course_id FROM enrollments WHERE user_id = ?2)',
  )
    .bind(homeworkId, user.id)
    .first<{ id: number; course_id: number; due_at: number | null }>()
  if (!hw) return json({ error: 'Homework not found.' }, 404)
  const denied = ctx.courseAccessDenied(await courseAccess(env, user.id, hw.course_id, user.is_admin === 1))
  if (denied) return denied

  if (action === 'materials') {
    if (!fileId || method !== 'GET') return json({ error: 'Method not allowed.' }, 405)
    return serveMaterial(ctx, homeworkId, fileId)
  }

  if (fileId && method === 'GET') {
    const file = await env.DB.prepare(
      'SELECT * FROM homework_files WHERE id = ?1 AND homework_id = ?2 AND user_id = ?3 AND ready = 1',
    )
      .bind(fileId, homeworkId, user.id)
      .first<FileRow>()
    return serveFile(ctx, homeworkId, file, new URL(request.url).searchParams.has('download'))
  }

  if (fileId && method === 'DELETE') {
    const removed = await env.DB.prepare(REMOVE_FILE_SQL).bind(fileId, homeworkId, user.id).run()
    if (!removed.meta.changes) return json({ error: 'This file cannot be removed now. Refresh the page.' }, 409)
    await removeStoredFiles(env, homeworkId, [fileId])
    await env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId).run()
    return json({ ok: true })
  }

  if (method !== 'POST' || fileId) return json({ error: 'Method not allowed.' }, 405)
  if (user.is_anonymous === 1) return json({ error: 'Guest accounts cannot hand in homework.' }, 403)
  const now = Date.now()

  if (action === 'files') {
    if (!env.HOMEWORK) return json({ error: 'File uploads are not available yet. Hand in a written answer instead.' }, 503)
    const upload = await readUpload(ctx)
    if (upload instanceof Response) return upload
    const { buf, name, mime } = upload

    // Drop reservations whose upload died half-way, so they do not eat the limit.
    const stale = await env.DB.prepare(
      'SELECT id FROM homework_files WHERE homework_id = ?1 AND user_id = ?2 AND ready = 0 AND created_at < ?3',
    )
      .bind(homeworkId, user.id, now - STALE_UPLOAD_MS)
      .all<{ id: string }>()
    const staleIds = (stale.results || []).map((r) => r.id)
    if (staleIds.length && (await removeStoredFiles(env, homeworkId, staleIds)))
      await env.DB.batch(staleIds.map((id) => env.DB.prepare('DELETE FROM homework_files WHERE id = ?1').bind(id)))

    const id = crypto.randomUUID().replace(/-/g, '')
    const L = HOMEWORK_LIMITS
    const [, reserved] = await env.DB.batch([
      env.DB.prepare(ENSURE_DRAFT_SQL).bind(homeworkId, user.id, now),
      env.DB.prepare(RESERVE_FILE_SQL).bind(
        homeworkId, user.id, id, name, mime, buf.byteLength, now,
        L.filesPerSubmission, L.submissionBytes, L.teacherBytes, L.platformBytes,
      ),
      env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId),
    ])
    if (!reserved.meta.changes) {
      const usage = await env.DB.prepare(USAGE_SQL).bind(homeworkId, user.id).first()
      const refusal = reserveError(usage, buf.byteLength)
      return json({ error: refusal.error }, refusal.status)
    }

    const stored = await storeFile(env, homeworkId, id, buf)
    const ready = stored && (await env.DB.prepare(FILE_READY_SQL).bind(id, homeworkId, user.id).run()).meta.changes > 0
    if (!ready) {
      if (stored) await removeStoredFiles(env, homeworkId, [id])
      await env.DB.batch([
        env.DB.prepare('DELETE FROM homework_files WHERE id = ?1').bind(id),
        env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId),
      ])
      return stored
        ? json({ error: 'This work was handed in while the file was uploading. Take it back to add the file.' }, 409)
        : json({ error: 'Could not store the file. Try again.' }, 502)
    }
    return json({ id, name, mime, size: buf.byteLength })
  }

  if (action === 'submit') {
    const body = await readJson(request, 50_000)
    const answer = cleanLongText(body.answer, ANSWER_MAX_CHARS)
    const [, done] = await env.DB.batch([
      env.DB.prepare(ENSURE_DRAFT_SQL).bind(homeworkId, user.id, now),
      env.DB.prepare(SUBMIT_SQL).bind(homeworkId, user.id, answer, now, hw.due_at),
    ])
    if (!done.meta.changes) {
      const usage = await env.DB.prepare(USAGE_SQL).bind(homeworkId, user.id).first<{ status: string }>()
      if (usage?.status === 'submitted' || usage?.status === 'graded')
        return json({ error: 'This homework is already handed in.' }, 409)
      return json({ error: 'Attach a file or write an answer first.' }, 400)
    }
    await env.DB.prepare(COMPLETE_SQL).bind(user.id, homeworkId, now).run()
    return json({ ok: true, submittedAt: now, late: hw.due_at !== null && now > hw.due_at })
  }

  if (action === 'unsubmit') {
    const back = await env.DB.prepare(TAKE_BACK_SQL).bind(homeworkId, user.id, now).run()
    if (!back.meta.changes) return json({ error: 'This work can no longer be taken back.' }, 409)
    await env.DB.prepare('DELETE FROM homework_completions WHERE user_id = ?1 AND homework_id = ?2').bind(user.id, homeworkId).run()
    return json({ ok: true })
  }

  // toggle: tick off work that needs nothing handed in (reading, revision…)
  const body = await readJson(request, 5_000)
  if (body.done === false) {
    const gone = await env.DB.prepare(
      `DELETE FROM homework_completions WHERE user_id = ?1 AND homework_id = ?2 AND NOT EXISTS (
         SELECT 1 FROM homework_submissions WHERE homework_id = ?2 AND user_id = ?1 AND status IN ('submitted', 'graded'))`,
    )
      .bind(user.id, homeworkId)
      .run()
    if (!gone.meta.changes) return json({ error: 'Handed-in homework stays completed.' }, 409)
    return json({ ok: true, completed: false, completedAt: null })
  }
  await env.DB.prepare(COMPLETE_SQL).bind(user.id, homeworkId, now).run()
  return json({ ok: true, completed: true, completedAt: now })
}

/* ───────────────────────────── teacher ───────────────────────────── */

const LINK_ERROR = `Add up to ${HOMEWORK_LIMITS.materialLinks} web links that start with https://`

export async function handleTeacherHomework(ctx: TeacherCtx): Promise<Response> {
  const { request, env, path, method, json, clean, teacherId } = ctx
  await ensureHomeworkSchema(env)
  const url = new URL(request.url)

  if (path === '/api/teacher/homework' && method === 'GET') {
    const filter = Number(url.searchParams.get('courseId'))
    const courseId = Number.isSafeInteger(filter) && filter > 0 ? filter : null
    const { results } = await env.DB.prepare(
      `SELECT h.id, h.title, h.description, h.due_at, h.created_at, h.course_id, c.name AS course_name,
              (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = h.course_id) AS students,
              (SELECT COUNT(*) FROM homework_submissions s WHERE s.homework_id = h.id AND s.status = 'submitted') AS to_mark,
              (SELECT COUNT(*) FROM homework_submissions s WHERE s.homework_id = h.id AND s.status = 'graded') AS graded,
              COALESCE((SELECT bytes FROM homework_storage st WHERE st.homework_id = h.id), 0) AS bytes
       FROM homework h JOIN courses c ON c.id = h.course_id
       WHERE c.teacher_id = ?1 AND (?2 IS NULL OR c.id = ?2)
       ORDER BY h.created_at DESC LIMIT 100`,
    )
      .bind(teacherId, courseId)
      .all<Record<string, unknown>>()
    const materials = await homeworkMaterials(env, (results || []).map((r) => r.id as number))
    return json(
      (results || []).map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        dueAt: r.due_at,
        createdAt: r.created_at,
        courseId: r.course_id,
        courseName: r.course_name,
        studentCount: r.students,
        toMark: r.to_mark,
        graded: r.graded,
        bytes: r.bytes,
        materials: materials.get(r.id as number) ?? [],
      })),
    )
  }

  if (path === '/api/teacher/homework' && method === 'POST') {
    const body = await readJson(request, 20_000)
    const courseId = Number(body.courseId)
    const title = clean(body.title, 200)
    if (!courseId || !title) return json({ error: 'Course and title are required.' }, 400)
    const dueAt = parseDueAt(body.dueAt)
    if (dueAt === undefined) return json({ error: 'Choose a valid due date.' }, 400)
    const links = parseLinks(body.links ?? [])
    if (!links) return json({ error: LINK_ERROR }, 400)
    const course = await env.DB.prepare('SELECT id, name FROM courses WHERE id = ?1 AND teacher_id = ?2')
      .bind(courseId, teacherId)
      .first<{ id: number; name: string }>()
    if (!course) return json({ error: 'Not your room.' }, 403)
    const now = Date.now()
    const added = await env.DB.prepare(
      'INSERT INTO homework (course_id, teacher_id, title, description, due_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
    )
      .bind(courseId, ctx.user.id, title, cleanLongText(body.description, 2000), dueAt, now)
      .run()
    if (links.length) await env.DB.prepare(ADD_LINKS_SQL).bind(added.meta.last_row_id, JSON.stringify(links), now).run()
    ctx.background(
      env.DB.prepare(
        `INSERT INTO notifications (user_id, type, title, body, link, read_at, created_at)
         SELECT user_id, 'homework', ?2, ?3, '/homework', NULL, ?4 FROM enrollments WHERE course_id = ?1`,
      )
        .bind(courseId, `New homework: ${title}`.slice(0, 200), course.name, now)
        .run()
        .catch((err) => console.error('homework notification failed', err)),
    )
    return json({ ok: true, id: added.meta.last_row_id })
  }

  if (path === '/api/teacher/homework/storage' && method === 'GET') {
    const row = await env.DB.prepare(
      `SELECT COALESCE(SUM(st.bytes), 0) AS b FROM homework_storage st
       JOIN homework h ON h.id = st.homework_id JOIN courses c ON c.id = h.course_id WHERE c.teacher_id = ?1`,
    )
      .bind(teacherId)
      .first<{ b: number }>()
    return json({ usedBytes: row?.b ?? 0, limitBytes: HOMEWORK_LIMITS.teacherBytes })
  }

  const m = path.match(/^\/api\/teacher\/homework\/(\d+)(?:\/(submissions|files|review|materials)(?:\/([a-f0-9]{32}))?)?$/)
  if (!m) return json({ error: 'Not found' }, 404)
  const homeworkId = Number(m[1])
  const hw = await env.DB.prepare(
    `SELECT h.id, h.title, h.course_id FROM homework h JOIN courses c ON c.id = h.course_id WHERE h.id = ?1 AND c.teacher_id = ?2`,
  )
    .bind(homeworkId, teacherId)
    .first<{ id: number; title: string; course_id: number }>()
  if (!hw) return json({ error: 'Homework not found.' }, 404)

  if (!m[2] && method === 'PUT') {
    const body = await readJson(request, 20_000)
    const title = clean(body.title, 200)
    if (!title) return json({ error: 'Give the homework a title.' }, 400)
    const dueAt = parseDueAt(body.dueAt)
    if (dueAt === undefined) return json({ error: 'Choose a valid due date.' }, 400)
    // Absent = leave the links alone.
    const links = body.links === undefined ? undefined : parseLinks(body.links)
    if (links === null) return json({ error: LINK_ERROR }, 400)
    await env.DB.batch([
      env.DB.prepare('UPDATE homework SET title = ?1, description = ?2, due_at = ?3 WHERE id = ?4').bind(
        title, cleanLongText(body.description, 2000), dueAt, homeworkId,
      ),
      // Moving the deadline also settles who is late.
      env.DB.prepare(
        `UPDATE homework_submissions SET late = CASE WHEN ?2 IS NOT NULL AND submitted_at > ?2 THEN 1 ELSE 0 END
         WHERE homework_id = ?1 AND submitted_at IS NOT NULL`,
      ).bind(homeworkId, dueAt),
      ...(links
        ? [
            env.DB.prepare(CLEAR_LINKS_SQL).bind(homeworkId),
            env.DB.prepare(ADD_LINKS_SQL).bind(homeworkId, JSON.stringify(links), Date.now()),
          ]
        : []),
    ])
    return json({ ok: true })
  }

  if (!m[2] && method === 'DELETE') {
    if (!(await deleteHomeworkWhere(env, 'id = ?1', homeworkId)))
      return json({ error: 'Could not delete the stored files. Try again.' }, 502)
    return json({ ok: true })
  }

  if (m[2] === 'materials') {
    if (!m[3]) return method === 'POST' ? addMaterial(ctx, homeworkId) : json({ error: 'Method not allowed.' }, 405)
    if (method === 'GET') return serveMaterial(ctx, homeworkId, m[3])
    if (method !== 'DELETE') return json({ error: 'Method not allowed.' }, 405)
    if (!(await removeStoredFiles(env, homeworkId, [m[3]]))) return json({ error: 'Could not remove the file. Try again.' }, 502)
    await env.DB.batch([
      env.DB.prepare('DELETE FROM homework_materials WHERE id = ?1 AND homework_id = ?2 AND url IS NULL').bind(m[3], homeworkId),
      env.DB.prepare(RECOUNT_STORAGE_SQL).bind(homeworkId),
    ])
    return json({ ok: true })
  }

  if (m[2] === 'submissions' && !m[3] && method === 'GET') {
    // Drafts stay private: the teacher only sees that nothing is handed in yet.
    const [people, files] = await env.DB.batch([
      env.DB.prepare(
        `SELECT u.id AS uid, u.display_name, u.first_name, u.last_name, u.student_code, s.*,
                COALESCE(NULLIF(TRIM(r.display_name), ''), r.first_name) AS reviewer
         FROM users u LEFT JOIN homework_submissions s ON s.user_id = u.id AND s.homework_id = ?1
         LEFT JOIN users r ON r.id = s.reviewed_by
         WHERE u.id IN (SELECT user_id FROM enrollments WHERE course_id = ?2)
            OR (s.user_id IS NOT NULL AND s.status != 'draft')
         ORDER BY COALESCE(NULLIF(TRIM(u.display_name), ''), u.first_name, u.student_code) COLLATE NOCASE`,
      ).bind(homeworkId, hw.course_id),
      env.DB.prepare(
        `SELECT f.* FROM homework_files f JOIN homework_submissions s ON s.homework_id = f.homework_id AND s.user_id = f.user_id
         WHERE f.homework_id = ?1 AND f.ready = 1 AND s.status IN ('submitted', 'graded') ORDER BY f.created_at, f.id`,
      ).bind(homeworkId),
    ])
    const allFiles = files.results as unknown as FileRow[]
    return json(
      (people.results as unknown as (SubmissionRow & Record<string, string | null> & { uid: string })[]).map((r) => {
        const visible = r.status === 'submitted' || r.status === 'graded' || r.status === 'returned'
        const sub = visible ? mapSubmission(r, allFiles.filter((f) => f.user_id === r.uid)) : null
        // While it is being redone, the student's edits are a draft again.
        if (sub && r.status === 'returned') sub.answer = null
        return {
          userId: r.uid,
          name: r.display_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Student',
          code: r.student_code,
          reviewedBy: r.reviewer ?? null,
          submission: sub,
        }
      }),
    )
  }

  if (m[2] === 'files' && m[3] && method === 'GET') {
    const file = await env.DB.prepare(
      `SELECT f.* FROM homework_files f JOIN homework_submissions s ON s.homework_id = f.homework_id AND s.user_id = f.user_id
       WHERE f.id = ?1 AND f.homework_id = ?2 AND f.ready = 1 AND s.status IN ('submitted', 'graded')`,
    )
      .bind(m[3], homeworkId)
      .first<FileRow>()
    return serveFile(ctx, homeworkId, file, url.searchParams.has('download'))
  }

  if (m[2] === 'review' && !m[3] && method === 'POST') {
    const body = await readJson(request, 20_000)
    const userId = typeof body.userId === 'string' ? body.userId : ''
    const redo = body.action === 'return'
    const mark = redo ? null : clean(body.mark, MARK_MAX_CHARS) || null
    const feedback = cleanLongText(body.feedback, FEEDBACK_MAX_CHARS)
    if (userId === ctx.user.id) return json({ error: 'You cannot mark your own work.' }, 403)
    if (redo && !feedback) return json({ error: 'Tell the student what to change.' }, 400)
    if (!redo && !mark && !feedback) return json({ error: 'Enter a mark or some feedback.' }, 400)
    const done = await env.DB.prepare(REVIEW_SQL)
      .bind(homeworkId, userId, redo ? 'returned' : 'graded', mark, feedback, Date.now(), Number(body.submittedAt) || 0, ctx.user.id)
      .run()
    if (!done.meta.changes)
      return json({ error: 'The student changed this work since you opened it. Refresh to see the latest version.' }, 409)
    if (redo)
      await env.DB.prepare('DELETE FROM homework_completions WHERE user_id = ?1 AND homework_id = ?2').bind(userId, homeworkId).run()
    ctx.background(
      ctx
        .notify(
          userId,
          'homework',
          redo ? `Please redo: ${hw.title}` : `Homework marked: ${hw.title}`,
          redo ? feedback : [mark && `Mark: ${mark}`, feedback].filter(Boolean).join(' — '),
          '/homework',
        )
        .catch((err) => console.error('homework notification failed', err)),
    )
    return json({ ok: true })
  }

  return json({ error: 'Method not allowed.' }, 405)
}
