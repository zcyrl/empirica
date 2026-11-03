# REA — method

`[source]` from `.agents/skills/reverse-engineer-anything/SKILL.md` at commit
`b912ec1`, unless labelled otherwise. This is a summary, not a copy.

## 1. Route the target first

Do not start with a generic "analyse this". Pick the tool from the target:

| Target | First tool |
| --- | --- |
| ASAR or extracted JavaScript/Electron tree | `analyze_javascript_application` |
| Archive/package (ZIP, APK, IPA, MSIX, DMG, PyInstaller) | `open_binary` with `detail: "summary"`, then `inspect_artifact` |
| Android APK code | `inspect_android_package`, then focused Android tools |
| Managed .NET assembly | `inspect_managed_artifact` |
| Native binary behaviour | the matching native runtime workflow; `open_binary` + `trace_native_values` are static, not runtime |
| Browser page the agent must act on | `capture_browser_scenario` with declared actions |
| Saved HAR/SAZ/qlog capture | `inspect_web_network_capture` |
| Live browser target | `list_browser_targets` |
| SQLite database | the SQLite inspection tool |
| Model artifact | the model header tool |
| Firmware | `inspect_firmware_regions` / `extract_firmware` |

If the target is a **complete source repository**, stop. Use normal repository
tools. REA's skill says this explicitly.

## 2. Work summary-first

- Start with the default summary, not the complete dossier.
- Use the inline Evidence and graph context.
- For large JavaScript/ELF targets, request `detail: "summary"`, then page into
  the retained `parent_evidence_id` with `inspect_analysis_view`.
- Request `detail: "complete"` only when the full record must travel inline.
- Do not repeat an identical analysis or a rejected call without a changed
  input or a resolved blocker.
- A client-truncated preview is incomplete. Use the retained parent ID or
  export the evidence bundle; do not parse the preview as canonical JSON.

## 3. Plan broader investigations

For a multi-feature question:

1. Turn the request into a checklist of questions and the evidence each answer
   needs.
2. Inspect existing REA sessions, artifact identity, bookmarks, and evidence.
   Reuse matching state; do not open duplicate sessions.
3. Start with the smallest useful overview/inventory. Follow each question
   from its entry point through data and state changes to its result.
4. Inspect packaged resources and configuration alongside code when they affect
   the question.
5. Corroborate with the evidence type the conclusion requires. Use runtime
   observation only when static evidence cannot answer it.
6. Split independent questions across workers when available; point them at
   existing evidence.
7. Keep a concise finding ledger: conclusion → Evidence ID → confidence/type →
   search boundary → remaining unknown.

Before finishing, revisit the checklist. Mark each question answered, partially
answered, or unresolved. Do not call a broad investigation complete while
required questions remain open.

## 4. Evidence rules

Every conclusion must distinguish:

- **Observation** — what the tool returned or what was seen.
- **Inference** — what the analyst concludes from the observation.
- **Unknown** — what was not established.

Never imply static analysis observed execution. Never claim a runtime
reproduction you did not perform. Preserve:

- the artifact identity (hash, version, path);
- the tool and profile used;
- the exact request/action;
- the evidence ID or saved bundle;
- coverage and limitations;
- the unknowns that remain.

If MCP returns `resource_constraint` for transport, use the reported
same-session Evidence reference for a summary/page, or export the bundle. Do not
repeat the producer to get a smaller answer.

## 5. Finish

- Explain findings in plain language and tie them to evidence.
- Separate observed behaviour from design choices.
- Close native sessions when the engine is no longer needed.
- End with `reset_investigation`; save a checkpoint to a path first if the
  evidence is needed later.
- Retention is bounded; it is not automatic persistence.

## 6. Anti-patterns

| Anti-pattern | Why it fails |
| --- | --- |
| Running REA on a complete source repo | The skill says not to; normal source tools are better and cheaper. |
| Asking for the complete dossier first | Wastes context and tokens; summary-first is the contract. |
| Repeating the same call | The result will not change; find the blocker or change the input. |
| Treating an inference as an observation | It corrupts the evidence ledger and the product decision. |
| Using REA to bypass a licence or access control | Not authorized; see `DISCLAIMER.md`. |
| Claiming runtime behaviour from static analysis | Static analysis does not execute the target. |
| Keeping every artifact forever | Retention is bounded; export what matters, then reset. |

## 7. When REA is the right tool for Empo

Use it when the question is about **shipped or running software**, for example:

- "How does this competitor render citations on a phone?"
- "What network calls does the lesson player make when I seek?"
- "Does the free-tier paywall appear before or after the answer?"
- "How does the app behave when the stream drops?"
- "What does the packaged desktop app bundle?"

Do not use it when the question is about **our own source code**. Use the
repository, tests, and a profiler.

## 8. What "done" looks like for an REA investigation

- The original checklist is answered, partially answered, or explicitly
  unresolved.
- Every conclusion has an Evidence ID or a saved path.
- Observations and inferences are separate.
- Limitations and unknowns are written down.
- A reusable ledger entry exists.
- The session is closed/reset, or a checkpoint is saved.
