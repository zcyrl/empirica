# REA — Empo workflow

This is the concrete workflow for using REA on Empo research, not a repeat of
the general method. Read [`01-method.md`](01-method.md) first.

## When to use REA

| Question | Use REA? | Why |
| --- | --- | --- |
| How does DeepTutor's turn runtime work? | **No** | Complete source repo; read the code. |
| How does a competitor's study app behave on a phone? | **Yes** | Shipped/running target; source is unavailable. |
| What requests does our own Empo UI send? | **No** (first) | Use browser devtools on our own app; REA if we need a portable evidence bundle. |
| How does a packaged desktop study app bundle its models? | **Yes** | Shipped artifact. |
| How does our RAG retrieve for a question? | **No** | Our source, logs, and evaluation harness. |
| How does a competitor handle citations after a stream? | **Yes** | Runtime UI/network behaviour. |
| Does a public demo leak a model key in a JS bundle? | **Yes, if authorized** | Shipped artifact; report responsibly, do not use the key. |
| What does a PDF parser do with a malformed file? | **No** | Our own code/fixtures. |

## Before the investigation

1. Write the question as a checklist. Example:
   - Does the free tier show the paywall before or after the first answer?
   - What is the message limit text?
   - Does the paywall block a second thread?
   - What network calls happen on upgrade?
2. Define the target:
   - URL or app version;
   - device/browser or artifact hash;
   - account type (free/paid);
   - date/time.
3. Confirm authorization:
   - our own app/deployment; or
   - a public competitor used within its terms; or
   - an artifact we are authorized to inspect.
4. Decide what evidence you need: screenshot, HAR entry, console log, source
   path, bundle hash.
5. Check whether existing evidence already answers part of the checklist.

## During the investigation

- Use the smallest tool for the target. For a web app, `list_browser_targets`
  then `capture_browser_scenario`; for a saved session, `inspect_web_network_capture`.
- Work summary-first. Do not request complete bundles until a specific question
  needs them.
- Record the exact action and the observation, not just a conclusion.
- If a call fails, diagnose the blocker (provider, registration, policy,
  timeout) before retrying. Do not repeat the unchanged call.
- Keep the model's inference separate from the tool's evidence.
- If you need a second worker, give it a distinct question and the existing
  evidence IDs.

## After the investigation

1. Fill the ledger in [`03-evidence-ledger.md`](03-evidence-ledger.md).
2. Update the relevant product/architecture document with a link to the ledger
   entry. Do not paste a screenshot into five files.
3. Mark unresolved questions in
   [`../../03-delivery/risks-decisions-open-questions.md`](../../03-delivery/risks-decisions-open-questions.md).
4. Save the evidence bundle if it will be needed later; then reset the
   investigation.
5. Do not put student data, credentials, or another company's private content
   in the bundle.

## Example: competitor citation UX

**Question:** after a streamed answer, how does the product show sources?

**Checklist:**

1. Are citations inline, in a footer, or in a side panel?
2. Can the user tap a citation on a phone?
3. Does the citation show a page/section or only a document title?
4. Does the source open in the app or a new tab?
5. What happens if the source is removed?

**Target:** public web app, free account, mobile viewport 390×844, date.

**Actions:** open a lesson, ask a question that requires a source, wait for the
stream, tap the first citation, screenshot the source card, record the network
request that fetched the source.

**Evidence:**

- screenshot `citation-inline.png`;
- HAR entry `GET /api/source/...` with status 200 and a short body;
- console note: no errors;
- source card shows title + page, not a full quote.

**Inference:** the product treats citations as navigable objects, not
footnotes. That is a UX bar Empo should meet.

**Unknown:** whether the source card works offline; whether the citation is
stable after a re-answer.

## Example: our own free-tier enforcement

**Question:** can a student bypass the daily cap by opening a new thread?

**Use:** browser devtools and our API logs, not REA. This is our source and our
deployment. REA is unnecessary.

**Evidence:** request IDs, response codes, and the `ai_usage_daily` row. This is
a test, not a reverse-engineering investigation.

## Evidence hygiene

- Redact cookies, Authorization headers, emails, and student names.
- Do not record a full HAR if it contains other users' data.
- Prefer a tiny, reproducible capture over a 200 MB session.
- Store artifacts outside the repo (for example, a private evidence folder) and
  link to them from the ledger with a non-secret identifier.
- If a finding is sensitive (a leaked key, a privacy bug), report it privately
  to the vendor first; do not publish the exploit.

## Tooling notes

- MCP setup: `npx rea-agents setup`; check with `rea doctor` only when a tool is
  missing.
- CLI fallback for a JS/Electron tree:
  `npx -y rea-agents@latest analyze-javascript-application <path> --json`.
- Node requirement: 22.x (>=22.23.4), 24.x (>=24.22.1), or 26.12.1+.
- A native provider (Hopper/Ghidra/IDA/Kuna) is only needed for native targets.
- REA is local; the model provider still has its own data policy.

## What not to do

- Do not run REA against DeepTutor's source "because the user said fork it".
  The source is already available; REA's own guidance says to skip it.
- Do not reverse-engineer a competitor's private API or bypass its paywall to
  "see how it works". Use a legitimate free account and public behaviour.
- Do not copy a competitor's code, prompts, or assets into Empo.
- Do not claim a runtime behaviour from a static artifact.
- Do not keep an investigation open after the question is answered.
