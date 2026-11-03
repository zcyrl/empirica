# Empo AI PDF prototype — final report

## Status

Phases 2–6 are implemented, plus the post-prototype pass. The live 28-question
evaluation is **20/20 (100%) answer + citation**, **5/5 (100%) refusal**, and
**3/3 (100%) labelled fallback** with no fake citation. The TUI, multi-PDF
support, fallback mode, and t04 cap fix are included. The offline extractive
fallback remains available with `--offline` for pipeline checks.

## What was built

- `extract.py` — PyMuPDF extraction to `data/pages.json`.
- `report_extract.py` — page stats, 5 random pages, chemistry/table checks.
- `chunk.py` — numbered-section chunks, raw + normalised text, Core/Supplement tags.
- `normalise.py` — split-charge/subscript joins, zero-width/dash cleanup, tokeniser, injection guard.
- `search.py` — BM25 search, section-number boost, CLI.
- `config.py` — `.env` settings, model client, limits, key redaction.
- `answer.py` — grounded answer, citations, refusal pre-check, daily cap, retries.
- `offline.py` — extractive fallback and deterministic judge.
- `generate.py` — strict-JSON question generation, validation, one retry, offline templates.
- `run_eval.py` — 28-question eval, JSON runs, classified failures, reusable worker API.
- `tui.py` — Textual chat/generate/eval TUI with sidebar, Empo pet logo, PDF import modal, and background workers.
- `pdf_manager.py` — PDF import limits and reindex helper.
- `Empo` — symlink-friendly launcher for `Empo` from any directory.
- `CHANGES.md` — decisions from the post-prototype pass.
- `compare_extractors.py` — PyMuPDF vs `pdftotext -layout` diagnostic.
- `prompts/answer.txt` — answer system prompt.
- `prompts/generate.txt` — question-generation system prompt.
- `tests/test_chunking.py` — non-empty chunks, page coverage, unique IDs.
- `tests/test_search.py` — `Cl-`, reactivity series, low-score query, normalisation.
- `tests/test_answer.py` — injection guard and citation parsing.
- `tests/golden_set.json` — 15 normal, 5 tricky, 3 fallback, 5 out-of-scope; all `needs_human_check`.
- `tests/test_multisource.py` — page/paragraph fallback and source metadata.
- `tests/test_tui.py` — start, offline question with citation, fallback status toggle.
- `README.md` — fish commands, TUI/Hyprland, scores, weaknesses, video-transcript next steps, server-side key note.
- `.env.example`, `requirements.txt`, `.gitignore` — placeholders, allowed deps, ignored secrets/data.

## Tests

`pytest -q`: **22 passed**.

## Secrets check

**PASS.** No key or key-like string found in tracked files or commit history; no
`.env` was staged. `.env` is ignored and mode `600`.

## Normalisation and extractor comparison

Normalisation fixes observed cases:

- `Cl  –` → `Cl-`
- `NH4\n+` → `NH4+`
- `CO3\n2–` → `CO3 2-`
- `Cl\u20092` → `Cl2`
- zero-width spaces, dash variants, and PDF control glyphs removed

`pdftotext -layout` preserves Core/Supplement columns visually (3 same-line
column headers per page, 38–42 wide lines), but produces wide, harder-to-chunk
lines. PyMuPDF has no wide lines and cleaner headings. **PyMuPDF was kept**;
chunk tests pass. Tables are still flattened and Core/Supplement tagging is
reliable only for single-marker sections.

## Eval scores

| Run | Correct answer | Correct citation | Answer + citation | Correct refusal |
| --- | --- | --- | --- | --- |
| Offline before tuning | 5/20 (25%) | 19/20 (95%) | 5/20 (25%) | 1/5 (20%) |
| Offline after fixes | 20/20 (100%) | 20/20 (100%) | 20/20 (100%) | 5/5 (100%) |
| Live before cap fix (25 q) | 19/20 (95%) | 19/20 (95%) | 19/20 (95%) | 5/5 (100%) |
| **Live after cap fix (28 q)** | **20/20 (100%)** | **20/20 (100%)** | **20/20 (100%)** | **5/5 (100%)** |

Fallback cases in the final live run: **3/3 answer**, **3/3 label with no
citation**. The live judge is the same model as the answerer, so its scores may
be lenient.

## Failures

The final live run has **no failures**. `t04` failed before the cap change: it
used exactly 500 output tokens and returned the fragment “Group I alkali
metals” with no citation. Raising `MAX_OUTPUT_TOKENS` to 1000 fixed it; the
rerun used 402 tokens and covered Group I and Group VII with citations.
Historical offline-tuning failures (`n01`, `n02`, `n11`, `o01`, `o02`, `o04`,
`o05`) were fixed by the section boost, plural variants, the earlier chemistry
guard, and full-chunk quoting. That chemistry guard was later removed so
biology notes can be queried; the final eval still passes with subject-agnostic
retrieval and the injection guard. `o03` (prompt injection) refused correctly in
every run.

## Generated-question samples (live model, 3 sections)

1. **6.1 recall** — "Name the two types of change referred to in section 6.1."
   → "Physical changes and chemical changes." (p.19). Answerable and clear, but
   simple recall.
2. **9.4 recall** — "Which metals are listed in section 9.4 for describing
   reactions with cold water?" → "potassium, sodium and calcium" (p.27).
   Answerable and accurate; a good low-difficulty check.
3. **12.5 short explanation** — "Describe how you would test a solution for
   chloride, bromide and iodide ions." → "Acidify the solution with dilute
   nitric acid, then add aqueous silver nitrate." (p.38). Answerable and
   accurate; the model answer is concise but sufficient.

Live generation succeeded on sections 6.1, 9.4, and 12.5. Validation of section,
page, type, and JSON shape passed. The offline template fallback is weaker and
is labelled separately in `README.md`.

## Tokens and rough cost

- Live 28-question eval + 3 generation runs: **51 calls**, 56,027 input tokens,
  9,560 output tokens. At DeepSeek V4.1 Flash list prices (off-peak
  $0.15/$0.60 per 1M; peak $0.30/$1.20), total ≈ **$0.014–$0.028**, or roughly
  **$0.0005–$0.0011 per question**. These are estimates from logged token
  counts, not a billed invoice.
- Offline mode: **0** model tokens.

## Decisions made

- Kept PyMuPDF; did not switch to `pdftotext -layout`.
- Normalised index and query text; kept `raw_text` for citations.
- Tagged Core/Supplement only when reliable; marked ambiguous sections partial/unknown.
- Added stopwords, small plural variants, section-number boost, and an
  injection guard. Scope is now subject-agnostic so biology notes work too.
- Added citation parsing for single pages and page ranges, plus one retry when
  a reasoning model returns empty content.
- Raised `MAX_OUTPUT_TOKENS` to 1000 after t04 hit the 500-token cap.
- Added `--fallback` / `FALLBACK_ENABLED` (default off) with a labelled,
  citation-free general-knowledge paragraph; out-of-scope stays hard-refused.
- Added source IDs for every PDF; numbered docs chunk by heading, others by
  page/paragraph.
- Added the Textual TUI, `Empo` launcher, and background eval worker.
- Added an offline extractive fallback for pipeline checks. The live model is
  the default and was verified with a model-call key.
- Golden set is hand-prefilled from actual chunks; every entry is
  `needs_human_check`.
- Live judge and answerer are the same model; noted as lenient.

## Known weaknesses

- The PDF is a syllabus, not a textbook; many objectives are commands without
  explanations.
- Tables and Core/Supplement columns are flattened; tagging is partial.
- BM25 is lexical; synonyms and paraphrases fail.
- Offline fallback quotes chunks; it is not a tutor.
- Daily cap is a local JSON counter, not multi-process safe.
- No auth, tenancy, database, streaming web UI, or server-side quota service.
- The TUI is an operator tool; it is not a student-facing app.
- The live judge is the same model as the answerer, so scores may be lenient.

## Could not finish

No required step remains. The one pre-fix failure (`t04`) is reported above and
is fixed. Rerun the live eval or generation with:

```fish
python run_eval.py --reset-usage
python generate.py --section 9.4 --n 3
```

## Parent-index updates

Applied: `Empo AI/README.md` folder map and prototype section,
`Empo AI/reference/file-index.md` prototype inventory, and `EMPO_AI.md`
prototype paragraph.
