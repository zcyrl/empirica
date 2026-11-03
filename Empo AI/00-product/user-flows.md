# User flows

These are product flows, not API contracts. The implementation-level contracts
are in [`../02-architecture/api-contracts.md`](../02-architecture/api-contracts.md).

## 1. Student opens Empo for the first time

1. Student is logged in to Empirica and enrolled in at least one course.
2. A new **Empo AI** item appears in the sidebar only if the feature is enabled
   for that student and at least one enrolled teacher has opted in.
3. The first screen explains, in one paragraph:
   - what Empo can answer (this teacher's lessons and homework);
   - what it cannot answer (the open web, other teachers, exam guarantees);
   - the free limit and when it resets.
4. Student picks a teacher (free tier: one) and a course.
5. Student asks a question or taps a suggested prompt built from the course.

**Empty state:** "Your teacher has not added AI-ready material yet. Ask them to
publish a lesson or homework brief." Do not show a fake chat box that will
always refuse.

## 2. Student asks a grounded question

1. Student sends: "Why is the acceleration negative in example 3?"
2. The app checks entitlement and quota.
3. The AI service retrieves from the selected teacher/course namespace only.
4. The answer streams with a short plan or no preamble.
5. Claims carry citations `[1]`, `[2]`. Each citation opens a source card:
   document title, page/section, a short quote, and a link to the lesson.
6. If the retrieved passages do not support an answer, the AI says so and
   offers a way to ask the teacher.
7. The student can rate the answer or report it.

**Latency target:** first token within 2.5 seconds p95; full answer within 12
seconds p95 for a normal question.

## 3. Student is stuck on homework (coach mode)

1. Student opens the homework brief in Empirica and taps **Ask Empo**.
2. The homework context (brief, due date, teacher policy) is attached
   automatically.
3. Student describes the step they are stuck on.
4. The default **Coach** policy:
   - asks what they have tried;
   - gives one hint;
   - waits;
   - gives the next step;
   - after a visible attempt, walks through the solution.
5. The AI never claims the student's work is correct without checking the
   relevant lesson/homework rubric.
6. If the teacher chose **Hints only**, the AI stops at the next step and
   suggests asking the teacher for the full solution.
7. If the teacher chose **Open**, the student can ask for the full solution at
   any time.

**Important:** the homework brief is the source of truth for the task. The AI
must not invent a different question.

## 4. Student asks with a file or photo (paid)

1. Student taps the attachment button.
2. The app checks paid entitlement and upload quota.
3. Allowed types: PDF, DOCX, PPTX, JPG, PNG. Max 20 MB per file.
4. The file is scanned for type and size, uploaded to R2, and parsed.
5. The AI uses the extracted text and, for images, an image-description model
   only if the teacher's material needs it.
6. The answer cites the uploaded file separately from the teacher's material.
7. The file is deleted after the retention window unless the student saves it.

**Free tier:** the attach button shows the upgrade path, not a silent failure.

## 5. Student hits the free limit

1. After the 15th successful message, the next request returns
   `quota_exceeded` with `resets_at` in the student's time zone.
2. The UI shows:
   - what the limit is;
   - when it resets;
   - what Plus adds;
   - a single **Upgrade** button.
3. The student can still read old answers and citations.
4. The student cannot bypass the limit by opening a new thread.

## 6. Admin grants access manually (phase 1)

1. Admin opens the student in the existing admin user page.
2. **AI access** section: choose plan, duration, and note.
3. Save writes an `ai_entitlements` row and an audit entry.
4. The student sees the new limit on the next request; no redeploy.
5. Admin can revoke immediately. Revocation does not delete history; it blocks
   new turns.

## 7. Teacher enables AI for a course

1. Teacher opens the course in the existing teacher area.
2. **AI study companion** panel:
   - toggle on/off;
   - homework policy: hints only / coach / open;
   - list of AI-ready sources with status (processing, ready, failed);
   - **Add material** (lesson PDF, DOCX, PPTX, or a link to an existing
     lesson).
3. Teacher confirms they have the rights to upload the material.
4. Ingestion runs asynchronously. The teacher sees progress and can remove a
   source.
5. Removing a source deletes its chunks from the active index and from future
   retrieval. Existing citations in old answers remain readable but are marked
   "source removed".

## 8. Teacher sees what students ask

1. Teacher opens **AI insights** for a course.
2. Default view: aggregate topics, unanswered questions, flagged answers, and
   the top cited sources.
3. Full transcripts are **not** shown by default. The teacher sees a specific
   transcript only if the student or admin shares it, or if it is flagged for
   safety.
4. Teacher can mark a topic "explain this in class" and add a note to the
   course.

This privacy default is a product decision, not a technical limitation. It can
change per school policy; see
[`../02-architecture/prompts-safety.md`](../02-architecture/prompts-safety.md).

## 9. Student reports a wrong answer

1. Student taps **Report** on a message.
2. Reasons: wrong, not from my teacher's material, unsafe, unhelpful, other.
3. The report stores the message ID, reason, and a redacted excerpt.
4. Admin sees it in a queue with the citations and retrieval trace.
5. Admin can correct the source, disable the source, or reply to the student.
6. The report is not sent to the teacher by default; it goes to the operator.

## 10. Platform kill switch

1. Admin sets `EMPO_AI_ENABLED=0` or flips the admin switch.
2. New turns return a maintenance message.
3. Existing streams finish if they are already running.
4. The app still shows old threads and citations.
5. No model calls are made while disabled.

This is separate from the existing Empirica `LOCKDOWN` flag, which pauses
signup and feedback. Empo needs its own switch because a model-cost incident is
different from a spam incident.
