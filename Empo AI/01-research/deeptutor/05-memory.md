# DeepTutor — memory

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## Why this matters for Empo

A study companion that remembers "this student struggles with rearranging
equations" can teach better. A companion that quietly builds an opaque profile
of a minor is a privacy and trust problem. DeepTutor's answer is a **file-backed,
inspectable pyramid** with explicit layers and an audit view. Empo should copy
the principle, not the full system.

## The three layers

From `deeptutor/services/memory/paths.py` (module docstring) and the README:

```
trace/<surface>/<YYYY-MM-DD>.jsonl    L1 — append-only event trace
L2/<surface>.md                       L2 — per-surface curated facts
L3/<recent|profile|scope|preferences>.md  L3 — cross-surface synthesis
backup/<timestamp>/...                v1 migration archive
```

### L1 — trace

- Append-only JSONL per surface and day.
- Raw events: what happened, when, with references.
- The workspace mirror plus the event trace.
- This is the evidence layer. L2 and L3 entries point back to L1 entities.

### L2 — per-surface facts

- One Markdown file per surface: `chat`, `notebook`, `quiz`, `kb`, `book`,
  `partner`, `cowriter`.
- Curated facts, preferences, and observations for that surface.
- Entries carry references to L1 entities.
- Editable by the user in the Memory workbench.

### L3 — cross-surface synthesis

- Four slots: `recent`, `profile`, `scope`, `preferences`.
- Synthesises across surfaces.
- Records which L2 surfaces contributed.
- This is what the tutor reads for a compact personalisation context.

## Surfaces

`Surface = chat | notebook | quiz | kb | book | partner | cowriter`.

A surface is a product area, not a user. Memory is tracked per surface so the
tutor can distinguish "what I learned in chat" from "what the quiz engine saw".

## Store and operations

File: `deeptutor/services/memory/store.py`, class `MemoryStore`.

- Stateless facade; per-user isolation comes from `paths.memory_root()` which
  resolves `PathService` lazily through context variables.
- `emit(event)` appends to L1.
- `read_doc(layer, key)` / `read_raw` read L2 or L3.
- `read_l3_concat()` concatenates the four L3 docs for the `read_memory` tool.
- `overwrite_doc` is the manual editor save path.
- `delete_entry` removes an entry by ID.
- Writes are serialized per path with an `asyncio.Lock`.
- Writes use `atomic_write_text` so a crash does not leave a half-written file.

## Consolidator

Directory: `deeptutor/services/memory/consolidator/`.

- `runs.py` defines persistent, cancellable runs for `update`, `audit`, and
  `dedup`.
- One active run per `(layer, key)`; a second start returns `RunBusyError`.
- Events flow through a buffered ring so a disconnected client can re-attach
  with `since=<cursor>`.
- Runs are in-memory; a crash wipes them, but the documents are written
  atomically per step. That is an explicit trade-off.
- `chunker.py` cuts text at paragraph/sentence boundaries with overlap. It never
  truncates mid-statement.
- `guards.py`, `meta.py`, `parse.py`, `references.py` handle validation,
  metadata, document parsing, and L2→L1 references.
- Prompts live in `consolidator/prompts/{en,zh}`.

The consolidator is how L1 events become L2 facts and L3 synthesis. It is not a
background job that runs on every message; it is a user- or system-triggered
update with a visible run trace.

## Memory graph

The Web UI has `/memory`, `/memory/graph`, `/memory/l1`, `/memory/l2`,
`/memory/l3`, and `/memory/resolve` (see
`web/app/(utility)/memory/`). The graph shows:

- L3 synthesis at the centre;
- L2 in the middle ring;
- L1 traces on the outside;
- exact L2→L1 evidence edges;
- L3→contributing-surface links.

This makes personalisation auditable. A student can see why the tutor thinks
they struggle with a topic and delete the fact.

## Tools

- `read_memory` — read the L3 concatenation, or a specific target.
- `write_memory` — record a fact/preference with evidence.
- `partner_read`, `partner_memorize`, `partner_search` — partner-scoped memory.

`read_memory` resolves the memory root through the active `PathService`. A
partner turn installs the owner's memory path for the duration of the turn, so
the chat agent sees the owner's memory, not the partner's empty scope, while
other services stay on the partner scope.

## Settings

Memory budgets live in **Settings → Memory**:
Update / Audit / Dedup budgets. The memory root is per-user and isolated by
`PathService`.

## What Empo should reuse conceptually

- **Layered memory with evidence.** A fact should point to the event or message
  that produced it.
- **Inspectable and deletable.** A student or admin can read and remove what is
  stored.
- **Atomic writes and per-key locks.** Memory corruption is worse than no
  memory.
- **A consolidator run with a visible trace.** Do not silently rewrite a
  student's profile.
- **Per-surface separation.** Chat, practice, and homework are different
  signals.

## What Empo should not copy in the pilot

- The full L1/L2/L3 pipeline and consolidator. It is a lot of surface for a
  pilot.
- File-backed memory on a multi-tenant server without a clear tenant path
  boundary.
- Automatic memory writes from every turn. Start with explicit, minimal facts:
  grade, subjects, language, teacher/course, and a short "recently struggled
  with" list that the student can edit.
- Partner memory. Empo has no partners.

## Recommended pilot memory

A single `ai_student_profiles` row plus `ai_learning_events`:

```text
ai_student_profiles:
  user_id, grade, curriculum, language, subjects_json, updated_at

ai_learning_events:
  id, user_id, course_id, topic, event_type (question|wrong_answer|practice),
  summary, source_message_id, created_at
```

The tutor reads a compact summary:

```
Grade: IGCSE Year 10. Language: English, prefers Arabic explanations.
Recent struggle: rearranging equations (3 questions this week).
```

The student can clear it. The teacher sees aggregate topics, not the raw
profile, unless the student shares it.

## Privacy rules

- Memory never crosses students. A teacher's aggregate view is computed from
  counts, not by reading another student's memory.
- A memory fact must have a source message or event ID.
- A deleted message should delete or anonymise the derived fact.
- A student can export or delete memory from the existing account data export
  path.
- Do not store sensitive categories (health, religion, family situation) even
  if the student volunteers them. Strip them from the summary and do not use
  them for personalisation.

## Open questions

- `[unknown]` Do students actually want a visible memory, or does it feel
  intrusive? Test with the pilot group.
- `[unknown]` How much does memory improve answer quality versus a simple
  "recent questions" list? Measure on the golden set.
- `[inference]` A small, explicit profile is enough for the pilot; the full
  pyramid is a later feature for long-term users.
