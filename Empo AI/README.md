# Empo AI

**Status:** research, design, a standalone PDF prototype, and a standalone
frontend app. The prototype lives in [`prototype/`](prototype/README.md) and
the app in [`Frontend/app/`](Frontend/app/README.md). Neither is wired into the
product, deployed, or imported by `app/`, `functions/`, or `server/`.

Empo AI is the working name for a paid AI study companion inside Empirica.
Students ask about the material their own teacher published: lessons, course
resources, homework briefs, and revision notes. Free access is deliberately
small. Paid access raises the limits and unlocks richer help.

The first job was not to write code. It was to understand a strong
open-source reference, decide what to reuse, and prove the product shape before
spending money on models or infrastructure. That produced the dossier and the
standalone prototype.

## Why DeepTutor and REA

| Source | What it gives us | How we use it |
| --- | --- | --- |
| [HKUDS/DeepTutor](https://github.com/HKUDS/DeepTutor) (Apache-2.0, v1.7.1, commit `f7aed07`) | A working agent-native tutor: tool/capability plugin model, agent loop, RAG engines, three-layer memory, multi-user layer, Web/CLI/SDK entry points | We reverse-engineer its architecture and product decisions, then write an original Empo blueprint. We do not copy its code into this repo. |
| [morluto/rea](https://github.com/morluto/rea) (MIT, v6.8.0, commit `b912ec1`) | A disciplined method and toolset for reverse-engineering shipped software and runtime behaviour, with evidence and explicit unknowns | We use its **method** for runtime/UI verification and competitor analysis. We do **not** run REA on DeepTutor's source: REA's own guidance says to use normal repository tools for a complete source repo. |
| [yjid/kensaku](https://github.com/yjid/kensaku) (MIT, v1.0.12, commit `6f964fa`) | A local-first desktop search engine: daemon-first index, per-format text extractors, three OCR engines, static-vector semantic tier, RRF fusion, read-only MCP | We reverse-engineer its extraction/OCR/retrieval logic (source pass) and route shipped-artifact questions to REA (runtime pass). See `01-research/kensaku/`. No code copied. |

The detailed notes are in [`01-research/`](01-research/). Start with
[`01-research/method.md`](01-research/method.md), then read the DeepTutor
files in order. The REA notes explain when to use the tool and when not to.

## What is in this folder

```
Empo AI/
├── README.md                  ← you are here
├── AGENTS.md                  ← read order and rules for future AI agents
├── GLOSSARY.md                ← shared vocabulary
├── 00-product/                ← what we are building and for whom
├── 01-research/
│   ├── method.md              ← how the research was done
│   ├── deeptutor/             ← module-by-module reverse engineering
│   ├── kensaku/               ← local-search extraction/OCR/retrieval (source pass + REA routing)
│   └── rea/                   ← REA method and Empo workflow
├── 02-architecture/           ← how Empo would be built and integrated
├── 03-delivery/               ← roadmap, tests, risks, decisions
├── reference/                 ← upstream links, file index, licences
├── schemas/                   ← draft JSON contracts
├── prompts/                   ← draft prompt text, not wired anywhere
├── prototype/                 ← runnable PDF-grounding prototype + TUI
└── Frontend/                  ← design references + standalone Empo app
    └── app/                   ← installable app (local AI bridge)
```

A one-page summary also lives at the repository root in
[`../docs/EMPO_AI.md`](../docs/EMPO_AI.md) so someone browsing the repo can find this
work without opening the folder.

## Product in one page

**Who pays:** students (or their guardians), with an optional teacher bundle.
**Why they pay:** the AI is grounded in their own teacher's material, so it
answers the question they actually have about the next lesson, the homework,
or the exam. A generic chatbot cannot cite the teacher's page 14 or the
homework brief the teacher wrote.

**Free tier (draft):** enough to prove value, not enough to replace paid use.
Roughly 15 messages a day, one teacher workspace, text only, short history,
standard model. Exact numbers are in
[`00-product/free-vs-paid.md`](00-product/free-vs-paid.md).

**Paid tier (draft):** all enrolled teachers, file and photo questions,
step-by-step homework coaching, practice generation, longer history, priority
model, higher fair-use cap.

**Not in the first release:** open web browsing, voice, video generation,
teacher-authored agents, cross-school marketplaces, or a general-purpose
assistant that answers anything.

## The first release (proposed)

1. One teacher, one course, 20–30 students.
2. Teacher uploads the course lessons and homework briefs.
3. Student asks a question in the Empirica app.
4. Empo retrieves from that teacher's material, answers with citations, and
   refuses when the answer is not in the material.
5. A hard daily message cap and a per-turn token cap protect the bill.
6. An admin can grant or revoke access by hand; no payment integration yet.

The full scope and acceptance criteria are in
[`00-product/mvp-and-metrics.md`](00-product/mvp-and-metrics.md) and
[`03-delivery/test-plan.md`](03-delivery/test-plan.md).

## Architecture in one paragraph

Keep Empirica's existing Cloudflare Pages app and D1 database as the system of
record for users, teachers, courses, entitlements, and usage. Run Empo's Python
AI service separately because DeepTutor's runtime, document parsing, and
embedding stack do not fit inside a Pages Function. The app calls the AI
service through a signed internal request. Postgres with `pgvector` stores
documents, chunks, embeddings, threads, and turn events. R2 stores original
files. A small Cloudflare-side quota check runs before every turn; the AI
service re-checks the signed entitlement and records the actual token cost.
This is a working decision, not a commitment. The alternatives and trade-offs
are in [`02-architecture/system-architecture.md`](02-architecture/system-architecture.md).

## What "done" means for this phase

- A future developer or AI can read this folder and explain DeepTutor's
  runtime, how Empo differs, and what to build first.
- Every claim about DeepTutor points to an upstream file or commit.
- Every product decision has a written reason and an open question where the
  answer is still unknown.
- The prototype stays standalone under `prototype/`; it is not imported by the
  live app.

## Reading order

1. [`AGENTS.md`](AGENTS.md) — rules for changing this folder.
2. [`00-product/vision.md`](00-product/vision.md) — the problem and the bet.
3. [`01-research/method.md`](01-research/method.md) — evidence rules.
4. [`01-research/deeptutor/00-overview.md`](01-research/deeptutor/00-overview.md)
   through `09-upstream-file-map.md`.
5. [`01-research/kensaku/00-overview.md`](01-research/kensaku/00-overview.md)
   through `12-empo-reuse-map.md` (extraction/OCR/retrieval reference; REA routing in `10-…`).
6. [`02-architecture/system-architecture.md`](02-architecture/system-architecture.md)
   and the integration/data/RAG documents.
7. [`03-delivery/roadmap.md`](03-delivery/roadmap.md).

## Ground rules

- This folder is a **specification**, not a code fork. If the project later
  vendors DeepTutor code, the Apache-2.0 notice and this repo's own licence
  rules apply; see [`reference/upstream-and-licenses.md`](reference/upstream-and-licenses.md).
- Do not put API keys, student data, teacher files, or model outputs in this
  folder. Examples must be synthetic.
- The custom domain is still pending. Every architecture choice here must work
  on `empirica.pages.dev` first. Domain-dependent work is marked `[domain]`.
- The existing Empirica app and its tests are the source of truth for current
  behaviour. This folder must not change them without a separate, reviewed
  change.

## Prototype

The runnable PDF-grounding prototype lives in [`prototype/`](prototype/README.md).
It extracts a PDF, chunks it by syllabus section, searches with BM25, answers
with citations or refusals, generates practice questions, runs a 28-question
evaluation, and exposes a Textual TUI. It is standalone and not wired into the
live app. See [`prototype/FINAL_REPORT.md`](prototype/FINAL_REPORT.md) for the
latest scores and limitations.

## Frontend app

The designed mobile/desktop HTML has been turned into a standalone,
launcher-installable Empo app in [`Frontend/app/`](Frontend/app/README.md).
It covers chat (with photo questions, grounded diagrams, and cited figures),
conversations, sources (PDFs, photos, notes), Generate, Eval, and settings with
local persistence. On the desktop it starts a local bridge to the prototype:
Chat, Generate, and Eval use the configured model and the indexed PDFs, and the
renderer never receives the key. Without the bridge it falls back to clearly
labelled preview answers. Settings includes a saved **Glass / Material** surface
switch, and a sun/moon button in the top bar switches light and dark for both
surfaces. It is still a local app, not the production service: auth,
entitlements, quotas, server-side vector retrieval, and the Empirica routes are
the next phase. The original design files stay in
[`Frontend/`](Frontend/README.md) as references.
