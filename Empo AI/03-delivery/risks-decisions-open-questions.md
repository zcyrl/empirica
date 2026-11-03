# Empo AI — risks, decisions, open questions

## Risks

Ranked by what would hurt most. Each has a mitigation and an early warning.

### R1 — A cross-tenant leak

**What:** a student retrieves another teacher's material, or a teacher sees
another teacher's sources/insights.
**Why it matters:** it breaks the core promise and may be a reportable data
incident.
**Mitigation:** tenant ID from the signed token only; every chunk carries
`teacher_id`/`course_id`; every query filters before similarity; a synthetic
cross-tenant probe in CI and production; least-privilege DB roles.
**Early warning:** a retrieval returns a source not in the student's course;
an audit log shows an admin/teacher access outside scope.

### R2 — The model bill runs away

**What:** a few users or a bad loop generate a large bill.
**Why it matters:** the product is paid; a cost overrun can wipe out the pilot.
**Mitigation:** per-turn token cap, daily quota, monthly budget, model routing,
prompt caching, retrieval top-k cap, kill switch, provider spend cap.
**Early warning:** daily cost > 120% of the 7-day average; one user > 5× median;
over-budget turns > 1%.

### R3 — Answers are confidently wrong

**What:** the model answers from general knowledge or hallucinates a quote.
**Why it matters:** a student may study the wrong thing; trust is lost.
**Mitigation:** grounding rule, server-validated citations, quote from the
chunk not the model, refusal path, golden-set gates, human review, report
button.
**Early warning:** thumbs-down rate > 10%; `ungrounded` flag > 5%; reports of
wrong answers.

### R4 — The teacher's material is not usable

**What:** scans, handwritten notes, image-only PDFs, or no digital lessons.
**Why it matters:** RAG cannot answer from unreadable material.
**Mitigation:** Phase 1 material audit; parse coverage check; OCR fallback with
a confidence marker; tell the teacher which files failed; do not promise
coverage.
**Early warning:** ingestion failure rate > 10%; low retrieval recall; many
"not in the material" answers.

### R5 — Students do not pay

**What:** free is enough, or the price is wrong, or payment friction is high.
**Why it matters:** no revenue, no product.
**Mitigation:** manual grants first; measure cap hits and conversion intent;
test price with 10 students; add a local payment method; teacher bundle.
**Early warning:** free users rarely hit the cap; upgrade click-through is low;
students ask for a cheaper plan.

### R6 — Students do not return

**What:** they try it once and go back to ChatGPT or the teacher.
**Why it matters:** retention is the business.
**Mitigation:** make the first answer specific and cited; attach it to the
lesson/homework they are already doing; weekly quality review; measure day-7
and day-30 retention.
**Early warning:** day-7 retention < 20%; messages per active student < 3/week.

### R7 — The teacher rejects the AI

**What:** the AI contradicts the lesson, or the teacher sees it as a threat.
**Why it matters:** the teacher controls the content and the trust.
**Mitigation:** teacher opt-in, homework policy, source control, aggregate
insights (not surveillance), a clear "the AI can be wrong" notice, a feedback
loop.
**Early warning:** teacher disables AI; complaints about contradictions; low
source upload rate.

### R8 — A minor safety incident

**What:** self-harm disclosure, abuse, sexual content, or a privacy breach
involving a minor.
**Why it matters:** harm and legal exposure.
**Mitigation:** safety prompt, crisis routing, no open web in free tier,
moderation, no PII requests, retention limits, admin escalation, legal review.
**Early warning:** safety blocks, reports, or a student disclosure.

### R9 — Prompt injection from a document

**What:** a PDF or link contains instructions that change the model's
behaviour or exfiltrate data.
**Why it matters:** the model could ignore the teacher policy or reveal data.
**Mitigation:** delimit sources as data, server-side tool validation, no
arbitrary fetch, injection tests, source-level quarantine, audit.
**Early warning:** a source contains control tokens; a tool call tries an
out-of-scope source; an answer reveals system text.

### R10 — The separate service is too much to operate

**What:** deployment, backups, monitoring, and upgrades consume the team.
**Why it matters:** the pilot stalls.
**Mitigation:** one small service, managed Postgres, one region, a runbook,
health checks, a rollback, and a Cloudflare-native fallback considered early.
**Early warning:** deploy failures, missed backups, no one on call.

### R11 — Licensing or attribution mistake

**What:** DeepTutor code or prompts are copied without the Apache-2.0 notice, or
a competitor's code is reused.
**Why it matters:** legal and reputational.
**Mitigation:** this dossier is original; a vendor fork needs a NOTICE and a
licence review; do not copy competitor code; keep upstream commits pinned.
**Early warning:** a file with upstream code and no notice; a prompt copied
verbatim.

### R12 — Domain and email delays

**What:** the custom domain and Resend verification arrive late.
**Why it matters:** emails to real students fail; SEO/public launch waits.
**Mitigation:** the pilot runs on `empirica.pages.dev` and the Resend account
owner's inbox; mark all domain work `[domain]`; do not block the pilot.
**Early warning:** email delivery failures to non-owner addresses; public URL
still `pages.dev` near launch.

## Decisions

Status values: **Working** (used in this dossier), **Proposed** (needs user
approval), **Open** (not decided).

| ID | Decision | Status | Reason |
| --- | --- | --- | --- |
| D1 | This folder is a specification, not a code fork. | Working | Validate demand before adopting a 200k-line Python stack. |
| D2 | Reuse DeepTutor's architecture and lessons, not its code, in this phase. | Working | Avoid licence/ownership mixing; keep the design ours. |
| D3 | Run Empo as a separate Python service. | Proposed | DeepTutor's runtime/RAG do not fit Pages Functions. |
| D4 | D1 remains the system of record for identity, entitlements, and daily usage. | Working | Reuse existing auth and admin surfaces. |
| D5 | Postgres + pgvector owns AI content. | Proposed | Vectors, long text, Python driver; avoids porting RAG to Workers. |
| D6 | One tenant per teacher; one course per thread by default. | Working | Simplest isolation model; easy to explain. |
| D7 | One hybrid retrieval engine in the pilot. | Working | Multiple engines are premature; measure the baseline first. |
| D8 | Free tier is 15 messages/day, one teacher, text only. | Proposed | Useful but bounded; tune after the pilot. |
| D9 | Manual access grants before payment integration. | Working | Tests willingness to pay without provider work. |
| D10 | No open web in the free tier. | Working | Safety, cost, and the teacher-grounded promise. |
| D11 | Homework policy is a course setting, not a prompt hint. | Working | The student must not be able to override it. |
| D12 | Citations are server-validated; quotes come from chunks. | Working | Prevents fabricated sources and quotes. |
| D13 | Memory starts as a small explicit profile, not L1/L2/L3. | Working | Less surface, easier privacy review. |
| D14 | Use REA for runtime/shipped targets, not for DeepTutor source. | Working | REA's own guidance; source reading is cheaper and better. |
| D15 | The pilot runs on `empirica.pages.dev`; domain work waits. | Working | The domain is not live yet. |
| D16 | No code execution, voice, video, or image generation in the pilot. | Working | Cost and safety; not needed to validate the core. |

## Open questions

### Product

1. What is the actual price a student/guardian will pay in Egypt? Test with 10
   students before publishing EGP 99.
2. Is the free tier 15/day, or should it be 5/day plus 30/month? Test cap hits.
3. Should the teacher see full transcripts? Default no; confirm with the pilot
   teacher and a legal review.
4. Is a full homework solution ever allowed? The teacher policy suggests yes for
   `open`; the school may disagree.
5. Does the product need Arabic UI at launch, or is English UI with Arabic
   answers enough? The pilot students will tell us.

### Technical

1. Which embedding model wins on English/Arabic school text?
2. SSE or WebSocket for mobile? Test a network switch.
3. Is a reranker worth the latency/cost? Measure citation precision.
4. One process or a queue/worker for ingestion? Start one, measure.
5. Is Postgres + pgvector available in the chosen hosting region? Latency to
   Egypt/Europe?
6. How do we rotate the signing key without logging everyone out?
7. Do we need a per-teacher model budget, or only per-user? Both, eventually.
8. How do we reconcile D1 `ai_thread_index` with Postgres if a write fails?

### Business/legal

1. Which payment provider is actually available to the entity? Paymob, Fawry,
   Stripe, or a merchant of record?
2. What is the refund policy for a used digital subscription?
3. What does the privacy policy say about minors, teacher visibility, and model
   training?
4. Is a data processing agreement needed with the model provider?
5. Who owns a teacher-uploaded document? The teacher grants a licence to
   process it for students; the terms must say so.
6. What is the takedown process if a teacher uploads content they do not own?
7. Does the teacher bundle create a reseller/employment issue? Get advice.

### Domain-dependent `[domain]`

1. Verify the Resend sending domain and update `EMAIL_FROM`.
2. Set `CANONICAL_HOST` and test the `pages.dev` redirect.
3. Update Google OAuth redirect URIs if they use the site origin.
4. Add the domain to the Turnstile widget hostnames.
5. Add SEO canonical/OG/sitemap/robots.
6. Add `security.txt`.

## How to close an open question

1. Write the question as a testable hypothesis.
2. Run the cheapest experiment that can falsify it (interview, 10-question
   test, provider quote, legal review).
3. Record the result in this file.
4. Update the affected document and the decision table.
5. If the result changes a decision, mark the old decision as superseded.
