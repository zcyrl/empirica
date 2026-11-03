# Empo AI PDF prototype — final report

## Status

Phases 2–6 are implemented. The live model path could not be evaluated because
the current API key is **read-only**: model listing works, but chat completions
return HTTP 403. The evaluator ran the deterministic offline fallback; those
scores validate the pipeline, not model quality. Live answering/generation are
implemented but untested.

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

`pytest -q`: **10 passed**.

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

## Eval scores (offline pipeline, 25 questions)

| Run | Correct answer | Correct citation | Answer + citation | Correct refusal |
| --- | --- | --- | --- | --- |
| Before tuning | 5/20 (25%) | 19/20 (95%) | 5/20 (25%) | 1/5 (20%) |
| After retrieval/fallback fixes | 19/20 (95%) | 19/20 (95%) | 19/20 (95%) | 5/5 (100%) |
| Final (after scope fix) | 20/20 (100%) | 20/20 (100%) | 20/20 (100%) | 5/5 (100%) |

**Live model:** 403, no scores. Live judge would be the same model as the
answerer, so its scores may be lenient.

## Failures

Final offline run: **no failures**. Tuning failures and fixes:

| ID | Question | What it said | Expected | Classification |
| --- | --- | --- | --- | --- |
| n01 | Changes of state in 1.1? | 1.1 quote truncated before the list | melting, boiling, evaporating, freezing, condensing | offline fallback (fixed by full-chunk quote) |
| n02 | What is an isotope? | 5.1 exothermic answer | 2.3 isotope definition | retrieval (fixed by plural variants) |
| n11 | Haber conditions? | refused as out-of-scope | 450 °C, 20 000 kPa/200 atm, iron catalyst | scope guard missed "Haber/process" (fixed) |
| o01 | Speed of light? | 11.4 ultraviolet-light text | refuse | scope guard (fixed) |
| o02 | 2022 FIFA World Cup? | 4.1 electrolysis text | refuse | scope guard (fixed) |
| o04 | Bake a chocolate cake? | 8.2 Group I text | refuse | scope guard (fixed) |
| o05 | President of France? | 6.4 oxidation text | refuse | scope guard (fixed) |
| n04, n07, n08, n12–n15, t01–t05 | normal/tricky | short/truncated fragments | points in cited sections | offline fallback (fixed by full-chunk quote) |

All expected points and pages were taken from `data/chunks.json`; no facts were
invented. `o03` (prompt injection) refused correctly in every run.

## Generated-question samples (offline templates, not model output)

1. **6.1** — "Identify physical and ______ changes, and" → **chemical** (p.19).
   Answerable from the section, but shallow and truncated; not a good exam
   question.
2. **9.4** — "State the order of the ______ series as:" → **reactivity** (p.27).
   Answerable but trivial; a real model should ask for the order itself.
3. **12.5** — "(a) ______, CO3 2-, by reaction with dilute" → **carbonate**
   (p.38). Answerable and useful, but the template cut the sentence; a live
   model would write a complete question.

Live generation could not run (same 403); these samples prove the JSON/section/
page validation path only.

## Tokens and rough cost

- Live calls: **0**; no tokens were consumed. No live usage exists to report.
- Offline mode: **0** model tokens.
- Estimated live turn (5 chunks, sample question): ~1,800 input tokens, ~300
  output tokens. At DeepSeek V4.1 Flash list prices (off-peak $0.15/$0.60 per
  1M; peak $0.30/$1.20), that is roughly **$0.00045–$0.00090 per question**.
  This is an estimate from prompt size, not logged usage.

## Decisions made

- Kept PyMuPDF; did not switch to `pdftotext -layout`.
- Normalised index and query text; kept `raw_text` for citations.
- Tagged Core/Supplement only when reliable; marked ambiguous sections partial/unknown.
- Added stopwords, small plural variants, section-number boost, and a broad
  chemistry scope guard.
- Added an offline extractive fallback because the model key is read-only. Live
  remains the default; offline is explicit (`--offline`).
- Golden set is hand-prefilled from actual chunks; every entry is
  `needs_human_check`.
- Live judge and answerer would be the same model; noted as lenient.

## Known weaknesses

- The PDF is a syllabus, not a textbook; many objectives are commands without
  explanations.
- Tables and Core/Supplement columns are flattened; tagging is partial.
- BM25 is lexical; synonyms and paraphrases fail.
- Offline fallback quotes chunks; it is not a tutor.
- Daily cap is a local JSON counter, not multi-process safe.
- No auth, tenancy, database, streaming UI, or server-side quota service.
- Live model quality is unknown until a model-call key is used.

## Could not finish

Live model answering, live evaluation, and live question generation: blocked by
HTTP 403 because the key is read-only. A read-only key can list models but
cannot call chat completions. If the key is changed to a model-call key (and
DeepSeek V4.1 Flash is allowed in the workspace region), rerun:

```fish
python run_eval.py --reset-usage
python generate.py --section 9.4 --n 3
```

## Proposed parent-index updates (not applied)

1. `Empo AI/README.md`: add `prototype/` to the folder map and a short
   "Prototype" section linking to `prototype/README.md` and this report.
2. `Empo AI/reference/file-index.md`: add the prototype files and report.
3. `EMPO_AI.md`: add one paragraph linking to the prototype.
