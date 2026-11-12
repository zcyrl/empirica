/**
 * Course access checks for paid installment plans.
 *
 * The rule itself is pure (`computeCourseAccess` in _payments.js). This module
 * is the single D1 wrapper used by lesson/video/homework/live-session handlers,
 * so a paid course cannot be unlocked through a path that forgot the rule.
 */

import type { Env } from './[[route]]'
import { computeCourseAccess } from './_payments.js'

export interface CourseAccessResult {
  allowed: boolean
  enrolled: boolean
  locked: boolean
  reason: 'ok' | 'not_enrolled' | 'no_payments' | 'first_unconfirmed' | 'overdue' | 'admin'
  paymentId: number | null
  planId: number | null
  installmentNo?: number
}

interface PlanRow {
  course_id: number
  plan_id: number | null
  payment_id: number | null
  installment_no: number | null
  status: string | null
  due_at: number | null
}

const allowedResult = (extra: Partial<CourseAccessResult> = {}): CourseAccessResult => ({
  allowed: true,
  enrolled: true,
  locked: false,
  reason: 'ok',
  paymentId: null,
  planId: null,
  ...extra,
})

/** Access state for one student/course. Admins bypass the paywall. */
export async function courseAccess(
  env: Env,
  userId: string,
  courseId: number,
  isAdmin = false,
): Promise<CourseAccessResult> {
  if (isAdmin) {
    return { ...allowedResult(), reason: 'admin' }
  }

  const enrollment = await env.DB.prepare(
    'SELECT id FROM enrollments WHERE user_id = ?1 AND course_id = ?2',
  )
    .bind(userId, courseId)
    .first<{ id: number }>()
  if (!enrollment) {
    return {
      allowed: false,
      enrolled: false,
      locked: false,
      reason: 'not_enrolled',
      paymentId: null,
      planId: null,
    }
  }

  const plan = await env.DB.prepare(
    'SELECT id FROM course_payment_plans WHERE enrollment_id = ?1',
  )
    .bind(enrollment.id)
    .first<{ id: number }>()

  // Legacy/free enrollment: enrolled means access.
  if (!plan) return allowedResult()

  const { results } = await env.DB.prepare(
    'SELECT id, installment_no, status, due_at FROM course_payments WHERE plan_id = ?1 ORDER BY installment_no',
  )
    .bind(plan.id)
    .all<{ id: number; installment_no: number; status: string; due_at: number }>()

  const access = computeCourseAccess(results || [], Date.now())
  return {
    allowed: access.allowed,
    enrolled: true,
    locked: access.locked,
    reason: access.reason as CourseAccessResult['reason'],
    paymentId: access.paymentId ?? null,
    planId: plan.id,
    installmentNo: access.installmentNo,
  }
}

/**
 * All courses this student can currently open. Used to filter dashboards,
 * homework and live sessions in one query instead of N.
 */
export async function accessibleCourseIds(env: Env, userId: string): Promise<Set<number>> {
  const { results } = await env.DB.prepare(
    `SELECT e.course_id, p.id AS plan_id,
            cp.id AS payment_id, cp.installment_no, cp.status, cp.due_at
     FROM enrollments e
     LEFT JOIN course_payment_plans p ON p.enrollment_id = e.id
     LEFT JOIN course_payments cp ON cp.plan_id = p.id
     WHERE e.user_id = ?1
     ORDER BY e.id, cp.installment_no`,
  )
    .bind(userId)
    .all<PlanRow>()

  const byCourse = new Map<number, { planId: number | null; payments: PlanRow[] }>()
  for (const row of results || []) {
    let entry = byCourse.get(row.course_id)
    if (!entry) {
      entry = { planId: row.plan_id ?? null, payments: [] }
      byCourse.set(row.course_id, entry)
    }
    if (row.payment_id !== null && row.payment_id !== undefined) entry.payments.push(row)
  }

  const allowed = new Set<number>()
  const now = Date.now()
  for (const [courseId, entry] of byCourse) {
    if (entry.planId === null) {
      allowed.add(courseId)
      continue
    }
    const access = computeCourseAccess(
      entry.payments.map((p) => ({
        id: p.payment_id!,
        installment_no: p.installment_no!,
        status: p.status!,
        due_at: p.due_at!,
      })),
      now,
    )
    if (access.allowed) allowed.add(courseId)
  }
  return allowed
}

/** Does this student have access to any course taught by this teacher? */
export async function accessToTeacher(
  env: Env,
  userId: string,
  teacherId: number,
): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `SELECT e.course_id FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE e.user_id = ?1 AND c.teacher_id = ?2`,
  )
    .bind(userId, teacherId)
    .all<{ course_id: number }>()
  if (!results?.length) return false
  const allowed = await accessibleCourseIds(env, userId)
  return results.some((row) => allowed.has(row.course_id))
}
