# Prompt for opencode — InstaPay course payments, installments, reminders

Copy everything below the line into opencode, from the repository root.

---

You are working in the **Empirica** repository (IGCSE learning platform). Implement **InstaPay course payments** end to end: teacher InstaPay setup, student checkout with a unique transaction code, screenshot proof, teacher confirmation, inbox + email notifications, payment history, installment plans (up to 3 payments) with reminders and a 2-week grace period, and updated Terms of Service and Privacy Policy. Work carefully, keep the existing security posture, and test everything before you finish.

## 0. Ground rules

- Create and work on a branch: `git switch -c feat/instapay-payments` (start from the latest `main`).
- Read first: `README.md`, `CHANGELOG.md`, `docs/board-sessions.md`, `server/schema.sql`, `functions/api/[[route]].ts` (the whole API lives here), `functions/api/_http.js`, `functions/api/_rate-limit.js`, **`functions/api/_ledger.ts`**, `app/src/App.tsx`, `app/src/components/Sidebar.tsx`, `app/src/components/MobileNav.tsx`, `app/src/pages/Courses.tsx`, `app/src/pages/teacher/Room.tsx`, `app/src/components/CourseCreateForm.tsx`, `app/src/lib/imageUtils.ts`, `terms/index.html`, `privacy/index.html`.
- Stack: React 19 + Vite + TypeScript + Tailwind 4 (SPA under `/app`), Cloudflare Pages Functions (API under `/api`), Cloudflare D1 (SQLite), Durable Object worker in `board-worker/` (do not modify it). Follow the existing code style and the existing UI look (warm mocha theme tokens in `app/src/index.css`, `lucide-react` icons, `font-ui` text, rounded cards).
- Reuse existing helpers in the API: `json`, `readJson`, `clean`, `sameOrigin` (already enforced for every mutating request), `checkRate`, `userFromRequest`, `myTeacherRow`, `encryptAtRest` / `decryptAtRest` (AES-GCM with `TOKEN_ENC_KEY`), `auditAdmin`, the Resend email helpers (`sendWelcomeEmail` etc. show the pattern), `studentCodeForId`, `SAFE_DATA_IMAGE_RE`.
- **Money ledger (already built — use it, do not change it):** `functions/api/_ledger.ts` with `recordLedger`, `recordLedgerSafe`, `setLedgerStatus`, `toMinor`. It writes to the append-only `ledger_entries` / `ledger_events` tables that power the owner's admin-only money dashboard. Do **not** alter those tables, triggers, or the admin money endpoints/pages (`/api/admin/money/*`, `/app/admin/money`). Do not build any other admin money summary.
- All money amounts in new tables and code are **integer piastres** (`*_minor`, 1 EGP = 100). Never store floats. Display as EGP with 2 decimals where needed. Use the `Africa/Cairo` time zone for due dates shown to people.
- Never commit secrets. Do not deploy. Do not run `--remote` database commands.
- Every new D1 change goes in a new migration file `server/migrations/2026-11-13-instapay-payments.sql` **and** in `server/schema.sql`, with `package.json` scripts `db:migrate:payments` and `db:migrate:payments:local` (follow the existing `db:migrate:*` scripts). Apply it locally.

## 1. Teacher InstaPay link (private)

- Add `teachers.instapay_link_enc TEXT` (encrypted with `encryptAtRest`) and `teachers.instapay_updated_at INTEGER`.
- When a teacher opens the teacher portal (any `/teacher*` route) and has no InstaPay link, show a blocking setup modal: InstaPay logo, a short explanation ("Students pay you directly through InstaPay; your link is stored encrypted and never shown to anyone"), a field to paste their **InstaPay payment link**, and **Save**. They may choose "Later", but paid courses cannot be published/sold until a link is saved (show a clear banner on the courses and Room & Plan pages until then).
- Also add an "InstaPay" card on `app/src/pages/teacher/Room.tsx` to replace the link. Show it **masked only** (e.g. `ipn.eg/S/••••••/…a1b2`), never in full — not even to the teacher after saving.
- Validation (server side, and mirrored in the UI): HTTPS only; host must be on an allowlist — `ipn.eg` (and its subdomains) and `instapay.eg` (and its subdomains); no credentials in the URL; max 500 characters. Put the allowlist in one constant so the owner can extend it. Reject anything else with a clear message. (InstaPay payment links look like `https://ipn.eg/S/<handle>/instapay/<code>`; check this against a real link before finishing and adjust the pattern if needed.)
- The decrypted link must **never** appear in any JSON response, log line, email, notification, error message, or client bundle. The only use is the server-side redirect in §3.
- Endpoints: `PUT /api/teacher/instapay` (body `{ link }`, teacher only, rate-limited 10/hour, audited) and `GET /api/teacher/instapay` → `{ configured: boolean, masked: string | null, updatedAt }`.

## 2. Course price and installment plans

- Teachers set the course price (already exists, whole EGP) plus:
  - `courses.installments INTEGER NOT NULL DEFAULT 1` — 1, 2 or 3 (validate server side; max 3).
  - `courses.installment_interval_days INTEGER NOT NULL DEFAULT 30` — choose 14, 30 or 60 days.
- Split rule (implement as a pure function with unit tests): split the total price in piastres into N parts of whole EGP; the remainder goes on the **first** installment. Example: 12,000 EGP in 3 → 4,000 / 4,000 / 4,000; 10,000 EGP in 3 → 3,334 / 3,333 / 3,333. Show the schedule in `CourseCreateForm` and on the course card/checkout ("12,000 EGP · or 3 × 4,000 EGP").
- Changing the price or installments affects **new** enrollments only; existing payment schedules are snapshotted at enrollment.

## 3. Student checkout with a unique transaction code

Data (names are suggestions; keep them consistent):

```
course_payment_plans (id, enrollment_id, user_id, course_id, teacher_id, total_minor, installments,
                      interval_days, created_at)
course_payments      (id, plan_id, user_id, course_id, teacher_id, installment_no, amount_minor,
                      due_at, code TEXT UNIQUE, status, submitted_at, confirmed_at, rejected_at,
                      reject_reason, ledger_ref, created_at, updated_at)
                      -- status: awaiting_payment | submitted | confirmed | rejected | refunded | waived
payment_proofs       (payment_id PRIMARY KEY, image TEXT /* data URL */, mime, size, created_at)
```

- Replace the current `402 "Paid enrollment opens with payments soon"` behaviour in `POST /api/courses/enroll` with a checkout: for a paid course, the student picks **Pay in full** or **N installments** (only when the course allows it). This creates the plan, the enrollment row with an access state (see §5), and all installment rows with due dates (installment 1 due now, the rest every `interval_days`).
- **Unique transaction code** per installment: format `EMP-XXXX-XXXX` using Crockford Base32 from `crypto.getRandomValues` (no `Math.random`), unique index in D1, regenerate on collision. It identifies the payment, not the person, so it must not encode user IDs.
- Checkout screen (new page `/app/pay/:paymentId`, student only, own payments only):
  1. Amount due (exact), course, teacher, installment `k of N`, due date.
  2. The transaction code, large, with a **Copy** button, and the instruction: "Paste this code in the **Notes** field in InstaPay so your teacher can match your payment."
  3. A **Pay with InstaPay** button (InstaPay logo) → `GET /api/payments/:id/instapay`, which re-checks ownership and status, then answers **`302`** to the decrypted teacher link (with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`). If the teacher has no link, show a friendly error. Log the click (no link in the log).
  4. **Upload the screenshot** of the completed InstaPay transfer (PNG/JPEG/WebP; reject everything else by magic bytes; max 10 MB raw; compress/resize client-side with the same approach as `app/src/lib/imageUtils.ts` to ≤ 1600 px and ≤ 1.5 MB; validate again server side with `SAFE_DATA_IMAGE_RE` and the size cap). `POST /api/payments/:id/proof` → status `submitted`.
  5. After submitting: "Sent to your teacher for confirmation." A student can replace the screenshot while `submitted`, and resubmit after `rejected`.
- Screenshots are private: served only via `GET /api/payments/:id/proof` to the paying student, the course's teacher, and admins; `Cache-Control: no-store`; `Content-Security-Policy: default-src 'none'`; never a public URL.
- Rate limits: payment creation 20/hour per user, proof upload 20/hour per user, InstaPay redirect 60/hour per user.

## 4. Notifications (inbox + email)

- New table `notifications (id, user_id, type, title, body, link, read_at, created_at)` with an index on `(user_id, read_at, created_at)`.
- Endpoints: `GET /api/notifications` (latest 50 + unread count), `POST /api/notifications/read` (`{ ids }` or `{ all: true }`).
- UI: a bell with an unread badge in `Sidebar.tsx` and `MobileNav.tsx` for all signed-in users; dropdown/list page; poll every 60 s while the tab is visible and on focus (follow `app/src/lib/useNow.ts` `useTabRefresh`).
- When a student submits a screenshot: notify the **teacher** — inbox notification "Payment submitted · <student name> · <course> · <amount> · code EMP-…", link to the teacher payments page — **and** send an email via Resend to the teacher. Email must be skipped gracefully (no error to the student) when `RESEND_API_TOKEN` or a verified `EMAIL_FROM` is not configured; the owner will configure Resend after buying the domain. Use `context.waitUntil` so email never slows the request. Escape every interpolated value in email HTML. Do not attach or link the screenshot in the email.
- Notify the **student** when the teacher confirms or rejects (with reason), and for reminders (§5).

## 5. Installment reminders and the 2-week grace period

- Access rule (single function, unit-tested, used by every course/lesson/video/homework/live-session access check for students): a student has course access when the plan's first installment is `confirmed` (or `waived`) **and** no installment is more than **14 days past its due date** without being `submitted`/`confirmed`/`waived`. Past 14 days → access is suspended ("locked out of the course") until that installment is submitted and confirmed. The account itself stays signed in; only that course locks. Show a clear locked screen with "Pay now".
  - Decide and document whether a `submitted` (not yet confirmed) payment keeps access during the grace period (recommended: yes, until the teacher rejects it).
- Reminders (inbox + email when configured), each sent **once** per installment (store sent stages in a `payment_reminders (payment_id, stage, sent_at, PRIMARY KEY(payment_id, stage))` table): 3 days before due, on the due date, 7 days after due, 13 days after due ("last day tomorrow"), and on lock.
- Scheduling: Pages Functions have no cron, so:
  1. Compute access/overdue state **on read** (authoritative, no job needed).
  2. Generate due in-app reminders lazily (idempotent) whenever the student or teacher loads their dashboard/payments.
  3. Add a tiny scheduled worker `jobs-worker/` (its own `wrangler.jsonc`, D1 binding `DB` to the same `empirica` database id, `triggers.crons: ["0 6 * * *"]`, no public route) that sends the due reminders daily, using the same idempotent stage table. Emails only when `RESEND_API_TOKEN` and `EMAIL_FROM` are set on that worker (document the commands; do not set them). Add `jobs:dev` / `jobs:deploy` npm scripts and include the worker in `npm run deploy` before the Pages deploy.
- Students see a "Payments" section on their dashboard: upcoming installments, countdown, status, and **Pay now**.

## 6. Teacher payment history

- New teacher page **Payments** (`/app/teacher/payments`, add to the teacher sidebar): tabs **To confirm** (submitted, oldest first, with screenshot viewer, amount, code, student name + student ID `EMP-…`, course, installment k/N, submitted time; **Confirm** / **Reject with reason**) and **History** (every student who paid: filters by course, status, date range; search by student name, student ID or transaction code; totals; CSV export with formula-injection protection — prefix cells starting with `= + - @` with `'`).
- Per-student view: plan, all installments and their states. Teacher can **waive** an installment (records why).
- Teachers see only payments for their own courses. Confirm/reject/waive are idempotent and guarded against double-clicks (update with `WHERE status = 'submitted'`).

## 7. Ledger integration (required)

Use `functions/api/_ledger.ts`:

- On screenshot submission (first time per installment):
  ```ts
  await recordLedger(env, {
    kind: 'course_payment',
    amountMinor: payment.amount_minor,
    from: { type: 'student', id: student.id, label: `${studentName} (${studentCode})` },
    to: { type: 'teacher', id: teacher.id, label: teacher.name },
    method: 'instapay',
    status: 'pending',
    source: { type: 'course_payment', id: payment.id },
    reference: payment.code,
    courseId: course.id,
    teacherId: teacher.id,
    note: `Installment ${k}/${n} · ${course.name}`,
    createdBy: student.id,
  })
  ```
  Store the returned `ref` in `course_payments.ledger_ref`.
- Teacher confirms → `setLedgerStatus(env, { source: { type: 'course_payment', id }, kind: 'course_payment' }, 'confirmed', teacherUserId)`; reject → `'rejected'`; refund → `'refunded'`; waive → if a pending ledger entry exists, `'void'`.
- If a ledger call fails, the payment action must still fail loudly in the API (money records must not silently diverge), except reminders and emails.

## 8. InstaPay logo

- Use the **official** InstaPay logo, unmodified, only to identify the payment method. Do not redraw, recolour or imitate it, and do not hotlink it. Load it from `app/public/img/instapay-logo.svg` (the owner will place the official file there; also accept `.png`). Build an `InstaPayLogo` component that falls back to a neat text badge "InstaPay" if the file is missing. Mention in your final summary that the file must be added.

## 9. Terms of Service and Privacy Policy

Update `terms/index.html` and `privacy/index.html` (keep their structure and style), set "Last updated" to the implementation date, and bump `TERMS_VERSION` in the API so the new version is recorded. Cover, in plain language:

- Payments for teacher courses are made **directly to the teacher** through InstaPay; Empirica is not a bank or payment processor, does not hold the money, and does not see InstaPay account details beyond what the student uploads.
- The transaction code, screenshot proof, teacher confirmation, and that access opens after confirmation.
- Installments (up to 3), due dates, reminders, the **14-day grace period**, and that course access is suspended (not the account) after it, until payment is confirmed.
- Refunds and disputes are between student and teacher; how to contact Empirica for help.
- Teachers' obligations: a valid InstaPay link of their own, confirming genuine payments promptly, honest refunds.
- Privacy: what is collected (payment amounts, codes, screenshots, timestamps, teacher InstaPay link encrypted at rest), why, who can see it (the paying student, that teacher, Empirica admins), retention (keep payment records for **5 years** for accounting/legal reasons; delete screenshot images **12 months** after confirmation — implement this purge in the daily job), and that financial records are kept even if an account is deleted, with the user's name as recorded at the time.
- Notifications and payment emails.

## 10. Security checklist (verify each)

- Authorization on every endpoint: students → only their own plans/payments/proofs; teachers → only their courses; admins → read access for support. Return 404 rather than 403 for other people's payment IDs.
- The InstaPay link never leaves the server except as the 302 `Location`; open-redirect protection via the host allowlist.
- All mutating requests keep the existing same-origin + rate-limit checks; new per-action limits as listed.
- Screenshot validation on both client and server; no SVG; no HTML; size caps; `no-store`.
- Amounts are computed on the server from the snapshot plan, never trusted from the client.
- Idempotent state changes; no double confirmation; unique codes enforced by the database.
- Email HTML escapes all user content; CSV export is formula-safe.

## 11. Tests and verification (must pass before you finish)

- Unit tests (`node --test`, add `functions/api/_payments.test.mjs` or similar, wire into `npm test`): installment split (12,000/3, 10,000/3, 1/1, 1/3 rejected if < 1 EGP each), code format/uniqueness helper, redirect allowlist (accepts real InstaPay links; rejects `http:`, other hosts, `ipn.eg.evil.com`, userinfo tricks), access rule (on time, within grace, past grace, submitted during grace, waived), reminder stage selection.
- `npm test`, `npm run typecheck:api`, `npm run build` all pass.
- Run locally (see README: `npm run board:dev`, `npx wrangler pages dev dist --port 8787`, `npm run dev --prefix app`) and walk through: teacher saves link (masked afterwards; not present in any API response — grep the network responses), creates a 12,000 EGP course with 3 installments; student enrolls with 3 installments, copies the code, the InstaPay button returns a 302 to the link, uploads a screenshot; teacher gets the inbox notification and sees the payment; confirms; student gets access; a ledger row exists with status `confirmed` (check `ledger_entries` locally); fast-forward a due date in the local DB to check reminders and the 14-day lock; another student cannot see the first student's payment or screenshot.
- Update `README.md`, `CHANGELOG.md`, and add `docs/payments.md` (flows, data model, security, deploy steps, Resend setup later, how to add the logo).

Finish with a short summary of what changed, the migration and deploy steps in order, anything you could not verify, and the remaining manual steps (logo file, Resend domain, `EMAIL_FROM`, real InstaPay link format check).
