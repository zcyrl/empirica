/**
 * Teacher Room subscriptions & platform InstaPay checkout + Resend welcome emails.
 *
 * Designed as an isolated, revertable module: uses its own D1 tables
 * (`room_plan_payments`, `room_plan_payment_proofs`), leaves student
 * `course_payments` untouched, keeps active Free Trial or paid rooms active
 * while awaiting admin confirmation, rolls remaining Free Trial time onto paid
 * upgrades, supports renewals, and triggers themed Resend "Welcome to Empirica"
 * emails upon admin confirmation.
 */

import type { Env } from './[[route]]'
import { recordLedger, setLedgerStatus, type LedgerStatus } from './_ledger'
import { formatCairoDate, formatEgpMinor, generatePaymentCode, validateInstapayLink, validateSenderNumber } from './_payments.js'
import {
  PLAN_ORDER,
  PLANS,
  STUDENT_TIERS,
  calculatePlanQuote,
  computePlanActivation,
  normalizeConferenceMode,
  normalizeStudentTier,
} from './_room-plans.js'

export interface RoomTeacherRow {
  id: number
  user_id?: string | null
  name: string
  plan: string | null
  conference_mode?: string | null
  student_tier?: string | null
  plan_started_at: number | null
  plan_expires_at: number | null
  room_status: string
  override_unlimited?: number
}

export interface RoomPaymentRow {
  id: number
  teacher_id: number
  user_id: string
  teacher_name: string
  teacher_email: string
  plan_key: string
  conference_mode?: string | null
  student_tier?: string | null
  max_students?: number | null
  is_renewal: number
  base_days: number
  bonus_trial_days: number
  bonus_trial_ms: number
  target_expires_at: number | null
  igcse_session_label: string | null
  amount_minor: number
  code: string
  status: string
  submitted_at: number | null
  confirmed_at: number | null
  confirmed_by: string | null
  rejected_at: number | null
  rejected_by: string | null
  reject_reason: string | null
  activated_started_at: number | null
  activated_expires_at: number | null
  welcome_email_sent: number
  ledger_ref: string | null
  created_at: number
  updated_at: number
}

export interface RoomSubDeps {
  request: Request
  env: Env
  path: string
  method: string
  user: {
    id: string
    email: string
    first_name?: string | null
    last_name?: string | null
    display_name?: string | null
    role: string
    is_admin: number
  }
  json: (data: unknown, status?: number, headers?: Record<string, string>) => Response
  readJson: <T>(request: Request) => Promise<T>
  clean: (v: unknown, max?: number) => string
  checkRate: (env: Env, key: string, limit: number, windowMs: number) => Promise<boolean>
  parsePaymentProof: (value: unknown) => { dataUrl: string; mime: string; size: number } | { error: string }
  proofBytesFromDataUrl: (dataUrl: string, mime: string) => { body: ArrayBuffer; ext: string } | null
  createNotification: (
    env: Env,
    userId: string,
    type: string,
    title: string,
    body: string | null,
    link: string | null,
    now?: number,
  ) => Promise<void>
  auditAdmin: (env: Env, actorId: string, action: string, target: string, detail?: string | null) => Promise<void>
  decryptAtRest: (env: Env, blob: string) => Promise<string | null>
  appBaseUrl: (env: Env) => string
  escapeHtml: (s: string) => string
  getResendToken: (env: Env) => string
  securityHeaders: Record<string, string>
}

export function effectivePlanExpiresAt(
  planKey: string | null | undefined,
  startedAt: number | null | undefined,
  explicitExpiresAt: number | null | undefined,
): number | null {
  if (typeof explicitExpiresAt === 'number' && explicitExpiresAt > 0) return explicitExpiresAt
  const plan = planKey ? (PLANS as Record<string, any>)[planKey] : null
  if (!plan || !startedAt) return null
  return startedAt + plan.days * 86_400_000
}

/** Resolve and validate the platform InstaPay URL strictly on the backend. */
async function resolvePlatformInstapayLink(
  env: Env,
  decryptAtRest: RoomSubDeps['decryptAtRest'],
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  const plain = (env as any).PLATFORM_INSTAPAY_LINK?.trim()
  const enc = (env as any).PLATFORM_INSTAPAY_LINK_ENC?.trim()
  let raw = plain || ''
  if (!raw && enc) {
    raw = (await decryptAtRest(env, enc)) || ''
  }
  if (!raw) {
    return {
      ok: false,
      error: 'Platform InstaPay link is not configured yet (PLATFORM_INSTAPAY_LINK).',
    }
  }
  const validated = validateInstapayLink(raw)
  if (!validated.ok) {
    return { ok: false, error: 'Platform InstaPay configuration is invalid.' }
  }
  return { ok: true, value: validated.value }
}

/** Generate a collision-free EMP-XXXX-XXXX code across room_plan_payments. */
async function nextUniqueRoomPaymentCode(env: Env): Promise<string> {
  const bytes = new Uint8Array(8)
  for (let i = 0; i < 6; i++) {
    crypto.getRandomValues(bytes)
    const code = generatePaymentCode(bytes)
    const exists = await env.DB.prepare('SELECT 1 FROM room_plan_payments WHERE code = ?1')
      .bind(code)
      .first()
    if (!exists) return code
  }
  crypto.getRandomValues(bytes)
  return generatePaymentCode(bytes)
}

/**
 * Send the Resend "Welcome to Empirica" themed confirmation email to the teacher.
 * Designed to work right away via `EMAIL_FROM` (including onboarding@resend.dev
 * while domain verification is pending) and seamlessly use the verified custom
 * domain later with zero code edits.
 */
export async function sendTeacherWelcomeSubscriptionEmail(
  env: Env,
  deps: Pick<RoomSubDeps, 'appBaseUrl' | 'escapeHtml' | 'getResendToken'>,
  opts: {
    to: string
    teacherName: string
    planKey: string
    conferenceMode?: string | null
    studentTier?: string | null
    isRenewal: boolean
    amountMinor: number
    code: string
    startedAt: number
    expiresAt: number
    bonusTrialDays: number
    igcseSessionLabel: string | null
  },
): Promise<{ sent: boolean; note: string | null }> {
  const token = deps.getResendToken(env)
  if (!token) {
    return { sent: false, note: 'Resend API token is not set yet.' }
  }
  const to = opts.to.trim()
  if (!to) return { sent: false, note: 'Teacher account has no email address.' }

  const from = env.EMAIL_FROM?.trim() || 'Empirica <onboarding@resend.dev>'
  if (!PLAN_ORDER.includes(opts.planKey)) return { sent: false, note: 'Unknown plan.' }
  const mode = normalizeConferenceMode(opts.conferenceMode)
  const plan = calculatePlanQuote(opts.planKey, opts.studentTier ?? 's15', mode)
  const modeLabel = mode === 'external' ? 'External Conference (Google Meet / Zoom)' : 'Empirica Conference (LiveKit)'
  const liveLabelText =
    plan.maxOnlineSessions === null
      ? 'unlimited live classes (Zoom / Google Meet)'
      : `${plan.maxOnlineSessions} online live classes`
  const liveLabelHtml =
    plan.maxOnlineSessions === null
      ? 'Unlimited live classes (Zoom / Google Meet)'
      : `${plan.maxOnlineSessions} online classes`

  const roomUrl = `${deps.appBaseUrl(env)}/app/teacher/room`
  const startLabel = formatCairoDate(opts.startedAt)
  const endLabel = formatCairoDate(opts.expiresAt)
  const amountLabel = formatEgpMinor(opts.amountMinor)
  const qualityLabel =
    mode === 'external'
      ? plan.maxVideoQuality === '1080p'
        ? 'R2 uploads up to 1080p Full HD (Zoom/Meet native)'
        : 'R2 uploads up to 720p HD (Zoom/Meet native)'
      : plan.maxVideoQuality === '1080p'
        ? 'Up to 1080p Full HD'
        : 'Up to 720p HD (plan cap)'

  const safeName = deps.escapeHtml(opts.teacherName)
  const safePlan = deps.escapeHtml(plan.label)
  const safeMode = deps.escapeHtml(modeLabel)
  const safeStudents = deps.escapeHtml(`${plan.maxStudents} students (${plan.studentTierLabel})`)
  const safeAmount = deps.escapeHtml(amountLabel)
  const safeCode = deps.escapeHtml(opts.code)
  const safeStart = deps.escapeHtml(startLabel)
  const safeEnd = deps.escapeHtml(endLabel)
  const safeQuality = deps.escapeHtml(qualityLabel)
  const safeSession = opts.igcseSessionLabel ? deps.escapeHtml(opts.igcseSessionLabel) : null

  const subject = opts.isRenewal
    ? `Empirica Subscription Confirmation — ${plan.label} Renewed`
    : `Empirica Subscription Confirmation — Your ${plan.label} Teacher Room is Active`

  const bonusText =
    opts.bonusTrialDays > 0
      ? `\nUnused Free Trial Rollover: +${opts.bonusTrialDays} day(s) added onto your plan`
      : ''
  const sessionText = opts.igcseSessionLabel ? `\nIGCSE Session: ${opts.igcseSessionLabel}` : ''

  const text =
    `Welcome to Empirica, ${opts.teacherName}!\n\n` +
    `Your ${plan.label} subscription (${modeLabel} · ${plan.studentTierLabel} · ${amountLabel}) has been confirmed by an administrator and your Teacher Room is now active.\n\n` +
    `Subscription Summary:\n` +
    `- Plan: ${plan.label}${opts.isRenewal ? ' (Renewal)' : ''}\n` +
    `- Conference Mode: ${modeLabel}\n` +
    `- Student Capacity: Up to ${plan.maxStudents} students (${plan.studentTierLabel})\n` +
    `- Reference Code: ${opts.code}\n` +
    `- Active Period: ${startLabel} → ${endLabel}${bonusText}${sessionText}\n` +
    `- Video Quality: ${qualityLabel}\n` +
    `- Included Allowances: ${plan.maxCourses} courses, ${plan.maxLessons} recorded lessons (${plan.maxStorageGb} GB R2), ${liveLabelText}, ${plan.maxBoardSessions} board sessions\n\n` +
    `Open your Teacher Room: ${roomUrl}\n\n` +
    `— The Empirica Team`

  const bonusRowHtml =
    opts.bonusTrialDays > 0
      ? `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Trial rollover</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">+${opts.bonusTrialDays} remaining trial day${opts.bonusTrialDays === 1 ? '' : 's'} added</td></tr>`
      : ''
  const sessionRowHtml = safeSession
    ? `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">IGCSE session</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeSession}</td></tr>`
    : ''

  const html =
    `<div style="background:#f5efe6;padding:32px 16px;font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#2c2119;">` +
    `<div style="max-width:580px;margin:0 auto;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:16px;overflow:hidden;">` +
    `<div style="padding:28px 28px 20px;border-bottom:1px solid #e4d9c9;background:linear-gradient(135deg,#fdfaf5 0%,#efe3d3 100%);">` +
    `<p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#8a6242;">Empirica · Teacher Room Subscription</p>` +
    `<h1 style="margin:0;font-family:Fraunces,Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;font-weight:600;color:#2c2119;">Welcome to Empirica</h1>` +
    `<p style="margin:10px 0 0;font-size:14.5px;line-height:1.6;color:#6e5b4e;">Hello <strong style="color:#2c2119;">${safeName}</strong>, your <strong style="color:#2c2119;">${safePlan}</strong> subscription is confirmed and your Teacher Room is ready for your students.</p>` +
    `</div>` +
    `<div style="padding:24px 28px;">` +
    `<table style="width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.55;">` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;width:155px;vertical-align:top;">Plan tier</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safePlan}${opts.isRenewal ? ' (Renewed)' : ''}</td></tr>` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Conference mode</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeMode}</td></tr>` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Student capacity</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeStudents}</td></tr>` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Amount paid</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeAmount} · <code style="font-family:monospace;background:#efe3d3;padding:2px 6px;border-radius:5px;color:#2c2119;">${safeCode}</code></td></tr>` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Access window</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeStart} &rarr; ${safeEnd}</td></tr>` +
    bonusRowHtml +
    sessionRowHtml +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Video quality</td><td style="padding:6px 0;color:#2c2119;font-weight:600;">${safeQuality}</td></tr>` +
    `<tr><td style="padding:6px 14px 6px 0;color:#6e5b4e;vertical-align:top;">Allowances</td><td style="padding:6px 0;color:#2c2119;">${plan.maxCourses} courses &middot; ${plan.maxLessons} recorded lessons (${plan.maxStorageGb} GB R2) &middot; ${liveLabelHtml} &middot; ${plan.maxBoardSessions} board sessions</td></tr>` +
    `</table>` +
    `<div style="margin:26px 0 14px;">` +
    `<a href="${roomUrl}" style="display:inline-block;background:#8a6242;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 24px;border-radius:10px;">Open Your Teacher Room</a>` +
    `</div>` +
    `<p style="margin:18px 0 0;font-size:12px;line-height:1.55;color:#6e5b4e;border-top:1px solid #e4d9c9;padding-top:14px;">Thank you for teaching on Empirica. Keep this email for your records alongside your InstaPay receipt.</p>` +
    `</div></div></div>`

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
        text,
        html,
      }),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      console.error('Resend room welcome email failed:', res.status, errText.slice(0, 300))
      const sandboxHint =
        /onboarding@resend\.dev/i.test(from) && (res.status === 403 || res.status === 422)
          ? 'Resend onboarding mode only delivers to your verified Resend email until a custom domain is connected.'
          : `Resend returned HTTP ${res.status}.`
      return { sent: false, note: sandboxHint }
    }
    return { sent: true, note: null }
  } catch (err) {
    console.error('Resend room welcome email threw:', err)
    return { sent: false, note: 'Network error contacting Resend.' }
  }
}

function formatPaymentJson(
  row: RoomPaymentRow,
  hasProof: boolean,
  senderNumber: string | null = null,
) {
  const mode = normalizeConferenceMode(row.conference_mode)
  const tierKey = row.plan_key === 'free' ? 'free' : normalizeStudentTier(row.student_tier)
  const plan = PLAN_ORDER.includes(row.plan_key)
    ? calculatePlanQuote(row.plan_key, tierKey, mode)
    : null
  return {
    id: row.id,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    teacherEmail: row.teacher_email,
    planKey: row.plan_key,
    conferenceMode: mode,
    planLabel: plan?.label ?? row.plan_key,
    planTagline: plan?.tagline ?? '',
    studentTier: row.plan_key === 'free' ? 'free' : tierKey,
    studentTierLabel: plan?.studentTierLabel ?? '1–15 Students',
    maxStudents: row.max_students ?? plan?.maxStudents ?? 15,
    maxCourses: plan?.maxCourses ?? 0,
    maxLessons: plan?.maxLessons ?? 0,
    maxStorageGb: plan?.maxStorageGb ?? 0,
    maxOnlineSessions: plan ? plan.maxOnlineSessions : 0,
    maxBoardSessions: plan?.maxBoardSessions ?? 0,
    maxVideoQuality: plan?.maxVideoQuality ?? '720p',
    isRenewal: row.is_renewal === 1,
    baseDays: row.base_days,
    bonusTrialDays: row.bonus_trial_days,
    targetExpiresAt: row.target_expires_at,
    igcseSessionLabel: row.igcse_session_label,
    amountMinor: row.amount_minor,
    amountEgp: Math.round(row.amount_minor / 100),
    amountLabel: formatEgpMinor(row.amount_minor),
    code: row.code,
    status: row.status,
    submittedAt: row.submitted_at,
    confirmedAt: row.confirmed_at,
    rejectedAt: row.rejected_at,
    rejectReason: row.reject_reason,
    activatedStartedAt: row.activated_started_at,
    activatedExpiresAt: row.activated_expires_at,
    welcomeEmailSent: row.welcome_email_sent === 1,
    hasProof,
    senderNumber,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function missingRoomPaymentTablesResponse(
  deps: Pick<RoomSubDeps, 'env' | 'json'>,
): Promise<Response | null> {
  try {
    await deps.env.DB.prepare('SELECT 1 FROM room_plan_payments LIMIT 1').first()
    return null
  } catch {
    return deps.json(
      {
        error:
          'Room subscription tables are not initialized yet. Run `npm run db:migrate:room-plans` first.',
      },
      503,
    )
  }
}

export async function handleTeacherRoomSubscriptionRoute(
  deps: RoomSubDeps,
  room: RoomTeacherRow,
): Promise<Response | null> {
  const { request, env, path, method, user, json } = deps

  // Choose or renew a room plan (supports conferenceMode: empirica | external & studentTier)
  if (path === '/api/teacher/room/plan' && method === 'POST') {
    const body = await deps.readJson<{
      plan?: string
      studentTier?: string
      conferenceMode?: string
    }>(request)
    if (!body.plan || !PLAN_ORDER.includes(body.plan)) {
      return json({ error: 'Unknown plan.' }, 400)
    }
    const requestedMode = normalizeConferenceMode(body.conferenceMode ?? room.conference_mode)
    const requestedTier =
      body.plan === 'free'
        ? 's15'
        : normalizeStudentTier(body.studentTier || room.student_tier)
    if (body.plan !== 'free' && body.studentTier && !(STUDENT_TIERS as Record<string, any>)[body.studentTier]) {
      return json({ error: 'Unknown student range.' }, 400)
    }
    const p = calculatePlanQuote(body.plan, requestedTier, requestedMode)

    const now = Date.now()
    const currentExpiresAt = effectivePlanExpiresAt(
      room.plan,
      room.plan_started_at,
      room.plan_expires_at,
    )

    if (p.key === 'free') {
      if (room.plan_started_at) {
        return json(
          { error: 'Your free trial has already been used. Pick a paid plan to continue.' },
          409,
        )
      }
      const expiresAt = now + p.days * 86_400_000
      await env.DB.prepare(
        `UPDATE teachers
         SET plan = 'free', conference_mode = ?1, student_tier = 's15', plan_started_at = ?2, plan_expires_at = ?3, room_status = 'active'
         WHERE id = ?4`,
      )
        .bind(requestedMode, now, expiresAt, room.id)
        .run()
      await env.DB.prepare(
        `INSERT INTO teacher_plan_history (teacher_id, plan, conference_mode, student_tier, started_at, expires_at, created_at)
         VALUES (?1, 'free', ?2, 's15', ?3, ?4, ?5)`,
      )
        .bind(room.id, requestedMode, now, expiresAt, now)
        .run()
      return json({
        ok: true,
        plan: 'free',
        conferenceMode: requestedMode,
        studentTier: 's15',
        maxStudents: p.maxStudents,
        pending: false,
        expiresAt,
      })
    }

    // Prevent downgrading to a student range smaller than current enrolled roster.
    const enrolledRow = await env.DB.prepare(
      `SELECT COUNT(DISTINCT e.user_id) AS n
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       WHERE c.teacher_id = ?1`,
    )
      .bind(room.id)
      .first<{ n: number }>()
    const enrolledStudents = enrolledRow?.n ?? 0
    if (enrolledStudents > p.maxStudents) {
      return json(
        {
          error: `You currently have ${enrolledStudents} enrolled students, which exceeds the ${p.studentTierLabel} cap (${p.maxStudents}). Choose a larger student range.`,
        },
        409,
      )
    }

    const tableErr = await missingRoomPaymentTablesResponse(deps)
    if (tableErr) return tableErr

    const preview = computePlanActivation({
      planKey: p.key,
      studentTier: requestedTier,
      conferenceMode: requestedMode,
      now,
      currentPlanKey: room.plan,
      currentExpiresAt,
      currentRoomStatus: room.room_status,
    })

    const amountMinor = Math.round(p.priceEgp * 100)

    // Reuse an existing unpaid checkout for the exact same plan rather than duplicating rows.
    const existingOpen = await env.DB.prepare(
      `SELECT * FROM room_plan_payments
       WHERE teacher_id = ?1 AND plan_key = ?2 AND status = 'awaiting_payment'
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(room.id, p.key)
      .first<RoomPaymentRow>()

    if (existingOpen) {
      await env.DB.prepare(
        `UPDATE room_plan_payments
         SET conference_mode = ?1, student_tier = ?2, max_students = ?3, is_renewal = ?4, base_days = ?5,
             bonus_trial_days = ?6, bonus_trial_ms = ?7, target_expires_at = ?8,
             igcse_session_label = ?9, amount_minor = ?10, updated_at = ?11
         WHERE id = ?12`,
      )
        .bind(
          requestedMode,
          requestedTier,
          p.maxStudents,
          preview.isRenewal ? 1 : 0,
          preview.baseDays,
          preview.bonusTrialDays,
          preview.bonusTrialMs,
          preview.targetExpiresAt,
          preview.igcseSessionLabel,
          amountMinor,
          now,
          existingOpen.id,
        )
        .run()

      return json({
        ok: true,
        plan: p.key,
        conferenceMode: requestedMode,
        studentTier: requestedTier,
        maxStudents: p.maxStudents,
        amountEgp: p.priceEgp,
        pending: true,
        paymentId: existingOpen.id,
        code: existingOpen.code,
        isRenewal: preview.isRenewal,
        bonusTrialDays: preview.bonusTrialDays,
        targetExpiresAt: preview.targetExpiresAt,
      })
    }

    const code = await nextUniqueRoomPaymentCode(env)
    const inserted = await env.DB.prepare(
      `INSERT INTO room_plan_payments (
         teacher_id, user_id, teacher_name, teacher_email, plan_key, conference_mode, student_tier, max_students,
         is_renewal, base_days, bonus_trial_days, bonus_trial_ms, target_expires_at,
         igcse_session_label, amount_minor, code, status, created_at, updated_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'awaiting_payment', ?17, ?17)`,
    )
      .bind(
        room.id,
        user.id,
        room.name,
        user.email,
        p.key,
        requestedMode,
        requestedTier,
        p.maxStudents,
        preview.isRenewal ? 1 : 0,
        preview.baseDays,
        preview.bonusTrialDays,
        preview.bonusTrialMs,
        preview.targetExpiresAt,
        preview.igcseSessionLabel,
        amountMinor,
        code,
        now,
      )
      .run()

    const paymentId = Number(inserted.meta.last_row_id)
    return json({
      ok: true,
      plan: p.key,
      conferenceMode: requestedMode,
      studentTier: requestedTier,
      maxStudents: p.maxStudents,
      amountEgp: p.priceEgp,
      pending: true,
      paymentId,
      code,
      isRenewal: preview.isRenewal,
      bonusTrialDays: preview.bonusTrialDays,
      targetExpiresAt: preview.targetExpiresAt,
    })
  }

  // List teacher's own room subscription payments
  if (path === '/api/teacher/room/payments' && method === 'GET') {
    try {
      const { results } = await env.DB.prepare(
        `SELECT rp.*,
                (SELECT 1 FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS has_proof,
                (SELECT pp.sender_number FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS sender_number
         FROM room_plan_payments rp
         WHERE rp.teacher_id = ?1
         ORDER BY rp.created_at DESC
         LIMIT 25`,
      )
        .bind(room.id)
        .all<RoomPaymentRow & { has_proof: number | null; sender_number: string | null }>()
      return json(
        (results || []).map((r) =>
          formatPaymentJson(r, r.has_proof === 1, r.sender_number ?? null),
        ),
      )
    } catch {
      return json([])
    }
  }

  const singleMatch = path.match(/^\/api\/teacher\/room\/payments\/(\d+)$/)
  if (singleMatch && method === 'GET') {
    const id = Number(singleMatch[1])
    const row = await env.DB.prepare('SELECT * FROM room_plan_payments WHERE id = ?1')
      .bind(id)
      .first<RoomPaymentRow>()
    if (!row || (row.teacher_id !== room.id && user.is_admin !== 1)) {
      return json({ error: 'Subscription payment not found.' }, 404)
    }
    const proof = await env.DB.prepare(
      'SELECT sender_number FROM room_plan_payment_proofs WHERE payment_id = ?1',
    )
      .bind(row.id)
      .first<{ sender_number: string | null }>()

    // Provide a fresh live preview for pending/awaiting payments so exact
    // remaining trial days & IGCSE end dates reflect live time cleanly.
    let livePreview: ReturnType<typeof computePlanActivation> | null = null
    if (['awaiting_payment', 'submitted', 'rejected'].includes(row.status)) {
      try {
        livePreview = computePlanActivation({
          planKey: row.plan_key,
          studentTier: row.student_tier ?? room.student_tier ?? 's15',
          now: Date.now(),
          currentPlanKey: room.plan,
          currentExpiresAt: effectivePlanExpiresAt(
            room.plan,
            room.plan_started_at,
            room.plan_expires_at,
          ),
          currentRoomStatus: room.room_status,
        })
      } catch {
        livePreview = null
      }
    }

    return json({
      ...formatPaymentJson(row, !!proof, proof?.sender_number ?? null),
      canPay:
        row.teacher_id === room.id &&
        ['awaiting_payment', 'rejected'].includes(row.status),
      livePreview,
    })
  }

  // Secured backend-only InstaPay redirect (link never leaves server JSON/HTML/logs)
  const instapayMatch = path.match(/^\/api\/teacher\/room\/payments\/(\d+)\/instapay$/)
  if (instapayMatch && method === 'GET') {
    const id = Number(instapayMatch[1])
    const row = await env.DB.prepare('SELECT * FROM room_plan_payments WHERE id = ?1')
      .bind(id)
      .first<RoomPaymentRow>()
    if (!row || row.teacher_id !== room.id) {
      return json({ error: 'Subscription payment not found.' }, 404)
    }
    if (!['awaiting_payment', 'rejected'].includes(row.status)) {
      return json({ error: 'This subscription payment is already submitted or confirmed.' }, 409)
    }
    if (!(await deps.checkRate(env, `room-pay:instapay:user:${user.id}`, 60, 60 * 60 * 1000))) {
      return json({ error: 'Too many InstaPay opens. Please wait a bit.' }, 429)
    }

    const linkResult = await resolvePlatformInstapayLink(env, deps.decryptAtRest)
    if (linkResult.ok === false) return json({ error: linkResult.error }, 503)

    console.log(`Room InstaPay redirect: roomPayment=${row.id} teacher=${room.id}`)
    const headers = new Headers(deps.securityHeaders)
    headers.set('Location', linkResult.value)
    headers.set('cache-control', 'no-store')
    headers.set('referrer-policy', 'no-referrer')
    return new Response(null, { status: 302, headers })
  }

  // Upload InstaPay screenshot proof & record pending ledger entry
  const proofMatch = path.match(/^\/api\/teacher\/room\/payments\/(\d+)\/proof$/)
  if (proofMatch && method === 'POST') {
    const id = Number(proofMatch[1])
    const row = await env.DB.prepare('SELECT * FROM room_plan_payments WHERE id = ?1')
      .bind(id)
      .first<RoomPaymentRow>()
    if (!row || row.teacher_id !== room.id) {
      return json({ error: 'Subscription payment not found.' }, 404)
    }
    if (!['awaiting_payment', 'rejected', 'submitted'].includes(row.status)) {
      return json({ error: 'This subscription payment has already been settled.' }, 409)
    }
    if (!(await deps.checkRate(env, `room-pay:proof:user:${user.id}`, 20, 60 * 60 * 1000))) {
      return json({ error: 'Too many proof uploads. Please wait before trying again.' }, 429)
    }

    const body = await deps.readJson<{ image?: unknown; senderNumber?: unknown }>(request)
    const sender = validateSenderNumber(body.senderNumber)
    if (sender.ok !== true) {
      return json({ error: sender.error || 'Enter the phone number you transferred from.' }, 400)
    }
    const senderNumber = sender.value
    const proof = deps.parsePaymentProof(body.image)
    if ('error' in proof) return json({ error: proof.error }, 400)

    const now = Date.now()
    const targetMode = normalizeConferenceMode(row.conference_mode)
    const plan = calculatePlanQuote(row.plan_key, row.student_tier ?? 's15', targetMode)
    let ledgerRef = row.ledger_ref
    if (!ledgerRef) {
      try {
        const rec = await recordLedger(env, {
          kind: 'plan_payment',
          amountMinor: row.amount_minor,
          from: { type: 'teacher', id: room.id, label: room.name },
          to: { type: 'platform', label: 'Empirica' },
          method: 'instapay',
          status: 'pending',
          source: { type: 'room_plan_payment', id: row.id },
          reference: row.code,
          teacherId: room.id,
          note: `${plan.label} room plan (${targetMode} · ${plan.studentTierLabel})${row.is_renewal ? ' · renewal' : ''}`,
          occurredAt: now,
          createdBy: user.id,
        })
        ledgerRef = rec.ref
      } catch (err) {
        console.error('Could not record room plan ledger entry:', err)
        return json({ error: 'Could not record the payment ledger entry. Please try again.' }, 500)
      }
    }

    await env.DB.prepare(
      `INSERT INTO room_plan_payment_proofs (payment_id, image, mime, size, sender_number, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (payment_id) DO UPDATE SET
         image = ?2, mime = ?3, size = ?4, sender_number = ?5, created_at = ?6`,
    )
      .bind(row.id, proof.dataUrl, proof.mime, proof.size, senderNumber, now)
      .run()

    const updated = await env.DB.prepare(
      `UPDATE room_plan_payments
       SET status = 'submitted', submitted_at = ?1, ledger_ref = ?2, updated_at = ?1
       WHERE id = ?3 AND status IN ('awaiting_payment', 'rejected', 'submitted')`,
    )
      .bind(now, ledgerRef, row.id)
      .run()

    if (!updated.meta.changes) {
      return json({ error: 'The payment status changed meanwhile. Reload and try again.' }, 409)
    }

    // Notify admins cleanly in-app
    try {
      const { results: admins } = await env.DB.prepare(
        'SELECT id FROM users WHERE is_admin = 1 LIMIT 20',
      ).all<{ id: string }>()
      const title = `Room plan payment submitted · ${room.name}`
      const msg = `${plan?.label ?? row.plan_key} · ${formatEgpMinor(row.amount_minor)} · code ${row.code} · from ${senderNumber}`
      for (const a of admins || []) {
        await deps.createNotification(env, a.id, 'room_plan_submitted', title, msg, '/requests', now)
      }
    } catch (err) {
      console.error('Could not notify admins of room plan proof:', err)
    }

    return json({ ok: true, status: 'submitted', submittedAt: now, senderNumber })
  }

  if (path === '/api/teacher/room/welcome-seen' && method === 'POST') {
    try {
      await env.DB.prepare(
        'UPDATE teachers SET welcome_seen_started_at = plan_started_at WHERE id = ?1',
      )
        .bind(room.id)
        .run()
    } catch {
      // Safe fallback before optional column migration runs
    }
    return json({ ok: true })
  }

  return null
}

export async function handleAdminRoomSubscriptionRoute(
  deps: RoomSubDeps,
): Promise<Response | null> {
  const { env, path, method, user, json } = deps

  if (path === '/api/admin/room-payments' && method === 'GET') {
    const search = new URL(deps.request.url).searchParams
    const filterStatus = deps.clean(search.get('status'), 32)
    const rawTeacherId = Number(search.get('teacherId'))
    const filterTeacherId = Number.isSafeInteger(rawTeacherId) && rawTeacherId > 0 ? rawTeacherId : null
    try {
      const clauses: string[] = []
      const params: Array<string | number> = []
      if (filterStatus === 'pending') {
        clauses.push("rp.status IN ('submitted', 'awaiting_payment')")
      } else if (filterStatus === 'done') {
        clauses.push("rp.status IN ('confirmed', 'rejected')")
      } else if (filterStatus && filterStatus !== 'all') {
        params.push(filterStatus)
        clauses.push(`rp.status = ?${params.length}`)
      }
      if (filterTeacherId) {
        params.push(filterTeacherId)
        clauses.push(`rp.teacher_id = ?${params.length}`)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      const stmt = env.DB.prepare(
        `SELECT rp.*,
                t.plan AS current_plan,
                t.student_tier AS current_student_tier,
                t.plan_started_at AS current_plan_started_at,
                t.plan_expires_at AS current_plan_expires_at,
                t.room_status AS current_room_status,
                (SELECT 1 FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS has_proof,
                (SELECT pp.sender_number FROM room_plan_payment_proofs pp WHERE pp.payment_id = rp.id) AS sender_number
         FROM room_plan_payments rp
         LEFT JOIN teachers t ON t.id = rp.teacher_id
         ${where}
         ORDER BY
           CASE rp.status
             WHEN 'submitted' THEN 0
             WHEN 'awaiting_payment' THEN 1
             WHEN 'rejected' THEN 2
             ELSE 3
           END,
           COALESCE(rp.submitted_at, rp.confirmed_at, rp.created_at) DESC
         LIMIT 250`,
      )
      const { results } = await (params.length > 0 ? stmt.bind(...params) : stmt).all<
        RoomPaymentRow & {
          current_plan: string | null
          current_student_tier: string | null
          current_plan_started_at: number | null
          current_plan_expires_at: number | null
          current_room_status: string | null
          has_proof: number | null
          sender_number: string | null
        }
      >()

      return json(
        (results || []).map((r) => ({
          ...formatPaymentJson(r, r.has_proof === 1, r.sender_number ?? null),
          teacherCurrentPlan: r.current_plan,
          teacherCurrentStudentTier: r.current_student_tier ?? 's15',
          teacherCurrentExpiresAt: effectivePlanExpiresAt(
            r.current_plan,
            r.current_plan_started_at,
            r.current_plan_expires_at,
          ),
          teacherCurrentRoomStatus: r.current_room_status,
        })),
      )
    } catch {
      return json([])
    }
  }

  const adminProofMatch = path.match(/^\/api\/admin\/room-payments\/(\d+)\/proof$/)
  if (adminProofMatch && method === 'GET') {
    const id = Number(adminProofMatch[1])
    const proof = await env.DB.prepare(
      'SELECT image, mime FROM room_plan_payment_proofs WHERE payment_id = ?1',
    )
      .bind(id)
      .first<{ image: string; mime: string }>()
    if (!proof) return json({ error: 'No payment screenshot uploaded.' }, 404)
    const decoded = deps.proofBytesFromDataUrl(proof.image, proof.mime)
    if (!decoded) return json({ error: 'Payment screenshot unavailable.' }, 404)
    return new Response(decoded.body, {
      headers: {
        'content-type': proof.mime,
        'content-security-policy': "default-src 'none'",
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-disposition': `inline; filename="room-payment-${id}.${decoded.ext}"`,
      },
    })
  }

  const confirmMatch = path.match(/^\/api\/admin\/room-payments\/(\d+)\/confirm$/)
  if (confirmMatch && method === 'POST') {
    const id = Number(confirmMatch[1])
    const row = await env.DB.prepare('SELECT * FROM room_plan_payments WHERE id = ?1')
      .bind(id)
      .first<RoomPaymentRow>()
    if (!row) return json({ error: 'Subscription payment not found.' }, 404)
    if (row.status === 'confirmed') {
      return json({ error: 'This subscription payment has already been confirmed.' }, 409)
    }
    if (row.status !== 'submitted') {
      return json(
        { error: 'Confirm only after the teacher has uploaded an InstaPay payment screenshot.' },
        409,
      )
    }

    const teacher = await env.DB.prepare(
      'SELECT id, user_id, name, plan, conference_mode, student_tier, plan_started_at, plan_expires_at, room_status FROM teachers WHERE id = ?1',
    )
      .bind(row.teacher_id)
      .first<RoomTeacherRow>()
    if (!teacher) return json({ error: 'Teacher room not found.' }, 404)

    const now = Date.now()
    const targetMode = normalizeConferenceMode(row.conference_mode ?? teacher.conference_mode)
    const targetTier = normalizeStudentTier(row.student_tier ?? teacher.student_tier)
    const plan = calculatePlanQuote(row.plan_key, targetTier, targetMode)
    const currentExpiresAt = effectivePlanExpiresAt(
      teacher.plan,
      teacher.plan_started_at,
      teacher.plan_expires_at,
    )
    const activation = computePlanActivation({
      planKey: row.plan_key,
      studentTier: targetTier,
      conferenceMode: targetMode,
      now,
      currentPlanKey: teacher.plan,
      currentExpiresAt,
      currentRoomStatus: teacher.room_status,
    })

    // Transition ledger entry first (pending -> confirmed)
    if (row.ledger_ref) {
      const res = await setLedgerStatus(
        env,
        { source: { type: 'room_plan_payment', id: row.id }, kind: 'plan_payment' },
        'confirmed',
        user.id,
        'Confirmed by admin',
      )
      if (res.ok === false) {
        return json({ error: res.error }, 409)
      }
    } else {
      await recordLedger(env, {
        kind: 'plan_payment',
        amountMinor: row.amount_minor,
        from: { type: 'teacher', id: teacher.id, label: teacher.name },
        to: { type: 'platform', label: 'Empirica' },
        method: 'instapay',
        status: 'confirmed',
        source: { type: 'room_plan_payment', id: row.id },
        reference: row.code,
        teacherId: teacher.id,
        note: `${plan.label} room plan (${targetMode} · ${plan.studentTierLabel})`,
        occurredAt: now,
        createdBy: user.id,
      })
    }

    // Atomically lock status transition before activating room
    const updatedPayment = await env.DB.prepare(
      `UPDATE room_plan_payments
       SET status = 'confirmed',
           confirmed_at = ?1,
           confirmed_by = ?2,
           activated_started_at = ?3,
           activated_expires_at = ?4,
           bonus_trial_days = ?5,
           bonus_trial_ms = ?6,
           is_renewal = ?7,
           igcse_session_label = ?8,
           updated_at = ?1
       WHERE id = ?9 AND status = 'submitted'`,
    )
      .bind(
        now,
        user.id,
        now,
        activation.targetExpiresAt,
        activation.bonusTrialDays,
        activation.bonusTrialMs,
        activation.isRenewal ? 1 : 0,
        activation.igcseSessionLabel,
        row.id,
      )
      .run()

    if (!updatedPayment.meta.changes) {
      return json({ error: 'Payment status changed meanwhile. Please reload.' }, 409)
    }

    await env.DB.prepare(
      `UPDATE teachers
       SET plan = ?1, conference_mode = ?2, student_tier = ?3, plan_started_at = ?4, plan_expires_at = ?5, room_status = 'active'
       WHERE id = ?6`,
    )
      .bind(row.plan_key, targetMode, targetTier, now, activation.targetExpiresAt, teacher.id)
      .run()

    await env.DB.prepare(
      `INSERT INTO teacher_plan_history (teacher_id, plan, conference_mode, student_tier, started_at, expires_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
      .bind(teacher.id, row.plan_key, targetMode, targetTier, now, activation.targetExpiresAt, now)
      .run()

    const recipientRow = teacher.user_id
      ? await env.DB.prepare('SELECT email FROM users WHERE id = ?1')
          .bind(teacher.user_id)
          .first<{ email: string }>()
      : null
    const toEmail = recipientRow?.email || row.teacher_email

    const emailResult = await sendTeacherWelcomeSubscriptionEmail(env, deps, {
      to: toEmail,
      teacherName: teacher.name || row.teacher_name,
      planKey: row.plan_key,
      conferenceMode: targetMode,
      studentTier: targetTier,
      isRenewal: activation.isRenewal,
      amountMinor: row.amount_minor,
      code: row.code,
      startedAt: now,
      expiresAt: activation.targetExpiresAt,
      bonusTrialDays: activation.bonusTrialDays,
      igcseSessionLabel: activation.igcseSessionLabel,
    })

    if (emailResult.sent) {
      await env.DB.prepare(
        'UPDATE room_plan_payments SET welcome_email_sent = 1, updated_at = ?1 WHERE id = ?2',
      )
        .bind(Date.now(), row.id)
        .run()
      try {
        await env.DB.prepare(
          `INSERT INTO room_usage_logs (teacher_id, kind, note, created_at)
           VALUES (?1, 'email_sent', ?2, ?3)`,
        )
          .bind(teacher.id, `Welcome email (${row.code})`, Date.now())
          .run()
      } catch {
        // Non-blocking audit log
      }
    }

    if (teacher.user_id) {
      const endDate = formatCairoDate(activation.targetExpiresAt)
      await deps.createNotification(
        env,
        teacher.user_id,
        'room_plan_confirmed',
        `Welcome to Empirica · ${plan?.label ?? row.plan_key} active`,
        `Your subscription (${row.code}) is confirmed until ${endDate}.`,
        '/teacher/room',
        now,
      )
    }

    await deps.auditAdmin(
      env,
      user.id,
      'room_payment.confirm',
      String(row.id),
      `${row.plan_key} for teacher ${teacher.id} (${row.code})`,
    )

    return json({
      ok: true,
      studentTier: targetTier,
      maxStudents: plan.maxStudents,
      activatedStartedAt: now,
      activatedExpiresAt: activation.targetExpiresAt,
      bonusTrialDays: activation.bonusTrialDays,
      emailSent: emailResult.sent,
      emailNote: emailResult.note,
    })
  }

  const rejectMatch = path.match(/^\/api\/admin\/room-payments\/(\d+)\/reject$/)
  if (rejectMatch && method === 'POST') {
    const id = Number(rejectMatch[1])
    const body = await deps.readJson<{ reason?: string }>(deps.request)
    const reason = deps.clean(body.reason, 400)
    if (!reason) return json({ error: 'Enter a rejection reason for the teacher.' }, 400)

    const row = await env.DB.prepare('SELECT * FROM room_plan_payments WHERE id = ?1')
      .bind(id)
      .first<RoomPaymentRow>()
    if (!row) return json({ error: 'Subscription payment not found.' }, 404)
    if (row.status !== 'submitted') {
      return json({ error: 'Only submitted payments can be rejected.' }, 409)
    }

    if (row.ledger_ref) {
      await setLedgerStatus(
        env,
        { source: { type: 'room_plan_payment', id: row.id }, kind: 'plan_payment' },
        'rejected' as LedgerStatus,
        user.id,
        reason,
      )
    }

    const now = Date.now()
    const updated = await env.DB.prepare(
      `UPDATE room_plan_payments
       SET status = 'rejected', rejected_at = ?1, rejected_by = ?2, reject_reason = ?3, updated_at = ?1
       WHERE id = ?4 AND status = 'submitted'`,
    )
      .bind(now, user.id, reason, row.id)
      .run()
    if (!updated.meta.changes) {
      return json({ error: 'Payment status changed meanwhile.' }, 409)
    }

    await deps.createNotification(
      env,
      row.user_id,
      'room_plan_rejected',
      `Room payment needs another screenshot · ${row.code}`,
      reason,
      `/teacher/room/pay/${row.id}`,
      now,
    )

    await deps.auditAdmin(env, user.id, 'room_payment.reject', String(row.id), reason)
    return json({ ok: true })
  }

  return null
}
