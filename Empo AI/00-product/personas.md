# Personas and jobs

## 1. Student (primary user and payer)

**Context:** IGCSE or national-curriculum student in Egypt. Already uses
Empirica for courses and homework. Often on a phone, sometimes on a shared
family computer. English is the language of instruction for some subjects;
Arabic is used for explanations and everyday chat.

**Jobs to be done:**

- "Help me understand this part of the lesson before tomorrow."
- "I am stuck on step 3 of this homework. Give me a hint, not the answer."
- "Check my answer and tell me where I went wrong."
- "Explain this in Arabic, simply, using the teacher's example."
- "Give me five practice questions on this topic, with answers."
- "Find the exact page the teacher mentioned."

**What they will not tolerate:**

- A long wait for a simple answer.
- An answer that sounds confident but is wrong.
- Being told to "consult the textbook" when the textbook is already attached.
- A paywall in the middle of a useful explanation with no warning.
- A limit that resets in a way they cannot predict.

**Constraints:**

- Small screen, slow connection, interrupted sessions.
- Limited budget; a subscription must feel cheaper than a private tutor.
- May be a minor; safety and data handling matter.
- Cannot upload a file larger than a phone photo in the first release.

## 2. Teacher (content owner and gatekeeper)

**Context:** publishes courses, lessons, and homework on Empirica. May have a
free, monthly, or yearly room plan. Not an AI expert and does not want a new
dashboard full of knobs.

**Jobs to be done:**

- "Let my students ask questions about the material I already uploaded."
- "Make sure the AI uses my method and my examples, not a random textbook."
- "See which parts of my lesson confuse students."
- "Stop the AI from giving full homework answers if I do not want that."
- "Remove a resource and know it stops appearing in answers."

**What they will not tolerate:**

- The AI contradicting their lesson.
- Their material appearing in another teacher's workspace.
- A setup process that takes a weekend.
- Being blamed for an AI answer they did not write.

**Minimum controls:**

- Turn AI on/off for a course.
- Choose a homework policy: hints only / full solution after an attempt /
  full solution allowed.
- Upload or remove resources.
- See aggregate question topics and flagged answers.
- See a list of sources the AI used, with citations.

## 3. Admin (cost and safety owner)

**Context:** the person running Empirica. Already manages users, teacher
plans, bans, and feedback.

**Jobs to be done:**

- "Give a student 30 days of access without a payment integration."
- "See the daily model cost per teacher and per student."
- "Suspend AI for one account or the whole platform."
- "Find a wrong or unsafe answer and trace exactly which sources produced it."
- "Delete a student's AI data on request."

**Minimum controls:**

- Grant, extend, revoke, and refund an entitlement.
- Per-user and per-teacher usage and cost.
- Global kill switch.
- Audit log for every grant and configuration change.
- Export or delete a thread.

## 4. Guardian (secondary, later)

**Context:** pays for the student, may not use the product. Wants to know it is
safe and worth the money.

**Jobs to be done:**

- "What is this charge?"
- "Is my child talking to a safe system?"
- "Can I see what they asked?"

**Decision for the pilot:** guardians are not a separate login. The student
account owns the subscription. A guardian receipt and a plain-language safety
page are enough for the first release. Full guardian access is a later
decision because it changes privacy expectations for the student.

## Jobs we are explicitly not serving yet

- A teacher who wants to build a custom AI agent or sell one.
- A parent who wants a progress report across subjects.
- A school that wants SSO, rostering, or a district dashboard.
- A student who wants exam proctoring or a guaranteed grade.
- A content creator who wants to publish a public course to all Empirica
  students.

## Design consequences

| Persona | Consequence |
| --- | --- |
| Student on a phone | Streaming answers, short paragraphs, tap-to-open citations, no wide tables by default. |
| Student on a budget | Free tier must be useful; upgrade must be one clear step; no surprise mid-answer paywall. |
| Teacher who is not an AI expert | One switch and one policy choice, not a prompt editor. Defaults must be safe. |
| Admin who pays the bill | Hard caps, per-tenant cost, and a kill switch before launch, not after. |
| Minor student | No open web in free tier, no third-party tracking in chat, clear retention, and a report path. |
