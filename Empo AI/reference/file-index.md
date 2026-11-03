# File index

A map of this dossier. Keep it current when files are added or renamed.

## Root

| File | Purpose |
| --- | --- |
| `README.md` | Entry point, status, folder map, reading order. |
| `AGENTS.md` | Rules and read order for future AI agents/developers. |
| `GLOSSARY.md` | Shared terms. |
| `../EMPO_AI.md` | One-page summary at the repository root. |

## Product

| File | Purpose |
| --- | --- |
| `00-product/vision.md` | Problem, bet, principles, non-goals, success signals. |
| `00-product/personas.md` | Student, teacher, admin, guardian; jobs and constraints. |
| `00-product/free-vs-paid.md` | Draft plans, limits, enforcement, anti-abuse, payment path. |
| `00-product/user-flows.md` | First use, grounded Q&A, homework coach, quota, teacher/admin flows. |
| `00-product/mvp-and-metrics.md` | Pilot scope, acceptance criteria, metrics, launch gate. |

## Research

| File | Purpose |
| --- | --- |
| `01-research/method.md` | Source pass vs runtime pass, evidence labels, why no code fork. |
| `01-research/deeptutor/00-overview.md` | What DeepTutor is, key numbers, lessons. |
| `01-research/deeptutor/01-runtime-architecture.md` | Entry points → app service → engine → orchestrator. |
| `01-research/deeptutor/02-agent-loop-and-capabilities.md` | Loop mechanics and 11 capabilities. |
| `01-research/deeptutor/03-tools-prompts.md` | 103 tools, toggles, deferred loading, prompt system. |
| `01-research/deeptutor/04-knowledge-rag.md` | Nine engines, ingestion, retrieval, citations, eval. |
| `01-research/deeptutor/05-memory.md` | L1/L2/L3, consolidator, graph, privacy. |
| `01-research/deeptutor/06-sessions-api-clients.md` | SQLite schema, usage ledger, API, WS, CLI, SDK. |
| `01-research/deeptutor/07-frontend-multiuser-security.md` | Next.js map, roles, grants, sandbox, guard. |
| `01-research/deeptutor/08-modules-and-reuse-map.md` | Module manifests and the borrow/replace map. |
| `01-research/deeptutor/09-upstream-file-map.md` | Curated map of the upstream source files. |
| `01-research/rea/00-overview.md` | What REA is, what it is not, why we use it. |
| `01-research/rea/01-method.md` | Route, summary-first, evidence, finish. |
| `01-research/rea/02-empo-workflow.md` | When to use REA for Empo and what to avoid. |
| `01-research/rea/03-evidence-ledger.md` | Copyable investigation/evidence template. |

## Architecture

| File | Purpose |
| --- | --- |
| `02-architecture/system-architecture.md` | Components, data flow, deployment, failure modes. |
| `02-architecture/empirica-integration.md` | Mapping to existing users/teachers/courses/homework; UI entry points. |
| `02-architecture/data-model.md` | D1 and Postgres tables, ownership, retention. |
| `02-architecture/api-contracts.md` | App-facing and internal routes, stream events, errors. |
| `02-architecture/rag-and-memory.md` | Corpus, ingestion, retrieval, citations, evaluation, pilot memory. |
| `02-architecture/prompts-safety.md` | Prompt layers, rules, injection, minors, incidents. |
| `02-architecture/billing-cost-observability.md` | Plans, enforcement, providers, cost model, metrics, alerts. |

## Delivery

| File | Purpose |
| --- | --- |
| `03-delivery/roadmap.md` | Phases 0–5, critical path, team, budget, tomorrow's action. |
| `03-delivery/test-plan.md` | Unit/contract/integration/E2E/AI/security/load/cost tests. |
| `03-delivery/risks-decisions-open-questions.md` | Ranked risks, decision log, open questions. |

## Reference and contracts

| File | Purpose |
| --- | --- |
| `reference/upstream-and-licenses.md` | Pinned upstream commits, key files, licence rules. |
| `reference/file-index.md` | This file. |
| `schemas/entitlement.schema.json` | Entitlement/limits contract. |
| `schemas/turn.schema.json` | Turn request/response and stream event contract. |
| `schemas/citation.schema.json` | Citation/source card contract. |
| `prompts/system-tutor.md` | Draft identity/scope/rules prompt. |
| `prompts/teacher-resource-qa.md` | Draft grounded Q&A prompt. |
| `prompts/homework-coach.md` | Draft homework policy prompt. |
| `prompts/safety-refusal.md` | Draft refusal/safety prompt fragments. |

## Prototype

The runnable PDF-grounding prototype is separate from the specification.

| File | Purpose |
| --- | --- |
| `prototype/README.md` | Setup, fish commands, scores, TUI, limitations. |
| `prototype/FINAL_REPORT.md` | Live/offline eval results and failures. |
| `prototype/CHANGES.md` | Decisions from the post-prototype pass. |
| `prototype/extract.py` | Extract all `prototype/data/*.pdf` with source IDs. |
| `prototype/chunk.py` | Chunk by numbered headings or page/paragraph. |
| `prototype/normalise.py` | Text normalization, tokenizer, injection guard. |
| `prototype/search.py` | BM25 search and CLI. |
| `prototype/config.py` | `.env` settings, model client, limits. |
| `prototype/answer.py` | Grounded answer, citations, refusal, fallback. |
| `prototype/offline.py` | Extractive fallback for pipeline tests. |
| `prototype/generate.py` | Practice-question generation. |
| `prototype/run_eval.py` | 28-question evaluator with fallback cases. |
| `prototype/tui.py` | Textual chat/generate/eval TUI. |
| `prototype/pdf_manager.py` | PDF import limits and reindex helper. |
| `prototype/assets/empo-logo.svg` | Provided Empo pet logo, used for the TUI mark. |
| `prototype/Empo` | Launcher for the TUI from any directory. |
| `prototype/prompts/answer.txt` | Answer system prompt. |
| `prototype/prompts/generate.txt` | Question-generation system prompt. |
| `prototype/tests/` | Chunking, search, answer, multi-source, and TUI tests. |

## Frontend app

The designed HTML and the standalone app built from it.

| File | Purpose |
| --- | --- |
| `Frontend/README.md` | Design references and app entry point. |
| `Frontend/index.html` | Desktop design reference. |
| `Frontend/app.html` | Phone/mobile design reference. |
| `Frontend/app/README.md` | Install, run, features, integration seam, tests. |
| `Frontend/app/index.html` | Responsive app shell and screens. |
| `Frontend/app/styles.css` | Design tokens, desktop/mobile layouts, dialogs, Glass/Material themes. |
| `Frontend/app/js/app.js` | Rendering, events, persistence wiring. |
| `Frontend/app/js/ai.js` | Preview answer/generate/eval engine; AI integration seam. |
| `Frontend/app/js/store.js` | App state, migrations, PDF limits, seed demo. |
| `Frontend/app/js/format.js` | Formatting helpers. |
| `Frontend/app/js/theme-boot.js` | Applies the saved Glass/Material choice before first paint. |
| `Frontend/app/main.cjs` | Electron main process. |
| `Frontend/app/launch.sh` | Launcher wrapper. |
| `Frontend/app/scripts/install.sh` | Creates the `Empo` launcher entry and icon. |
| `Frontend/app/assets/` | Pet mark, app icon, bundled font and licence. |
| `Frontend/app/tests/` | Node tests for state, preview AI, and formatting. |

## What is deliberately missing

- No production integration, deployment, database, or auth.
- No copied upstream code, prompts, screenshots, or datasets.
- No real student/teacher data.
- No pricing commitment or legal advice.
- No custom-domain setup.

If a file is added, update this index and `README.md`.
