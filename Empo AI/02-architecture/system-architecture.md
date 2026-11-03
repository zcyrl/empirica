# Empo AI — system architecture

**Status:** proposal. No component in this document exists yet.

## Working decision

Run Empo as a **separate Python service**, not inside a Cloudflare Pages
Function. Keep Empirica's existing Cloudflare app and D1 database as the system
of record for identity, teachers, courses, entitlements, and usage.

Why:

- DeepTutor's runtime, document parsing, embeddings, and agent loop are Python
  and do not fit the Pages Function CPU/memory model.
- Ingestion and retrieval are long-running and benefit from a normal process.
- A separate service can be scaled, deployed, and rolled back independently.
- It keeps the paid AI risk away from the existing app's deploy path.

Trade-off: one more service to run, secure, and monitor. The pilot is small
enough to accept that; the alternative (porting the loop and RAG to Workers)
is more work and more risk.

## Context diagram

```
┌──────────────────────────────────────────────────────────────────┐
│ Empirica web app (React, Cloudflare Pages)                       │
│  - existing auth shell, courses, lessons, homework               │
│  - new Empo panel: threads, streaming answer, citations          │
│  - teacher AI panel: enable, policy, sources                     │
│  - admin AI panel: grants, usage, kill switch                    │
└───────────────┬──────────────────────────────────────────────────┘
                │ same-origin HTTPS, existing session cookie
                ▼
┌──────────────────────────────────────────────────────────────────┐
│ Pages Functions /api/ai/*  (thin control plane)                  │
│  - authenticate the Empirica session                             │
│  - check entitlement + daily quota in D1                         │
│  - mint a short-lived signed AI token                            │
│  - proxy the stream, or return a direct stream URL               │
│  - own thread index, usage summary, audit                        │
└───────────────┬──────────────────────────────────────────────────┘
                │ signed token + tenant IDs, HTTPS
                ▼
┌──────────────────────────────────────────────────────────────────┐
│ Empo AI service (FastAPI, one Python process for the pilot)      │
│  - /turn: agent loop, retrieval, citations, refusal              │
│  - /ingest: parse, chunk, embed, index                           │
│  - /internal/usage: token + cost records                         │
│  - /health, /ready                                               │
│  - prompt packs, tool registry, model router                     │
└───────┬───────────────────────┬──────────────────────┬───────────┘
        │                       │                      │
        ▼                       ▼                      ▼
┌───────────────┐      ┌──────────────────┐    ┌──────────────────┐
│ Postgres      │      │ R2 / object store│    │ Model providers  │
│ + pgvector    │      │ original files   │    │ chat, embedding, │
│ threads,      │      │ source PDFs,     │    │ rerank, vision   │
│ messages,     │      │ images           │    │                  │
│ chunks, jobs  │      └──────────────────┘    └──────────────────┘
└───────────────┘
```

## Components

### 1. Empirica web app

Adds:

- a student **Empo** entry in the sidebar, enabled only when the feature flag
  and entitlement allow it;
- a thread list and chat panel;
- citation cards that open the existing lesson/homework source;
- a teacher **AI study companion** panel on a course;
- an admin **AI access & usage** panel.

It does not call the model, hold an API key, or know the retrieval internals.
It calls the existing Pages API.

### 2. Pages Functions `/api/ai/*` (control plane)

Responsibilities:

- authenticate with the existing session cookie (`userFromRequest`);
- authorize the student's enrollment in the selected course;
- check `ai_entitlements` and `ai_usage_daily` in D1;
- mint a short-lived token (`sub`, `role`, `tenant`, `course`, `plan`,
  `limits`, `exp`, `jti`) signed with a secret shared with the AI service;
- forward the turn to the AI service and proxy the stream;
- write the thread index and usage summary back to D1;
- enforce a request size limit and a per-user rate limit.

It does **not** parse documents, generate embeddings, or run the agent loop.

### 3. Empo AI service (data plane)

Responsibilities:

- validate the token and the tenant/course scope;
- load the thread and recent messages;
- retrieve only from the permitted tenant/course namespace;
- run the bounded agent loop;
- stream events with citations;
- record per-turn usage and cost;
- return a clear refusal when the material does not support an answer.

The pilot runs **one process**. The turn is persisted before streaming, so a
dropped client can resume. Do not add a worker pool or leader election until
there is a measured need.

### 4. Ingestion worker

A background task inside the same service for the pilot (a queue table plus a
worker loop), or a separate process later.

Flow:

```
teacher uploads -> R2 -> ingestion job -> parse -> clean -> chunk
-> embed -> write chunks/embeddings -> mark source ready
-> old index stays live until the new one is ready
```

The teacher sees a status: `queued`, `parsing`, `chunking`, `embedding`,
`ready`, `failed`. A failed job keeps the old index live.

### 5. Postgres + pgvector

Owns:

- threads, messages, turns, turn events;
- sources, chunks, embeddings, ingestion jobs;
- student profile and learning events (pilot memory);
- usage events (detailed) and eval runs.

Why not D1 for this? D1 is excellent for the existing relational app, but the
AI service needs vector search, long text, and a Python driver. Keeping the
content store next to the service avoids a second network hop and a second
schema migration system.

### 6. D1 (system of record)

Owns:

- `ai_entitlements` — plan, status, limits, period, source;
- `ai_usage_daily` — the quota counters the API checks;
- `ai_thread_index` — a lightweight list for the app (id, user, teacher,
  course, title, last_message_at);
- `ai_audit` — grants, revocations, settings changes, kill switch;
- optional `ai_source_index` — source status for the teacher panel.

Why duplicate the thread index? The app needs a fast list without calling the
AI service; the AI service owns the messages. The index is a cache, not the
source of truth. A reconciliation job can rebuild it.

### 7. R2

Stores original teacher uploads and student attachments. The AI service reads
via a signed URL or a service binding. Do not store parsed text only; keep the
original for re-index and citation.

### 8. Model providers

- Chat model: one primary, one fallback.
- Embedding model: fixed per index version.
- Reranker: optional in phase 1, expected in phase 2.
- Vision model: paid file/photo questions only, if needed.

All provider keys live in the AI service's secret store, never in the browser
or D1.

## Turn flow (student asks)

```
1. UI POST /api/ai/threads/:id/turns  (same-origin, session cookie)
2. Pages Function:
   a. userFromRequest
   b. verify enrollment + teacher AI enabled
   c. atomic quota check in D1
   d. mint signed token
   e. POST /turn to AI service with idempotency key
3. AI service:
   a. verify token, tenant, course, limits
   b. insert turn row, status=running
   c. retrieve top-k chunks filtered by tenant/course/source
   d. run loop (max rounds, max tokens, max wall time)
   e. stream events: stage, content, sources, done
   f. write messages, turn events, usage
4. Pages Function:
   a. proxy events to the browser
   b. on done, update ai_thread_index and ai_usage_daily
5. UI renders the answer and citation cards.
```

### Quota and idempotency details

- The quota check is an atomic D1 statement, not a read-then-write.
- The `client_turn_id` is unique per user/thread; a retry returns the same turn.
- A turn that fails before the model call does not decrement the message count.
- A turn that fails after the model call records the tokens and returns a
  retryable error.
- The AI service re-checks the signed limits; it does not trust the D1 counter
  alone.

## Ingestion flow (teacher adds a source)

```
1. Teacher selects a file in the course AI panel.
2. UI uploads to R2 via a short-lived signed URL from Pages Functions.
3. Pages Function creates an ai_source row (status=queued) and calls
   POST /ingest with the source ID and R2 key.
4. AI service downloads the file, validates type/size, parses, chunks, embeds.
5. New chunks are written under a new index version; the old version stays live.
6. On success, the source becomes ready and the new version becomes active.
7. On failure, the source is failed and the old version stays active.
8. The teacher sees the status and can retry or remove.
```

## Deployment shapes

### A. One small VM / PaaS (recommended for the pilot)

- AI service container + Postgres (managed or same host) + object storage (R2).
- Cloudflare Pages stays as-is.
- One region close to Egypt/Europe.
- Daily backups, a health check, and a spend cap at the model provider.

### B. Cloudflare-native (fallback, not first)

- Workers AI + Vectorize + D1 + Durable Objects.
- Pros: no new server, close to the app.
- Cons: porting the Python loop/RAG, CPU/memory limits, fewer model choices,
  harder PDF parsing. Only choose this if running a service is unacceptable.

### C. Embedded in Pages Functions

Not viable for the full feature. A Pages Function can proxy and enforce quota,
but it cannot run the Python stack or a long ingestion job.

## Environments

| Environment | Purpose | Data |
| --- | --- | --- |
| Local | Developer laptop | Synthetic teacher, 3 lessons, 20 questions |
| Staging | Internal test | `empirica.pages.dev` + a staging AI service |
| Production | Pilot | Real teacher/course, 20–30 students |

The custom domain is not required for any of these. `[domain]` work is limited
to the public production URL, email sending, and SEO.

## Failure modes and behaviour

| Failure | Behaviour |
| --- | --- |
| AI service down | UI shows "Empo is unavailable; your lessons are still here." No quota consumed. |
| Model timeout | Turn marked `failed`; retry is free; partial answer is not shown as complete. |
| Stream drop | Turn continues server-side; UI reconnects with `after_seq` and replays. |
| Quota store down | Fail closed: do not start a turn. Show a retry message. |
| Ingestion fails | Source marked `failed`; old index stays live; teacher can retry. |
| Cross-tenant filter missing | Fail closed: refuse the turn, alert. This is a security incident. |
| Cost spike | Kill switch or per-user cap; admin alert. |
| Citation source deleted | Answer still readable; citation marked "source removed". |

## Security boundaries

1. **Browser → Pages Function:** existing session cookie, same-origin,
   CSRF protection already used by the app.
2. **Pages Function → AI service:** signed short-lived token, HTTPS, no raw
   session cookie.
3. **AI service → Postgres/R2:** private network/credentials; no public access.
4. **AI service → model provider:** outbound HTTPS; keys in the service secret
   store.
5. **Tenant boundary:** every query carries a tenant ID derived from the token,
   never from the request body or model output.

## Scaling path

- 1 teacher / 30 students: one process, one Postgres, one worker.
- 10 teachers / 300 students: add a worker process, a queue, and per-tenant
  rate limits; keep one database.
- 100 teachers / 3,000 students: partition by tenant, add read replicas,
  separate ingestion workers, and a model gateway with per-tenant budgets.

Do not build the 100-teacher version for the pilot.

## Open questions

- `[unknown]` Is a separate service acceptable operationally, or does the team
  want a Cloudflare-only deployment even at the cost of a simpler feature set?
- `[unknown]` Which model provider gives the best Arabic/English quality per
  dollar? Benchmark before choosing.
- `[unknown]` Does the pilot need streaming over WebSocket, or is SSE enough?
  Prefer SSE unless there is a measured need for bidirectional input.
- `[domain]` The production public URL, email sender, OAuth callbacks, and
  search metadata wait for the domain.
