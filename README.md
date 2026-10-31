# Empirica

Empirica is a learning platform for IGCSE and national-curriculum teachers and students. It combines course delivery, homework, live online classes, and private therapy sessions in one application.

**Version:** 1.3.0

**Production:** https://empirica.pages.dev

## What the platform does

- Students browse courses, enroll, follow lessons, submit homework, and track progress.
- Teachers manage courses, lessons, students, live sessions, and their own room plan.
- Admins manage accounts, roles, teacher room plans, course-to-teacher assignment, feedback, and email announcements.
- Therapists manage availability and private sessions.
- Live classes run on LiveKit with role-based controls and a blind classroom model.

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

## Tech stack

- React 19, Vite, TypeScript, Tailwind CSS 4
- Zustand for auth, theme, and toast state
- Cloudflare Pages Functions for the API
- Cloudflare D1 for application data
- Cloudflare R2 for hosted video
- LiveKit for real-time classrooms
- Resend for transactional and announcement email

## Repository layout

```text
app/                         React SPA (served at /app)
functions/api/[[route]].ts   Cloudflare Pages API
functions/app/[[path]].ts    SPA fallback
server/schema.sql            D1 schema
server/livekit-express/      Optional Node/Express LiveKit API reference
docs/live-classroom.md       Live classroom architecture and test plan
scripts/build.mjs            Builds dist/ for Pages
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

The Vite development server proxies `/api` to `127.0.0.1:8787`.

## Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `LIVEKIT_URL` | Yes, for live classes | LiveKit WebSocket URL |
| `LIVEKIT_API_KEY` | Yes, for live classes | LiveKit API key |
| `LIVEKIT_API_SECRET` | Yes, for live classes | LiveKit API secret |
| `RESEND_API_TOKEN` | For email | Resend API token |
| `EMAIL_FROM` | No | Sender for outbound email |
| `ADMIN_EMAIL` | No | Admin contact address |
| `TOKEN_ENC_KEY` | For encrypted links | Encryption key for stored meeting links |

For production, set these as Cloudflare Pages secrets:

```bash
npx wrangler pages secret put LIVEKIT_URL --project-name empirica
npx wrangler pages secret put LIVEKIT_API_KEY --project-name empirica
npx wrangler pages secret put LIVEKIT_API_SECRET --project-name empirica
npx wrangler pages secret put RESEND_API_TOKEN --project-name empirica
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

## Build and deploy

```bash
npm run build
npx wrangler pages deploy dist --project-name empirica
```

`npm run deploy` runs both steps.

## Versioning

Versions follow semantic versioning. The current release is **1.3.0**. See [CHANGELOG.md](CHANGELOG.md) for release notes.

## Security

- Do not commit `.dev.vars`, `.env` files, API tokens, or LiveKit secrets.
- Use Cloudflare secrets for production credentials.
- Rotate any credential that has been pasted into chat, a commit, or an issue.
- Keep the LiveKit API secret on the server; it is never included in the browser bundle.
- The browser deployment allows camera, microphone, display capture, autoplay, and fullscreen through `Permissions-Policy` in `scripts/build.mjs`.

## License

Empirica and its educational content are proprietary. All rights reserved.
