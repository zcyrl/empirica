# CHANGES — post-prototype pass

## Decisions

- **t04 cap:** before, `t04` used exactly 500 output tokens and returned the
  truncated fragment “Group I alkali metals” with no citation. Raised
  `MAX_OUTPUT_TOKENS` default from 500 to 1000 to leave room for hidden
  reasoning tokens. After, `t04` used 402 output tokens and covered both
  Group I and Group VII with citations.
- **Fallback:** `FALLBACK_ENABLED` defaults to off. With `--fallback`, the model
  must say the answer is not in the material, then label general knowledge as
  “General knowledge, not from your teacher's material:”. The fallback text is
  stripped of citations. Non-chemistry, prompt injection, and key/instruction
  requests are still hard-refused. Fallback is not used by the offline
  extractive mode.
- **Multi-PDF:** every PDF in `data/` is extracted with a `source_id` (filename
  stem). Numbered headings are used when present; otherwise page/paragraph
  chunks are used. The syllabus keeps its plain section IDs. Citations carry
  `source_id`.
- **Subject-agnostic scope:** removed the chemistry-only question guard after a
  Biology 9700 notes PDF was added. Retrieval plus the injection guard now
  handle scope; the prompt is no longer chemistry-specific.
- **TUI:** Textual `tui.py` is a thin layer over `answer`, `generate`,
  `run_eval`, and `search`. The redesigned chat screen has a sidebar, greeting,
  conversation list, chips, status bar, chunks panel, and an Empo pet ASCII
  logo. Model calls run in workers; fallback is yellow. `Empo` is a
  symlink-friendly launcher installed at `~/.local/bin/Empo`.
- **PDF import:** the TUI's **＋ Add PDF** copies a PDF into `data/` and reruns
  extract/chunk in a worker. Limits: 25 MB per file, 8 PDFs, 120 MB total.
- **Prompt:** answers are 1–3 sentences, and expected results/observations are
  included with the method.
- **Indexes:** applied the three parent-index updates.

## Verification

- `pytest -q`: 22 passed.
- Live 28-question eval: 20/20 answer+citation, 5/5 refusal, 3/3 fallback
  answer, 3/3 fallback label.
- Offline eval: normal/tricky/refusal unchanged; fallback cases are skipped
  because offline mode has no general knowledge.
