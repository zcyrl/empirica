# Live Classroom (LiveKit)

## What was added

- `functions/api/[[route]].ts` — production token + teacher-control endpoints. The token JWTs are signed with WebCrypto inside the Worker, so there is no Node-only dependency in the Cloudflare bundle. Endpoints: `/api/livekit/token`, `/join-request`, `/join-status`, `/waiting/accept`, `/waiting/decline`, `/participants`, `/participants/mute`, `/participants/permission`, `/speaker-token`, `/ingress`, `/ingress/stop`, `/hand-raise`, `/room/end`.
- `app/src/components/live/TeacherLiveRoom.tsx` — teacher studio, broadcast stage, controls, and Attendees drawer.
- `app/src/components/live/StudentLiveRoom.tsx` — theater view of the teacher only, raise-hand flow, audio-unlock prompt.
- `app/src/lib/livekitApi.ts` — typed API client.
- `app/src/lib/livekitErrors.ts` — friendly camera/mic/screen-share permission errors.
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

## 3. Privacy model

### Why there is a second room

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



## 9. iPad screen sharing (RTMP bridge)

Browser-only screen capture is not possible on iPadOS Safari. `getDisplayMedia()` is either absent or unreliable, and all iOS browsers use WebKit, so Chrome on iPad has the same limitation.

The teacher studio includes an **iPad / RTMP screen share** button. It creates a LiveKit Ingress and returns:

- RTMP server URL, e.g. `rtmps://…rtmp.livekit.cloud/x`
- stream key

The teacher opens that connection in **Larix Broadcaster** (or another RTMP app that supports ReplayKit screen capture), starts the screen broadcast, and returns to the classroom. The ingress participant publishes a `SCREEN_SHARE` track into the same main room; the teacher stage and students see it automatically. The ingress participant is filtered out of the Attendees list.

This requires LiveKit **Ingress** to be enabled on the project. The API is tested against the Empirica LiveKit project. The stream key is a secret and is only returned to the authenticated teacher.

> Local screen capture remains the preferred path on macOS, Windows, Linux, and Android Chrome. The RTMP bridge is the only practical way to share an iPad screen without building a native ReplayKit app.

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
