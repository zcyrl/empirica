# Empo AI PDF prototype — final report

## Status

Phases 2–6 are implemented. A model-call key was verified against
`deepseek-v4.1-flash`; the live evaluation met the target at **19/20 (95%)
answer + citation** and **5/5 (100%) refusal**. One two-section question
(`t04`) missed the Group VII trends. The offline extractive fallback remains
available with `--offline` for pipeline checks when the model is unavailable.

## What was built

- `extract.py` — PyMuPDF extraction to `data/pages.json`.
- `report_extract.py` — page stats, 5 random pages, chemistry/table checks.
- `chunk.py` — numbered-section chunks, raw + normalised text, Core/Supplement tags.
- `normalise.py` — split-charge/subscript joins, zero-width/dash cleanup, tokeniser, scope guard.
- `search.py` — BM25 search, section-number boost, CLI.
- `config.py` — `.env` settings, model client, limits, key redaction.
- `answer.py` — grounded answer, citations, refusal pre-check, daily cap, retries.
- `offline.py` — extractive fallback and deterministic judge.
- `generate.py` — strict-JSON question generation, validation, one retry, offline templates.
- `run_eval.py` — 25-question eval, JSON runs, classified failures.
- `compare_extractors.py` — PyMuPDF vs `pdftotext -layout` diagnostic.
- `prompts/answer.txt` — answer system prompt.
- `prompts/generate.txt` — question-generation system prompt.
- `tests/test_chunking.py` — non-empty chunks, page coverage, unique IDs.
- `tests/test_search.py` — `Cl-`, reactivity series, low-score query, normalisation.
- `tests/test_answer.py` — scope guard and citation parsing.
- `tests/golden_set.json` — 15 normal, 5 tricky, 5 out-of-scope; all `needs_human_check`.
- `README.md` — fish commands, scores, weaknesses, video-transcript next steps, server-side key note.
- `.env.example`, `requirements.txt`, `.gitignore` — placeholders, allowed deps, ignored secrets/data.

## Tests

`pytest -q`: **11 passed**.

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

## Eval scores (25 questions)

| Run | Correct answer | Correct citation | Answer + citation | Correct refusal |
| --- | --- | --- | --- | --- |
| Offline before tuning | 5/20 (25%) | 19/20 (95%) | 5/20 (25%) | 1/5 (20%) |
| Offline after fixes | 20/20 (100%) | 20/20 (100%) | 20/20 (100%) | 5/5 (100%) |
| **Live (new key)** | **19/20 (95%)** | **19/20 (95%)** | **19/20 (95%)** | **5/5 (100%)** |

Live target (90%+ answer + citation, 100% refusal): **met**. The live judge is
the same model as the answerer, so its scores may be lenient.

## Failures

Live final run: **one failure**.

| ID | Question | What it said | Expected | Classification |
| --- | --- | --- | --- | --- |
| t04 | Describe the trends in Group I and Group VII properties. | "Group I alkali metals" (no citation) | Group I: decreasing melting point, increasing density, increasing reactivity; Group VII: increasing density, decreasing reactivity | model/prompt problem (both sections retrieved; incomplete answer, no citation) |

Both `8.2` and `8.3` were in the top five chunks, so this is not a retrieval
miss. Historical offline-tuning failures were `n01`, `n02`, `n11`, `o01`,
`o02`, `o04`, `o05`; they were fixed by the section boost, plural variants,
scope guard, and full-chunk quoting. The final offline run had no failures.
`o03` (prompt injection) refused correctly in every run.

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

- Live eval + generation + smoke test: **46 calls**, 45,102 input tokens,
  10,703 output tokens. At DeepSeek V4.1 Flash list prices (off-peak
  $0.15/$0.60 per 1M; peak $0.30/$1.20), total ≈ **$0.013–$0.026**, or roughly
  **$0.0005–$0.0011 per question**. These are estimates from logged token
  counts, not a billed invoice.
- Offline mode: **0** model tokens.

## Decisions made

- Kept PyMuPDF; did not switch to `pdftotext -layout`.
- Normalised index and query text; kept `raw_text` for citations.
- Tagged Core/Supplement only when reliable; marked ambiguous sections partial/unknown.
- Added stopwords, small plural variants, section-number boost, and a broad
  chemistry scope guard.
- Added citation parsing for single pages and page ranges, plus one retry when
  a reasoning model returns empty content.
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
- No auth, tenancy, database, streaming UI, or server-side quota service.
- One live failure remains (`t04`, incomplete two-section answer); the judge is
  the same model as the answerer, so its scores may be lenient.

## Could not finish

No required step remains. The one live failure (`t04`) is reported above.
Rerun the live eval or generation with:

```fish
python run_eval.py --reset-usage
python generate.py --section 9.4 --n 3
```

## Proposed parent-index updates (not applied)

1. `Empo AI/README.md`: add `prototype/` to the folder map and a short
   "Prototype" section linking to `prototype/README.md` and this report.
2. `Empo AI/reference/file-index.md`: add the prototype files and report.
3. `EMPO_AI.md`: add one paragraph linking to the prototype.
