# REA — evidence ledger template

Copy this template for each investigation. Keep one file per target/date, or
one shared ledger with one row per finding. Do not mix observations and
inferences in the same cell.

## Investigation header

```yaml
investigation_id: REA-YYYYMMDD-01
target:
  name:
  type: web-app | javascript | electron | native | android | artifact | capture
  version_or_hash:
  url_or_path:
  account_type: free | paid | n/a
  environment: browser + version | OS + version | device
  date_utc:
authorization:
  basis: own-app | public-demo | licensed-artifact | other
  notes:
questions:
  - id: Q1
    text:
    evidence_needed:
  - id: Q2
    text:
    evidence_needed:
rea:
  tools_used: []
  provider: n/a | hopper | ghidra | ida | kuna
  session_or_bundle:
limitations:
  - what this investigation did not cover
```

## Findings

Use one block per finding. Number them so a later reader can cite them.

```markdown
### F1 — <short conclusion>

- **Question:** Q1
- **Type:** observation | inference | unknown
- **Confidence:** high | medium | low
- **Observation:** what the tool returned or what was seen. Include the exact
  request/action and the result.
- **Evidence:** evidence ID, screenshot path, HAR entry, source path, or saved
  bundle. Never paste a secret.
- **Inference:** what this means for Empo, clearly separate from the
  observation.
- **Coverage / boundary:** what was not tested (device, account, region,
  version, time).
- **Unknown:** what remains unresolved.
- **Product consequence:** the decision or open question this affects.
```

## Example

```markdown
### F1 — Source cards are navigable on mobile

- **Question:** Q1, Q2, Q3
- **Type:** observation
- **Confidence:** high for this target/version; not generalisable to all
  competitors.
- **Observation:** After a streamed answer, tapping the superscript `[1]`
  opened a bottom sheet with the document title, page number, and a 2-line
  quote. The sheet had a "Open lesson" button. No full-page navigation occurred.
- **Evidence:** `evidence/2026-11-03/citation-sheet.png`; HAR entry
  `GET /api/source/9f2...` (200, JSON body 412 bytes).
- **Inference:** Empo should render citations as tappable objects with a
  locator and a short quote, not as plain text footnotes.
- **Coverage / boundary:** iPhone 13 viewport, free account, one lesson, one
  answer; not tested offline or after a re-answer.
- **Unknown:** whether the source card survives a source deletion; whether the
  locator is a page or a chunk ID.
- **Product consequence:** informs the citation contract in
  `02-architecture/api-contracts.md`.
```

## Investigation summary

```markdown
## Checklist result

| Question | Status | Finding | Notes |
| --- | --- | --- | --- |
| Q1 | answered | F1 | |
| Q2 | partially answered | F1, F2 | Offline behaviour unknown. |
| Q3 | unresolved | — | Requires a paid account we did not have. |

## What changed in the blueprint

- `02-architecture/api-contracts.md`: citation shape now includes a locator
  and a short quote.
- `03-delivery/risks-decisions-open-questions.md`: added "source deleted after citation".

## Cleanup

- [ ] Native session closed
- [ ] Evidence bundle saved at `<path>` (if needed)
- [ ] Investigation reset
- [ ] Secrets/PII redacted
- [ ] Ledger linked from the affected document
```

## Rules for a good ledger

1. One finding = one claim. Do not bundle five conclusions into one block.
2. An observation never contains "because" or "therefore". That is inference.
3. An inference never says "the app does X" unless X was observed.
4. A confidence label without a boundary is not useful. State the version,
   account, device, and date.
5. A negative result is still evidence: "the paywall did not appear before the
   first answer" is a finding.
6. A failed tool call is not a finding. Record the blocker and what you did
   instead.
7. Link the evidence, do not duplicate it. A screenshot belongs in one place.
8. Redact cookies, tokens, emails, names, and anything that identifies a
   student.
