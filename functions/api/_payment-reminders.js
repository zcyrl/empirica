/**
 * Installment reminders, payment emails and the 12-month screenshot purge.
 *
 * Shared by the Pages API (lazy generation on dashboard/payment loads) and the
 * scheduled `jobs-worker/` (daily at 06:00). The `payment_reminders` primary key
 * makes every stage idempotent even when the two run at the same time.
 */

import {
  DAY_MS,
  formatCairoDate,
  formatEgpMinor,
  selectReminderStage,
} from './_payments.js'

const stageCopy = {
  due_3d: {
    title: 'Payment due in 3 days',
    lead: 'A course installment is due in 3 days.',
  },
  due_0d: {
    title: 'Payment due today',
    lead: 'A course installment is due today.',
  },
  overdue_7d: {
    title: 'Payment overdue',
    lead: 'A course installment is 7 days overdue. Your access stays open during the 14-day grace period.',
  },
  overdue_13d: {
    title: 'Last day before access locks',
    lead: 'A course installment is 13 days overdue. Course access locks tomorrow unless you submit payment.',
  },
  locked: {
    title: 'Course access locked',
    lead: 'A course installment is more than 14 days overdue, so that course is now locked.',
  },
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const personName = (row) =>
  row.display_name ||
  [row.first_name, row.last_name].filter(Boolean).join(' ') ||
  (row.email || '').split('@')[0] ||
  'Student'

const appBase = (env) =>
  (env.PAYMENTS_APP_URL || env.PUBLIC_APP_URL || 'https://empirica.pages.dev').replace(/\/+$/, '')

function emailConfigured(env) {
  const from = (env.EMAIL_FROM || '').trim()
  return Boolean(
    (env.RESEND_API_TOKEN || '').trim() && from && !/onboarding@resend\.dev/i.test(from),
  )
}

async function sendReminderEmail(env, row, stage) {
  if (!emailConfigured(env)) return false
  const copy = stageCopy[stage]
  if (!copy) return false

  const to = (row.email || '').trim()
  if (!to) return false
  const name = personName(row)
  const amount = formatEgpMinor(row.amount_minor)
  const due = formatCairoDate(row.due_at)
  const payUrl = `${appBase(env)}/app/pay/${row.id}`
  const subject = `${copy.title} · ${row.course_name}`.replace(/[\r\n]+/g, ' ').slice(0, 200)
  const text =
    `Hi ${name},\n\n${copy.lead}\n\n` +
    `Course: ${row.course_name}\n` +
    `Installment: ${row.installment_no} of ${row.installments}\n` +
    `Amount: ${amount}\n` +
    `Due: ${due}\n` +
    `Transaction code: ${row.code}\n\n` +
    `Open your checkout: ${payUrl}\n\n` +
    `Paste the transaction code in the Notes field in InstaPay so your teacher can match the payment.\n\n` +
    `— The Empirica team`

  const safeName = escapeHtml(name)
  const safeCourse = escapeHtml(row.course_name)
  const safeCode = escapeHtml(row.code)
  const html =
    `<div style="font-family:Inter,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px 20px;color:#2c2119;background:#fdfaf5;border:1px solid #e4d9c9;border-radius:12px;">` +
    `<h2 style="font-family:Georgia,serif;font-size:20px;margin:0 0 12px;">${escapeHtml(copy.title)}</h2>` +
    `<p style="font-size:14.5px;line-height:1.6;color:#6e5b4e;">Hi ${safeName}, ${escapeHtml(copy.lead)}</p>` +
    `<table style="font-size:14px;line-height:1.7;margin:16px 0;border-collapse:collapse;">` +
    `<tr><td style="padding:2px 14px 2px 0;color:#8a7868;">Course</td><td><strong>${safeCourse}</strong></td></tr>` +
    `<tr><td style="padding:2px 14px 2px 0;color:#8a7868;">Installment</td><td>${row.installment_no} of ${row.installments}</td></tr>` +
    `<tr><td style="padding:2px 14px 2px 0;color:#8a7868;">Amount</td><td><strong>${escapeHtml(amount)}</strong></td></tr>` +
    `<tr><td style="padding:2px 14px 2px 0;color:#8a7868;">Due</td><td>${escapeHtml(due)}</td></tr>` +
    `<tr><td style="padding:2px 14px 2px 0;color:#8a7868;">Code</td><td><code style="font-size:15px;letter-spacing:1px;">${safeCode}</code></td></tr>` +
    `</table>` +
    `<p style="font-size:13px;line-height:1.6;color:#6e5b4e;">Paste the transaction code in the <strong>Notes</strong> field in InstaPay so your teacher can match the payment.</p>` +
    `<p style="margin:22px 0;"><a href="${payUrl}" style="background:#8a6242;color:#fff;text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:600;display:inline-block;">Open checkout</a></p>` +
    `<p style="font-size:11.5px;line-height:1.5;color:#8a7868;">This is an automated payment reminder from Empirica.</p>` +
    `</div>`

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_TOKEN.trim()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM.trim(),
        to: [to],
        subject,
        text,
        html,
      }),
    })
    if (!res.ok) {
      console.error('Payment reminder email failed:', res.status, await res.text().catch(() => ''))
      return false
    }
    return true
  } catch (err) {
    console.error('Payment reminder email failed:', err)
    return false
  }
}

/**
 * Insert due reminders for one student, one teacher's students, or everyone
 * (the daily job). Each (payment, stage) is inserted once; only the winner of
 * the insert creates the notification/email.
 */
export async function scanPaymentReminders(env, filter = {}) {
  const now = Number.isFinite(filter.now) ? filter.now : Date.now()
  const userId = filter.userId || null
  const teacherId = Number.isFinite(filter.teacherId) ? filter.teacherId : null
  const limit = Math.min(Math.max(Number(filter.limit) || 200, 1), 500)

  const { results } = await env.DB.prepare(
    `SELECT cp.id, cp.user_id, cp.installment_no, cp.amount_minor, cp.due_at, cp.status, cp.code,
            pl.installments, c.name AS course_name,
            u.email, u.display_name, u.first_name, u.last_name
     FROM course_payments cp
     JOIN course_payment_plans pl ON pl.id = cp.plan_id
     JOIN courses c ON c.id = cp.course_id
     JOIN users u ON u.id = cp.user_id
     WHERE cp.status IN ('awaiting_payment', 'rejected')
       AND (?1 IS NULL OR cp.user_id = ?1)
       AND (?2 IS NULL OR cp.teacher_id = ?2)
       AND cp.due_at <= ?3
     ORDER BY cp.due_at ASC
     LIMIT ?4`,
  )
    .bind(userId, teacherId, now + 3 * DAY_MS, limit)
    .all()

  let sent = 0
  let emails = 0
  for (const row of results || []) {
    const { results: sentRows } = await env.DB.prepare(
      'SELECT stage FROM payment_reminders WHERE payment_id = ?1',
    )
      .bind(row.id)
      .all()
    const stage = selectReminderStage({
      dueAt: row.due_at,
      status: row.status,
      now,
      sentStages: (sentRows || []).map((r) => r.stage),
    })
    if (!stage) continue

    const claim = await env.DB.prepare(
      'INSERT OR IGNORE INTO payment_reminders (payment_id, stage, sent_at) VALUES (?1, ?2, ?3)',
    )
      .bind(row.id, stage, now)
      .run()
    if (!claim.meta.changes) continue // another scan sent it first

    const copy = stageCopy[stage]
    const amount = formatEgpMinor(row.amount_minor)
    const due = formatCairoDate(row.due_at)
    const body =
      `Installment ${row.installment_no} of ${row.installments} · ${row.course_name} · ` +
      `${amount} · due ${due} · code ${row.code}`
    await env.DB.prepare(
      `INSERT INTO notifications (user_id, type, title, body, link, read_at, created_at)
       VALUES (?1, 'payment_reminder', ?2, ?3, ?4, NULL, ?5)`,
    )
      .bind(row.user_id, copy.title, body, `/pay/${row.id}`, now)
      .run()
    sent++
    if (await sendReminderEmail(env, row, stage)) emails++
  }

  // Keep a little history in the worker logs without exposing anything private.
  return { sent, emails, scanned: results?.length ?? 0 }
}

/**
 * Delete screenshot images (and their sender phone numbers) 12 months after
 * the payment was confirmed (or waived). The payment row and the ledger stay
 * for accounting.
 */
export async function purgeConfirmedProofs(env, now = Date.now()) {
  const cutoff = now - 365 * DAY_MS
  const course = await env.DB.prepare(
    `DELETE FROM payment_proofs
     WHERE payment_id IN (
       SELECT id FROM course_payments
       WHERE status IN ('confirmed', 'refunded', 'waived')
         AND COALESCE(confirmed_at, waived_at) IS NOT NULL
         AND COALESCE(confirmed_at, waived_at) < ?1
     )`,
  )
    .bind(cutoff)
    .run()
  let roomChanges = 0
  try {
    const room = await env.DB.prepare(
      `DELETE FROM room_plan_payment_proofs
       WHERE payment_id IN (
         SELECT id FROM room_plan_payments
         WHERE status = 'confirmed'
           AND confirmed_at IS NOT NULL
           AND confirmed_at < ?1
       )`,
    )
      .bind(cutoff)
      .run()
    roomChanges = room.meta.changes ?? 0
  } catch {
    // Room subscription tables may not be migrated yet on older deployments.
  }
  return (course.meta.changes ?? 0) + roomChanges
}
