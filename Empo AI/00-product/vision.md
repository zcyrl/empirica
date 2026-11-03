# Vision

## The problem

A student opens Empirica after class. The teacher explained a topic, set
homework, and uploaded a lesson. The student is stuck on one sentence in the
lesson or one step in the homework.

Today the student has three bad options:

1. Re-read the whole lesson and guess.
2. Ask a general chatbot, which does not know the teacher's material and may
   answer with a different method, notation, or syllabus.
3. Wait until the teacher is free.

The teacher has the same problem from the other side: answering the same
question twenty times, with no idea which part of the lesson is unclear.

## The bet

A grounded AI that only knows the teacher's own material is more useful than a
general chatbot, even if it is less capable. It can say:

> "On page 14 of your lesson, the teacher defines velocity as displacement over
> time. Your homework asks for speed, not velocity. Here is the difference,
> using the example from page 15."

That answer is useful because it is **specific**. It is trustworthy because it
**cites**. It is safe because it **cannot wander** into material the teacher
did not approve.

The paid product is not "more AI". It is "more of your teacher's material,
more ways to ask, and more help when you are stuck".

## Who it is for

- **Students** in IGCSE and national-curriculum courses who already use
  Empirica.
- **Teachers** who publish courses and homework on Empirica and want fewer
  repeated questions without handing the class to a chatbot.
- **Admins** who need to control cost, access, and safety.

The first release is deliberately narrow: one teacher, one course, a small
group of students. It is a paid pilot, not a public launch.

## Principles

1. **The teacher's material is the source of truth.** If the answer is not in
   the material, say so. Do not fill the gap with general knowledge unless the
   teacher explicitly allows it.
2. **Every useful claim has a citation.** A citation is a document, a page or
   section, and a short quote. The student can tap it and see the source.
3. **Free must be genuinely useful, and clearly limited.** Free proves the
   value. It must not be so generous that nobody upgrades, and not so weak that
   it feels like a demo.
4. **The bill is a product constraint.** A hard per-turn token cap and a daily
   message cap are part of the design, not an afterthought.
5. **Isolation is non-negotiable.** A student can only retrieve material from
   teachers they are enrolled with. A teacher can only see their own workspace.
6. **A correct refusal is a good answer.** "This is not in your teacher's
   material; here is how to ask them" is better than a confident guess.
7. **Start inspectable.** Every stored memory, every used source, and every
   cost is visible to an admin. No hidden vector-only personalisation in the
   first release.
8. **No domain required to start.** The pilot runs on `empirica.pages.dev`.
   Domain-dependent work is marked `[domain]` and waits.

## What Empo is not

- Not a general-purpose chatbot. It does not browse the open web in the free
  tier and does not answer questions outside the teacher's scope.
- Not a homework answering machine. The default mode coaches: hint, step,
  check. A full solution is a teacher-controlled option, not a default.
- Not a replacement for the teacher. It routes unanswered or sensitive
  questions back to the teacher.
- Not a marketplace. One teacher's material is never sold to another
  teacher's students.
- Not a video generator, voice tutor, or exam proctor in the first release.
- Not a fork of DeepTutor's code in this repository. DeepTutor is a reference
  and a possible future upstream, not a dependency we have committed to.

## The one-sentence pitch

**Empo AI helps a student understand the lesson and homework their own teacher
set, with answers that cite the teacher's material and a free tier that is
useful but deliberately small.**

## How we will know the bet is right

- A free student hits the limit and upgrades, or asks the teacher to unlock it.
- A paid student uses it more than three days a week for at least three weeks.
- At least 60% of answers have a citation the student opens or finds useful.
- Less than 5% of answers are flagged as wrong or unsupported in the pilot.
- The model cost per paying student stays below the target margin after the
  first month.
- The teacher says the AI reduced repeated questions, not increased them.

The numeric targets and the launch gate are in
[`../00-product/mvp-and-metrics.md`](../00-product/mvp-and-metrics.md).
