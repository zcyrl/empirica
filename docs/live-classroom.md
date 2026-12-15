# Live Classroom (LiveKit or Cloudflare Realtime)

A live class is one classroom — waiting room, blind audience, one-speaker rule,
hand-raise, recording notice, End class — that can run on either of two media
providers. The provider is chosen per deployment by `LIVE_MEDIA_PROVIDER`
(see §2.1); production still defaults to LiveKit while the Cloudflare Realtime
stage passes its decision tests (§8).

## What was added

- `functions/api/[[route]].ts` — production token + teacher-control endpoints. The token JWTs are signed with WebCrypto inside the Worker, so there is no Node-only dependency in the Cloudflare bundle. Endpoints: `/api/livekit/token`, `/join-request`, `/join-status`, `/waiting/accept`, `/waiting/decline`, `/participants`, `/participants/mute`, `/participants/permission`, `/speaker-token`, `/ingress`, `/ingress/stop`, `/hand-raise`, `/room/end`.
- `functions/api/_live.ts` — provider-neutral `/api/live/*` routes. The D1 waiting room is shared; on the Cloudflare path this file also proxies the socket and media to the `LiveRoom` Durable Object and forwards admission/mic/hand/recording/end. `join-status` returns the provider (and, on LiveKit, the class then uses the token endpoints above as before).
- `board-worker/src/live.ts` (+ the `LiveRoom` wrapper in `board-worker/src/index.ts`) — the Cloudflare room authority: admission, single-speaker rule with immediate SFU revoke, hand-raise, recording flag, teacher presence, End-class, over a push socket. Media is `board-worker/src/media.ts` running `livePolicy`.
- `app/src/lib/rtc/realtimeClient.ts` — shared browser transport (sessions, publish, pull/sync, receiver with reconnects). Board voice (`voice-cf.ts`) was refactored onto it unchanged.
- `app/src/components/live/TeacherLiveRoom.tsx` / `StudentLiveRoom.tsx` — the LiveKit stage (unchanged behaviour).
- `app/src/components/live/RealtimeTeacherRoom.tsx` / `RealtimeStudentRoom.tsx` — the Cloudflare stages. Same shell (shared `TeacherChrome.tsx` toolbar/drawer), no speaker side room, no iPad RTMP bridge.
- `app/src/lib/liveApi.ts` — provider-neutral API client for the Realtime stage. `app/src/lib/mediaErrors.ts` — generic device-permission errors (the LiveKit mapper in `livekitErrors.ts` builds on it).
- `server/livekit-express/` — optional Node/Express implementation using `livekit-server-sdk` (see its README).
- `scripts/build.mjs` — `Permissions-Policy` now allows `camera=(self)`, `microphone=(self)`, and `display-capture=(self)`. The previous `camera=()` / `microphone=()` would have blocked the classroom in production.

## Routes

| Role | SPA route |
| --- | --- |
| Teacher | `/app/live/teacher` (also the **Start live class** button in Teacher → Live Sessions) |
| Student | `/app/live/student/empirica-teacher-<teacherId>` (copy the invite link from the teacher studio top bar) |

## 1. Create a LiveKit project

1. Create a project at <https://cloud.livekit.io>.
2. Copy the WebSocket URL, API key, and API secret.

## 2. Configure Cloudflare

The repo already reads `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` from the Worker environment. Set them as encrypted secrets:

```bash
npx wrangler secret put LIVEKIT_URL
npx wrangler secret put LIVEKIT_API_KEY
npx wrangler secret put LIVEKIT_API_SECRET
```

For local development, create `.dev.vars` (do **not** commit it):

```bash
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxxxxxx
LIVEKIT_API_SECRET=your-livekit-api-secret
```

Then run the Pages dev server:

```bash
npm run build
npx wrangler pages dev dist --port 8787
```

In another terminal:

```bash
npm run dev --prefix app
```

`app/vite.config.ts` proxies `/api` to `127.0.0.1:8787`, so the SPA talks to the same endpoints as production.

## 2.1 Which provider runs a class

`LIVE_MEDIA_PROVIDER` (Pages var, `"livekit"` by default) picks the preferred
provider, with the same fallback rule as boards: if the chosen one is not
configured, the other is used; with neither, live classes report
"not configured" (the teacher config and student join return 503).

| `LIVE_MEDIA_PROVIDER` | Realtime secrets on `empirica-board` | LiveKit secrets | Class uses |
| --- | --- | --- | --- |
| `livekit` (default) | any | yes | LiveKit stage |
| `livekit` | yes | no | Cloudflare Realtime stage |
| `cloudflare` | yes | any | Cloudflare Realtime stage |
| `cloudflare` | no | yes | LiveKit stage |
| any | no | no | Not configured |

The room and identities are server-derived either way (`liveRoomName(teacherId)`,
hashed `t_…`/`s_…` identities) — raw user IDs never reach either SFU, and track
names are generic (`mic`, `cam`, `screen`, `screenaudio`). Usage on the
Cloudflare path is metered as `live_rt_ping` (egress), LiveKit as `live_ping`.

**Do not flip production to `cloudflare` until the decision tests in §8/§10 pass
side by side and the owner signs off.** The switch is per-deployment and takes
effect for new classes; a class already running keeps its provider.

## 3. Privacy model

### Cloudflare Realtime stage (provider = cloudflare)

There is no second room and no hidden-participant flag to work around. The
`LiveRoom` Durable Object is the single authority and decides, for every media
call, what each person may publish and pull (`livePolicy` in `media.ts`):

- **Students pull only the teacher's tracks** (mic, camera, screen, screen
  audio). Their pull responses and socket frames never contain another
  student's uid, track names or a count — the blind classroom is a
  subscription policy, not a client flag.
- **The teacher pulls only the current speaker's mic.** One student at a time
  may be the speaker; granting a second returns `409 "Another student is
  already speaking"`. Students may publish the mic only — camera/screen
  pushes are refused by the authority.
- **Revoke is immediate on the server.** Muting/revoking force-closes the
  student's published track and the teacher's pull of it on the SFU at once,
  without waiting for the student's browser (the same mechanism as board mute).
- **Waiting room first.** No socket and no media session exist before the
  teacher accepts (D1 approval checked by Pages, admission mirrored in the
  DO). An accepted student receives media only while the teacher is connected.
- **Control over a push socket.** Presence, hand-raise, mic permission,
  recording and End-class travel as DO→client messages (`teacher`, `hand`,
  `mic`, `recording`, `ended`, `attendees`, `media` nudges); every state
  change still goes through authenticated HTTPS, and the socket itself can
  only answer `ping`. The teacher's attendee list is pushed on change (the
  HTTP `GET /api/live/attendees` is a backstop), replacing the 3-second poll.
- **End class** closes every track and session on the SFU, clears the D1
  waiting requests and tells students "Class ended".

### Why there is a second room (LiveKit stage)

LiveKit's `hidden` flag is global: a hidden participant is invisible to **every** client, including the host. That also means the host's client cannot attach a hidden student's published microphone track — the host has no participant object for it. Granting mic in the audience room would therefore be silently broken.

The classroom therefore uses:

- **Main room** (`empirica-teacher-<id>`) — teacher publishes camera/mic/screen; all students are hidden, subscribe-only, and cannot publish anything.
- **Speaker side room** (`empirica-teacher-<id>-speaker`) — only **one** approved student at a time. The student publishes microphone only. The teacher joins as a hidden, subscribe-only listener, so the student sees no other participant and the teacher can actually hear them. No other student is ever in this room.

The backend refuses a second grant while a speaker is active (`409`), removes stale side-room connections, and deletes both rooms on “End class”. This is the only combination that gives you both a blind audience and an audible approved student.

### Student token

```ts
{
  roomJoin: true,
  canPublish: false,
  canSubscribe: true,
  canPublishData: false,
  hidden: true
}
```

`hidden: true` is the important part. LiveKit removes the participant from every other participant's view, including the host's client. That means:

- Students cannot enumerate each other.
- There is no student count in the student UI (and no count is sent to it).
- Students have no peer-to-peer WebRTC connections to each other; the topology is SFU (each client connects to LiveKit, not to another student).
- Students cannot publish data packets, so they cannot broadcast a payload containing their identity.
- The teacher's `useParticipants()` intentionally **does not** see students. The Attendees drawer uses `GET /api/livekit/participants`, which calls the server-side RoomService `ListParticipants` API. That API sees all participants, hidden or not.

Do not "fix" the empty `useParticipants()` list by removing `hidden: true`. That is the privacy boundary.

### Speaker side-room token (only after teacher approval)

```ts
{
  room: 'empirica-teacher-<id>-speaker',
  roomJoin: true,
  canPublish: true,
  canPublishSources: ['microphone'],
  canSubscribe: false,
  canPublishData: false,
  hidden: false
}
```

This token is short-lived (10 minutes) and is issued only after the server verifies `micAllowed === true` in the student's main-room metadata. `hidden: false` is required here so the teacher's hidden listener can attach the mic track. Only one student can be in this room at a time. The student's camera and screen share are never allowed.

### Teacher side-room listener token

```ts
{
  room: 'empirica-teacher-<id>-speaker',
  roomJoin: true,
  canPublish: false,
  canSubscribe: true,
  canPublishData: false,
  hidden: true
}
```

The listener is hidden so the approved student still sees no other participant, and it never publishes (the student already hears the teacher from the main room).

### Teacher token

```ts
{
  roomJoin: true,
  roomAdmin: true,
  canPublish: true,
  canPublishSources: ['camera', 'microphone', 'screen_share', 'screen_share_audio'],
  canSubscribe: true,
  canPublishData: true
}
```

The token's identity, teacher room, and role are derived on the server. A client-supplied identity or room that does not match the signed-in teacher is rejected.

### Server-side access checks

- Teacher: session → linked `teachers` row → active plan → room name `empirica-teacher-<teacherId>`.
- Student: session → `student` role → teacher room parsed from the link → enrollment in a course owned by that teacher.
- Admin/teacher endpoints (`participants`, `mute`, `permission`, `room/end`) require a teacher session and always use the caller's own room; they never accept a room from the browser.
- Student tokens cannot call the teacher endpoints and do not contain `roomAdmin`, `roomCreate`, or `roomList`.

## 4. Waiting room & teacher approval

Students do **not** receive a LiveKit token when they open the class link. The flow is:

1. Student calls `POST /api/livekit/join-request`.
2. The student sees a waiting screen with **“Teacher is in the classroom”** or **“Teacher hasn’t joined yet.”**
3. The student polls `GET /api/livekit/join-status` every 3 seconds.
4. The teacher sees the student in the **Waiting room** section of the Attendees drawer and clicks **Accept** or **Decline**.
5. Only after acceptance — and only while the teacher is actually connected — does `join-status` return a LiveKit token.
6. `POST /api/livekit/token` also enforces the approved request, so a student cannot bypass the waiting room by calling the token endpoint directly.

Requests live in D1 (`live_join_requests`) and expire after 15 minutes; an approved request lasts 2 hours. Declined requests can be retried. “End class” deletes all requests for the room.

## 5. Teacher controls

- **Mic / camera / screen share**: `localParticipant.setMicrophoneEnabled`, `setCameraEnabled`, `setScreenShareEnabled`. Screen-share cancel (`NotAllowedError`/`AbortError`) is treated as a normal cancel, not a device failure.
- **Attendees drawer**: polls `/api/livekit/participants` every 3 seconds while the tab is visible, and refreshes immediately when a hand-raise data packet arrives. This avoids a websocket server while staying responsive. “Mic on” is read from the side room, not from the hidden main room.
- **Allow mic**: checks that no other student is already speaking, then stores `micAllowed` in the student's metadata. The audience room stays publish-disabled; the metadata update (plus a private control packet) is the approval signal. The teacher's hidden side-room listener is already connected, so it can hear the student as soon as they join the side room.
- **Revoke mic / Mute**: clears `micAllowed`, keeps the audience room publish-disabled, removes the student from the side room, clears the hand-raise flag, and sends a private control packet to that student only.
- **End class**: deletes both LiveKit rooms, disconnecting everyone. Students see “Class ended”.

On the Cloudflare stage the same controls exist with the LiveKit mechanics
swapped out: mic/camera/screen toggles publish per-purpose connections
through `/api/live/media/*`; **Allow mic** is `POST /api/live/mic`, which the
DO enforces server-side (409 for a second speaker, SFU cut on revoke) and
signals with a private `{t:'mic'}` socket message; the Attendees drawer is fed
by socket pushes instead of polling; **End class** is `POST /api/live/end`.
Recording works the same on both: the teacher records locally and students are
told (`POST /api/live/recording` on the Realtime stage).

## 6. Student raise hand

- The student calls `POST /api/livekit/hand-raise`.
- The server stores `handRaised: true` in the participant's metadata (readable only through the server listing) and sends a private data packet to the teacher.
- The teacher sees the hand badge and gets a toast. The teacher can then grant mic access.
- The student receives a private `mic-permission` control packet and a `ParticipantPermissionsChanged` event. They see an “Unmute to speak” button.
- “Unmute” fetches a short-lived side-room token and mounts a hidden second `LiveKitRoom` that publishes the microphone only. The click is the browser gesture for mic permission. There is no auto-unmute.
- If permission is revoked, the side-room connection is torn down immediately, the server removes the student from the side room, and the main-room track (if any) is muted.

## 7. Device permission errors

`app/src/lib/livekitErrors.ts` maps:

- `NotAllowedError` / `PermissionDeniedError` / `SecurityError`
- `NotFoundError` / `DevicesNotFoundError`
- `NotReadableError` / `TrackStartError`
- `OverconstrainedError` / `ConstraintNotSatisfiedError`
- `AbortError`
- LiveKit `MediaDeviceFailure` values

into a titled banner with an explanation, a browser-settings hint, and a retry action. Screen-share cancellation is not shown as an error.

## 8. Operational notes

- Token TTL is 2 hours. LiveKit automatically refreshes connected-client tokens (including after permission changes). If a tab reconnects after a full disconnect, refresh the page to fetch a new token.
- The Attendees drawer shows server-side connection **state** (`JOINING`, `JOINED`, `ACTIVE`, `DISCONNECTED`), join time, mic/camera state, and whether mic publishing is allowed. It does **not** show RTT/ping or WebRTC quality, because that data lives only in each hidden student's own client. Adding per-student RTT requires an explicit heartbeat; do not make students visible to get it.
- `VITE_LIVEKIT_API_URL` can point the React client at the standalone Express service. Leave it unset to use the Cloudflare endpoints.
- **Provider flip gate.** `LIVE_MEDIA_PROVIDER` stays `livekit` in production until the decision tests pass side by side (same class/devices/network on both providers): blind classroom (0 peer identifiers in student frames/`/media/sync`), waiting room (no RTCPeerConnection or media 200s before accept), revoke ≤1 s with the student's tab frozen, one-speaker 409, student cam/screen push refused, End class stops all media ≤2 s, TURN on UDP-blocked networks, cross-device joins (Safari iOS, Android Chrome, Windows/macOS), reconnect without reload, desktop screen share with audio, board voice regression after the shared-client extraction, and the iPad Gate 0 test in §9. Record cost per student-hour, join time, latency and audio/video quality differences before flipping; keep LiveKit as fallback for at least two weeks after any flip.



## 9. iPad screen sharing

**Cloudflare stage:** Safari on iPadOS 27 exposes
`navigator.mediaDevices.getDisplayMedia()` (system picker, normal
`MediaStream`), so iPad screen share is the same built-in **Share screen**
button as desktop — the video publishes as the `screen` purpose and its audio
(if the picker offers it) as `screenaudio`. No broadcaster app, no stream key,
no RTMP. The button is gated only on feature detection
(`typeof navigator.mediaDevices?.getDisplayMedia === 'function'`), never on
the user agent; iPadOS 26 and older simply do not get the button. Constraints
are tolerant (`{video:{frameRate:{ideal:15,max:30}}, audio:true}` with a
video-only retry), the plan's resolution cap is applied after capture, and a
capture stopped from Control Centre (`track.onended`) unpublishes and returns
the stage to the camera.

**Pending device test (owner, Gate 0):** the one unknown is whether iPadOS
keeps the capture running — showing the other app — while Safari is
backgrounded. Until that is verified on a real iPadOS 27 device (Safari and
Chrome), treat iPad share on the Realtime stage as unproven. If the background
test fails, iPad share is dropped on this stage and iPad teachers use Board
sessions; do not reintroduce an RTMP/WHIP bridge for it.

**LiveKit stage:** the older **iPad / RTMP screen share** button still exists
there. It creates a LiveKit Ingress and returns an RTMP server URL and stream
key for a ReplayKit broadcaster app (e.g. Larix); the ingress participant
publishes a `SCREEN_SHARE` track into the main room. This needs LiveKit
Ingress enabled on the project, and the stream key is only returned to the
authenticated teacher. The Realtime stage hides this button entirely (the
`/api/live/ipad` endpoints answer 410 pointing at Share screen).

## 10. Manual test checklist

1. Teacher opens `/app/live/teacher`, starts camera + mic, sees their own stage.
2. Student A opens the invite link. They see “Waiting for Dr …”, the teacher-presence badge, and no participant count.
3. Teacher joins and sees Student A in the Attendees drawer → Waiting room. Student A's screen changes to “Teacher is in the classroom” but they still cannot enter.
4. Teacher clicks Accept → Student A gets “You're approved” → Enter classroom → joins.
5. Student B opens the link and is also held in the waiting room. Teacher can accept or decline them.
6. In Student A's DevTools → Network → WS frames, no Student B identity/participant update appears.
7. Teacher opens Attendees: connected hidden students are listed with live state.
8. Student A raises hand → teacher sees the hand badge/toast → teacher grants mic → Student A gets “Unmute to speak”. The teacher must actually hear Student A's mic. Student A's main-room token stays subscribe-only (`canPublish: false`), and DevTools shows a second side-room connection to `...-speaker` with only the hidden teacher listener.
9. While Student A is speaking, try to grant Student B → backend returns 409 (“Another student is already speaking”). Revoke Student A first.
10. Teacher revokes mic or clicks Mute → Student A's side-room mic stops immediately and Student A is removed from the side room; Student B is unaffected.
11. Teacher shares screen from a desktop → both students see it and hear its audio.
12. On iPad, click the tablet button → RTMP URL + stream key appear. Start Larix Broadcaster with those values → the iPad screen appears on the teacher stage and on both student screens.
13. Teacher ends class → both students see “Class ended”; waiting requests are cleared.
14. Deny camera permission and try toggling the camera → actionable error banner with retry, no crash.
15. Deny microphone permission and click “Unmute to speak” → actionable mic error with retry; the classroom stays connected.

### Cloudflare Realtime stage (repeat 1–15 adapted, plus)

16. With the waiting room pending, the student's DevTools show no `RTCPeerConnection` and no `/api/live/media` 200 responses; the socket endpoint itself refuses (403).
17. Student A's socket frames and `/media/sync`/`pull` responses never contain student B's uid, track names or a count. `chrome://webrtc-internals` inbound tracks are the teacher's only.
18. Grant A the mic → the teacher hears A. Grant B → 409. Revoke A with A's tab frozen (DevTools pause) → the teacher stops hearing A within about 1 s.
19. Desk-level on the student: force `push` with purpose `cam`/`screen` via DevTools fetch → refused (403). A's own "Unmute to speak" publishes `mic` only, in the same connection — no second room (Network shows no `…-speaker`).
20. Teacher shares a tab **with audio** → both students see and hear it; stop share → camera returns. On iPadOS 27 (Gate 0): Share screen works in Safari, keeps showing other apps while Safari is backgrounded (or record the failure here and drop iPad share — see §9), and stops cleanly from Control Centre.
21. Restrictive network (UDP blocked) → still connects through TURN (`relay` candidate pair). Drop Wi-Fi 10 s mid-class → media returns without a reload.
22. 720p plan vs 1080p plan: sent resolution in `chrome://webrtc-internals` matches the plan cap for camera and screen.
23. Board regression: the board voice/camera checklist in `docs/board-sessions.md` still passes (shared transport), and with `LIVE_MEDIA_PROVIDER=livekit` (or Realtime secrets removed in dev) classes fall back to the LiveKit stage unchanged; with neither provider configured, config/join report 503 and nothing crashes.
