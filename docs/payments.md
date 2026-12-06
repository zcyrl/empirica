# InstaPay course payments, installments and reminders

Students pay teachers **directly** through InstaPay. Empirica creates a unique
transaction code per installment, keeps the screenshot proof private, and
records the money in the append-only ledger. Empirica is not a payment
processor and never holds the money.

## Flow

### Teacher

1. Open the teacher portal. With no saved link, a setup modal asks for the
   teacher's InstaPay payment link. **Later** is remembered for the browser
   session, but a banner stays on **Room & Plan** and the teacher overview.
2. The link is validated server-side (HTTPS, `ipn.eg` / `instapay.eg` or a
   subdomain, no credentials, no custom port, max 500 chars), encrypted with
   `TOKEN_ENC_KEY` and stored in `teachers.instapay_link_enc`.
3. Only a mask such as `ipn.eg/S/••••••/…a1b2` is ever returned. The full link
   is decrypted only for the checkout 302 redirect.
4. Paid courses cannot be created or sold until the link exists.
5. **Payments** (`/app/teacher/payments`) shows *To confirm* (oldest first,
   screenshot, amount, code, student, course, installment) and *History*
   (filters, search, totals, CSV). A per-student panel shows the plan and lets
   the teacher waive an installment with a reason.

### Student

1. On a paid course choose **Pay in full** or the course's installment count
   (1, 2 or 3). Only the full plan or the exact allowed installment count is
   accepted.
2. The server snapshots the price into `course_payment_plans`, creates every
   `course_payments` row with a unique `EMP-XXXX-XXXX` code and due dates
   (first due now, later ones every 14/30/60 days).
3. `/app/pay/:paymentId` shows the exact amount, course, teacher, installment
   `k of N`, due date and the transaction code with **Copy**.
4. **Pay with InstaPay** calls `GET /api/payments/:id/instapay`, which checks
   ownership/status and returns a `302` to the decrypted teacher link with
   `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
5. The student uploads the completed-transfer screenshot **and the phone number
   the transfer was sent from**. The screenshot is resized in the browser to
   ≤ 1600 px / ≤ 1.5 MB and checked again on the server by magic bytes. The
   number is required, normalised server-side and stored with the screenshot in
   `payment_proofs`; teachers and admins see it next to the proof so they can
   match the transfer. The payment becomes `submitted`.
6. A screenshot can be replaced while `submitted`, and resubmitted after a
   rejection (with a corrected sender number if needed). The screenshot and
   sender number are readable only by the paying student, that course's teacher
   and admins.

## Access rule (single source of truth)

`computeCourseAccess()` in `functions/api/_payments.js` is used by every
student course/lesson/video/homework/live-session/board access check through
`functions/api/_access.ts`.

Access requires:

1. installment 1 is `confirmed` or `waived`; and
2. no later installment is **more than 14 days past its due date** while it is
   not `submitted`, `confirmed` or `waived`.

A `submitted` payment **keeps access** beyond the grace period until the
teacher rejects it. When the rule locks, only that course locks — the account
stays signed in and other courses keep working. The UI links the student to the
locked installment's checkout with **Pay now**.

Free and legacy enrollments have no payment plan and keep the old behaviour.

## Reminders

Stages are sent once per installment by `payment_reminders` primary key:

| Stage | When |
| --- | --- |
| `due_3d` | 3 days before the due date |
| `due_0d` | on the due date |
| `overdue_7d` | 7 days after |
| `overdue_13d` | 13 days after (“last day” before access locks) |
| `locked` | 14 days after |

- **On read** is authoritative: the access rule is computed from payment rows,
  never from a scheduled job.
- **Lazily**: dashboard/payment endpoints call `scanPaymentReminders()` with
  the student or teacher filter. It inserts inbox notifications and, when
  configured, email reminders. Runs are idempotent.
- **Daily worker**: `jobs-worker/` runs at `0 6 * * *` (UTC), catches anything
  the lazy scan missed, and purges screenshots 12 months after confirmation.

## Data model

| Table | Purpose |
| --- | --- |
| `teachers.instapay_link_enc`, `instapay_updated_at` | Encrypted teacher payment link |
| `courses.installments`, `installment_interval_days`, `installment_amounts_minor` | 1–3 payments; equal/custom amounts; 14/30/60 days |
| `course_payment_plans` | Price/installment snapshot per enrollment |
| `course_payments` | One row per installment, unique transaction code, status |
| `payment_proofs` | Private screenshot data URL + MIME/size + sender phone number |
| `payment_reminders` | `(payment_id, stage)` idempotency |
| `notifications` | Inbox bell entries |

Payment statuses: `awaiting_payment`, `submitted`, `confirmed`, `rejected`,
`refunded`, `waived`. Financial rows deliberately have **no cascade** on user,
enrollment or course deletion; they are kept for accounting.

All amounts are integer piastres (`*_minor`). The teacher chooses either an
equal split or a custom schedule. Custom amounts must be whole EGP, at least
1 EGP each, and **add up exactly to the course price** — validated in the
teacher form and again on the server. The split is stored on the course as a
JSON array (`courses.installment_amounts_minor`) and snapshotted into
`course_payments` at enrollment. `splitInstallments()` remains the equal-split
fallback (12,000 / 3 → 4,000 each; 10,000 / 3 → 3,334 / 3,333 / 3,333).

## Ledger integration

On the first screenshot submission, `recordLedger()` writes a `pending`
`course_payment` entry from the student to the teacher, stores the returned
`ref` in `course_payments.ledger_ref`, and the admin Money dashboard sees it.

- Teacher confirms → `confirmed`
- Teacher rejects → `rejected`
- Teacher waives → `void` **only if the entry is still pending**
- Refund (when added) → `refunded`

A rejected payment that is resubmitted creates a **new** ledger attempt with
source type `course_payment_retry`; the rejected entry stays as history. If a
ledger call fails, the payment action fails loudly (except reminders/email).

`enrollments.price_paid` stays `0` for InstaPay plans so the legacy
**Import past payments** action cannot double-count them.

## Security

- Every new mutating endpoint keeps the global same-origin check and rate
  limiter. Extra limits: plan creation 20/hour, proof upload 20/hour, InstaPay
  redirect 60/hour, teacher link saves 10/hour.
- Authorisation returns **404** for another person's payment. Students see only
  their own rows; teachers only their courses; admins read-only support.
- The InstaPay link never appears in JSON, logs, errors, emails or bundles —
  only as the redirect `Location`.
- Screenshots: PNG/JPEG/WebP only, magic-byte checked, size-capped, served with
  `no-store`, `Content-Security-Policy: default-src 'none'`, `nosniff`.
- Sender phone numbers are validated server-side (8–15 digits, optional `+`),
  stored with the proof, and shown only to the paying student, that course's
  teacher and admins.
- Amounts are always recomputed from the server-side plan snapshot.
- Confirmation/rejection locks on `WHERE status = 'submitted'`; transaction
  codes are unique in the database.
- Email HTML escapes interpolated values; CSV cells beginning with `= + - @`
  are prefixed with `'`.

## Deploy (in order)

```bash
# 1. Schema
npm run db:migrate:payments:local
npm run db:migrate:installment-splits:local
npm run db:migrate:room-plans:local   # creates room_plan_payment_proofs
npm run db:migrate:payment-sender:local
npm run db:migrate:payments
npm run db:migrate:installment-splits
npm run db:migrate:room-plans
npm run db:migrate:payment-sender

# 2. Scheduled worker (must exist before the Pages deploy so cron reminders work)
npm run jobs:deploy

# 3. Pages
npm run build
npx wrangler pages deploy dist --project-name empirica
```

`npm run deploy` now runs board worker → jobs worker → build → Pages.

### Resend later

Email is skipped gracefully until configured. Once the domain is verified:

```bash
npx wrangler pages secret put RESEND_API_TOKEN --project-name empirica
npx wrangler pages secret put TOKEN_ENC_KEY      --project-name empirica   # 64 hex chars
npx wrangler secret put RESEND_API_TOKEN -c jobs-worker/wrangler.jsonc
npx wrangler secret put EMAIL_FROM       -c jobs-worker/wrangler.jsonc
```

Set `EMAIL_FROM` on Pages to a Resend-verified sender (for example
`Empirica <payments@yourdomain.com>`). `wrangler.jsonc` currently has the
`onboarding@resend.dev` placeholder; replace it in the Cloudflare dashboard or
as a secret.

### InstaPay logo

The official, unmodified logo is included at
`app/public/img/instapay-logo.png` (transparent background). The
`InstaPayLogo` component prefers the PNG and falls back to
`app/public/img/instapay-logo.svg`, then to a neat “InstaPay” text badge.
Do not redraw, recolour or hotlink the logo.

### Real link format

Before launch, check a real teacher link. The current UI accepts HTTPS hosts
`ipn.eg` and `instapay.eg` (and subdomains), which covers the documented
`https://ipn.eg/S/<handle>/instapay/<code>` shape. Extend
`INSTAPAY_ALLOWED_HOSTS` in `functions/api/_payments.js` and
`app/src/lib/payments.ts` if InstaPay adds a host.

## Local manual test

```bash
npm run board:dev          # optional
npx wrangler pages dev dist --port 8787
npm run dev --prefix app
```

1. Teacher saves a link; API responses afterwards contain only `masked`.
2. Create 12,000 EGP with 3 installments; the form shows 4,000 / 4,000 / 4,000.
3. Student enrolls in 3 installments, copies the code, clicks InstaPay (302),
   uploads a screenshot; teacher sees it in **To confirm**.
4. Confirm → student gets access and a notification; `ledger_entries` has a
   `course_payment` row with status `confirmed`.
5. Another student gets 404 on the payment and screenshot.
6. Move a due date back 15 days in local D1 to see the lock and reminders.
7. Run `npm test`, `npm run typecheck:api`, `npm run build`.
