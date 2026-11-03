# DeepTutor — overview

**Upstream:** <https://github.com/HKUDS/DeepTutor>
**Pinned commit:** `f7aed0744c36c5afef16a4261c31ebee1208cac2` (v1.7.1)
**Licence:** Apache-2.0
**Stack:** Python 3.11–3.14, FastAPI, SQLite, Next.js 16 / React 19, optional
Node/Remotion and Manim runtimes.

`[source]` for everything in this file unless labelled otherwise.

## What it is

DeepTutor is an **agent-native learning workspace**, not a single chatbot. It
combines:

- a tutor chat that can call tools and ground answers in documents;
- deep modes for research, question generation, problem solving, visualization,
  mastery paths, immersive reading, video lessons, and audio overviews;
- knowledge bases with several retrieval engines;
- books, notebooks, flashcards, a question bank, a calendar, and a task board;
- a three-layer memory system the learner can inspect and edit;
- partners (persistent companions) that can be reached through chat or IM;
- a multi-user layer with roles, grants, learner profiles, and per-user
  workspaces;
- CLI, Python SDK, WebSocket API, and desktop shells.

The repository is large (about 5,000 files in the tree, with a Python core
around `deeptutor/` and a Next.js app in `web/`). The architecture is modular:
each feature is a module with a manifest, and each turn is routed through one
shared runtime.

## Product surfaces

From `README.md` § Explore DeepTutor:

| Area | Scope | Contains |
| --- | --- | --- |
| Home | Workspace | Chat, Task Board, Calendar, Learning notebook |
| Learning | Workspace | Books, Mastery Path, Immersive Reading, Practice |
| Resources | Workspace | Chat History, Favorites, Learning journal, Question Bank, Knowledge Center |
| Partners | Account | Persistent companions, groups, resources, IM channels |
| Personalization | Account | Agents, personas, skills, MCP, CLI apps, memory, settings |

The important lesson for Empo is not the number of features. It is the shape:
**one runtime, many learning modes, shared context, explicit resources, and
inspectable personalisation.**

## Design philosophy

`[source]` `AGENTS.md`, `README.md`, and the core protocols:

1. **Two-layer plugin model.**
   - Level 1: single-function **tools** the model calls on demand.
   - Level 2: multi-stage **capabilities** that own a turn.
2. **One entry path.** CLI, WebSocket, and SDK all enter
   `TurnApplicationService`, then `TurnEngine`, then `ChatOrchestrator`.
3. **Durable turns.** A turn is persisted, can be replayed, and emits ordered
   events. A dropped client can re-subscribe.
4. **Context is one object.** `UnifiedContext` carries the message, history,
   tools, knowledge bases, attachments, memory, persona, skills, sources,
   runtime callbacks, and output.
5. **Prompts are data.** YAML prompt packs live beside their capability/module
   and are loaded by a `PromptManager` with language fallback.
6. **Modules own their features.** Manifests declare dependencies, routes,
   tools, capabilities, commands, navigation, and package distribution.
7. **Evidence and citations are first-class.** Retrieval returns sources, and
   research maintains a citation manager.
8. **Memory is a file-backed pyramid, not a hidden vector store.** L1 traces,
   L2 per-surface facts, L3 cross-surface synthesis.

## Key numbers

`[source]` module manifests at the pinned commit:

- **11 turn capabilities**: chat, ask_questions, deep_solve, deep_question,
  deep_research, math_animator, video_lesson, visualize, mastery_path,
  immersive_reading, audio_overview.
- **103 built-in tools** across core, knowledge, research, memory, notebook,
  questions, mastery, solve, reading, partners, calendar, and visualize.
- **25 module manifests**, from `core` and `knowledge` to `books`, `partners`,
  `web`, and parser providers.
- **9 RAG provider names** in the factory: LlamaIndex (default), PageIndex,
  PageIndex OSS, GraphRAG, LightRAG, LightRAG Server, IMA, WeKnora, Kiwix.
- **SQLite** is the default session store; PocketBase is an optional external
  store.

## What Empo should learn from it

| Lesson | Why it matters for Empo |
| --- | --- |
| Separate tools from capabilities | A simple Q&A turn and a multi-step homework coach should not share one giant prompt. |
| Make every turn durable | Students close the app mid-answer; the answer must survive and resume. |
| Keep context explicit | Teacher, course, policy, sources, and quota are inputs, not hidden globals. |
| Ground with citations | A teacher-grounded product lives or dies on "where did this come from?". |
| Measure cost per turn | DeepTutor records token usage per call; Empo must do this from day one. |
| Keep personalisation inspectable | Students and admins must be able to see and delete what the AI remembers. |
| Modular packaging is real work | DeepTutor pays for its 25 modules with a complex dependency graph. Empo should start with far fewer. |

## What Empo should not copy

- The full feature surface. Empo needs one excellent grounded chat, not books,
  video lessons, Manim, partners, IM channels, and a desktop shell.
- The 200k-line runtime. A smaller service with one loop and three tools is
  enough for the pilot.
- The three-layer memory on day one. Start with a small, explicit profile.
- The local-first filesystem assumptions. Empirica is multi-tenant and
  Cloudflare-hosted; the data boundary is different.
- The "everything is a module" packaging. It is the right answer at
  DeepTutor's scale and the wrong answer at pilot scale.

## Continue reading

1. [`01-runtime-architecture.md`](01-runtime-architecture.md)
2. [`02-agent-loop-and-capabilities.md`](02-agent-loop-and-capabilities.md)
3. [`03-tools-prompts.md`](03-tools-prompts.md)
4. [`04-knowledge-rag.md`](04-knowledge-rag.md)
5. [`05-memory.md`](05-memory.md)
6. [`06-sessions-api-clients.md`](06-sessions-api-clients.md)
7. [`07-frontend-multiuser-security.md`](07-frontend-multiuser-security.md)
8. [`08-modules-and-reuse-map.md`](08-modules-and-reuse-map.md)
9. [`09-upstream-file-map.md`](09-upstream-file-map.md)
