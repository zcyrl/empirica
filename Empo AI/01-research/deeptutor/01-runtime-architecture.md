# DeepTutor — runtime architecture

`[source]` unless labelled otherwise. Pointers are to the pinned commit
`f7aed07` (v1.7.1).

## The one diagram that matters

```
CLI (Typer)          WebSocket /ws          Python SDK / DeepTutorApp
      \                   |                        /
       \                  |                       /
        └──────► TurnApplicationService ◄────────┘
                 (durable turn state, replay,
                  session store, coordinator)
                          │
                          ▼
                     TurnEngine
                          │
                          ▼
                  ChatOrchestrator
             (routes UnifiedContext to a capability)
                     │              │
          ┌──────────▼──┐    ┌──────▼──────────┐
          │ ToolRegistry │    │ CapabilityRegistry│
          │  (Level 1)   │    │    (Level 2)      │
          └──────────────┘    └───────────────────┘
```

This is stated in `AGENTS.md` § Architecture and implemented in the files
below.

## Entry points

| Entry | File | Notes |
| --- | --- | --- |
| CLI | `deeptutor_cli/main.py` | Typer app; `run`, `chat`, module, session, provider, workspace, skill, plugin, config commands. |
| WebSocket | `deeptutor/api/routers/unified_ws.py` | One socket for commands, subscriptions, replay, and active-turn checks. |
| Python SDK | `deeptutor/app/facade.py` (`DeepTutorApp`) | Stable facade over container, turns, capabilities, notebooks. |
| Desktop | `apps/desktop/` | Electron shell around the core; not relevant to Empo. |

All three are supposed to converge on the same application service. This is
the single most important structural decision to copy in spirit: **do not let
the web UI and the API grow separate turn logic.**

## TurnApplicationService

File: `deeptutor/app/service.py`, class `TurnApplicationService` (line 21).

Responsibilities visible in the source:

- Validates a `TurnRequest` (Pydantic) and resolves the workspace scope.
- Reserves a client submission ID so a retry does not create a duplicate turn.
- Starts a turn through `TurnRuntimeManager`.
- Handles `ActiveTurnConflict` and reclaims an unowned active turn once.
- Persists session preferences and workspace dependencies (knowledge bases,
  notebook/history/book/reading references).
- Supports replacing an edited submission, cancelling the original turn, and
  starting the replacement.
- Exposes `start_turn`, `replace_submission`, and related methods to every
  adapter.

Why it matters for Empo: a student may close the tab while an answer is
streaming. The turn must continue, persist, and be replayable. This is not a
nice-to-have for a paid product.

## TurnEngine

File: `deeptutor/runtime/turn_engine.py`, class `TurnEngine`.

It is deliberately small:

- enters an interactive memory scope;
- constructs `ChatOrchestrator` (or uses an injected registry);
- yields the orchestrator's stream events.

The comment says it is the one stable patch point for tests and embedders.
That is a useful pattern for Empo: keep the adapter thin and test the engine
through one seam.

## ChatOrchestrator

File: `deeptutor/runtime/orchestrator.py`, class `ChatOrchestrator` (line 54).

What it does:

1. Ensures a session ID.
2. Validates knowledge-base selection (for example, PageIndex OSS rules).
3. Chooses a capability:
   - `context.runtime.answer_by` → `HandoffCapability` (a partner or connected
     agent answers in place of the selected mode);
   - otherwise `context.active_capability or "chat"`.
4. Emits a `SESSION` event.
5. Creates a `StreamBus`, registers it by turn ID, and runs the capability in
   its own asyncio task.
6. Collects `TurnUsage` for the turn.
7. Emits `DONE` with status, error metadata, and a usage summary.
8. Unregisters the bus and closes it.

The capability runs in a separate task so a client that stops reading does not
cancel the work automatically. The orchestrator's `finally` block is where
cancellation and cleanup are handled.

## Protocols and contracts

| Contract | File | What it defines |
| --- | --- | --- |
| `UnifiedContext` | `deeptutor/core/context.py` | Everything a capability/tool needs for one turn. |
| `BaseTool`, `ToolDefinition`, `ToolResult` | `deeptutor/core/tool_protocol.py` | Level 1 tool contract and OpenAI-compatible schema generation. |
| `TurnCapability`, `CapabilityManifest` | `deeptutor/core/capability_protocol.py` | Level 2 contract: name, description, stages, tools used, request schema, config defaults. |
| `StreamEvent`, `StreamEventType` | `deeptutor/core/stream.py` | The event vocabulary: stage, thinking, content, tool call/result, sources, error, done, wait-for-input. |
| `CapabilityCatalog` | `deeptutor/runtime/capability_catalog.py` | The canonical registry of turn capabilities (the legacy registry is a facade). |
| `ToolRegistry` | `deeptutor/runtime/registry/tool_registry.py` | Built-in + plugin tools, aliases, lazy loading, prompt hints. |

### UnifiedContext fields that matter for Empo

`deeptutor/core/context.py`, class `UnifiedContext` (line 92):

- `session_id`, `user_message`, `conversation_history`
- `enabled_tools` (user toggles), `allowed_builtin_tools` (policy gate)
- `active_capability`, `knowledge_bases`
- `attachments` (image/file/pdf with extracted text)
- `memory_context`, `learning_journal_context`, `persona_context`
- `sidebar_context`, `skills_manifest`, `source_manifest`
- `runtime` (turn ID, callbacks, model history, workspace, budgets)
- `interaction` (end-loop flag, user answers)
- `capability_output` (agent output, event metadata, answer-published flag)
- `extension_state` (isolated namespaces for plugins)

The separation between **serializable context** and **runtime-only state** is a
good pattern. Empo should not put database handles, secrets, or raw paths into
the model-visible context.

## Streaming

File: `deeptutor/core/stream.py`.

Event types:

`stage_start`, `stage_end`, `thinking`, `observation`, `content`, `tool_call`,
`tool_result`, `progress`, `sources`, `result`, `error`, `session`,
`session_meta`, `done`, `wait_for_input`.

Each event carries `source`, `stage`, `content`, `metadata`, `session_id`,
`turn_id`, `seq`, and `timestamp`.

File: `deeptutor/runtime/stream_bus.py` provides async fan-out and per-turn
registration. File: `deeptutor/services/session/turn_runtime.py` persists turn
events; `turn_events` in SQLite has a `UNIQUE(turn_id, seq)` constraint.

For Empo, the same event vocabulary is a good starting point, but the UI only
needs a subset: `stage`, `content`, `tool_call`, `sources`, `error`, `done`,
`wait_for_input`.

## Registry model

### Tools

`deeptutor/runtime/registry/tool_registry.py`:

- `load_builtins()` registers import-cheap descriptors, not implementations.
- `_load_builtin(name)` imports a tool on first use.
- `load_plugins()` loads entry points and enabled plugin tools.
- `get_definitions()` returns OpenAI function schemas.
- `resolve_request()` applies aliases such as `rag_hybrid` → `rag` with
  `mode="hybrid"`.
- `deferred_tools()` supports progressive disclosure: the schema is not in the
  first tool list; the model calls `load_tools` to fetch it.

### Capabilities

`deeptutor/runtime/registry/capability_registry.py` is a compatibility facade
over `CapabilityCatalog`. Built-in capabilities are declared in module
manifests and loaded lazily by class path. `get()` creates a new instance per
turn, which keeps turn state out of the capability object.

This is a useful rule for Empo: **capabilities are stateless factories; turn
state lives in the context and the store.**

## Session store

File: `deeptutor/services/session/sqlite_store.py`; schema starts around line
291. Key tables:

- `sessions(id, title, created_at, updated_at, compressed_summary,
  summary_up_to_msg_id, preferences_json)`
- `messages(id, session_id, role, content, capability, events_json,
  attachments_json, metadata_json, created_at, parent_message_id)`
- `turns(id, session_id, capability, status, error, created_at, updated_at,
  finished_at, owner_id, fencing_token, state_version, failure_code, retryable,
  assistant_message_id)`
- `turn_submissions(client_submission_id, workspace_id, request_digest,
  session_id, turn_id)`
- `turn_events(turn_id, seq, type, source, stage, content, metadata_json,
  timestamp, created_at)`
- `notebook_entries`, `assessment_attempts`, and related learning tables.

The `parent_message_id` enables edit branching: siblings share a parent and the
UI can switch between alternate branches. `fencing_token` and `owner_id` on
turns support worker ownership and recovery.

Empo does not need all of this on day one, but it does need:
- durable turns;
- ordered events;
- a submission idempotency key;
- edit/regenerate branching;
- a clear owner for in-flight work.

## Workspace and path isolation

`deeptutor/services/workspace/` and `deeptutor/multi_user/paths.py` resolve the
active workspace/user root through context variables. Memory, RAG, notebooks,
and sessions all resolve paths through `PathService`, so a request cannot pick
an arbitrary filesystem path.

This is the pattern Empo must reproduce with tenant IDs: **resolve the tenant
once at the boundary, carry it in context, and never trust a tenant ID from the
request body.**

## What Empo should reuse conceptually

- The entry-point → application service → engine → orchestrator layering.
- `UnifiedContext` as the one explicit turn input.
- The tool/capability split.
- Durable turn state and replayable events.
- A per-turn usage collector and a durable usage ledger.
- Lazy tool loading and prompt hints.
- A single registry seam for tests.

## What Empo should not copy

- The full `TurnRuntimeManager` and worker/fencing machinery. Start with one
  process and one database transaction per turn; add fencing when there is a
  second worker.
- The filesystem-based workspace model. Use tenant IDs and object storage.
- The 50+ table SQLite schema. Empo needs roughly a dozen tables for the pilot.
- The native TypeScript/Python dual engine. One engine is enough.

## Open questions

- `[unknown]` How much of the turn runtime's worker recovery is needed for a
  single-process pilot? Measure failure modes before porting it.
- `[unknown]` Does the WebSocket protocol survive a mobile network switch
  without losing events? Needs a runtime test.
- `[inference]` The durable turn model is worth the complexity for a paid
  product because students close tabs mid-answer. Validate with session logs
  before overbuilding.
