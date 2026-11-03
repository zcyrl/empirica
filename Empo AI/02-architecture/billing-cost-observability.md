# Empo AI — billing, cost, and observability

**Status:** proposal. Prices and costs are placeholders for modelling, not
commitments.

## Entitlements

A user has at most one active entitlement. The plan snapshot is stored on the
entitlement so a later price change does not silently change an active user's
limits.

```json
{
  "plan_key": "plus",
  "status": "active",
  "source": "manual",
  "starts_at": "2026-11-03T00:00:00Z",
  "ends_at": "2026-12-03T00:00:00Z",
  "limits": {
    "messages_per_day": 300,
    "teacher_workspaces": 10,
    "sources_per_answer": 8,
    "history_days": 90,
    "allow_uploads": true,
    "uploads_per_month": 30,
    "max_file_mb": 20,
    "practice_per_day": 50,
    "model_tier": "priority"
  }
}
```

The JSON Schema is in [`../schemas/entitlement.schema.json`](../schemas/entitlement.schema.json).

## Plan matrix (draft)

| Limit | Free | Plus | Teacher bundle |
| --- | --- | --- | --- |
| Messages/day | 15 | 300 fair use | 300 fair use |
| Teacher workspaces | 1 | all enrolled | the bundle teacher |
| Sources/answer | 4 | 8 | 8 |
| History | 7 days | 90 days | 90 days |
| Uploads | no | 30/month, 20 MB | 30/month, 20 MB |
| Practice/day | 5 | 50 | 50 |
| Model | standard | priority | priority |
| Price | 0 | EGP 99/mo (placeholder) | included, N seats |

Do not publish these numbers until the cost model below is measured on the
pilot.

## Enforcement

### Before the turn (Pages Function)

Atomic D1 statement, not read-then-write:

```sql
INSERT INTO ai_usage_daily (user_id, usage_date, messages, updated_at)
VALUES (?1, ?2, 1, ?3)
ON CONFLICT(user_id, usage_date) DO UPDATE SET
  messages = ai_usage_daily.messages + 1,
  updated_at = excluded.updated_at
WHERE ai_usage_daily.messages < ?4
RETURNING messages;
```

If no row is returned, the quota is exhausted. The same pattern works for
uploads and practice questions.

### At the AI service

- Verify the signed token and its plan snapshot.
- Enforce a per-turn token budget (input + output) and a wall-clock budget.
- Refuse if the tenant/course does not match the thread.
- Record actual usage; if it exceeds the per-turn cap, mark `over_budget` and
  do not allow the next turn until an admin reviews.

### After the turn

- Write `ai_usage_events` (content-free).
- Update `ai_usage_daily` with actual tokens and cost (the pre-check counted
  the message; the post-write adds tokens/cost).
- Update `ai_thread_index.last_message_at`.
- If the turn failed before the model call, decrement the message count (or
  mark it refunded).

### Daily reset

Use `Africa/Cairo` for the usage date. A student at 23:30 Cairo time gets a
reset at 00:00 Cairo, not 22:00 or 02:00.

## Payment providers

### Phase 1 — manual

- Admin grants 30 days after a bank transfer or cash collection.
- `source='manual'`, `note` records the reference.
- This tests willingness to pay without a provider integration.
- The admin page must make grant/revoke a two-click action with an audit row.

### Phase 2 — provider

Evaluate for Egypt:

| Provider | Strengths | Questions |
| --- | --- | --- |
| Paymob | Cards, wallets, Fawry; common in Egypt | Recurring/token support; settlement; webhook reliability |
| Fawry | Familiar reference payments | Mostly one-time; reconciliation | 
| Stripe | Excellent subscriptions and APIs | Egyptian entity/payout support; card penetration |
| Lemon Squeezy / Paddle | Merchant of record | Fees; Egypt payout; school invoicing |

Do not build a custom card form. Use hosted checkout, webhooks, and an
idempotent entitlement update. Verify webhook signatures. Store only the
provider's customer/subscription ID, never card data.

### Subscription lifecycle

```
pending -> active -> past_due -> canceled/expired
```

- `past_due`: keep access for a 3-day grace period, show a banner.
- `canceled`: access until `ends_at`; no auto-renew.
- `expired`: free limits apply.
- Refund: revoke at the end of the current period or immediately, per policy.

### Teacher bundle

- A teacher plan includes N seats.
- A seat is an `ai_entitlements` row with `source='teacher_bundle'`,
  `teacher_id`, and the enrolled student.
- The teacher or admin assigns seats; the student cannot self-assign.
- If the teacher plan lapses or the enrollment ends, the seat expires.
- Usage is attributed to the teacher for cost reporting, but the student's
  daily cap still applies.

## Cost model

### Formula

```
cost_per_turn =
  input_tokens  * input_price  / 1e6
+ output_tokens * output_price / 1e6
+ cached_tokens * cached_price / 1e6
+ embedding_tokens * embedding_price / 1e6
+ rerank_calls * rerank_price
+ infrastructure_share
```

Store `cost_micros` as an integer (1e-6 USD). Convert to EGP only for reporting,
using a dated FX rate.

### Placeholder example

Assume (these are examples, not quotes):

- input: $0.50 / 1M tokens
- output: $2.00 / 1M tokens
- a typical turn: 2,500 input tokens, 500 output tokens
- no rerank, no cache

```
input:  2,500 * 0.50 / 1e6  = $0.00125
output:   500 * 2.00 / 1e6  = $0.00100
total:                        $0.00225 per turn
```

At 15 free messages/day for 30 days: `$1.01/month` per active free student if
they use the full cap every day. Most will not. At 300 paid messages/day for 30
days: `$20.25/month` — which is why the paid cap is "fair use" and the model
routing matters. The real numbers must be measured; do not price on this
example.

### Cost controls

1. **Per-turn cap:** max input tokens (retrieval + history) and max output
   tokens. A turn that hits the cap is marked, not silently truncated.
2. **Per-day cap:** the quota in the entitlement.
3. **Per-user monthly budget:** a soft alert and a hard stop.
4. **Per-teacher monthly budget:** for bundle seats; alert the operator.
5. **Global daily budget:** a kill switch or degraded mode.
6. **Model routing:** small model for classification/summaries/query rewrite;
   main model for the answer.
7. **Prompt caching:** stable prefix per course; cache retrieval summaries.
8. **Retrieval budget:** top-k and context token cap; rerank only when needed.
9. **History compression:** summarize older turns; do not resend the whole
   thread.
10. **Cache repeated questions:** only within the same tenant/course and with a
    privacy review; never share a cache across students.

### Degraded modes

| Trigger | Behaviour |
| --- | --- |
| Daily budget 80% | Alert; disable rerank; lower top-k. |
| Daily budget 100% | Free tier pauses; paid continues if the monthly budget allows. |
| Monthly budget 100% | Kill switch for new turns; admin review. |
| Provider outage | Fallback model; if none, show "unavailable". |

## Observability

### Metrics

**Product**

- active students, messages/day, retention, conversion;
- free cap hit rate, upgrade prompt click-through;
- teacher opt-in and source readiness;
- thumbs up/down and reports.

**Quality**

- retrieval Recall@5, nDCG@10;
- citation precision, groundedness, refusal correctness;
- p50/p95 first-token and full-answer latency;
- retrieval latency, rerank latency, model latency;
- share of `not_from_material` answers.

**Cost**

- tokens and cost per turn/user/teacher/day;
- cached token share;
- cost per active and paying student;
- over-budget turns;
- ingestion cost per source.

**Reliability**

- turn success/failure/cancel rate;
- stream reconnect rate;
- ingestion success/failure;
- DB/queue depth and latency;
- provider error rate.

### Logs

- Structured JSON, one line per event.
- Include `request_id`, `turn_id`, `user_id` (hashed if possible), `tenant_id`,
  `course_id`, `model`, `latency_ms`, `tokens`, `cost_micros`, `error_code`.
- Do not log prompts, answers, source text, emails, or names.
- Redact cookies and Authorization headers at the edge.

### Alerts

- Error rate > 5% for 10 minutes.
- p95 full-answer latency > 20 seconds for 10 minutes.
- Daily cost > 120% of the 7-day average.
- A single user > 5× the median daily cost.
- Ingestion failure rate > 10%.
- Cross-tenant filter test fails (synthetic probe).
- Kill switch changed.
- Provider key invalid/expired.

### Audit

D1 `ai_audit` records:

- grant/revoke/plan change (actor, target, before/after limits);
- kill switch (actor, state);
- source removal (teacher, course, source);
- report resolution (admin, outcome);
- prompt/model version change for a course (if exposed to admins).

Audit rows are append-only. Do not store prompt text or student content.

## Unit economics

Track per cohort:

```
ARPU (EGP/month)
- model cost
- embedding/rerank cost
- storage/infra share
- payment fees
- support cost
= contribution margin
```

Targets for the pilot (proposals, not promises):

- Model + infra cost ≤ 25% of revenue for a paying student.
- Free-tier cost ≤ 5% of revenue from paying students.
- Payback of the pilot build ≤ 6 months.

Do not scale paid acquisition until these are measured.

## Launch gate for charging

- Cost per turn measured for at least two weeks on real pilot traffic.
- Free-to-paid conversion and cap-hit rate measured.
- Payment webhook tested for success, failure, duplicate, and refund.
- Entitlement revocation tested within one request.
- Refund policy and support path published.
- Kill switch tested under load.
- No cross-tenant or billing incident open.

## Open questions

- `[unknown]` Which payment provider is actually available to an Egyptian
  sole proprietor/company?
- `[unknown]` Is EGP 99/month the right price, or should it be lower/higher?
  Test with 10 students before publishing.
- `[unknown]` Should the teacher bundle be priced per seat or included?
- `[unknown]` What is the refund policy for a digital service already used?
  Legal review needed.
- `[domain]` Payment provider callbacks and the public production URL wait for
  the domain.
