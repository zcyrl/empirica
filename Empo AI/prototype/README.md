# Empo AI — PDF grounding prototype

A small, standalone prototype for the Phase 1 question: **can an AI answer
from one PDF, cite the exact section/page, refuse when the answer is not in the
PDF, and generate useful practice questions?**

It is not wired into Empirica. It uses plain Python, files on disk, BM25
search, and an OpenAI-compatible chat endpoint.

## Status

- Extraction, chunking, normalisation, search, grounded answering, question
  generation, fallback mode, multi-PDF support, and a 28-question evaluation
  harness are implemented.
- The new model-call key was verified against `deepseek-v4.1-flash`. The live
  evaluation passed the target: **100% answer + citation (20/20)**, **100%
  refusal (5/5)**, and **100% labelled fallback (3/3)**.
- The offline extractive fallback remains available with `--offline` for
  pipeline checks when the model cannot be called; its scores are not model
  quality.

## Setup (fish)

```fish
cd '/home/vom/Projects/Empirica/Empo AI/prototype'
python3 -m venv .venv
source .venv/bin/activate.fish
pip install -r requirements.txt
```

Create `.env` from `.env.example` and fill in:

```text
API_KEY=...
BASE_URL=https://opencode.ai/zen/go/v1
MODEL_NAME=deepseek-v4.1-flash
```

`.env` is ignored by git. Never commit it. The prototype sends requests only to
the configured `BASE_URL` / model endpoint.

### Troubleshooting: `No module named 'openai'`

That means you are using the system Python, not the project virtualenv. Activate
it first:

```fish
cd '/home/vom/Projects/Empirica/Empo AI/prototype'
source .venv/bin/activate.fish
python answer.py "how do i test for hydrogen gas"
```

Or call the venv Python directly without activating:

```fish
.venv/bin/python answer.py "how do i test for hydrogen gas"
```

Do not install the dependencies globally. If `.venv` is missing, recreate it:

```fish
python3 -m venv .venv
source .venv/bin/activate.fish
pip install -r requirements.txt
```

The input PDF is `data/0620_syllabus.pdf` (Cambridge IGCSE Chemistry 0620,
2026–2028). It is included so the commands work from a fresh checkout.

## Commands

All commands run from the `prototype/` folder.

```fish
# 1. Extract the PDF into data/pages.json
python extract.py

# 2. Eyeball extraction quality (page stats, 5 random pages, chemistry checks)
python report_extract.py
python report_extract.py --pages 12 13 14 15 20 39 --full

# 3. Chunk by numbered syllabus section into data/chunks.json
python chunk.py

# 4. Search
python search.py "reactivity series"
python search.py "Cl-" -k 3
python search.py "What is the order of the reactivity series?"

# 5. Grounded answer (live model)
python answer.py "What is the test for hydrogen?"
python answer.py "What is an isotope?" --level core
python answer.py "What is the reactivity series?" --json

# 5b. Grounded answer without a model (pipeline check)
python answer.py "What is the test for hydrogen?" --offline

# 6. Practice questions
python generate.py --section 9.4 --n 3
python generate.py --section 12.5 --n 3 --offline

# 7. Evaluation
python run_eval.py --offline
# Live mode (requires a model-call key):
python run_eval.py --reset-usage

# 8. Tests
pytest -q

# Optional: compare PyMuPDF with pdftotext -layout
python compare_extractors.py
```

## TUI (Textual)

```fish
cd '/home/vom/Projects/Empirica/Empo AI/prototype'
source .venv/bin/activate.fish
python tui.py
```

The `Empo` launcher in this folder is a wrapper that works from any directory
after it is on `PATH`. The setup on this machine is:

```fish
ln -sf '/home/vom/Projects/Empirica/Empo AI/prototype/Empo' ~/.local/bin/Empo
```

Then a plain `Empo` opens the TUI anywhere. The app's terminal title is
`Empo AI`, so an optional Hyprland floating rule is:

```ini
windowrulev2 = float, title:^(Empo AI)$
windowrulev2 = size 1100 760, title:^(Empo AI)$
```

Key bindings:

| Keys | Action |
| --- | --- |
| `Ctrl+L` | cycle level: any / core / supplement |
| `Ctrl+F` | toggle general-knowledge fallback |
| `Ctrl+O` | toggle offline mode |
| `Ctrl+K` | show/hide the chunks panel |
| `Ctrl+R` | clear (chat) / generate (generate) / run live eval (eval) |
| `Ctrl+T` | reveal/hide the selected generated answer |
| `Ctrl+G` | Generate screen |
| `Ctrl+E` | Eval screen |
| `Ctrl+H` | Chat screen |
| `Ctrl+Q` / `Ctrl+C` | quit cleanly |

The chat screen shows answers, citations, tokens, and a chunks side panel.
Fallback text is yellow and labelled; grounded text is green. The status bar
shows the model name (never the key or base URL), level, fallback, offline, and
messages used today. The Generate screen hides model answers until you press
`Ctrl+T` or select an item. The Eval screen runs in a background worker with a
progress bar; select a failure to see what was said versus expected.

The TUI uses an ASCII approximation of the provided Empo pet logo; the SVG
source is at [`assets/empo-logo.svg`](assets/empo-logo.svg).

## Multiple PDFs

Drop any additional PDFs into `data/`, then run:

```fish
python extract.py
python chunk.py
```

Or use **＋ Add PDF** in the TUI. It copies the file into `data/` and runs the
same extract/chunk pipeline in a background worker. Limits: **25 MB per file**,
**8 PDFs**, **120 MB total**. The current count is shown in the sidebar.

Each file gets a `source_id` from its filename stem. The primary syllabus keeps
its plain section IDs; other files use source-prefixed IDs. A PDF with numbered
headings is chunked by heading; one without them is chunked by page and
paragraph. Citations carry the `source_id`, and the answer prompt uses
`[Source <id>, p. N]` for page-only documents.

## Fallback mode

```fish
python answer.py "where is the atomic number in a periodic table box?" --fallback
```

With fallback enabled, the model first says the answer is not in the material,
then adds a short paragraph under `General knowledge, not from your teacher's
material:`. The fallback part never gets a section/page citation. Out-of-scope
questions, prompt injection, and requests for keys/instructions are still
refused with no fallback. Hard refusal is the default; set
`FALLBACK_ENABLED=1` to make it the default.

## Current scores

**Live model, 28-question eval:** 20/20 answer (100%), 20/20 citation
(100%), 20/20 answer + citation (100%), 5/5 refusal (100%), 3/3 fallback
answers (100%), 3/3 fallback labels without citations (100%).

`t04` was fixed by raising `MAX_OUTPUT_TOKENS` from 500 to 1000 after it hit
exactly 500 output tokens with a truncated answer. The rerun used 402 tokens
and covered both Group I and Group VII with citations.

**Offline extractive fallback** (normal/tricky/refusal; fallback cases are
skipped because the offline mode has no general knowledge):

| Metric | Result |
| --- | --- |
| Correct answer (normal + tricky) | 20/20 (100%) |
| Correct citation | 20/20 (100%) |
| Answer + citation | 20/20 (100%) |
| Correct refusal (out-of-scope) | 5/5 (100%) |

These numbers are **not** model-quality numbers. The fallback quotes the top
retrieved chunks and a deterministic keyword judge scores it. The live judge,
when available, is the same model as the answerer, so its scores may be
lenient.

## Files

| File | Purpose |
| --- | --- |
| `extract.py` | PDF → `data/pages.json` with PyMuPDF. |
| `report_extract.py` | Page stats, random samples, chemistry/table checks. |
| `chunk.py` | Heading chunks or page/paragraph chunks → `data/chunks.json`; stores `source_id`, `text`, `raw_text`, pages, Core/Supplement tags. |
| `normalise.py` | Joins split charges/subscripts, removes zero-width spaces, unifies dashes, tokenises, injection guard. |
| `search.py` | BM25 search + CLI; section-number boost. |
| `config.py` | `.env` loading, model client, limits, fallback default, key redaction. |
| `answer.py` | Grounded answer, citations, refusal pre-check, fallback label, daily cap, retries. |
| `offline.py` | Deterministic extractive fallback and offline judge. |
| `generate.py` | Practice-question generation with JSON validation and one retry. |
| `run_eval.py` | 28-question evaluation, JSON runs, failure log, reusable worker API. |
| `tui.py` | Textual Chat/Generate/Eval TUI with background workers. |
| `pdf_manager.py` | PDF import limits (25 MB/file, 8 files, 120 MB total) and reindex. |
| `Empo` | Launcher that opens the TUI from any directory. |
| `CHANGES.md` | Decisions from the post-prototype pass. |
| `compare_extractors.py` | PyMuPDF vs `pdftotext -layout` diagnostic. |
| `tests/golden_set.json` | 15 normal, 5 tricky, 3 fallback, 5 out-of-scope entries. |
| `tests/test_tui.py` | Textual pilot tests for start, offline answer, fallback toggle. |
| `prompts/answer.txt` | Answer system prompt. |
| `prompts/generate.txt` | Question-generation system prompt. |

## Known weaknesses

- The source PDF is a **syllabus**, not a textbook. Many objectives say
  "describe" or "explain" without giving the explanation, so some questions
  cannot be answered from the PDF even though they are in the course.
- Core/Supplement columns are flattened by PyMuPDF. Level tagging is reliable
  only when one marker cycle is present and both segments have content; many
  sections are `partial` or `unknown`.
- Ion charges and subscripts are inconsistent in the raw text (`Cl  –`,
  `NH4\n+`, `CO3\n2–`, `Cl\u20092`). `normalise.py` fixes the common cases and
  keeps `raw_text` for citations; unusual formulae may still be wrong.
- BM25 is lexical. Paraphrases and synonyms fail; no embeddings/vector search.
- The offline fallback quotes chunks; it is not a conversational tutor.
- The daily cap is a local JSON counter. It is not concurrency-safe across
  processes and is only a prototype control.
- There is no authentication, tenancy, database, or browser UI. The Textual TUI
  is an operator tool, not a student-facing app.
- The live judge is the same model as the answerer, so its scores may be
  lenient. The earlier `t04` truncation is fixed by the 1000-token cap.

## Server-side key design note

**End users must never call the model directly.** The key belongs on a
server-side backend only. In production:

1. The browser calls the Empirica backend, not the model endpoint.
2. The backend authenticates the student, checks the entitlement and daily
   quota, and mints a short-lived internal token.
3. Only the AI service holds the provider key.
4. The browser never receives the key, request headers, or raw provider
   errors.
5. The backend records token/cost usage and can revoke access.

The prototype's `.env` is local-only and ignored by git. It is not a design for
the production client.

## Next steps

1. **Corpus: teacher materials.** Replace the syllabus-only corpus with a
   teacher's lesson notes, worked examples, and homework briefs. The syllabus
   says what to teach; it often does not contain the explanation or expected
   observation.
2. Add hybrid retrieval (BM25 + embeddings) and a reranker; keep the citation
   contract.
3. Improve table extraction and Core/Supplement parsing.
4. Add a small backend with auth, entitlements, streaming, and a daily quota.
5. Add a minimal web UI for students; keep the TUI as an operator tool.

## Video transcripts (later)

To extend the same grounding to lesson videos:

1. Get a transcript source: YouTube captions, a teacher-uploaded transcript, or
   local speech-to-text (for example Whisper) with permission.
2. Chunk by timestamp and speaker, not by page. Store
   `timestamp_seconds` in the locator.
3. Keep the same citation contract:
   `[Section X.Y, 04:12]` or `[Video <id>, 04:12]`.
4. Link the citation to the player at that timestamp.
5. Add transcript quality checks (missing captions, wrong language, ASR
   confidence) before indexing.
6. Keep the PDF and video in separate source namespaces so a citation always
   points to the right medium.

## Parent index updates (applied)

The three index updates are applied:

- `Empo AI/README.md`: added a `prototype/` entry to the folder map and a
  "Prototype" section.
- `Empo AI/reference/file-index.md`: added the prototype files and report.
- `EMPO_AI.md`: added a paragraph linking to the prototype and final report.
