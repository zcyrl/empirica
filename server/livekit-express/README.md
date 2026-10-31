# Empirica Live Classroom API (Express + livekit-server-sdk)

This service is the Node/Express implementation of the Live Classroom backend. It is **optional** for this repository: the same core token/control endpoints are already implemented in `functions/api/[[route]].ts` for Cloudflare Pages. Use this service if you deploy the API on Node instead.

> **Feature note:** the production Cloudflare implementation also includes the teacher-approved waiting room (`live_join_requests`) and the iPad RTMP/Ingress bridge. Those stateful features are not part of this standalone reference service yet. The React student flow calls `/join-request` and `/join-status`, so use the Cloudflare endpoints (or add equivalent persistence) when deploying the waiting room.

## What it guarantees

- The browser never chooses its own role, identity, or room. `role`, `identity`, and `roomName` in the request body are checked against the signed-in session.
- Teacher room ownership is resolved through the existing `/api/teacher/room` endpoint.
- Student access is checked against real course enrollments from `/api/courses`.
- Student tokens are subscribe-only and include `hidden: true`.
- Students cannot see each other, the attendee count, or other students' tracks. LiveKit's hidden-participant permission removes them from the shared participant view.
- Students cannot publish data packets, so they cannot broadcast their identity.
- Teacher attendee management uses the RoomService API, not a client participant list, because hidden participants are invisible to **all** clients (including the host).
- Revoking microphone permission preserves `hidden: true`, so a student never becomes visible after a teacher action.
- The audience room remains `canPublish: false` even while a student is approved. Approval is an explicit metadata flag plus a private control message; publishing only happens in the one-speaker side room.
- Approved speaking happens in a **single-speaker side room**. A hidden student's published mic cannot be heard by the host in the main room (the host has no participant object to attach it to), so the teacher joins a hidden, subscribe-only listener in the side room. Only one student can be there at a time; the backend returns `409` if another student is already speaking. This is what makes the mic grant actually audible while keeping every student invisible to every other student.

## Run locally

```bash
cd server/livekit-express
cp .env.example .env
# edit .env with your LiveKit credentials
npm install
npm run dev
```

The service listens on `http://127.0.0.1:8788` by default.

Start the existing app in another terminal:

```bash
cd ../../
npm run build --prefix app
npx wrangler pages dev dist --port 8787
```

To point the React app at this service, create `app/.env.local`:

```bash
VITE_LIVEKIT_API_URL=http://127.0.0.1:8788
```

Restart Vite after adding the variable. The API client sends cookies with `credentials: "include"`, so the Express service must run on the same site (or a subdomain of the same site) as the app. If the cookie domain does not cover the API host, the browser will not send the session.

## Production

The preferred deployment is to put this service behind the **same origin** as the SPA, e.g. reverse-proxy `/api/livekit/*` to Node. In that case leave `VITE_LIVEKIT_API_URL` unset.

If you deploy it on a separate origin:

1. Set `CORS_ORIGIN` to the exact SPA origin(s), comma-separated.
2. Ensure the `empr_session` cookie is valid for that host (same parent domain / cookie `Domain`), or use a same-origin proxy.
3. Set `EMPIRICA_ORIGIN` to the public origin of the existing app.
4. Run behind HTTPS; `SameSite=Lax` cookies are not sent on cross-site requests.

Set LiveKit credentials as environment variables/secrets. Never put `LIVEKIT_API_SECRET` in the React bundle.

## Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/livekit/token` | signed-in user | Issue a teacher or student token |
| `GET` | `/api/livekit/participants` | teacher | List hidden students via RoomService |
| `POST` | `/api/livekit/participants/mute` | teacher | Remote-mute + revoke mic publish |
| `POST` | `/api/livekit/participants/permission` | teacher | Grant/revoke student mic approval |
| `POST` | `/api/livekit/speaker-token` | granted student / teacher | Enter the single-speaker side room |
| `POST` | `/api/livekit/hand-raise` | student | Raise/lower hand (stored in metadata) |
| `POST` | `/api/livekit/room/end` | teacher | Delete the room and disconnect everyone |
| `GET` | `/healthz` | public | Liveness check |

## Token grants

Teacher:

```js
roomJoin: true,
roomAdmin: true,
canPublish: true,
canPublishSources: ['camera', 'microphone', 'screen_share', 'screen_share_audio'],
canSubscribe: true,
canPublishData: true
```

Student (audience):

```js
roomJoin: true,
canPublish: false,
canSubscribe: true,
canPublishData: false,
hidden: true
```

Student (side room, only after `micAllowed` is verified server-side):

```js
room: 'empirica-teacher-<id>-speaker',
roomJoin: true,
canPublish: true,
canPublishSources: ['microphone'],
canSubscribe: false,
canPublishData: false,
hidden: false // required so the teacher's hidden listener can attach the track
```

Teacher side-room listener:

```js
room: 'empirica-teacher-<id>-speaker',
roomJoin: true,
canPublish: false,
canSubscribe: true,
canPublishData: false,
hidden: true
```

No audience student token contains `roomAdmin`, `roomCreate`, or `roomList`.

## Notes on "ping / quality"

LiveKit's client-side connection quality and RTT exist only in the participant's own client. Hidden participants are deliberately absent from other clients' signaling state, so the host cannot read their RTT from `useParticipants()` or DevTools. The Attendees drawer therefore shows the authoritative server-side state (`JOINING`, `JOINED`, `ACTIVE`, `DISCONNECTED`), join time, and published/muted tracks. If you need per-student RTT, add an explicit heartbeat that the student sends to your backend; do not un-hide the student to obtain it.
