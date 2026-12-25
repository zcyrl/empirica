/**
 * Assistant API: helping a teacher with chosen courses.
 *
 *   Assistant  /api/assistant/...                       courses, students, homework, sessions
 *   Admin      /api/admin/users/:id/assistant-courses   which courses an assistant helps with
 *
 * Assistants never reach /api/teacher/*: payments, plan, lessons, InstaPay and
 * notes have no assistant route at all. Rules and SQL are in _assistant-rules.js.
 */

import { readJson } from './_http.js'
import { ensureHomeworkSchema, handleTeacherHomework, homeworkMaterials, type HomeworkCtx } from './_homework'
import type { Env } from './[[route]]'
import {
  ASSISTANT_SCHEMA,
  CANCELLABLE_SESSION_SQL,
  COURSES_SQL,
  COURSE_SQL,
  HOMEWORK_COURSE_SQL,
  HOMEWORK_SQL,
  SESSIONS_SQL,
  STUDENTS_SQL,
  parseCourseIds,
} from './_assistant-rules.js'

const DAY_MS = 86_400_000

let schemaReady = false
export async function ensureAssistantSchema(env: Env): Promise<void> {
  if (schemaReady) return
  await env.DB.batch(ASSISTANT_SCHEMA.map((sql) => env.DB.prepare(sql)))
  schemaReady = true
}

interface AssistantCtx extends HomeworkCtx {
  user: HomeworkCtx['user'] & { role: string }
  /** Creates the session in the teacher's own room, under the teacher's plan limits. */
  scheduleSession: (teacherUserId: string, body: Record<string, unknown>) => Promise<Response>
  deleteSession: (teacherId: number, sessionId: number) => Promise<void>
}

export async function handleAssistantRoute(ctx: AssistantCtx): Promise<Response> {
  const { request, env, path, method, json, clean, user } = ctx
  if (user.role !== 'assistant') return json({ error: 'Forbidden — assistants only.' }, 403)
  await Promise.all([ensureAssistantSchema(env), ensureHomeworkSchema(env)])
  const all = async (sql: string, ...bind: unknown[]) =>
    (await env.DB.prepare(sql).bind(user.id, ...bind).all<Record<string, unknown>>()).results || []

  if (path === '/api/assistant/courses' && method === 'GET')
    return json(
      (await all(COURSES_SQL)).map((r) => ({
        id: r.id, name: r.name, subject: r.subject, level: r.level, teacherName: r.teacher_name, studentCount: r.students,
      })),
    )

  if (path === '/api/assistant/students' && method === 'GET')
    return json(
      (await all(STUDENTS_SQL)).map((r) => ({
        id: r.id,
        name: r.display_name || [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Student',
        studentCode: r.student_code,
        courseId: r.course_id,
        courseName: r.course_name,
        enrolledAt: r.enrolled_at,
        lessonsDone: r.lessons_done,
        handedIn: r.handed_in,
        homeworkTotal: r.homework_total,
      })),
    )

  if (path === '/api/assistant/homework' && method === 'GET') {
    const rows = await all(HOMEWORK_SQL)
    const materials = await homeworkMaterials(env, rows.map((r) => r.id as number))
    return json(
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        dueAt: r.due_at,
        createdAt: r.created_at,
        courseId: r.course_id,
        courseName: r.course_name,
        teacherName: r.teacher_name,
        studentCount: r.students,
        toMark: r.to_mark,
        graded: r.graded,
        mine: r.mine === 1,
        materials: materials.get(r.id as number) ?? [],
      })),
    )
  }

  if (path === '/api/assistant/homework' && method === 'POST') {
    const body = await readJson(request, 20_000)
    const course = await env.DB.prepare(COURSE_SQL)
      .bind(user.id, Number(body.courseId) || 0)
      .first<{ id: number; name: string; teacher_id: number; teacher_user_id: string | null }>()
    if (!course) return json({ error: 'You do not assist this course.' }, 403)
    if (!(await ctx.checkRate(env, `assistant-homework:${user.id}`, 30, DAY_MS)))
      return json({ error: 'You have set a lot of homework today. Try again tomorrow.' }, 429)
    const res = await handleTeacherHomework({
      ...ctx,
      path: '/api/teacher/homework',
      teacherId: course.teacher_id,
      // The checked course id, not whatever the body might say twice.
      request: new Request(request.url, { method: 'POST', body: JSON.stringify({ ...body, courseId: course.id }) }),
    })
    if (res.ok && course.teacher_user_id)
      ctx.background(
        ctx
          .notify(course.teacher_user_id, 'homework', 'Your assistant set homework', `${clean(body.title, 160)} — ${course.name}`, '/teacher/homework')
          .catch((err) => console.error('assistant homework notification failed', err)),
      )
    return res
  }

  // Reading and marking hand-ins is the teacher's own code, for this one homework only.
  // Changing the homework itself is limited to what this assistant set; deleting stays with the teacher.
  const work = path.match(/^\/api\/assistant\/homework\/(\d+)(?:\/(submissions|review|materials|(?:files|materials)\/[a-f0-9]{32}))?$/)
  const part = work?.[2] ?? ''
  const marking = method === (part === 'review' ? 'POST' : 'GET') && part !== '' && part !== 'materials'
  const editing =
    (method === 'PUT' && part === '') ||
    (method === 'POST' && part === 'materials') ||
    (method === 'DELETE' && part.startsWith('materials/'))
  if (work && (marking || editing)) {
    const course = await env.DB.prepare(HOMEWORK_COURSE_SQL)
      .bind(user.id, Number(work[1]))
      .first<{ id: number; teacher_id: number; mine: number }>()
    if (!course) return json({ error: 'Homework not found.' }, 404)
    if (editing && course.mine !== 1) return json({ error: 'Only the teacher can change homework you did not set.' }, 403)
    return handleTeacherHomework({
      ...ctx, path: `/api/teacher/homework/${work[1]}${part && `/${part}`}`, teacherId: course.teacher_id,
    })
  }

  if (path === '/api/assistant/sessions' && method === 'GET')
    return json(
      (await all(SESSIONS_SQL, Date.now() - 30 * DAY_MS)).map((r) => ({
        id: r.id,
        title: r.title,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        kind: r.kind === 'board' ? 'board' : 'live',
        courseId: r.course_id,
        courseName: r.course_name,
        teacherName: r.teacher_name,
        mine: r.mine === 1,
      })),
    )

  if (path === '/api/assistant/sessions' && method === 'POST') {
    const body = await readJson(request, 10_000)
    const course = await env.DB.prepare(COURSE_SQL)
      .bind(user.id, Number(body.courseId) || 0)
      .first<{ id: number; name: string; teacher_user_id: string | null }>()
    if (!course) return json({ error: 'You do not assist this course.' }, 403)
    if (!course.teacher_user_id) return json({ error: 'This course has no teacher account yet.' }, 409)
    const startsAt = Number(body.startsAt)
    if (!(startsAt > Date.now() - 5 * 60_000 && startsAt < Date.now() + 366 * DAY_MS))
      return json({ error: 'Choose a start time in the next year.' }, 400)
    if (!(await ctx.checkRate(env, `assistant-session:${user.id}`, 30, DAY_MS)))
      return json({ error: 'You have scheduled a lot of sessions today. Try again tomorrow.' }, 429)
    // Only these fields: an assistant cannot start a class or open the teacher's notes.
    const res = await ctx.scheduleSession(course.teacher_user_id, {
      title: body.title, startsAt, endsAt: body.endsAt, kind: body.kind, meetUrl: body.meetUrl, courseId: course.id,
    })
    if (!res.ok) return res
    const { id } = (await res.json()) as { id: number }
    await env.DB.prepare('INSERT INTO assistant_sessions (session_id, user_id, created_at) VALUES (?1, ?2, ?3)')
      .bind(id, user.id, Date.now())
      .run()
    ctx.background(
      ctx
        .notify(course.teacher_user_id, 'session', 'Your assistant scheduled a session', `${clean(body.title, 160)} — ${course.name}`, '/teacher/live')
        .catch((err) => console.error('assistant session notification failed', err)),
    )
    return json({ ok: true, id })
  }

  const cancel = path.match(/^\/api\/assistant\/sessions\/(\d+)$/)
  if (cancel && method === 'DELETE') {
    const session = await env.DB.prepare(CANCELLABLE_SESSION_SQL)
      .bind(user.id, Number(cancel[1]))
      .first<{ id: number; teacher_id: number }>()
    if (!session)
      return json({ error: 'Only sessions you scheduled can be cancelled, before the teacher has used them.' }, 409)
    await ctx.deleteSession(session.teacher_id, session.id)
    return json({ ok: true })
  }

  return json({ error: 'Not found' }, 404)
}

export const ASSISTANT_COURSES_RE = /^\/api\/admin\/users\/([^/]+)\/assistant-courses$/

/** Which courses an assistant helps with. The router has already checked the caller is an admin. */
export async function handleAssistantCourses(
  ctx: Pick<HomeworkCtx, 'request' | 'env' | 'path' | 'method' | 'json' | 'notify' | 'background'> & {
    audit: (action: string, target: string, detail: string) => Promise<void>
  },
): Promise<Response> {
  const { request, env, path, method, json } = ctx
  await ensureAssistantSchema(env)
  const target = await env.DB.prepare('SELECT id, role FROM users WHERE id = ?1')
    .bind(decodeURIComponent(path.match(ASSISTANT_COURSES_RE)![1]))
    .first<{ id: string; role: string }>()
  if (!target) return json({ error: 'User not found.' }, 404)
  const current = (
    (await env.DB.prepare('SELECT course_id FROM course_assistants WHERE user_id = ?1').bind(target.id).all<{ course_id: number }>())
      .results || []
  ).map((r) => r.course_id)
  if (method === 'GET') return json({ courseIds: current })
  if (method !== 'PUT') return json({ error: 'Method not allowed.' }, 405)

  if (target.role !== 'assistant') return json({ error: 'Give this account the Assistant role first.' }, 409)
  const ids = parseCourseIds((await readJson(request, 10_000)).courseIds)
  if (!ids) return json({ error: 'Choose valid courses.' }, 400)
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM course_assistants WHERE user_id = ?1 AND course_id NOT IN (SELECT value FROM json_each(?2))').bind(
      target.id, JSON.stringify(ids),
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO course_assistants (course_id, user_id, created_at)
       SELECT c.id, ?1, ?3 FROM courses c WHERE c.id IN (SELECT value FROM json_each(?2))`,
    ).bind(target.id, JSON.stringify(ids), now),
  ])
  await ctx.audit('assistant.courses', target.id, ids.join(',') || 'none')

  // Tell the assistant and each teacher about newly added courses.
  const added = ids.filter((id) => !current.includes(id))
  if (added.length)
    ctx.background(
      (async () => {
        const { results } = await env.DB.prepare(
          `SELECT c.name, t.user_id, COALESCE(NULLIF(TRIM(u.display_name), ''), u.first_name, 'An assistant') AS assistant
           FROM courses c JOIN teachers t ON t.id = c.teacher_id JOIN users u ON u.id = ?1
           WHERE c.id IN (SELECT value FROM json_each(?2))`,
        )
          .bind(target.id, JSON.stringify(added))
          .all<{ name: string; user_id: string | null; assistant: string }>()
        for (const c of results || []) {
          await ctx.notify(target.id, 'course', `You now assist: ${c.name}`, null, '/assistant')
          if (c.user_id)
            await ctx.notify(
              c.user_id, 'course', `${c.assistant} is now your assistant`,
              `${c.name}. They can see enrolled students, mark homework and schedule sessions.`, '/teacher/students',
            )
        }
      })().catch((err) => console.error('assistant notification failed', err)),
    )
  return json({ ok: true, courseIds: ids })
}
