# Empo AI — integration with Empirica

**Status:** proposal. Nothing here is implemented.

## What Empirica already has

`[source]` from `server/schema.sql`, `functions/api/[[route]].ts`, and
`app/src/App.tsx`:

| Concern | Current implementation | Reuse for Empo |
| --- | --- | --- |
| Identity | `users` table, session cookie `empr_session`, `userFromRequest` | Yes; no second login |
| Roles | `users.role` (`student`/`teacher`/`therapist`?) plus `is_admin` | Add an AI policy layer, do not replace roles |
| Teachers | `teachers` table linked to `users`, with plans and overrides | Use `teachers.id` as the AI tenant |
| Courses | `courses.teacher_id`, subject, level, price | Use `courses.id` as the retrieval scope |
| Lessons | `lessons.course_id`, title, description, video URL/storage | Index lesson text/description; video transcripts later |
| Homework | `homework.course_id`, title, description, due date | Index the brief; attach it to the turn as context |
| Enrollment | `enrollments(user_id, course_id)` | Gate access: only enrolled students |
| Progress | `lesson_progress`, `watch_positions` | Optional context for "where am I?" questions |
| Admin | `is_admin`, admin user page, plans, bans | Add AI grants/usage to the existing admin surface |
| Feedback | `feedback` table | Add an AI answer report type or a separate table |

## Where Empo appears

### Student

- Sidebar item **Empo AI** (only when enabled and entitled).
- A course/lesson/homework **Ask Empo** action that opens a thread with the
  right context.
- A thread list with teacher/course labels.
- Citation cards that link to the existing lesson or homework.

New routes (front-end):

```
/app/empo                  thread list / new question
/app/empo/:threadId        conversation
```

Keep them under the existing `/app` shell so auth, theme, sidebar, and mobile
navigation are reused. Do not build a second app shell.

### Teacher

- On a course page: **AI study companion** panel.
- Toggle on/off.
- Homework policy: `hints_only` | `coach` | `open`.
- Sources: list with status; add/remove; retry.
- Aggregate insights: top topics, unanswered questions, flagged answers, top
  cited sources.
- Link to a source preview.

New route: `/app/teacher/courses/:id/ai` or a tab inside the existing course
editor.

### Admin

- A section in the existing admin user page: **AI access** (plan, period,
  source, note, revoke).
- A platform section: usage, cost, kill switch, audit.
- A queue for reported answers.

New route: `/app/admin/ai` or a tab in `UsersPage`.

## Data mapping

| Empirica | Empo | Direction |
| --- | --- | --- |
| `users.id` | `student_id` | Read |
| `users.role`, `is_admin` | authorization context | Read |
| `teachers.id` | `tenant_id` | Read |
| `teachers.user_id` | teacher owner check | Read |
| `courses.id` | `course_id` | Read |
| `courses.teacher_id` | tenant ownership | Read |
| `enrollments(user_id, course_id)` | access check | Read |
| `lessons.id` | `source_ref` (`lesson:<id>`) | Read/index |
| `homework.id` | `source_ref` (`homework:<id>`) | Read/index |
| `lesson_progress` | optional student context | Read |
| `ai_entitlements` (new) | plan/limits | Read/write |
| `ai_usage_daily` (new) | quota counters | Read/write |
| `ai_thread_index` (new) | thread list | Read/write |
| `ai_audit` (new) | admin actions | Write |

## Teacher opt-in

AI is **off by default** for every teacher and course. A teacher must:

1. Open the course AI panel.
2. Accept the content-responsibility notice ("I have the rights to upload this
   material; I understand students will ask questions about it").
3. Choose a homework policy.
4. Add at least one source and wait for `ready`.
5. Toggle the course on.

Until then, students see "Your teacher has not enabled Empo for this course."

Why: a teacher-grounded product must not index a teacher's material without
their consent. It also gives the teacher a clear support path when the AI
contradicts the lesson.

## Content eligibility

Index only:

- lessons owned by the course's teacher;
- homework briefs owned by the course's teacher;
- files the teacher explicitly uploads for AI use;
- (later) approved external links the teacher adds.

Never index:

- another teacher's course;
- student submissions, messages, or personal data;
- therapy data;
- admin-only notes;
- private feedback;
- email addresses, phone numbers, or payment data.

A lesson with only a video URL and no transcript is not useful for text RAG.
Phase 1 can index the lesson title/description and any teacher-provided notes;
phase 2 can add transcripts.

## Synchronization events

The integration needs a small event path from the existing app to the AI
service. For the pilot, use a queue table or a best-effort HTTP call:

| Event | Action |
| --- | --- |
| Course created/updated | Upsert the course metadata in the AI service. |
| Lesson created/updated | Queue a source sync if AI is enabled. |
| Homework created/updated | Queue a source sync. |
| Enrollment created | Allow access; no content change. |
| Enrollment removed | Revoke access to that course's threads. |
| Teacher disables AI | Stop new turns; keep history. |
| Source removed | Delete chunks from the active index. |
| Teacher plan revoked | Disable the bundle seats, if the bundle is used. |

If an event is missed, a nightly reconciliation job compares the course tree
with the AI service's source list. The pilot can start with reconciliation only
and add events later; correctness matters more than latency.

## Entitlement and access checks

Every turn checks, in order:

1. Is AI enabled globally?
2. Is the user authenticated and email-verified (or otherwise allowed)?
3. Is the user enrolled in the course?
4. Is the course's teacher AI-enabled?
5. Does the user have an active entitlement?
6. Is the daily quota available?
7. Is the requested thread owned by the user and scoped to the same
   teacher/course?

If any check fails, do not call the model. Return a typed error with a clear
message. Do not leak whether another teacher/course exists.

## Billing integration

Phase 1: admin grants only. The existing admin user page gets an **AI access**
card. No payment provider.

Phase 2: a subscription webhook writes `ai_entitlements`. The existing teacher
plan tables are not reused for student AI billing; they have different
semantics (teacher room limits vs student AI access). A separate table is
clearer and avoids breaking the teacher plan logic.

Teacher bundle: a teacher plan includes N student seats. The teacher (or admin)
assigns seats to enrolled students. The seat is a row in `ai_entitlements` with
`source='teacher_bundle'` and `teacher_id`. When the enrollment ends or the
teacher plan lapses, the seat expires.

## UI copy and states

| State | Student sees |
| --- | --- |
| Feature off | Nothing (the item is hidden). |
| Teacher not enabled | "Your teacher has not enabled Empo for this course yet." |
| No entitlement | "Empo Free: 15 questions a day" + upgrade path. |
| Quota exhausted | "You have used today's questions. Resets at 00:00 Cairo time." |
| Service down | "Empo is unavailable right now. Your lessons are still here." |
| Out of scope | "This is not in your teacher's material. Ask your teacher or try a lesson question." |
| Source removed | Citation card: "This source was removed by the teacher." |

Do not show raw provider errors, stack traces, model names, or token counts to
students.

## Existing app changes (when implementation starts)

- Add `ai_*` tables via a new migration; do not edit `schema.sql` without the
  migration.
- Add `/api/ai/*` routes in the existing Pages Function, or a new
  `functions/api/ai/` router if the framework supports it. Keep the existing
  catch-all intact.
- Add the sidebar item and routes behind a feature flag.
- Add the teacher/admin panels only after the student flow works.
- Keep the existing typecheck/build green.

## What not to change

- The existing session cookie format, auth flow, or user roles.
- The existing teacher plan logic or `PLANS` pricing.
- The existing lesson player, homework, or live class flows.
- The existing D1 schema in place; add migrations.

## Domain note

Everything above works on `empirica.pages.dev`. `[domain]` work is limited to:

- the public production URL in emails and citations;
- the Resend sending domain;
- OAuth/Turnstile hostnames if they change;
- SEO metadata for a public landing page.

Do not block the AI pilot on the domain.
