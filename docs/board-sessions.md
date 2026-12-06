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
  video tile (when voice is available).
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
  both their microphone and camera off.
- The teacher appears in a small video tile when their camera is on; students see
  their own camera preview but never each other.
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
- `functions/api/_board.ts` — authentication, access rules and forwarding
  (`GET /api/boards/:id`, `/ws`, `POST /assets`, `GET /assets/:hash`).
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

### Voice and video

Board voice and video reuse the live-class LiveKit project (`LIVEKIT_*` secrets) —
there is nothing new to configure. Without those secrets the board works normally
and the voice/camera controls are hidden (mute still records the student's status).

- Main room `empirica-board-<id>`: the teacher publishes their microphone and
  camera; admitted students join hidden and subscribe-only.
- Speaker rooms `empirica-board-<id>-s-<hash>`: one per unmuted student, who may
  publish their microphone and camera (10-minute token) and cannot hear or see
  anyone. The teacher joins each as a hidden listener. Students never see or hear
  each other.
- Camera uses the same grant as the microphone: a muted student cannot turn
  either on. Muting disconnects the teacher's listener at once and removes the
  student from their room; tokens are only issued to admitted (and, for
  publishing, unmuted) students.
- LiveKit identities and room names are hashes; raw user IDs never reach LiveKit.

### Access rules

- Teacher: owns the session's teacher room → read/write. Opening the board starts it.
- Student: `student` role, enrolled in a course of that teacher, room active,
  session started and not ended → read only.
- WebSocket upgrades require a same-origin `Origin` header.
- Page uploads: teacher only, PNG/JPEG/WebP ≤ 2 MB each, 600 per 10 minutes.
- **End** disconnects students (close code 4000) and keeps the board; reopening
  resumes it. **Deleting** the session also deletes its strokes and pages.

### Limits

24 tabs, 200 pages per tab, 60 MB per imported file, 50,000 strokes per board,
40,000 points per stroke.

## Deploy

The Durable Object worker must exist before the Pages project that binds to it.

```bash
npm run db:migrate:boards        # adds teacher_sessions.kind
npm run board:deploy             # deploys the empirica-board worker
npm run build && npx wrangler pages deploy dist --project-name empirica
```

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
