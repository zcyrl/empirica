# DeepTutor — sessions, APIs, and clients

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## Session persistence

The default store is SQLite:
`deeptutor/services/session/sqlite_store.py` (schema starts at line 291).
`SessionStoreProtocol` is in `deeptutor/services/session/protocol.py`.
PocketBase is an optional external store
(`deeptutor/services/session/pocketbase_store.py`).

### Tables that matter

| Table | Purpose |
| --- | --- |
| `sessions` | Conversation title, timestamps, compressed summary, summary cursor, preferences JSON. |
| `messages` | Role, content, capability, events JSON, attachments JSON, metadata JSON, `parent_message_id` for edit branching. |
| `turns` | Turn ID, capability, status, error, timestamps, owner, fencing token, state version, failure code, retryable, assistant message ID. |
| `turn_submissions` | Client submission ID → request digest → session/turn, for idempotent retries. |
| `turn_events` | Ordered event log per turn: seq, type, source, stage, content, metadata, timestamp. `UNIQUE(turn_id, seq)`. |
| `notebook_entries` | Questions, answers, explanations, attempts, mastery references. |
| `assessment_attempts` | Graded attempts linked to notebook entries. |

### Turn lifecycle (as visible in the store and service)

1. Client sends a `TurnRequest` with a `client_submission_id`.
2. `TurnApplicationService` reserves the submission and returns an existing
   turn if the same submission was already admitted.
3. `TurnRuntimeManager.start_turn` creates a `turns` row with status `running`,
   an owner, and a fencing token.
4. The orchestrator emits events; the runtime appends them to `turn_events`
   with a monotonic sequence.
5. The final assistant message is stored in `messages`; the turn status becomes
   `completed`, `failed`, or `cancelled`.
6. A client that reconnects can subscribe from `after_seq` and replay the
   missing events.
7. If the owner worker dies, a leader-recovery path can reclaim the turn; the
   fencing token prevents two owners from writing.

The exact recovery path is in `deeptutor/services/session/turn_runtime.py` and
`deeptutor/runtime/coordination/`. Empo does not need leader election for a
single-process pilot, but it does need the idempotency and event-replay parts.

## Usage ledger

File: `deeptutor/services/llm/usage_ledger.py`.

- SQLite file at `get_owner_path_service().get_user_root() / "usage.sqlite3"`.
- Table `llm_calls(call_id, started_at, session_id, turn_id, source, usage_json)`.
- Stores identifiers, timestamps, and numeric measurements only. **No prompts,
  responses, credentials, or endpoint URLs.**
- `seed_private_file` / `ensure_private_file` enforce file permissions.
- `TurnUsage` (`deeptutor/services/llm/metrics.py`) aggregates prompt,
  completion, total, cache-read, cache-creation, reasoning tokens, latency,
  TTFT, generation seconds, tokens/second, and estimated-call count.
- `deeptutor/services/session/usage_statistics.py` aggregates by day, model, and
  source for the settings UI.

This is the model for Empo's cost control: **record every call, keep it
content-free, and aggregate per user/teacher/day.**

## API

FastAPI app: `deeptutor/api/main.py`. Routers are mounted from module manifests
through `deeptutor/api/router_loader.py` and
`deeptutor/api/module_routes.py`. There are roughly 50 router modules under
`deeptutor/api/routers/`.

Groups that matter:

- **Auth/multi-user:** `auth.py`, `multi_user.py`.
- **Turns/chat:** `unified_ws.py`, `sessions.py`, `capabilities.py`,
  `capabilities_settings.py`.
- **Knowledge:** `knowledge.py`, `file_library.py`, `file_preview.py`.
- **Learning:** `book.py`, `mastery_path.py`, `practice.py`, `question.py`,
  `quiz_judge.py`, `notebook.py`, `reading.py`, `reading_extensions.py`,
  `video_learning.py`.
- **Resources:** `memory.py`, `skills.py`, `personas.py`, `tools.py`,
  `mcp_settings.py`, `space_mcp.py`, `space_cli_apps.py`, `subagents.py`.
- **Partners:** `partners.py`, `partner_groups.py`.
- **Ops:** `system.py`, `settings.py`, `modules.py`, `dashboard.py`.
- **Media/output:** `voice.py`, `visualizers.py`, `render_storage.py`,
  `outputs.py`, `attachments.py`.

The router loader reads route declarations from the module manifests, so a
module owns its routes and its authorization policy (`public`,
`authenticated`, `learning`, `admin`).

## Unified WebSocket

File: `deeptutor/api/routers/unified_ws.py`.

- Authenticates before accepting the socket (`ws_require_auth`).
- Accepts client commands, validates them with a Pydantic `TypeAdapter`, and
  sends `command_ack`.
- Commands are mutating operations; subscriptions and active-turn checks are
  read-only.
- A subscription can start from `after_seq` and replay the turn's events.
- Protocol errors carry `error_code`, `message`, `retryable`, `session_id`, and
  `turn_id`.
- The protocol version is attached to every outbound message.

The lesson for Empo: define the wire protocol before the UI. At minimum:
`start_turn`, `cancel_turn`, `subscribe`, `unsubscribe`, `answer_user`,
`command_ack`, `event`, `protocol_error`, `done`.

## CLI

Entry: `deeptutor_cli/main.py` (Typer).

Top-level groups/commands visible in the source and `SKILL.md`:

```text
deeptutor init
deeptutor start
deeptutor serve
deeptutor doctor
deeptutor run <capability> "<message>"
deeptutor chat
deeptutor config ...
deeptutor provider ...
deeptutor kb ...
deeptutor partner ...
deeptutor skill ...
deeptutor book ...
deeptutor memory ...
deeptutor module ...
deeptutor plugin ...
deeptutor session ...
deeptutor workspace ...
```

`run` and `chat` accept `--session`, `--tool`, `--kb`, `--notebook-ref`,
`--history-ref`, `--language`, `--config`, `--config-json`, and `--format`.
`--format json` is the agent-native interface: another agent can drive
DeepTutor as a tool.

## Python SDK

`deeptutor/app/facade.py`, class `DeepTutorApp`:

- `start_turn`, `get_capability_contracts`, `get_capability_availability`,
  `resolve_capability`;
- notebook, session, and resource methods;
- workspace context management;
- a stable facade over the container, turns, and capabilities.

This is the layer Empo would call if it vendored DeepTutor as a library. It is
also the layer to imitate if Empo builds its own service: a small SDK facade,
not a web controller calling internals.

## Desktop

`apps/desktop/` is an Electron shell that bundles Python and Node. It is not
relevant to Empo. It does show a useful deployment pattern: the core can run
without the Web app, and the Web app can be a separate process.

## What Empo should reuse conceptually

- Idempotent turn submission (`client_submission_id`).
- Durable turn rows + ordered events + replay from a cursor.
- A content-free usage ledger.
- A WebSocket protocol with explicit commands and versioning.
- A small SDK facade as the only integration seam.
- Module-owned route authorization policies.

## What Empo should avoid

- A 50-router API for the pilot. Start with five endpoints and one stream.
- PocketBase, desktop, CLI, and SDK as separate products.
- Leader election and fencing before there is more than one worker.
- Storing prompts or responses in the usage ledger.

## Open questions

- `[unknown]` Does the mobile browser keep a WebSocket alive through a network
  switch? If not, use SSE or a resumable HTTP stream for the pilot.
- `[unknown]` How long should a turn survive after the client disconnects? Set
  a retention policy before launch.
- `[inference]` A single-process service with a durable `turns` table is enough
  for 30 students; add coordination only when concurrency demands it.
