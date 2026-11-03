# Free vs paid

This is a **draft commercial model**, not a live price list. The limits are
chosen to be easy to explain and cheap to enforce. They will change after the
pilot.

## Plans

| | **Free** | **Empo Plus** | **Teacher bundle** |
| --- | --- | --- | --- |
| Who | Any verified student | Student or guardian | Students of a teacher on a participating plan |
| Price | 0 | Placeholder: EGP 99/month or EGP 799/year | Included in the teacher plan, N seats |
| Messages | 15 per day | 300 per day fair use | 300 per day fair use |
| Teacher workspaces | 1 selected teacher | All enrolled teachers | The teacher who owns the bundle |
| Sources per answer | 4 | 8 | 8 |
| History | 7 days | 90 days | 90 days |
| File / photo questions | No | Yes, 20 MB per file, 30 per month | Yes, same as Plus |
| Homework help | Hint only | Hint → step → check → full solution (teacher policy) | Teacher policy |
| Practice generation | 5 questions/day | 50 questions/day | 50 questions/day |
| Model | Standard | Priority / stronger model | Priority / stronger model |
| Support | Help centre | Email support | Teacher support |

**Numbers are placeholders.** Do not put them in the product copy until the
cost model is measured. The structure matters more than the exact values.

## Why these limits

- **15 messages/day free** is enough for a real study session but not enough
  to run a whole homework load. It is also small enough that one abusive free
  account cannot cost more than a few cents a day.
- **One teacher workspace free** makes the value obvious (your own teacher's
  material) while preventing a free user from indexing the whole school.
- **Text only free** avoids the most expensive parsing and vision paths and the
  most common abuse vector (uploading a paid textbook).
- **300/day paid fair use** sounds unlimited to a student but gives the
  operator a hard ceiling. A real student will not send 300 messages a day.
- **90 days paid history** is a retention benefit that costs little and is easy
  to explain.
- **Teacher bundle** aligns the person who owns the content with the person who
  pays. It also gives the teacher a reason to upload good material.

## What counts as a message

A message is one student turn that reaches the model. These do **not** count:

- opening a thread;
- tapping a citation;
- a failed request caused by the system (5xx, timeout);
- a blocked request (quota, safety, out of scope).

A retry after a system failure is free. A deliberate regenerate counts once.

## Enforcement points

1. **Before the turn:** the Empirica API checks the entitlement and the daily
   counter in D1. It returns a clear `quota_exceeded` response with the reset
   time.
2. **At the AI service:** the signed entitlement token is re-checked. The
   service refuses to start a turn without a valid token.
3. **After the turn:** the actual token usage is written to the usage ledger.
   If the turn exceeded the per-turn cap, it is marked `over_budget` and the
   next turn is blocked until an admin reviews it.
4. **Daily rollover:** counters are keyed by the student's local date
   (`Africa/Cairo`), not UTC, so the reset feels right.

The detailed schema is in
[`../02-architecture/billing-cost-observability.md`](../02-architecture/billing-cost-observability.md)
and [`../schemas/entitlement.schema.json`](../schemas/entitlement.schema.json).

## Upgrade triggers

Show the upgrade prompt only when it is useful:

- The student hits the daily limit and has used at least 8 messages.
- The student tries to attach a file.
- The student tries to switch to a second teacher.
- The student tries a paid-only mode (full solution, practice set).

Do not show an upgrade prompt on the first message, on a refusal, or in the
middle of a streamed answer. Let the student finish reading.

## Teacher policy

A teacher can choose one of three homework policies per course:

1. **Hints only** — the AI gives the next step and a question, never the final
   answer.
2. **Coach** (default) — hints first; after the student shows an attempt, the
   AI may walk through the full solution.
3. **Open** — full solution allowed on request.

The policy is stored on the course, not in the prompt. The prompt receives the
policy as a constraint. The AI must not infer a more permissive policy from the
student's request.

## Anti-abuse

- One free entitlement per verified account; verification is the existing
  Empirica email flow.
- Turnstile on signup and on the first AI message.
- IP and account rate limits on the API, separate from the message quota.
- No free tier for accounts flagged as banned, anonymous, or unverified.
- Shared-device detection is **not** in the first release; it creates more
  support problems than it solves at this scale.
- A teacher bundle seat is tied to an enrolled student and is revoked when the
  enrollment ends.

## Payment path

Phase 1 is manual: an admin grants Plus for 30 days after a bank transfer or a
manual payment. This is deliberate. It tests willingness to pay before adding
a payment integration.

Phase 2 adds a provider. For Egypt, evaluate:

- **Paymob** — cards, wallets, and Fawry; recurring/token support needs
  confirmation.
- **Fawry** — familiar, but mostly one-time reference payments.
- **Stripe** — good subscriptions, but availability and payout friction for
  Egyptian students need checking.

Do not build a custom card form. Use a hosted checkout and webhooks. The
provider decision is in
[`../03-delivery/risks-decisions-open-questions.md`](../03-delivery/risks-decisions-open-questions.md).

## What we will measure before changing the limits

- Free-to-paid conversion.
- Messages per active free student per day.
- Share of free students who hit the cap.
- Cost per free student and per paid student.
- Refund and chargeback reasons.
- Teacher bundle seat utilisation.

If free users rarely hit the cap, the free tier is too generous. If they hit
it on day one and leave, it is too tight. The pilot exists to find the line.
