# Empo AI — roadmap

**Status:** proposal. Dates are estimates in working days, not promises.

## Phase 0 — this dossier (done)

- Reverse-engineer DeepTutor's runtime, tools, RAG, memory, sessions, and
  multi-user layer.
- Document REA's method and when to use it.
- Write the product shape, free/paid model, architecture, data model, API,
  safety, cost, and test plan.
- No product code, no dependency, no deployment.

**Exit:** a future implementer can explain the plan and the risks without
opening another document.

## Phase 1 — validation without AI (3–5 days)

Goal: prove the teacher has material worth indexing and the students ask
questions worth answering.

- Interview the pilot teacher.
- Collect 10–20 real questions students already ask.
- Collect the lesson/homework files for one course.
- Hand-answer 20 questions using only those files; record the time and gaps.
- Build a 50-question golden set (questions + expected sources).
- Decide the homework policy with the teacher.

**Exit:** the teacher agrees the material is sufficient; at least 60% of the
questions are answerable from it; the golden set exists.

**No code.** This phase can kill the project cheaply.

## Phase 2 — thin vertical slice (10–15 days)

Goal: one student, one course, grounded answers with citations.

- Stand up the AI service (FastAPI + Postgres/pgvector) locally and on staging.
- Implement ingestion for PDF/DOCX + lesson/homework text.
- Implement hybrid retrieval and a citation contract.
- Implement one bounded agent loop with `search`, `read`, `ask`.
- Implement the prompt pack (English + Arabic) and the refusal path.
- Add a minimal chat UI in the existing app behind a flag.
- Add the signed-token bridge and the D1 entitlement check.
- Record usage and cost per turn.

**Exit:** the golden-set retrieval and citation gates pass on staging; a
student can ask a question and see a cited answer; cost per turn is measured.

## Phase 3 — pilot with 20–30 students (2–3 weeks)

Goal: real usage, real feedback, real cost.

- Enable one teacher/course.
- Manual entitlements: 10 free, 10 Plus.
- Add the teacher panel (toggle, policy, sources, status).
- Add the admin panel (grant/revoke, usage, kill switch).
- Add feedback and report-answer.
- Run weekly quality reviews on the worst 10 answers.
- Measure retention, cap hits, conversion intent, cost.

**Exit:** the launch gate in `mvp-and-metrics.md` is met, or the project is
stopped/changed with a written reason.

## Phase 4 — paid launch (2–4 weeks after the pilot)

- Payment provider integration (hosted checkout + webhooks).
- Subscription lifecycle and receipts.
- Teacher bundle seats.
- Better practice mode (deterministic grading).
- Upload/photo questions.
- Arabic UI polish.
- Support runbook and refund policy.

**Exit:** a paying student can subscribe, use, cancel, and get support without
an admin touching the database.

## Phase 5 — scale (only after evidence)

- Multi-teacher, multi-course.
- Memory (small profile → richer, inspectable).
- Teacher insights and content-gap reports.
- Reranker and query rewrite if the golden set justifies them.
- Model routing and caching.
- Mobile/PWA improvements.

Do not start Phase 5 while Phase 3 quality is below target.

## Dependencies and critical path

```
teacher material + golden set
        │
        ▼
ingestion → retrieval → citations → answer quality
        │                         │
        ▼                         ▼
   entitlement/quota          chat UI
        │                         │
        └──────────┬──────────────┘
                   ▼
             pilot + cost
                   │
                   ▼
             payment + scale
```

The critical path is **material → retrieval → citation quality**, not the UI.
A beautiful chat with bad retrieval is a liability.

## Team shape (minimum)

- 1 backend engineer (Python + Postgres + RAG).
- 1 frontend engineer (React + the existing app).
- 1 product/QA person who owns the golden set and the teacher relationship.
- Part-time design and legal/privacy review.

One person can do the first slice if they are comfortable with all three, but
the golden set and teacher interviews cannot be skipped.

## Budget shape (pilot)

- AI service hosting: one small instance + managed Postgres.
- Model usage: measured, capped; expect a few tens of dollars for the pilot,
  not thousands.
- Object storage: existing R2.
- Payment: none in Phase 3 (manual).
- Legal/privacy review: one-time.
- No paid acquisition in the pilot.

## Timeline risk

The biggest risk is not engineering. It is:

1. the teacher's material is not digital or not clean;
2. students do not ask questions that the material can answer;
3. the answer quality is not good enough to charge;
4. the cost per paid student is higher than the price.

Phase 1 exists to find 1 and 2 before writing code. Phase 2 exists to find 3
before a pilot. Phase 3 exists to find 4 before a launch.

## What to do tomorrow

If the user says "start", do not start with the chat UI. Do this:

1. Pick the pilot teacher and course.
2. Ask for the lesson and homework files.
3. Collect 20 real student questions.
4. Build the golden set.
5. Only then scaffold the AI service.

This is the smallest path to evidence.
