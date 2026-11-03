# DeepTutor — modules and reuse map

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## The module system

DeepTutor's 1.7.0 release is modular. Each feature is a **module manifest** in
`deeptutor/modules/manifests/*.json`. The catalog
(`deeptutor/modules/catalog.py`) reads them without importing feature code.

A manifest declares:

- `id`, `distribution`, `requires`, `optional`;
- `paths` — source directories owned by the module;
- `capabilities` — class path, request config model, manifest, order;
- `loops` — custom loop classes;
- `tools` — class path and order;
- `routes` — FastAPI router reference + authorization policy;
- `commands` — CLI commands;
- `navigation` — frontend nav entries;
- `services` — long-lived services;
- `requirements` / `executables` — external dependencies.

The catalog validates:

- every dependency exists and is not self-referential;
- every contribution dependency is declared;
- no two modules own the same capability/tool/loop/path;
- paths are relative and contain no `..`;
- route auth is one of `public`, `authenticated`, `learning`, `admin`;
- the dependency graph is acyclic.

This is a strong example of **manifest-driven composition**. It is also a lot of
machinery. Empo should not copy it at pilot scale.

## Modules at the pinned commit

`[source]` manifest scan:

```
audio-overview, books, calendar, co-writer, core, knowledge,
mastery, memory, notebook, parser-docling, parser-liteparse,
parser-markitdown, parser-pymupdf4llm, parsing, partners,
providers, questions, reading, renderer-manim, research,
server, solve, video-lesson, visualize, web
```

Dependency examples:

- `books` requires knowledge, parsing, questions, visualize, mastery; optional
  notebook and renderer-manim.
- `reading` requires knowledge, parsing, mastery, notebook.
- `audio-overview` requires knowledge; optional co-writer.
- `partners` requires memory.
- `web` requires server.
- `core` has no required modules; it owns chat and ask_questions.

## Packaging

`pyproject.toml` defines optional dependency groups (`deeptutor[full]`,
`deeptutor[server]`, `deeptutor[books]`, `deeptutor[research]`,
`deeptutor[rag-lightrag]`, `deeptutor[graphrag]`, `deeptutor[math-animator]`,
`deeptutor[partners]`, `deeptutor[guard]`, etc.).

The source checkout exposes all modules and installs external dependencies via
`requirements/full.txt`, then `pip install -e . --no-deps`. Optional extras use
`python scripts/install_extras.py <extra>`. Wheel installs use
`deeptutor module install/uninstall`.

The lesson: **separate package ownership from deployment selection from
runtime readiness.** A module can be installed but disabled, or enabled but
not ready (missing credentials or an external executable).

## Reuse map for Empo

### Borrow the idea, not the code

| DeepTutor idea | Empo use | Scope |
| --- | --- | --- |
| One turn → `TurnApplicationService` → engine → orchestrator | Keep the layering; one service, one engine | Pilot |
| `UnifiedContext` | One explicit turn input with tenant, policy, sources, quota | Pilot |
| Tool vs capability split | Chat = one loop + 3 tools; homework coach = one capability | Pilot |
| Durable turns + event replay | Persist turn and events; resumable stream | Pilot |
| Usage ledger | Per-turn token/cost record, content-free | Pilot |
| Hybrid RAG + citations | One KB per teacher/course, hybrid retrieval, rerank | Pilot |
| Prompt manager + versioned prompts | English/Arabic prompt files, reviewed with code | Pilot |
| Capability manifest | Small manifest for chat/homework/practice | Phase 2 |
| Module system | Not needed until 5+ features | Later |
| Multi-user grants | Reuse Empirica D1 roles + `ai_entitlements` | Pilot |
| Sandbox | Not in pilot; study before any code execution | Later |
| Three-layer memory | Small explicit profile first | Pilot |
| Partners/IM/video/audio/Manim | Out of scope | Later or never |

### Do not reuse

- The 5,000-file tree and 24-module packaging.
- The full SQLite schema (50+ tables).
- The Next.js frontend. Empirica has its own React app.
- The CLI, desktop shell, Python SDK, PocketBase, session handoff.
- The three-layer memory consolidator in the pilot.
- Nine RAG engines.
- The native TypeScript/Python dual loop.
- Any code that assumes a local filesystem or a single-user home directory.

## The smallest Empo vertical slice

If the pilot is approved, build this first:

1. **One service** (`empo-ai`) with FastAPI, a health endpoint, and one
   `/turn` stream endpoint.
2. **One loop** with three tools: `search_teacher_resources`, `read_source`,
   `ask_student`.
3. **One retrieval engine**: hybrid vector + BM25 over one teacher/course.
4. **One prompt pack**: English + Arabic, with citation and refusal rules.
5. **One D1 integration**: entitlement check + usage counter.
6. **One UI surface**: a chat panel inside the existing Empirica app.
7. **One eval**: 50 golden questions for the pilot course.

Everything else waits for evidence.

## Licensing and ownership

- DeepTutor is Apache-2.0. A derivative work must keep the licence and notices.
- REA is MIT. Its skill text and code can be reused with the MIT notice, but
  this dossier only summarises the method.
- This repository's own licence applies to the docs in `Empo AI/`.
- If Empo vendors DeepTutor code, add a `NOTICE`/`THIRD_PARTY_NOTICES` entry
  and keep the upstream commit pinned.
- Do not copy upstream prompts verbatim into the product. Write Empo's prompts
  for Empo's scope, then review them against the safety rules.

See [`../../reference/upstream-and-licenses.md`](../../reference/upstream-and-licenses.md).

## What to read next

- [`00-overview.md`](00-overview.md) for the product map.
- [`01-runtime-architecture.md`](01-runtime-architecture.md) for the turn path.
- [`04-knowledge-rag.md`](04-knowledge-rag.md) for the retrieval design.
- [`../rea/02-empo-workflow.md`](../rea/02-empo-workflow.md) for the runtime
  evidence pass.
