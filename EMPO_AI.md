# Empo AI — one-page summary

**Status:** research, design, a standalone PDF prototype, and a standalone
desktop app with a local AI bridge. None of it is wired into the live app,
deployed, or imported by `app/`, `functions/`, or `server/`. The detailed
dossier is in [`Empo AI/`](Empo%20AI/README.md); the runnable prototype is in
[`Empo AI/prototype/`](Empo%20AI/prototype/README.md) and the installable app
is in [`Empo AI/Frontend/app/`](Empo%20AI/Frontend/app/README.md).

## What it is

Empo AI is a proposed paid study companion inside Empirica. A student asks
about the lessons, resources, and homework their **own teacher** published.
Answers are grounded in that teacher's material and carry citations. Free
access is deliberately limited; a paid plan raises the limits and unlocks file
questions, homework coaching, and practice.

The first pilot is one teacher, one course, and 20–30 students. It runs on
`empirica.pages.dev`; the custom domain is not required.

## Why this shape

- A generic chatbot does not know the teacher's page 14, method, or homework
  brief. A grounded one can answer the actual question.
- A teacher-grounded product can refuse correctly. "This is not in your
  teacher's material" is a useful answer.
- A hard free tier and a per-turn cost cap make a paid AI product survivable.
- One teacher's material must never answer another teacher's student.

## What was studied

| Source | What it gave us | Licence |
| --- | --- | --- |
| [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor) at `f7aed07` (v1.7.1) | A working agent-native tutor: one turn path, tool/capability plugin model, agent loop, RAG engines, three-layer memory, multi-user layer, Web/CLI/SDK | Apache-2.0 |
| [morluto/rea](https://github.com/morluto/rea) at `b912ec1` (v6.8.0) | A disciplined reverse-engineering method: target routing, summary-first, evidence vs inference, explicit unknowns | MIT |
| [yjid/kensaku](https://github.com/yjid/kensaku) at `6f964fa` (v1.0.12) | A local-first search engine: daemon-first index, per-format extractors, 3 OCR engines, static-vector semantic tier, RRF fusion, read-only MCP | MIT |

DeepTutor is a **reference**, not a code dependency. Kensaku is a second **reference** for extraction/OCR/retrieval. This dossier contains
original summaries and pointers, not copied code or prompts. REA is used for
runtime/shipped-software questions; its own guidance says to skip it for a
complete source repo, so DeepTutor and Kensaku were read with normal repository tools (REA routing for Kensaku's shipped questions is in `01-research/kensaku/10-rea-routing-and-evidence.md`).

## Proposed architecture

```
Empirica React app (Cloudflare Pages)
        │ existing session cookie
        ▼
Pages Functions /api/ai/*  (auth, entitlement, quota, signed token, proxy)
        │ signed short-lived token
        ▼
Empo AI service (Python/FastAPI)
  agent loop · retrieval · citations · refusal · usage
        │
        ├── Postgres + pgvector: threads, messages, chunks, embeddings
        ├── R2: original teacher files
        └── model providers: chat, embedding, rerank, vision
```

- **D1** stays the system of record for users, teachers, courses, enrollments,
  entitlements, daily usage, thread index, and audit.
- **Postgres** owns AI content and vectors.
- **One tenant per teacher**, one course per thread by default.
- **One hybrid retrieval engine** in the pilot (vector + BM25 + optional
  rerank), not nine.
- **Server-validated citations**: the quote comes from the chunk, not the model.
- **One bounded loop** with three tools: search, read, ask.

Full detail: [`02-architecture/system-architecture.md`](Empo%20AI/02-architecture/system-architecture.md).

## Free vs paid (draft)

| | Free | Plus |
| --- | --- | --- |
| Messages/day | 15 | 300 fair use |
| Teachers | 1 | all enrolled |
| Sources/answer | 4 | 8 |
| History | 7 days | 90 days |
| File/photo questions | no | yes |
| Homework help | hints only | coach/open per teacher policy |
| Model | standard | priority |

Prices are placeholders (EGP 99/month is a hypothesis, not a decision). Phase 1
uses manual admin grants, not a payment provider. Details:
[`00-product/free-vs-paid.md`](Empo%20AI/00-product/free-vs-paid.md).

## What DeepTutor taught us

- One entry path for CLI/WebSocket/SDK → `TurnApplicationService` →
  `TurnEngine` → `ChatOrchestrator`.
- Tools vs capabilities: a single function vs a multi-stage turn owner.
- One loop per turn; a tool-less round is the finish.
- Durable turns and replayable stream events.
- A content-free usage ledger per call.
- Hybrid RAG with citations and a retrieval evaluation command.
- Inspectable memory layers (L1 traces, L2 facts, L3 synthesis).
- Module manifests and lazy loading — powerful at 25 modules, overkill for a
  pilot.

What to borrow and what to leave:
[`01-research/deeptutor/08-modules-and-reuse-map.md`](Empo%20AI/01-research/deeptutor/08-modules-and-reuse-map.md).

## What REA is for

REA is for questions source cannot answer: a competitor's shipped UI, a running
app's network calls, a packaged artifact. It is **not** for reading DeepTutor's
source. The workflow and evidence template are in
[`01-research/rea/`](Empo%20AI/01-research/rea/00-overview.md).

## Decisions already made in this dossier

- Spec first; no code fork yet.
- Separate Python AI service; Cloudflare stays the control plane.
- D1 for entitlements/usage; Postgres for AI content.
- Free tier is hard-capped; no open web.
- Homework policy is a course setting.
- Citations are server-validated.
- Small explicit memory first, not the full L1/L2/L3.
- Manual grants before payments.
- Domain-dependent work waits.

The full decision log:
[`03-delivery/risks-decisions-open-questions.md`](Empo%20AI/03-delivery/risks-decisions-open-questions.md).

## What to do next

A standalone desktop app now exists at
[`Empo AI/Frontend/app/`](Empo%20AI/Frontend/app/README.md), with Glass/Material
surfaces, light/dark mode, a moving liquid-glass nav lens, and a local bridge to
the prototype model and PDF retrieval. It takes PDFs, photo notes, and `.md`
notes as sources, answers photo questions via the vision model, and attaches
grounded SVG diagrams plus cited PDF figures. Vision eval: Table A 7/7 (scan)
+ Table B 6/6 (generate). It is for verifying the product shape; it is not the
production UI. Do this next:

1. Pick the pilot teacher and course.
2. Ask for the lesson and homework files.
3. Collect 20 real student questions.
4. Hand-answer them from the files and build a 50-question golden set.
5. Move the verified flows into the Empirica app behind the existing auth,
   entitlement, and quota controls, then replace the local bridge with the
   production AI service.

The roadmap:
[`03-delivery/roadmap.md`](Empo%20AI/03-delivery/roadmap.md).

## Domain status

The custom domain is still pending. Everything in this dossier can run on
`empirica.pages.dev`. Tasks that need the domain are marked `[domain]`:
Resend sending-domain verification, `CANONICAL_HOST`, OAuth/Turnstile
hostnames, SEO, and `security.txt`. Do not block the pilot on them.

## Folder map

```
Empo AI/
├── README.md                  entry point
├── AGENTS.md                  rules for future agents
├── GLOSSARY.md
├── 00-product/                vision, personas, free/paid, flows, MVP
├── 01-research/
│   ├── method.md
│   ├── deeptutor/             module-by-module reverse engineering
│   ├── kensaku/               extraction/OCR/retrieval + REA routing
│   └── rea/                   method, workflow, evidence ledger
├── 02-architecture/           system, integration, data, API, RAG, safety, billing
├── 03-delivery/               roadmap, tests, risks, decisions
├── reference/                 upstream links, file index, licences
├── schemas/                   entitlement, turn, citation
├── prompts/                   draft prompt text
├── prototype/                 standalone PDF-grounding prototype + TUI
└── Frontend/                  design references + Empo desktop app
```

## Ground rules

- No API keys, student data, teacher files, or model outputs in this folder.
- No upstream code copied. If DeepTutor is vendored later, keep the Apache-2.0
  notice and a `NOTICE`.
- Do not change the live app as part of this dossier.
- If a claim is not established, mark it `[unknown]`. Do not guess.

## Read next

1. [`Empo AI/README.md`](Empo%20AI/README.md)
2. [`Empo AI/00-product/vision.md`](Empo%20AI/00-product/vision.md)
3. [`Empo AI/01-research/method.md`](Empo%20AI/01-research/method.md)
4. [`Empo AI/01-research/deeptutor/00-overview.md`](Empo%20AI/01-research/deeptutor/00-overview.md)
5. [`Empo AI/02-architecture/system-architecture.md`](Empo%20AI/02-architecture/system-architecture.md)

## Prototype

A runnable PDF-grounding prototype now lives in
[`Empo AI/prototype/`](Empo%20AI/prototype/README.md). It includes extraction,
chunking, BM25 search, grounded answers with citations and refusals, a labelled
general-knowledge fallback, practice-question generation, a 28-question
evaluation, multi-PDF support, and a Textual TUI (`python tui.py`, or `Empo`).
It is standalone and not wired into the live app. See
[`FINAL_REPORT.md`](Empo%20AI/prototype/FINAL_REPORT.md) for live scores and
known limitations.
