# AGENTS.md — Empo AI

This file is for any AI agent or developer who picks up this folder later.
Read it before editing anything.

## What this folder is

A product and architecture dossier for **Empo AI**, a paid, teacher-grounded
study companion for Empirica, plus a standalone PDF prototype under
`prototype/` and an installable app under `Frontend/app/`. The app can call the
prototype through a local Electron bridge; neither is wired into the live app:
there is no route, no migration, and no import from `app/`, `functions/`, or
`server/`.

The folder is intentionally self-contained. It describes:

- what Empo AI is and who pays for it;
- how DeepTutor works, module by module, with upstream pointers;
- how REA's evidence method is used (and when it is not);
- a proposed architecture, data model, API, RAG design, safety model, billing
  model, cost controls, and delivery plan;
- draft contracts and prompt text for the future implementation.

## Read order

1. `README.md`
2. `00-product/vision.md`
3. `00-product/free-vs-paid.md`
4. `01-research/method.md`
5. `01-research/deeptutor/00-overview.md` → `08-modules-and-reuse-map.md`
6. `02-architecture/system-architecture.md`
7. `03-delivery/risks-decisions-open-questions.md`

Do not start with the prompt drafts or the schemas. They will look more
finished than they are.

## Rules

1. **Spec first.** Do not add implementation code, package manifests, or
   migrations to this folder unless the user explicitly asks for a prototype.
   If a prototype is requested, put it in a clearly named `prototype/` or
   `Frontend/app/` folder and keep it out of the build. The two existing
   previews are intentional exceptions and stay standalone.
2. **Original words.** Do not paste large blocks of upstream code, prompts, or
   documentation. Summarise and link. Short quotations need attribution and a
   pointer to the exact upstream file.
3. **Every claim has a pointer.** When describing DeepTutor or REA, name the
   upstream file and, where useful, the line range. When describing Empirica,
   name the local file.
4. **Label evidence.** Mark each research statement as one of:
   - `[source]` — read directly in the upstream repository;
   - `[runtime]` — observed by running something, with the command and date;
   - `[inference]` — a conclusion drawn from source or runtime;
   - `[unknown]` — not established.
   Do not silently turn an inference into a fact.
5. **No secrets, no student data.** Use synthetic names and IDs in examples.
   Never add `.env` values, API keys, real emails, uploaded files, or model
   outputs.
6. **Respect the licences.** DeepTutor is Apache-2.0; REA is MIT. This repo's
   own licence still applies. See `reference/upstream-and-licenses.md`.
7. **Domain constraint.** A custom domain is not live yet. Prefer options that
   work on `empirica.pages.dev`. Mark anything that needs DNS, a verified
   sending domain, OAuth callback changes, or search-engine metadata with
   `[domain]`.
8. **Do not disturb the product.** Changes under `app/`, `functions/`,
   `server/`, `scripts/`, or the root build config need their own reviewed
   change. This folder is not a reason to edit them.
9. **Keep the index honest.** If you add, rename, or delete a file here,
   update `README.md`, `reference/file-index.md`, and the root `EMPO_AI.md`.
10. **Small is better.** Prefer deleting a stale note over adding a new layer
    of documentation. The goal is a future implementer who can act, not a
    library of everything ever considered.

## Current decisions

The authoritative list is `03-delivery/risks-decisions-open-questions.md`. The short version:

- Reuse DeepTutor's architecture and lessons, not its code, in this phase.
- Run Empo as a separate Python service; keep Empirica/Cloudflare as the
  system of record for identity, entitlements, and usage.
- Use per-teacher retrieval namespaces so one teacher's material can never
  answer another teacher's student.
- Enforce a hard free tier and hard per-turn cost caps from day one.
- Manual access grants first; payment integration later.
- No open web browsing in the free tier.

## When the user asks to implement

Before writing code:

1. Confirm which phase and which acceptance criteria from
   `03-delivery/roadmap.md` and `03-delivery/test-plan.md` are in scope.
2. Confirm the deployment target and the model provider.
3. Confirm the billing path (manual grant vs payment provider).
4. Re-read `02-architecture/prompts-safety.md` and the relevant DeepTutor
   module notes.
5. Create a separate implementation plan. Do not turn this folder into the
   implementation by accident.

## Keeping this useful

A later agent should be able to answer these questions from the folder alone:

- What is Empo AI, and what is explicitly out of scope?
- Who is allowed to ask what, and what does free vs paid mean?
- Where does a student's question go, and which data does it touch?
- How is an answer grounded and cited?
- What stops one teacher's material leaking into another teacher's answer?
- What stops the model bill from running away?
- How do we know the answer quality is good enough to charge for?
- What needs a custom domain, and what does not?

If a change makes any of those harder to answer, it is probably the wrong
change.
