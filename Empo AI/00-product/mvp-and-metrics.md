# MVP scope and metrics

## MVP goal

Prove that a paid, teacher-grounded study companion is useful enough that
students use it repeatedly and someone pays for it, without losing money on
model calls or leaking one teacher's material to another teacher's students.

## In scope (pilot)

- One teacher workspace, one course, 20–30 students.
- Text questions over teacher-published lessons and homework briefs.
- Answers with citations and a clear refusal when the material does not
  support an answer.
- Three homework policies: hints only, coach, open.
- Free tier: 15 messages/day, one teacher workspace, text only, 7-day history.
- Paid tier: manual grant first; 300 messages/day fair use, all enrolled
  teachers, file uploads, 90-day history.
- Admin: grant/revoke, usage and cost view, kill switch, audit log.
- Teacher: enable/disable, upload/remove sources, homework policy, aggregate
  insights.
- Student: thread list, streaming answers, citation cards, report answer.
- Usage ledger: tokens, cost, latency, model, retrieval sources.

## Out of scope (pilot)

- Payment provider integration.
- Public signup for Empo without an Empirica account.
- Open web search.
- Voice input/output.
- Video generation, math animation, image generation.
- Teacher-authored agents or prompts.
- Cross-school or cross-teacher sharing.
- Guardian accounts.
- Mobile native app.
- Real-time collaboration or group chat.
- Exam proctoring or grade guarantees.
- Full DeepTutor memory system (L1/L2/L3). Start with a small profile.

## Acceptance criteria

The pilot is ready to launch when all of these are true:

1. A logged-in student enrolled in the pilot course can ask a question and get
   a streamed answer with at least one citation in under 12 seconds p95.
2. The answer is grounded: for a golden set of 50 questions, at least 80% of
   answers cite the correct source and at least 90% of factual claims are
   supported by a cited passage.
3. Out-of-scope questions are refused correctly at least 90% of the time.
4. A student cannot retrieve material from a teacher they are not enrolled
   with, including by changing IDs in the request.
5. The free limit is enforced across threads, devices, and retries; the 16th
   message in a local day is blocked.
6. A per-turn token cap stops a runaway answer; the turn is marked and the
   cost is recorded.
7. Admin can grant access, revoke it, and see the student's daily cost within
   one minute.
8. Teacher can upload a PDF and see it become `ready`; a question about its
   content cites it.
9. Removing a source stops new answers from citing it.
10. The kill switch stops new model calls immediately.
11. No secrets or student data appear in logs.
12. The existing Empirica typecheck and build still pass; the AI service has
    its own tests and a health endpoint.

## Metrics

### Product

- Weekly active students / monthly active students.
- Messages per active student per day.
- Day-7 and day-30 retention.
- Free-to-paid conversion.
- Share of free students who hit the cap.
- Upgrade prompt click-through and completion.
- Teacher opt-in rate and source upload rate.
- Student rating (thumbs up/down) and report rate.

### Quality

- Retrieval Recall@5 and nDCG@10 on the golden set.
- Citation precision: share of citations that support the claim.
- Groundedness: share of claims supported by a cited source.
- Correct refusal rate on out-of-scope questions.
- Wrong-answer rate from reports.
- "Not in your teacher's material" rate, split by course and topic.
- Answer latency p50/p95 and first-token latency p50/p95.

### Cost

- Input tokens, output tokens, and cached tokens per turn.
- Cost per turn, per active student, per paying student.
- Cost as a share of subscription revenue.
- Retrieval and embedding cost per source and per month.
- Share of turns that hit the per-turn cap.
- Free-tier cost per day.

### Safety

- Prompt-injection attempts and blocks.
- Unsafe-content blocks.
- Cross-tenant access attempts (should be zero).
- Uploads rejected by type/size/malware scan.
- Reports by reason.
- Data export/delete requests completed within the policy window.

## Launch gate

Do not charge a student until:

- the golden-set quality gate passes;
- cross-tenant tests pass;
- the cost per paying student is measured for at least two weeks;
- the kill switch and refund path are tested;
- the privacy page and teacher consent copy are published;
- the support path for a wrong answer is staffed.

## Explicit non-goals for the first 90 days

- Beating a general chatbot on every topic.
- Serving every subject and every language.
- Replacing the teacher's explanations.
- Supporting anonymous or unverified users.
- Making a profit on the free tier.

## What would make us stop or change direction

- Students use it once and do not return after the free limit.
- The grounded answer is consistently worse than a general chatbot for the
  same question.
- Cost per paying student is above the planned subscription price.
- Teachers refuse to upload material or report that the AI contradicts them.
- A cross-tenant leak or a serious safety incident occurs.
- Payment friction makes conversion uneconomic.

These are recorded as risks in
[`../03-delivery/risks-decisions-open-questions.md`](../03-delivery/risks-decisions-open-questions.md).
