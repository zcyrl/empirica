# Empo AI — API contracts

**Status:** draft. These are proposed contracts, not implemented routes.

All app-facing routes are same-origin under `/api/ai/*` and use the existing
Empirica session cookie. The AI service routes are internal, HTTPS-only, and
require a short-lived signed token.

## Authentication

### Browser → Pages Function

Reuse `userFromRequest` and the `empr_session` HttpOnly cookie. Do not add a
second login. Mutating routes keep the existing same-origin check.

### Pages Function → AI service

Mint a short-lived token (5 minutes) with:

```json
{
  "sub": "user_uuid",
  "role": "student",
  "teacher_id": 12,
  "course_id": 34,
  "plan": "free",
  "limits": {
    "messages_per_day": 15,
    "sources_per_answer": 4,
    "history_days": 7,
    "allow_uploads": false,
    "model_tier": "standard"
  },
  "entitlement_id": "uuid",
  "jti": "uuid",
  "iat": 1762000000,
  "exp": 1762000300
}
```

Sign with an HMAC or Ed25519 key shared only by the Pages Function and the AI
service. The AI service verifies the signature, expiry, `jti` replay (optional),
and that `teacher_id`/`course_id` match the thread.

Never put the raw session cookie, email, name, or provider keys in this token.

## App-facing routes

### `GET /api/ai/status`

Returns feature availability for the current user.

```json
{
  "enabled": true,
  "reason": null,
  "plans": ["free", "plus"],
  "entitlement": {
    "plan": "free",
    "status": "active",
    "limits": {
      "messages_per_day": 15,
      "sources_per_answer": 4,
      "history_days": 7,
      "allow_uploads": false
    },
    "usage": {
      "messages_today": 4,
      "uploads_today": 0,
      "resets_at": "2026-11-04T00:00:00+02:00"
    }
  },
  "teachers": [
    {
      "teacher_id": 12,
      "name": "Ms. Example",
      "courses": [
        { "course_id": 34, "name": "IGCSE Physics", "ai_enabled": true }
      ]
    }
  ]
}
```

If disabled, `enabled=false` with one of `global_off`, `no_entitlement`,
`teacher_not_enabled`, `service_unavailable`.

### `GET /api/ai/threads?course_id=34&cursor=...`

Returns the user's threads, newest first. The thread index is in D1.

```json
{
  "threads": [
    {
      "id": "uuid",
      "title": "Why is acceleration negative?",
      "teacher_id": 12,
      "course_id": 34,
      "last_message_at": "2026-11-03T18:22:11Z"
    }
  ],
  "next_cursor": null
}
```

### `POST /api/ai/threads`

Creates a thread. The server verifies enrollment and teacher AI enablement.

```json
{
  "course_id": 34,
  "title": "Why is acceleration negative?"
}
```

Response: `201` with the thread object. The title is optional; the first user
message can generate it asynchronously.

### `GET /api/ai/threads/:id`

Returns the thread with messages and citations. Paginate messages with
`before`/`limit`.

```json
{
  "thread": { "id": "uuid", "title": "...", "course_id": 34 },
  "messages": [
    {
      "id": "uuid",
      "role": "user",
      "content": "Why is acceleration negative in example 3?",
      "created_at": "..."
    },
    {
      "id": "uuid",
      "role": "assistant",
      "content": "In example 3, the car is slowing down [1]...",
      "citations": [
        {
          "id": "S1",
          "source_id": "uuid",
          "title": "Lesson 4 — Motion",
          "locator": { "page": 14, "section": "3.2" },
          "quote": "Acceleration points opposite to velocity when the object slows down.",
          "url": "/app/lesson/88"
        }
      ],
      "created_at": "..."
    }
  ]
}
```

### `POST /api/ai/threads/:id/turns`

Starts a turn and streams the answer. The request body:

```json
{
  "client_turn_id": "uuid",
  "message": "Why is acceleration negative in example 3?",
  "mode": "chat",
  "attachment_ids": []
}
```

`client_turn_id` is required for idempotency. `mode` is one of `chat`,
`homework`, `practice` (later). `attachment_ids` are only allowed on paid plans.

Response: `200 text/event-stream` (SSE) with the events below. If the client
cannot use SSE, use a resumable HTTP stream with the same event JSON.

### `GET /api/ai/turns/:id/events?after_seq=12`

Replays a turn's events for a reconnect. Returns the same event shape. This is
available for a limited retention window (for example, 24 hours).

### `POST /api/ai/turns/:id/cancel`

Cancels a running turn. Returns `202` if accepted, `409` if already finished.

### `POST /api/ai/messages/:id/feedback`

```json
{
  "rating": "up",
  "reason": null,
  "note": "The page citation was exactly what I needed."
}
```

`rating` is `up` or `down`; `reason` is required for down:
`wrong`, `not_from_material`, `unsafe`, `unhelpful`, `other`.

### `GET /api/ai/sources/:id`

Returns a citation source card, authorized to the user's tenant/course.

```json
{
  "id": "uuid",
  "title": "Lesson 4 — Motion",
  "type": "lesson",
  "locator": { "page": 14, "section": "3.2" },
  "quote": "Acceleration points opposite to velocity when the object slows down.",
  "url": "/app/lesson/88",
  "removed": false
}
```

### `POST /api/ai/attachments`

Paid only. Returns a short-lived signed R2 upload URL and an attachment ID. The
server validates the declared type and size before signing.

### Teacher routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/teacher/courses/:id/ai` | AI settings, sources, policy, status |
| `PUT` | `/api/teacher/courses/:id/ai` | Enable/disable, set policy |
| `POST` | `/api/teacher/courses/:id/ai/sources` | Add a lesson/homework/upload source |
| `DELETE` | `/api/teacher/courses/:id/ai/sources/:sourceId` | Remove a source |
| `POST` | `/api/teacher/courses/:id/ai/sources/:sourceId/retry` | Retry ingestion |
| `GET` | `/api/teacher/courses/:id/ai/insights` | Aggregate topics, unanswered, flagged |

Teacher routes require `users.role = 'teacher'` or `is_admin = 1`, and the
course must belong to the teacher.

### Admin routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/ai/users/:id` | Entitlement, usage, recent threads |
| `POST` | `/api/admin/ai/users/:id/grant` | Grant/extend a plan |
| `POST` | `/api/admin/ai/users/:id/revoke` | Revoke |
| `GET` | `/api/admin/ai/usage?from=&to=&teacher_id=` | Aggregate usage/cost |
| `POST` | `/api/admin/ai/kill-switch` | Enable/disable globally |
| `GET` | `/api/admin/ai/reports?status=open` | Answer reports |
| `POST` | `/api/admin/ai/reports/:id/resolve` | Resolve a report |

All admin routes require `is_admin = 1` and write an `ai_audit` row.

## Streaming events

Use SSE `data:` lines with a JSON object. Every event has `type`, `seq`, and
`turn_id`.

```
event: stage
data: {"type":"stage","seq":1,"turn_id":"...","stage":"retrieving","label":"Reading your lesson"}

event: content
data: {"type":"content","seq":2,"turn_id":"...","delta":"In example 3, "}

event: sources
data: {"type":"sources","seq":9,"turn_id":"...","sources":[...]}

event: done
data: {"type":"done","seq":10,"turn_id":"...","status":"completed","usage":{"input_tokens":1200,"output_tokens":310},"cost_micros":2400}
```

Event types:

| Type | Purpose |
| --- | --- |
| `stage` | Human-readable progress: retrieving, reading, writing. |
| `content` | Answer text delta. |
| `sources` | Citation list; may arrive before or during content. |
| `tool_call` | Optional; show a compact "checking the lesson" row. |
| `error` | Terminal or recoverable error with a code. |
| `done` | Terminal status and usage. |
| `ping` | Keep-alive every 15 seconds. |

Do not stream chain-of-thought. `stage` is a short product label, not the
model's reasoning.

## Error codes

| HTTP | Code | Meaning | User message |
| --- | --- | --- | --- |
| 400 | `invalid_request` | Missing/invalid field | "Please check your message and try again." |
| 401 | `unauthorized` | No session | "Please log in." |
| 403 | `not_enrolled` | Not enrolled in the course | "You are not enrolled in this course." |
| 403 | `teacher_not_enabled` | Teacher has not enabled AI | "Your teacher has not enabled Empo for this course." |
| 403 | `quota_exceeded` | Daily message cap | "You have used today's questions. Resets at ..." |
| 403 | `feature_disabled` | Global kill switch | "Empo is unavailable right now." |
| 404 | `not_found` | Thread/source not found or not owned | "We could not find that conversation." |
| 409 | `turn_in_progress` | Another turn is running | "Please wait for the current answer." |
| 413 | `payload_too_large` | Body/file too large | "That file is too large." |
| 429 | `rate_limited` | Too many requests | "Please slow down and try again." |
| 502 | `model_unavailable` | Provider error | "Empo is unavailable right now." |
| 504 | `turn_timeout` | Turn exceeded wall clock | "This answer took too long. Please try again." |

Never return provider names, stack traces, prompts, or token counts to the
student. Admin responses may include them.

## Internal AI service routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness; no auth |
| `GET` | `/ready` | DB/model/queue readiness; no auth |
| `POST` | `/internal/turn` | Start a turn; signed token; streams events |
| `GET` | `/internal/turns/:id/events` | Replay for the proxy |
| `POST` | `/internal/turns/:id/cancel` | Cancel |
| `POST` | `/internal/ingest` | Queue an ingestion job; signed service token |
| `POST` | `/internal/sources/:id/remove` | Remove a source |
| `POST` | `/internal/usage` | Optional batch usage write |
| `GET` | `/internal/entitlement/:userId` | Debug/admin read; signed service token |

The internal API is not exposed to the public internet. Use a private network,
a service binding, or an allowlist plus the signed token.

## Idempotency and retries

- `client_turn_id` is unique per thread. A retry returns the existing turn and
  its events; it does not double-charge.
- `Idempotency-Key` on teacher/admin mutations is optional but recommended.
- A failed turn that never reached the model does not consume quota.
- A failed turn that reached the model records usage and returns `retryable`.

## Versioning

Add `v1` to the internal API path when the first breaking change happens. The
app-facing API can stay unversioned under `/api/ai` because it ships with the
app. The stream event schema has a `schema_version` field in `done` metadata;
add it from day one.

## Open questions

- `[unknown]` SSE vs WebSocket for mobile. Start with SSE and a reconnect test.
- `[unknown]` Should citations stream before content? It improves perceived
  speed but can show a source that the answer does not use. Send them after the
  first content delta, then update.
- `[unknown]` Attachment upload: direct-to-R2 signed URL vs proxy. Direct is
  cheaper; proxy is simpler to scan. Start with proxy for the pilot.
