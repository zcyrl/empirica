# Board sessions (live writing board)

A board session is a live, teacher-only writing board. The teacher writes,
highlights and points; enrolled students watch in real time. It is scheduled
exactly like a live class and counts against the same plan session limit.

## Where it lives in the app

| Who | Where |
| --- | --- |
| Teacher | **Teacher → Live Sessions → Start board session** (instant), or schedule one with the **Board session** switch in the form. Rows show **Start board / Open board / Reopen board**. |
| Student | **Live Sessions** shows board sessions from their teachers with **Watch board**. |
| Both | The board itself is `/app/board/<sessionId>` (full screen, lazy-loaded). |

## What the teacher gets

- **Header tabs** — every opened item (whiteboard, notes, past paper, graph paper)
  is a tab. Switching tabs switches the students too. `Alt+1…9` jumps to a tab.
- **Semicircle launcher** (green tab, right edge):
  1. **Whiteboard** — clean white pages (16:10); add more pages from the toolbar.
  2. **Notes** — pick files from the device: PDF, images (PNG, JPG, WebP, GIF, BMP)
     or text (TXT, Markdown). Several files can be picked at once; images
     picked together become one tab. Word/PowerPoint must be exported to PDF.
  3. **Past papers** — PDF only (the file signature is checked, not just the name).
  4. **Graph paper** — squared grid pages for graphs, diagrams and working.
- **Toolbar** — move (H / hold Space), pen (P), highlighter (M), eraser (E),
  laser pointer (L), zoom (`+` `-` `0`), undo/redo (Ctrl+Z / Ctrl+Shift+Z),
  add page, clear tab. Tap an active pen/highlighter/eraser for colours and sizes.
- **Board colour and grid** (palette button, whiteboard/graph tabs): white, cream, grey,
  mint, sky, chalkboard, blackboard, navy or any custom colour; plain, squares, lines
  (with a margin) or dots, in three spacings. Applies to every page of the tab, for
  everyone. The pen switches to white on dark boards (and back) automatically.
- **Student list** (bar on the left edge; click or drag to snap it open). Only the teacher
  sees it, and only the teacher sees the student count:
  - **Waiting to join** — admit or decline each request, or **Admit all**.
  - **In the board** — online status, student ID, ✋ when a hand is raised (raised hands
    sort to the top), mute/unmute (this also grants or blocks their camera), lower
    hand, remove. **Mute all** / **Lower all hands**.
  - A chime and a toast announce new join requests and raised hands; the bar shows
    ✋ and waiting badges while it is closed.
- **Mic** and **Camera** buttons: talk to the class and show yourself in a small
  video tile (when voice is available). On phones they float in their own pill at
  the bottom-right, above the toolbar, so the bottom edge stays free and the mic/camera
  never scroll out of reach; on tablet/desktop they stay at the right end of the
  toolbar.
- **Camera group** (bottom-right, above the mic/camera pill): active cameras collect in one
  compact group instead of stacking down the corner. One or two cameras show their live
  video tiles; three or more collapse into a row of overlapping profile pictures
  (initials when there is no picture). Press the group to open a floating, vertically
  scrollable window with every active camera in a 6-column grid (6×6 windows; scroll for
  more). Close it with the X, Escape or by pressing the backdrop. A person turning their
  camera off disappears from the group and the grid; closing the window returns the
  group to the corner.
- Round-trip latency, **Invite** (copies the student link), full screen, **End**.
- Apple Pencil / stylus: once a pen is detected, finger touches pan instead of
  drawing (palm rejection). Two fingers pinch-zoom. The iPadOS copy/paste/cut
  popover is suppressed on the board so it cannot interrupt writing.

## What students get

- **Waiting room**: opening the board sends a join request. Nothing on the board
  (strokes, tabs, page images, voice) reaches the student until the teacher admits
  them. Approval is remembered for that board, so a reload does not ask again.
  Declined or removed students see why and can **Ask to join again**.
- Read only. The server ignores anything a student socket sends except `ping`
  and raising/lowering their own hand.
- **Raise hand** / **Lower hand**. When the teacher unmutes them, an **Unmute** button
  lets them speak and a **Camera** button lets them share video (the click is the
  browser's permission gesture). Unmuting also lowers their hand. Muting turns
  both their microphone and camera off. On phones the mic/camera pill floats above
  the Chat / Raise hand row at the bottom-right and the bottom-left zoom panel is
  hidden so the controls never overlap (pinch to zoom); on tablet/desktop the
  mic and camera stay in that bottom row and the zoom panel is shown.
- The teacher appears in a small video tile when their camera is on; students see
  their own camera preview but never each other. A student's camera group can only
  contain the teacher and their own preview; the floating grid never exposes another
  student.
- **Following** (default): the student's screen shows the teacher's tab and
  exactly the area the teacher can see, scaled to fit their screen.
- Students can pan, zoom or open another tab; that pauses following until
  **Back to teacher** / **Follow teacher**.
- Students never see each other or a participant list.

## Architecture

```text
browser ──wss /api/boards/:id/ws──▶ Pages Function (auth, access check)
                                        │ env.BOARD (Durable Object binding)
                                        ▼
                         empirica-board worker: BoardRoom (one per session)
                         · relays teacher messages to every viewer
                         · SQLite storage: tabs, strokes, page images
```

- `board-worker/src/index.ts` — the `BoardRoom` Durable Object. No public route;
  only the Pages API reaches it, so its `x-board-role` header is trusted.
- `board-worker/src/media.ts` — voice/camera authority over Cloudflare Realtime SFU.
- `functions/api/_board.ts` — authentication, access rules and forwarding
  (`GET /api/boards/:id`, `/ws`, `POST /assets`, `GET /assets/:hash`,
  `POST /media/*`, LiveKit `/voice*`).
- `app/src/components/board/` — model, socket, canvas, toolbar, launcher, tabs, importers.
- `app/src/pages/BoardRoom.tsx` — the page.
- D1: `teacher_sessions.kind` (`live` | `board`).

### Latency

- Teacher strokes are drawn locally first and streamed point-by-point (every
  pointer move, with coalesced events), not on pen-up.
- The Durable Object relays **before** writing to storage, so its output gate
  never delays a broadcast; a stroke is persisted once on pen-up.
- Hibernatable WebSockets with an edge auto-response keepalive; the object is
  created near the teacher (first connection).
- Students render with two canvases: committed strokes are cached as `Path2D`
  in board units and redrawn with a transform; live strokes go to a
  low-latency (`desynchronized`) overlay.
- PDFs are rendered on the **teacher's** device (pdf.js, lazy-loaded) to WebP
  pages; page 1 is shared while the rest render. Students only download page
  images (content-addressed, cached immutably) — never pdf.js or the PDF.
- Measured locally (teacher → Durable Object → student, 300 messages):
  p50 5.5 ms, p99 12.5 ms. Production adds each user's network distance to Cloudflare.

## Saved course notes (Library)

Teachers can save notes per course once and reuse them in board sessions.

- **Library card group** on Teacher → Live Sessions (below the session creation form):
  add PDF/images/text once per course, or open a saved note card.
- **Note preview** (`/teacher/library/:noteId`): every page with the saved writing overlaid,
  **Export pages** (range selection, annotated PDF) and **Start board session** (top right).
- **Starting a board** with a note creates a normal board session seeded with the note's
  tab and strokes. Page images are streamed from the note's own `NotesRoom` Durable Object
  (`NOTES`, one per teacher) and never copied into the board, so notes do not count toward
  the 500 MB board-session storage limit.
- **Saving edits**: when the teacher leaves or ends a board opened from a Library note, a
  dialog asks **Save changes / Don't save / Cancel**. Saving PUTs the note tab + strokes
  back to `PUT /api/teacher/notes/:noteId` (copying any newly rendered page images from
  the board). The next board opened from that note loads the saved writing.
- **Page selection export**: `components/board/PageRangeDialog.tsx` accepts input like
  `1-5, 8, 12-20`; available from the note preview and the board Export menu (current tab).
- **Storage**: `board-worker/src/notes.ts` (`NotesRoom`, migration v3) holds note metadata,
  tab/strokes JSON and content-addressed page images in SQLite. The Pages API
  (`functions/api/_notes.ts`) checks teacher/course ownership; board `/assets/:hash` falls
  back to the note's assets when an image is not stored in the board.

### Voice and video

Board voice and camera run on **Cloudflare Realtime SFU** by default, with
LiveKit kept as an instant fallback. The provider is chosen per deployment:

| `BOARD_MEDIA_PROVIDER` (Pages var) | Cloudflare secrets set | LiveKit secrets set | Board uses |
| --- | --- | --- | --- |
| `cloudflare` (default) | yes | any | Cloudflare Realtime |
| `cloudflare` | no | yes | LiveKit (automatic fallback) |
| `livekit` | any | yes | LiveKit |
| `livekit` | yes | no | Cloudflare Realtime (automatic fallback) |
| any | no | no | No voice: the board works, mic/camera controls are hidden |

Live video classes have the same choice behind `LIVE_MEDIA_PROVIDER` (Pages var):
it still defaults to LiveKit in production while the Cloudflare Realtime stage
(new `LiveRoom` in this worker, `functions/api/_live.ts`) proves itself against
the decision tests in `docs/live-classroom.md`. The browser transport is shared:
`app/src/lib/rtc/realtimeClient.ts` carries both board voice/camera and live
classes, so a change there affects both — run both checklists after touching it.

#### How it works (Cloudflare Realtime)

```text
browser ──POST /api/boards/:id/media/{session,push,pull,answer,unpush}──▶ Pages Function
   │                                   (login, enrolment, plan, board live?)
   │                                                 │ env.BOARD
   │                                                 ▼
   │                         BoardRoom Durable Object — the media authority
   │                         · admitted? muted? whose session? what may they receive?
   │                         · holds the Realtime app token; calls the SFU API
   │                                                 │ HTTPS (Bearer token)
   ▼                                                 ▼
 WebRTC media (UDP/TURN) ◀──────────────▶ Cloudflare Realtime SFU
```

- **The Durable Object is the source of truth.** It already knows who is admitted
  and muted, so it decides every media action. The browser never sees the
  Realtime secret and never names a track: it asks "sync me" and the server
  replies with exactly what that person may receive.
- **One connection per device.** The mic and camera each get their own send-only
  connection; turning a device off (or being muted) closes it. A separate
  receive-only connection pulls what the server allows.
- **Teacher:** publishes mic and camera; receives only students who are
  **admitted, unmuted and online**.
- **Students:** receive **only the teacher's** tracks. They can publish mic and
  camera only while the teacher has them unmuted (camera uses the same grant,
  plus the plan rule). Students never receive another student's track and are
  never told another student's session or track names.
- **Mute is enforced on the server.** Muting, removing or declining a student
  makes the Durable Object force-close that student's published tracks *and* the
  teacher's pulls of them on the SFU immediately (measured ≈ 0.3–0.7 s), before
  and regardless of what the student's browser does. A push that was in flight
  when the mute happened is closed again and refused.
- **End** closes every track for everyone; **Delete** does the same before
  wiping strokes and pages. After End, every media request returns 409.
- **No raw IDs reach Cloudflare:** sessions are anonymous, track names are just
  `mic`/`cam`, and no correlation id or TURN identifier is sent.
- **TURN:** the server generates Cloudflare TURN credentials (6 h TTL, cached
  for 1 h) and hands them to the browser with each session, so restrictive
  networks relay over `turn.cloudflare.com` (UDP/TCP/TLS on 3478/5349/443/80).
  Without the TURN secrets the board falls back to STUN only.
- **Bandwidth caps** (free-tier protection, enforced in the browser): Opus
  mono ≤ 32 kbps; teacher camera ≤ 1280×720, 24 fps, 900 kbps; student camera
  ≤ 640×360, 20 fps, 300 kbps. Plan rules from `_room-plans.js` still apply
  (for example voice only on the 1-month plan); the server refuses a camera
  connection when the plan has no board camera.
- **Self-healing:** the server nudges clients over the board socket when what
  they receive changes; clients also re-sync after a socket reconnect, when the
  tab becomes visible again, when the network comes back, and every 45 s as a
  safety net. Failed connections are rebuilt with backoff; an SFU session that
  expired is replaced automatically.
- **Limits:** 90 media requests per person per minute (in memory in the Durable
  Object, so signalling costs no D1 writes); SDP ≤ 64 KB; one live publication
  per person per device; a reload or second tab replaces the previous session.

Code: `board-worker/src/media.ts` (authority + Realtime API; the room policy —
`boardPolicy` here, `livePolicy` for live classes — is the only difference),
`board-worker/src/index.ts` (mute/remove/end hooks), `functions/api/_board.ts`
(`/media/*` routes, provider choice), `app/src/lib/rtc/realtimeClient.ts`
(shared browser transport), `app/src/components/board/voice-cf.ts` (board
client), `voice.ts` (LiveKit fallback).

#### Secrets (board worker, not the Pages project)

The Realtime calls are made by the `empirica-board` worker (it must act when a
teacher presses mute), so the secrets go there:

| Secret | What it is |
| --- | --- |
| `CF_REALTIME_APP_ID` | Realtime SFU app id (dashboard → Realtime → SFU, or `POST /accounts/:id/calls/apps`) |
| `CF_REALTIME_APP_TOKEN` | That app's secret. Never sent to browsers. |
| `CF_TURN_KEY_ID` | TURN key id (optional but recommended) |
| `CF_TURN_KEY_API_TOKEN` | That TURN key's secret |

One by one:

```bash
npx wrangler secret put CF_REALTIME_APP_ID -c board-worker/wrangler.jsonc
npx wrangler secret put CF_REALTIME_APP_TOKEN -c board-worker/wrangler.jsonc
npx wrangler secret put CF_TURN_KEY_ID -c board-worker/wrangler.jsonc
npx wrangler secret put CF_TURN_KEY_API_TOKEN -c board-worker/wrangler.jsonc
```

Or all at once from the git-ignored `private/realtime-secrets.env`
(`KEY=value` lines): `npm run board:secrets`.

`BOARD_MEDIA_PROVIDER` is a plain var in the Pages `wrangler.jsonc`
(`"cloudflare"`). To switch back to LiveKit instantly, set it to `"livekit"` in
the dashboard (Pages → Settings → Variables) or in `wrangler.jsonc` and redeploy
Pages; nothing else changes. Clients that already have the board open keep their
provider until they reload.

Local development: put the same four lines in `board-worker/.dev.vars`
(git-ignored) before `npm run board:dev`.

#### LiveKit fallback

When LiveKit serves the board it reuses the live-class LiveKit project
(`LIVEKIT_*` secrets):

- Main room `empirica-board-<id>`: the teacher publishes their microphone and
  camera; admitted students join hidden and subscribe-only.
- Speaker rooms `empirica-board-<id>-s-<hash>`: one per unmuted student, who may
  publish their microphone and camera (10-minute token) and cannot hear or see
  anyone. The teacher joins each as a hidden listener.
- Muting disconnects the teacher's listener at once and removes the student from
  their room; LiveKit identities and room names are hashes.

### Invite and share links

| Button | Who it is for | What it grants |
| --- | --- | --- |
| **Invite** | Anyone with an Empirica account, enrolled or not | Lets them *ask* to join this one session. They still wait until you admit them, and show as **Guest** in your list. |
| **Share** | Your own students | Nothing extra: a preview link (WhatsApp banner) to a session they can already open. |

How invites are protected:

- **The link is signed.** The token is an HMAC of the session, a random per-session value and an expiry, using a key derived from `TOKEN_ENC_KEY`. Only the random value is stored (`session_invites`).
  - A link for one board does not work for another board or a live class.
  - Editing the expiry breaks the signature.
- **Links expire on their own:** board links after 7 days, live-class links after 48 hours.
- **Using a link records a grant** (`session_invite_grants`) for that signed-in account only.
  - A board grant covers that board session only.
  - A live-class grant lasts 12 hours.
- **Reset invite link** (in the student list, or next to Invite in a live class) replaces the random value. Every old link and every grant stop working at once.
- **The rest still applies:**
  - guests must sign in;
  - banned accounts are blocked;
  - guests are read-only and blind like students;
  - plan student caps count them;
  - failed invite attempts are rate-limited;
  - every use is written to the audit log.
- **Public previews stay quiet.** `/share/...` shows the session title, teacher and time only for a signed Share link or a valid invite, so nobody can list sessions by guessing ids.

### Recording

A teacher can press **Record** (board header, live-class toolbar) to record the session to **their own device**. Nothing is uploaded, so there are no costs.

- The browser asks what to capture; this tab is offered first. The tab's sound (students allowed to speak) is mixed with the teacher's microphone.
- Every student sees a red **Recording** notice while it runs, waiting students included. If the notice cannot be delivered, recording stops at once.
- The file is written to the browser's private storage as it records and saved to Downloads when recording stops. This happens on Stop, on the browser's Stop sharing, on End, or on leaving the page. If the tab crashes, the next visit offers **Save interrupted recording**.
- Format: MP4 on recent Chrome/Edge, WebM otherwise. Recording needs a computer; iPad and phones cannot capture the screen.
- The Terms allow this for teachers only and still forbid students and guests from recording.

### Access rules

- Teacher: owns the session's teacher room → read/write. Opening the board starts it.
- Student: `student` role, enrolled in a course of that teacher, room active,
  session started and not ended → read only.
- Guest: any signed-in account holding a current invite grant for this board → read only,
  same rules as a student, labelled Guest.
- WebSocket upgrades require a same-origin `Origin` header.
- Page uploads: teacher only, PNG/JPEG/WebP ≤ 2 MB each, 600 per 10 minutes.
- **End** disconnects students (close code 4000) and keeps the board; reopening
  resumes it. **Deleting** the session also deletes its strokes and pages.

### Limits

24 tabs, 800 pages per tab, 60 MB per imported file, 50,000 strokes per board,
40,000 points per stroke.

### Chat

Board sessions have an in-session text chat kept only while the session runs (late
joiners and reloads see earlier messages; history is wiped when the session ends).

- Teachers find it as a **Chat** tab next to the student list; admitted students
  open it from the left edge or the chat button. Unread messages show a count and a
  small notification when the chat is not open.
- Messages show the sender's picture and first + last name. The blind classroom
  holds: the teacher sees every student's real name and picture; a student sees the
  teacher, their own messages as **You**, and every other student only as
  **Student** with a generic icon. No other student's id, name or picture reaches a
  student's browser.
- Limits are enforced on the server: 500 characters per message, a 5-second pause
  between a student's messages (teachers are exempt), and control/invisible
  characters are stripped. Text is always rendered as plain text.
- Long-press (touch, 500 ms) or right-click a message for **Copy**; the teacher also
  gets **Block sender** / **Unblock sender** on student messages. A blocked student
  cannot send for the rest of the session and is told chat is turned off.
- Pictures are served by `GET /api/boards/:id/avatar/:who` (`teacher`, or a student
  id for the teacher only); data-URL pictures are decoded with a 2 MB limit and
  never serve SVG.

## Deploy

The Durable Object worker must exist before the Pages project that binds to it.

```bash
npm run db:migrate:boards        # adds teacher_sessions.kind
npm run board:secrets            # once: Realtime + TURN secrets on empirica-board
npm run board:deploy             # deploys the empirica-board worker
npm run build && npx wrangler pages deploy dist --project-name empirica
```

The order is safe either way round: until the new board worker (with its
secrets) is live, the Pages side cannot see Cloudflare Realtime and keeps using
LiveKit. No D1 migration is needed for Realtime; its state lives in each
board's Durable Object storage.

`npm run deploy` runs the worker deploy, build and Pages deploy in that order.

## Local development

Three terminals:

```bash
npm run board:dev                          # Durable Object worker on :8790
npm run build && npx wrangler pages dev dist --port 8787
npm run dev --prefix app                   # Vite on :5173 (proxies /api + WebSocket)
```

`wrangler pages dev` prints `env.BOARD … [connected]` once it finds the worker.
Apply `npm run db:migrate:boards:local` to an existing local database first.

## Manual test checklist

1. Teacher → Live Sessions → **Start board session** opens a clean whiteboard.
2. Student → Live Sessions → **Watch board**; the teacher's viewer count goes to 1.
3. Teacher writes; the student sees the stroke while it is being drawn.
4. Launcher → **Past papers** → a PDF opens as a new tab on both screens; a non-PDF is rejected.
5. Launcher → **Notes** with a PDF and a `.md` file → two tabs.
6. Launcher → **Graph paper**; highlighter, eraser, undo/redo, laser all appear for the student.
7. Teacher scrolls/zooms; the student follows. Student opens another tab → **Back to teacher** returns.
8. Teacher reloads; all tabs, pages and writing come back.
9. Teacher closes a tab; it disappears for the student.
10. **End** → the student sees "This board session has ended".
11. Student opens the board → waiting screen; the teacher hears a chime, sees the red
    badge on the left bar, and admits them. A declined/removed student can ask again.
12. Student raises a hand → toast + chime for the teacher, ✋ on their row. Unmute →
    the student's hand lowers and they get **Unmute** and **Camera** buttons. Their
    camera appears to the teacher; the teacher's own camera appears to the student.
    Mute → both buttons go away and any video stops.
13. Palette → Chalkboard + Dots → the student sees the same board; the pen turns white.
14. With one or two cameras on, the bottom-right group shows live tiles. With three or
    more (teacher plus two students), it collapses to profile pictures. Press it → the
    floating window shows every active camera in a 6-column grid, 36 tiles fit as a
    6×6 grid and a 37th scrolls down; close with X / Escape / backdrop. Students still
    see only the teacher and their own preview, never another student.

### Voice and camera on Cloudflare Realtime (1 teacher, 2 students)

Use three separate browsers or profiles (teacher, student A, student B), each
signed in as that user, with headphones so the mics do not echo.

1. Teacher opens the board, turns on **Mic** and **Camera**. Admit A and B.
   - Both students hear the teacher and see the teacher tile.
2. A raises a hand; teacher **unmutes A**. A taps **Unmute** and **Camera**.
   - The teacher hears A and sees A's tile.
   - **B cannot hear or see A** (B has only the teacher tile; B's
     `chrome://webrtc-internals` shows teacher tracks only).
3. Teacher **mutes A** while A is talking.
   - A's audio stops for the teacher within about 1 s; A's buttons lock and
     A's camera preview disappears.
   - A cannot turn the mic back on (it says the teacher has not unmuted them).
4. Unmute A again → A can speak again. **Remove** A → A is disconnected and
   receives nothing.
5. Teacher turns the camera off → students' teacher tile disappears; back on →
   it returns within a few seconds.
6. Reload the teacher tab mid-class → students hear the teacher again after
   the teacher turns the mic back on.
7. **End** → all audio and video stop for everyone at once.
8. Restrictive network: repeat 1–2 for a student on a network that blocks UDP
   (or a phone hotspot behind a strict firewall). `chrome://webrtc-internals`
   should show a `relay` candidate pair, and audio still works.
9. Fallback: set `BOARD_MEDIA_PROVIDER=livekit`, redeploy Pages, reload →
   the board uses LiveKit with the same buttons and rules.
10. Without the Realtime secrets (and without LiveKit) the board loads with no
    mic/camera controls and everything else works.

Automated: `npm test` covers the access rules and state transitions
(`board-worker/src/media.test.ts`: non-admitted student, muted student pushing,
student pulling another student, mute during an in-flight push, end, reload,
expired sessions, provider fallback).
