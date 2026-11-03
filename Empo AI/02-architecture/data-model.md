# Empo AI — data model

**Status:** draft. SQL is illustrative; it is not a migration.

The model is split deliberately:

- **D1** owns identity-adjacent facts and the counters the API enforces:
  entitlements, daily usage, thread index, audit.
- **Postgres** owns AI content: threads, messages, turns, events, sources,
  chunks, embeddings, ingestion jobs, detailed usage, and evaluation runs.

Do not duplicate message content in D1. The thread index is a cache for the
app's list view.

## D1 tables

### `ai_entitlements`

```sql
CREATE TABLE IF NOT EXISTS ai_entitlements (
  id          TEXT PRIMARY KEY,              -- uuid
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_key    TEXT NOT NULL,                 -- 'free' | 'plus' | 'teacher_bundle'
  status      TEXT NOT NULL,                 -- 'active' | 'past_due' | 'canceled' | 'expired'
  source      TEXT NOT NULL,                 -- 'default' | 'manual' | 'payment' | 'teacher_bundle'
  teacher_id  INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
  starts_at   INTEGER NOT NULL,
  ends_at     INTEGER,                       -- NULL = no expiry (free is daily, not time-bound)
  limits_json TEXT NOT NULL,                 -- snapshot of the plan limits
  note        TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_entitlements_user
  ON ai_entitlements(user_id, status, ends_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_entitlements_one_active
  ON ai_entitlements(user_id)
  WHERE status = 'active';
```

The unique partial index enforces one active entitlement per user. A plan
change is an update, not a second row; history goes to `ai_audit`.

### `ai_usage_daily`

```sql
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date    TEXT NOT NULL,               -- YYYY-MM-DD in Africa/Cairo
  messages      INTEGER NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros   INTEGER NOT NULL DEFAULT 0,  -- USD millionths, integer
  uploads       INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (user_id, usage_date)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_date ON ai_usage_daily(usage_date);
```

Why integer micros: floating-point money drifts. One micro-USD is 1/1,000,000
USD; a $0.002 turn is 2,000 micros.

### `ai_thread_index`

```sql
CREATE TABLE IF NOT EXISTS ai_thread_index (
  id             TEXT PRIMARY KEY,           -- same ID as Postgres thread
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  teacher_id     INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  course_id      INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  last_message_at INTEGER,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_threads_user
  ON ai_thread_index(user_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_threads_course
  ON ai_thread_index(course_id, last_message_at DESC);
```

### `ai_audit`

```sql
CREATE TABLE IF NOT EXISTS ai_audit (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,                 -- grant | revoke | plan_change | kill_switch | source_remove
  target_type TEXT,                          -- user | teacher | course | platform
  target_id   TEXT,
  metadata_json TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_audit_created ON ai_audit(created_at DESC);
```

### `ai_source_index` (optional in D1)

The AI service is the source of truth for source status. D1 keeps a copy only
if the teacher panel needs a fast list without calling the AI service.

```sql
CREATE TABLE IF NOT EXISTS ai_source_index (
  id          TEXT PRIMARY KEY,
  teacher_id  INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,                 -- 'lesson' | 'homework' | 'upload' | 'link'
  source_ref  TEXT NOT NULL,                 -- 'lesson:42', 'homework:7', 'r2:...'
  title       TEXT NOT NULL,
  status      TEXT NOT NULL,                 -- queued | parsing | chunking | embedding | ready | failed
  error       TEXT,
  updated_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_sources_course ON ai_source_index(course_id, status);
```

The source tables should be additive migrations. Do not edit the live
`schema.sql` in place without a migration for existing databases.

## Postgres tables

### Threads and messages

```sql
CREATE TABLE ai_threads (
  id           UUID PRIMARY KEY,
  user_id      TEXT NOT NULL,
  teacher_id   INTEGER NOT NULL,
  course_id    INTEGER NOT NULL,
  title        TEXT NOT NULL DEFAULT 'New conversation',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_threads_user ON ai_threads(user_id, updated_at DESC);

CREATE TABLE ai_messages (
  id           UUID PRIMARY KEY,
  thread_id    UUID NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('user','assistant','system','tool')),
  content      TEXT NOT NULL,
  citations    JSONB NOT NULL DEFAULT '[]',
  model        TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_messages_thread ON ai_messages(thread_id, created_at);
```

### Turns and events

```sql
CREATE TABLE ai_turns (
  id                UUID PRIMARY KEY,
  thread_id         UUID NOT NULL REFERENCES ai_threads(id) ON DELETE CASCADE,
  client_turn_id    TEXT NOT NULL,
  status            TEXT NOT NULL,           -- queued | running | completed | failed | cancelled
  capability        TEXT NOT NULL DEFAULT 'chat',
  error_code        TEXT,
  retryable         BOOLEAN NOT NULL DEFAULT false,
  input_tokens      INTEGER NOT NULL DEFAULT 0,
  output_tokens     INTEGER NOT NULL DEFAULT 0,
  cost_micros       INTEGER NOT NULL DEFAULT 0,
  model             TEXT,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at       TIMESTAMPTZ,
  UNIQUE (thread_id, client_turn_id)
);
CREATE INDEX ai_turns_thread ON ai_turns(thread_id, started_at DESC);

CREATE TABLE ai_turn_events (
  turn_id     UUID NOT NULL REFERENCES ai_turns(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  type        TEXT NOT NULL,
  source      TEXT,
  stage       TEXT,
  content     TEXT,
  metadata    JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (turn_id, seq)
);
```

`client_turn_id` makes a retried request idempotent. The event table lets a
dropped client resume from `after_seq`.

### Sources and chunks

```sql
CREATE TABLE ai_sources (
  id           UUID PRIMARY KEY,
  teacher_id   INTEGER NOT NULL,
  course_id    INTEGER NOT NULL,
  source_type  TEXT NOT NULL,                -- lesson | homework | upload | link
  source_ref   TEXT NOT NULL,
  title        TEXT NOT NULL,
  r2_key       TEXT,
  checksum     TEXT,
  status       TEXT NOT NULL,                -- queued | parsing | chunking | embedding | ready | failed
  error        TEXT,
  index_version INTEGER,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_sources_course ON ai_sources(course_id, status);

CREATE TABLE ai_chunks (
  id           UUID PRIMARY KEY,
  source_id    UUID NOT NULL REFERENCES ai_sources(id) ON DELETE CASCADE,
  teacher_id   INTEGER NOT NULL,
  course_id    INTEGER NOT NULL,
  ordinal      INTEGER NOT NULL,
  text         TEXT NOT NULL,
  locator      JSONB NOT NULL DEFAULT '{}',  -- page, section, heading, timestamp
  token_count  INTEGER,
  checksum     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_chunks_source ON ai_chunks(source_id, ordinal);
CREATE INDEX ai_chunks_scope ON ai_chunks(teacher_id, course_id);

CREATE TABLE ai_chunk_embeddings (
  chunk_id     UUID PRIMARY KEY REFERENCES ai_chunks(id) ON DELETE CASCADE,
  model        TEXT NOT NULL,
  dimensions   INTEGER NOT NULL,
  embedding    vector(1536) NOT NULL,        -- adjust to the chosen model
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_chunk_embeddings_hnsw
  ON ai_chunk_embeddings USING hnsw (embedding vector_cosine_ops);
```

The `teacher_id` and `course_id` are duplicated on chunks on purpose: every
retrieval query filters on them, and a join should not be required to enforce
the tenant boundary. They must match the source; a trigger or application check
enforces it.

### Ingestion jobs

```sql
CREATE TABLE ai_ingestion_jobs (
  id           UUID PRIMARY KEY,
  source_id    UUID NOT NULL REFERENCES ai_sources(id) ON DELETE CASCADE,
  index_version INTEGER NOT NULL,
  status       TEXT NOT NULL,                -- queued | running | ready | failed
  attempts     INTEGER NOT NULL DEFAULT 0,
  error        TEXT,
  started_at   TIMESTAMPTZ,
  finished_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Usage events (detailed)

```sql
CREATE TABLE ai_usage_events (
  id           UUID PRIMARY KEY,
  user_id      TEXT NOT NULL,
  teacher_id   INTEGER NOT NULL,
  course_id    INTEGER NOT NULL,
  thread_id    UUID,
  turn_id      UUID,
  model        TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros  INTEGER NOT NULL,
  latency_ms   INTEGER,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_user_time ON ai_usage_events(user_id, created_at DESC);
CREATE INDEX ai_usage_teacher_time ON ai_usage_events(teacher_id, created_at DESC);
```

No prompt or response text in this table. It is the cost ledger, not a
transcript.

### Student profile and learning events (pilot memory)

```sql
CREATE TABLE ai_student_profiles (
  user_id       TEXT PRIMARY KEY,
  grade         TEXT,
  curriculum    TEXT,
  language      TEXT NOT NULL DEFAULT 'en',
  subjects      JSONB NOT NULL DEFAULT '[]',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_learning_events (
  id           UUID PRIMARY KEY,
  user_id      TEXT NOT NULL,
  course_id    INTEGER NOT NULL,
  topic        TEXT NOT NULL,
  event_type   TEXT NOT NULL,                -- question | wrong_answer | practice
  summary      TEXT NOT NULL,
  source_message_id UUID,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_learning_user ON ai_learning_events(user_id, created_at DESC);
```

### Evaluation runs

```sql
CREATE TABLE ai_eval_runs (
  id           UUID PRIMARY KEY,
  course_id    INTEGER NOT NULL,
  dataset_name TEXT NOT NULL,
  metrics      JSONB NOT NULL,
  cases        JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

## Ownership and deletion

| Data | Owner | Delete when |
| --- | --- | --- |
| Entitlement | Admin/billing | User deleted or entitlement revoked |
| Usage daily | System | After 24 months (aggregate first) |
| Thread index | User | User deletes thread or account |
| Thread/messages | User | User deletes thread or account |
| Sources/chunks | Teacher | Teacher removes source or account deleted |
| Student profile | Student | Student clears or account deleted |
| Learning events | Student | Student clears or account deleted |
| Audit | Admin | Retain per policy (do not delete on user request if legally required) |
| Eval data | Admin | Retain, but no student PII |

Deletion must be cascading and verifiable. A "deleted" thread must not remain
retrievable.

## ID and time rules

- Use UUIDs for AI content; keep Empirica's existing integer IDs for
  `teacher_id`/`course_id`.
- Store timestamps in UTC; compute the daily quota date in `Africa/Cairo`.
- Money is integer micro-USD.
- Token counts are integers from the provider; estimate only when the provider
  omits usage, and mark the record `estimated=true`.

## Why not one database

- D1 is the app's system of record and is already used by Pages Functions. It
  is the right place for entitlement checks in the request path.
- Postgres/pgvector is the right place for embeddings and long content. It
  keeps the AI service self-contained and lets the app stay on D1.
- The duplication is small (thread index + source index) and reconciled.

If the team insists on one database, the fallback is Cloudflare D1 + Vectorize
for the AI service, at the cost of porting the Python RAG stack. That is a
separate decision; see `system-architecture.md`.

## Open questions

- `[unknown]` Which embedding dimension/model? The schema uses `vector(1536)`
  as a placeholder; change it to the chosen model.
- `[unknown]` Is 24 months the right usage retention? Confirm with the privacy
  policy and Egyptian law.
- `[unknown]` Does the teacher need a source preview stored in D1, or is the AI
  service enough? Start with the service as the source of truth.
