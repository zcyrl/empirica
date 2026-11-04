# Research method

This dossier was built in two passes: a source pass and a runtime pass.

## Pass 1 — source pass (done)

We read the upstream repositories at fixed commits and wrote original notes
with exact file pointers. No upstream code or long prompt text was copied.

| Source | Commit | Version | Licence |
| --- | --- | --- | --- |
| `HKUDS/DeepTutor` | `f7aed0744c36c5afef16a4261c31ebee1208cac2` | v1.7.1 | Apache-2.0 |
| `morluto/rea` | `b912ec184ca2ecbd5b59d046187be5b4a59ca3c1` | 6.8.0 | MIT |
| `yjid/kensaku` | `6f964fa9d7b5bc210ae111abe0bbc44610a9093d` | v1.0.12 | MIT |

What we read:

- README, `AGENTS.md`, `SKILL.md`, `pyproject.toml`, module manifests.
- The runtime path: entry points → `TurnApplicationService` → `TurnEngine` →
  `ChatOrchestrator` → capability → tool.
- Capability manifests and the main pipelines for chat, questions, research,
  solve, visualize, mastery, reading, video, and audio.
- Tool catalog, prompt manager, prompt packs, and context assembly.
- RAG factory and engines, ingestion/versioning, citations, evaluation.
- Memory layout and consolidator.
- Session SQLite schema, turn events, usage ledger.
- FastAPI routers, unified WebSocket, CLI, Next.js route map.
- Multi-user roles, grants, path isolation, sandbox, security guard.

What we did **not** do:

- Run DeepTutor end to end.
- Run REA against DeepTutor.
- Copy code, prompts, screenshots, or datasets.
- Benchmark model quality or cost.

Those are labelled as future work, not findings.

## Pass 2 — runtime pass (planned)

Source reading cannot establish:

- how the UI actually behaves on a phone;
- the real streaming latency and cost per turn;
- whether the retrieval quality is good on Empirica's material;
- whether the teacher setup flow is usable;
- how a competitor's shipped product behaves behind its UI.

For those questions we use REA where the target is a shipped artifact or a
running app, and normal browser/devtools where the target is our own source.
REA's own skill says to skip it for ordinary analysis of a complete source
repository. We follow that.

The runtime pass will produce evidence records, not opinions. Each record has:

- the target and version;
- the exact action or request;
- the observation;
- the evidence location (screenshot, HAR entry, console log, source path);
- the inference, clearly separated;
- the remaining unknown.

The template is in
[`rea/03-evidence-ledger.md`](rea/03-evidence-ledger.md).

## Evidence labels

Every research statement in this folder should carry one of these labels,
either explicitly or by context:

| Label | Meaning |
| --- | --- |
| `[source]` | Read directly in the upstream repository at the pinned commit. |
| `[runtime]` | Observed by running a command or using the app; the command/date is recorded. |
| `[inference]` | A conclusion drawn from source or runtime evidence. Not directly observed. |
| `[unknown]` | Not established. Do not fill the gap with a guess. |

Product decisions use a different label: **Decision** (made), **Proposal**
(needs approval), **Open** (unanswered). They live in
[`../03-delivery/risks-decisions-open-questions.md`](../03-delivery/risks-decisions-open-questions.md).

## Why this is not a code fork yet

The user's instruction is to understand the system and organise it before
implementing. A code fork at this stage would:

- lock us into a 200k-line Python stack before validating demand;
- create a maintenance burden with no product feedback;
- mix Apache-2.0 code into this repo without a clear ownership boundary;
- make it harder to see which decisions are ours.

Instead, this folder is a **reconstruction blueprint**. If the pilot proves
demand, the next step is a thin vertical slice: one teacher, one course, one
agent loop, one retrieval engine. DeepTutor's code can be vendored or forked at
that point with its licence notice, or its ideas can be reimplemented in a
smaller service. That decision is recorded in
[`../03-delivery/risks-decisions-open-questions.md`](../03-delivery/risks-decisions-open-questions.md).

## How to update this dossier

1. Add new evidence to the relevant DeepTutor or REA note, with a pointer.
2. If a finding changes a product or architecture decision, update the decision
   log first, then the affected document.
3. If a document becomes obsolete, delete it or mark it superseded. Do not
   leave two conflicting versions.
4. Keep the root `EMPO_AI.md` summary in sync.
