# Empirica

Empirica is a learning platform for IGCSE and national-curriculum teachers and students. It combines course delivery, homework, live online classes, and private therapy sessions in one application.

**Version:** 1.4.1

**Production:** https://empirica.pages.dev

## What the platform does

- Students browse courses, enroll, follow lessons, hand in homework (photos, PDF, Word or a written answer), see marks and feedback, and track progress.
- Teachers manage courses, lessons, students, live sessions, and their own room plan.
- Assistants help a teacher with chosen courses: they see enrolled students, set and mark homework, and schedule sessions.
- Admins manage accounts, roles, teacher room plans, course-to-teacher assignment, feedback, and email announcements. Banned accounts are removed automatically after 90 days and can be deleted permanently sooner.
- Therapists review private session requests, confirm dates and prices, and release Google Meet links after payment.
- Live classes run on LiveKit with role-based controls and a blind classroom model.

## Empo AI (future product)

A separate research and design section for **Empo AI**, a planned paid study companion that answers students' questions from their own teacher's lessons and homework. It is not implemented or wired into the app yet.

- One-page summary: [docs/EMPO_AI.md](docs/EMPO_AI.md)
- Full dossier: [Empo AI/](Empo%20AI/README.md)

## Live classroom

The classroom is built for one teacher broadcasting to many students, with a few deliberate constraints.

### Roles

- **Teacher** — publishes camera, microphone, and screen share; sees attendees; can mute students, approve a student for microphone access, and end the class.
- **Student** — joins muted with no camera and sees only the teacher. Students are hidden from each other, so there is no participant count or peer grid in the student UI.

### Waiting room

Students do not receive a LiveKit token when they open the class link.

1. The student requests access and sees a waiting screen.
2. The screen shows whether the teacher is currently in the classroom.
3. The teacher sees the request in the **Waiting room** section of the Attendees drawer.
4. The teacher accepts or declines.
5. A token is issued only after acceptance, and only if the teacher is connected.

The request is stored in D1 (`live_join_requests`), expires after 15 minutes, and is cleared when the class ends.

### Hidden students and microphone approval

The main room is subscribe-only for students and all students join with `hidden: true`. This means no student can enumerate another student, see a count, or inspect peer connections.

Because LiveKit cannot deliver a hidden participant's microphone track to the host's client, approved speaking uses a separate single-speaker room:

- Only one student is approved for speaking at a time.
- The student publishes microphone-only audio into the side room.
- The teacher joins the side room as a hidden, subscribe-only listener.
- Other students are never in that room.

This keeps the audience blind while making the approved student audible.

### iPad screen sharing

iPadOS Safari does not provide reliable browser screen capture, and all iPad browsers use WebKit. The native screen-share button therefore has an RTMP fallback:

1. The teacher opens **iPad / RTMP screen share** in the classroom.
2. Empirica creates a LiveKit Ingress and returns an RTMP URL and stream key.
3. The teacher starts the broadcast from a ReplayKit-capable RTMP app (for example, Larix Broadcaster).
4. The ingress publishes a `SCREEN_SHARE` track into the main room, visible to the teacher and students.

LiveKit Ingress must be enabled on the project. The stream key is treated as a secret and is only returned to the authenticated teacher.

See [docs/live-classroom.md](docs/live-classroom.md) for the full implementation notes and manual test checklist.

## Board sessions

A live writing board that only the teacher can write on, scheduled like a live
class (**Teacher → Live Sessions → Start board session**, or the **Board session**
switch in the schedule form). Enrolled students watch in real time and follow
the teacher's tab and view. The teacher opens a clean whiteboard, notes (PDF,
images, TXT/Markdown), past papers (PDF only) or graph paper from the
semicircle launcher; each opens as a tab in the board header. The teacher and
students can also share microphone and camera; a student's camera is only
available after the teacher unmutes them, and only the teacher sees it.

Realtime sync runs on a Cloudflare Durable Object in a separate worker
(`board-worker/`), which must be deployed before the Pages project. See
[docs/board-sessions.md](docs/board-sessions.md).

## Cashflow (admin only)

Every money movement — course payments, room plans, therapy sessions, refunds and
platform expenses — is recorded in one append-only ledger, in exact piastres.
Admins see it under **Cashflow** (`/app/admin/money`) after re-entering their
password; the unlock lasts 15 minutes on that session only, and every unlock,
export and change is audited. Apply `npm run db:migrate:money` before deploying.
See [docs/money-ledger.md](docs/money-ledger.md).

## Course payments (InstaPay)

Students pay teachers directly through InstaPay. The teacher saves an encrypted
payment link in **Room & Plan**; each installment gets a unique `EMP-XXXX-XXXX`
transaction code. The student pays in InstaPay, uploads a screenshot and the
phone number the transfer was sent from, and the teacher confirms or rejects it
from **Payments**. Courses can be sold in full or
in up to 3 installments (14/30/60-day intervals), split equally or into custom
amounts chosen by the teacher (validated to add up to the price), with inbox/email reminders, a
14-day grace period, and automatic course lockout after it. Screenshot images
and sender numbers are purged 12 months after confirmation; payment records are
kept for 5 years. Apply `npm run db:migrate:payments` and
`npm run db:migrate:payment-sender` and deploy `jobs-worker/` before Pages. See
[docs/payments.md](docs/payments.md).

## User IDs and video watermarks

Every account gets a stable public User ID such as `EMP-STU-7K4Q-9M2X-8A3F`
(the segment is the account level: `ADM`, `STU`, `TEA` or `THE`). It is
derived from the user's UUID (SHA-256 + Crockford Base32), stored in
`users.student_code`, and shown in the profile and the teacher's student list.
Lesson videos and the student live classroom show it with a timestamp in a
moving watermark, so a re-shared recording identifies the account it came from.
The watermark is a deterrent, not DRM. See [docs/student-ids.md](docs/student-ids.md).

## Therapy sessions and Google Meet

Therapy is request-based. A client submits a request with their reason, goals, preferred times, and an optional contact note. The therapist confirms a date, duration, price, and payment instructions. After the client marks the payment as sent and the therapist confirms it, the API creates a private Google Calendar event with a Meet conference and stores the join link encrypted in D1. The client sees the link only from 10 minutes before the session until it ends; the therapist can copy it from the therapy portal.

Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN` to enable automatic link creation. `TOKEN_ENC_KEY` is required to store the links. See [docs/google-meet.md](docs/google-meet.md) for the Google Cloud OAuth setup, optional calendar/timezone variables, and the test checklist.

## Tech stack

- React 19, Vite, TypeScript, Tailwind CSS 4
- Zustand for auth, theme, and toast state
- Cloudflare Pages Functions for the API
- Cloudflare D1 for application data
- Cloudflare R2 for hosted video (optional; see [docs/INGEST.md](docs/INGEST.md))
- LiveKit for real-time classrooms
- Resend for transactional and announcement email

## Repository layout

```text
app/                         React SPA (served at /app)
functions/api/[[route]].ts   Cloudflare Pages API
functions/api/_student-id.js  Stable User ID algorithm
functions/api/_board.ts      Board session auth + forwarding to the Durable Object
board-worker/                Board relay worker (BoardRoom Durable Object)
jobs-worker/                 Daily scheduled worker (payment reminders, proof purge)
functions/app/[[path]].ts    SPA fallback
server/schema.sql            D1 schema
server/migrations/           One-off schema migrations for existing databases
server/livekit-express/      Optional Node/Express LiveKit API reference (not deployed)
docs/live-classroom.md       Live classroom architecture and test plan
docs/google-meet.md          Therapy Google Meet setup and test plan
docs/student-ids.md          User ID and video watermark design
docs/board-sessions.md       Board sessions: design, deploy and test plan
docs/money-ledger.md         Cashflow money ledger and admin dashboard
docs/payments.md             InstaPay course payments, installments and reminders
docs/DEPLOY.md               Landing-page deploy notes
docs/PLAN.md                 Original landing-page design plan
docs/EMPO_AI.md              One-page Empo AI summary
Empo AI/                     Empo AI research, plans and prototype
index.html, css/, js/, img/  Static landing page
privacy/, terms/             Legal pages
main-domain/README.md        Domain purchase and launch plan (waiting on purchase)
scripts/build.mjs            Builds dist/ for Pages
scripts/backfill-student-codes.mjs  Backfills IDs for existing accounts
wrangler.jsonc               Pages project and D1 binding
```

## Local development

Requirements: Node.js 20+, npm, and a Cloudflare account if you need the API locally.

Install the frontend dependencies:

```bash
npm install --prefix app
```

Create `.dev.vars` in the repository root for the Pages Functions (never commit it):

```bash
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxxxxxx
LIVEKIT_API_SECRET=your-livekit-api-secret
RESEND_API_TOKEN=re_xxxxxxxxxxxx
TOKEN_ENC_KEY=64-hex-character-key
GOOGLE_CLIENT_ID=xxxxxxxxxxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxxxxxx
GOOGLE_REFRESH_TOKEN=1//xxxxxxxxxxxx
# Optional: GOOGLE_CALENDAR_ID=primary
# Optional: GOOGLE_MEET_TIMEZONE=Africa/Cairo
```

Build and run the Pages application:

```bash
npm run build
npx wrangler pages dev dist --port 8787
```

In a second terminal, run the SPA:

```bash
npm run dev --prefix app
```

The Vite development server proxies `/api` (including the board WebSocket) to `127.0.0.1:8787`.

For board sessions, also run the Durable Object worker in a third terminal
before starting `wrangler pages dev`:

```bash
npm run board:dev
```

The scheduled payment worker can be run separately (it only handles reminders
and screenshot cleanup):

```bash
npm run jobs:dev
curl 'http://localhost:8788/__scheduled?cron=0+6+*+*+*'
```

## Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `LIVEKIT_URL` | Yes, for live classes | LiveKit WebSocket URL |
| `LIVEKIT_API_KEY` | Yes, for live classes | LiveKit API key |
| `LIVEKIT_API_SECRET` | Yes, for live classes | LiveKit API secret |
| `RESEND_API_TOKEN` | For email | Resend API token |
| `EMAIL_FROM` | Yes, for real email | Sender on a Resend-verified domain |
| `ADMIN_EMAIL` | Yes (secret) | Email that becomes admin at signup. Set with `npx wrangler pages secret put ADMIN_EMAIL`; never commit it. |
| `TURNSTILE_SECRET` | Yes, in production | Server-side Turnstile secret; signup/feedback fail closed without it |
| `TOKEN_ENC_KEY` | For encrypted links | 32-byte (64 hex chars) key for stored meeting links |
| `PASSWORD_ITERATIONS` | No | PBKDF2 work factor, 50,000–600,000 (default 50,000) |
| `CANONICAL_HOST` | No | Custom domain for the `*.pages.dev` redirect; leave `DOMAIN_HERE` until it exists |
| `LOCKDOWN` | No | `1` pauses signup, teacher requests and feedback |
| `GOOGLE_CLIENT_ID` | For auto Meet links | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | For auto Meet links | Google OAuth client secret |
| `GOOGLE_REFRESH_TOKEN` | For auto Meet links | Refresh token with the `calendar.events` scope |
| `GOOGLE_CALENDAR_ID` | No | Calendar for Meet events (default `primary`) |
| `GOOGLE_MEET_TIMEZONE` | No | IANA timezone (default `Africa/Cairo`) |
| `PAYMENTS_APP_URL` | No | Public base URL used in payment emails (default `https://empirica.pages.dev`) |

For production, set these as Cloudflare Pages secrets:

```bash
npx wrangler pages secret put LIVEKIT_URL --project-name empirica
npx wrangler pages secret put LIVEKIT_API_KEY --project-name empirica
npx wrangler pages secret put LIVEKIT_API_SECRET --project-name empirica
npx wrangler pages secret put RESEND_API_TOKEN --project-name empirica
npx wrangler pages secret put TURNSTILE_SECRET --project-name empirica
npx wrangler pages secret put TOKEN_ENC_KEY --project-name empirica
npx wrangler pages secret put GOOGLE_CLIENT_ID --project-name empirica
npx wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name empirica
npx wrangler pages secret put GOOGLE_REFRESH_TOKEN --project-name empirica
```

## Database

The D1 binding is configured in `wrangler.jsonc`.

For a fresh local database, apply `server/schema.sql`:

```bash
npx wrangler d1 execute empirica --local --file=server/schema.sql
```

For production:

```bash
npx wrangler d1 execute empirica --remote --file=server/schema.sql
```

The `live_join_requests` table is required by the classroom waiting room. Apply the schema change before deploying the waiting-room code.

The student-code and admin-audit migrations are additive and can be applied
before deploying code that uses them. Run the backfill after the student-code
migration (commands below).

For an existing database, apply the Google Meet migration before deploying the auto-created Meet links:

```bash
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-10-31-therapy-google-meet.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-10-31-therapy-google-meet.sql
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-therapy-requests.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-therapy-requests.sql
```

Apply the course details migration before deploying the course banner and syllabus picker:

```bash
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-course-details.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-course-details.sql
```

Apply the live session class migration before deploying the session start/join controls:

```bash
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-live-session-class.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-live-session-class.sql
```

Apply the student-code migration before deploying the student ID and watermark,
then backfill existing accounts:

```bash
npm run db:migrate:student-codes:local
npm run db:student-codes:local

npm run db:migrate:student-codes
npm run db:student-codes
```

Apply the board-session migration and deploy the board worker before deploying
the board feature (see [docs/board-sessions.md](docs/board-sessions.md)):

```bash
npm run db:migrate:boards:local
npm run db:migrate:boards
npm run board:deploy
```

Apply the admin audit migration before deploying the admin audit trail:

```bash
npm run db:migrate:admin-audit:local
npm run db:migrate:admin-audit
```

Apply the InstaPay payments migration and deploy the scheduled worker before
deploying course payments (see [docs/payments.md](docs/payments.md)):

```bash
npm run db:migrate:payments:local
npm run db:migrate:installment-splits:local
npm run db:migrate:room-plans:local
npm run db:migrate:payment-sender:local
npm run db:migrate:payments
npm run db:migrate:installment-splits
npm run db:migrate:room-plans
npm run db:migrate:payment-sender
npm run jobs:deploy
```

`jobs-worker/` sends installment reminders daily and purges screenshots 12
months after confirmation. Its Resend secrets are optional until the domain is
verified:

```bash
npx wrangler secret put RESEND_API_TOKEN -c jobs-worker/wrangler.jsonc
npx wrangler secret put EMAIL_FROM -c jobs-worker/wrangler.jsonc
```

The official InstaPay logo is included at
`app/public/img/instapay-logo.png`; the UI falls back to a text badge if the
file is missing.

Run the unit tests and the API typecheck:

```bash
npm test
npm run typecheck:api
```

## Build and deploy

```bash
npm run build
npx wrangler pages deploy dist --project-name empirica
```

`npm run deploy` runs the board worker, the scheduled jobs worker, the build and
the Pages deploy.

## Versioning

Versions follow semantic versioning. The current release is **1.4.1**. See [CHANGELOG.md](CHANGELOG.md) for release notes.

## Security

- Every student has a stable public ID (`EMP-…`) shown in the profile and used in the lesson/live video watermark. The watermark is a deterrent, not DRM; see [docs/student-ids.md](docs/student-ids.md).
- Do not commit `.dev.vars`, `.env` files, API tokens, or LiveKit secrets.
- Use Cloudflare secrets for production credentials, including `ADMIN_EMAIL`.
- Report vulnerabilities to the address in [`.well-known/security.txt`](.well-known/security.txt).
- Rotate any credential that has been pasted into chat, a commit, or an issue.
- Keep the LiveKit API secret on the server; it is never included in the browser bundle.
- The browser deployment allows camera, microphone, display capture, autoplay, and fullscreen through `Permissions-Policy` in `scripts/build.mjs`.

## License

Empirica and its educational content are proprietary. All rights reserved.
