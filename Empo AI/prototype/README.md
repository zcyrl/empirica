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

The TUI uses an ASCII approximation of the supplied Empo four-point star;
the PNG source is at [`assets/empo-logo.png`](assets/empo-logo.png).

## Desktop bridge

The standalone Electron app starts this bridge automatically. To run it by
hand:

```fish
source .venv/bin/activate.fish
python api_server.py
```

It binds an ephemeral loopback port and prints one JSON handshake line with the
port and a random token. The Electron main process keeps that token; the
renderer never sees it or the provider key. Endpoints: `/health`, `/answer`,
`/generate`, `/evaluate`, and `/add-source`. It is a local development bridge,
not the production service described in `02-architecture/`.

## Multiple sources: PDFs, photos, notes

Drop PDFs, photo notes (`.png` `.jpg` `.webp` `.bmp` `.tiff`), or revision
notes (`.md` `.txt`) into `data/`, then run:

```fish
python extract.py
python chunk.py
```

Or use **＋ Add source** in the TUI or desktop app. It copies the file into
`data/` and runs the same extract/chunk pipeline in a background worker.
Pro limits: **80 MB per file**, **8 sources**, **500 MB total**. A new source
is extracted and chunked on its own and merged into the existing corpus, so an
upload does not re-read every older source.

Scanned pages (little text but embedded images) get local Tesseract OCR
appended with an `[OCR]` marker — but only when the OCR passes a quality gate
(~25%+ dictionary-word ratio). Noisy micrograph pages fail the gate on purpose:
indexing their garbage would pollute BM25. Those pages are flagged
`ocr_low_quality` for on-demand vision instead. Photos of typed/handwritten
notes OCR well; `.md` files index as text with their local image references
recorded. Tesseract is a system dependency (`tesseract` on `PATH`); without it
image sources report `available=False` instead of crashing.

## Question papers and circled answers

`answer_detection.py` is generic, not tied to one file. It classifies a source
as a question paper from its layout (many numbered questions vs A-D option
lines; ratio >= 0.35), then detects answers:

- **PDF ink** (Okular/Xournal/pen): render the page *without* annotations,
  OCR clean text with Tesseract TSV, map each ink stroke to the option line it
  covers, infer a missed first question number from the next one, and keep the
  latest mark when a student crosses out and re-answers. The pilot QP yields 89
  answers with 30 ambiguous marks reported instead of guessed.
- **Raster/photo**: the vision model returns structured choices with
  confidence and an explicit `unreadable` list. It is not allowed to guess.
- **Marking**: page hints (`page`, `contextPages`) restrict detection to the
  requested page first, then nearby/recently shown pages. The report says which
  page was actually marked when it had to fall back. The answer key is solved
  by the vision model from a 200 dpi clean page render, so units, powers of ten,
  diagrams and tables are read visually rather than through noisy OCR. Each
  potential wrong answer gets a second opinion from a 300 dpi question crop;
  if that disagrees with the page key, a 250 dpi crop must confirm it before
  the crop answer is used, otherwise the question is reported for manual entry
  instead of being confidently shaded wrong. Entered answers (`manualAnswers`)
  are merged and marked without redoing the whole paper. Page and question
  answer keys are cached in the bridge process.
- **Context**: `MAX_CONTEXT_TOKENS` defaults to 1,000,000 (DeepSeek V4.1
  Flash's full window), `MAX_CONTEXT_CHUNKS` defaults to 400, and history is
  included newest-first within the remaining budget. `MAX_OUTPUT_TOKENS`
  defaults to 16,384 so reasoning tokens no longer consume the visible answer.
  Vision calls use a 6,000-token budget and retry with double the budget when
  the reasoning model returns empty content.

## Vision: reading images in, drawing diagrams out

Reading (scan side, `vision.py`): Tesseract first (free, local), vision model
on demand (`describe_image`, 4,000-token budget; the app bridge uses 6,000 and
retries at 12,000 if the reasoning model returns empty content). Image questions in the
desktop app attach a photo to the chat; the vision reading is labelled as
such and the grounded answer still cites teacher pages.

Generation (output side, `diagrams.py`): deterministic grounded SVG diagrams
(plant cell, bacterium, virus, RER) with a page citation footer — no diffusion
pixel generation, which hallucinates labels and cannot be cited. Answers also
carry the top-2 extracted PDF figures (`data/figures/`, page-cited
thumbnails) when the query matches them. Figure extraction skips icons and
full-page scans, keeps wide question diagrams, and caps at 120 figures per
PDF (~7 MB for a 47-page MCQ paper). Display copies are up to 1200 px / JPEG 82
so the right-hand viewer stays sharp.

Large scanned imports show an elapsed ticker while indexing; the bridge
reports OCR page and figure counts per import (OCR budget: 120 pages, remainder
reported as pending).

```fish
# Offline vision eval: 5 scan rows + 6 generate rows, must all pass
python run_vision_eval.py

# Live vision probes (metered, 2 extra scan rows: clean diagram 8/8,
# noisy micrograph 13/13 incl. mitochondria)
python run_vision_eval.py --live
EMPO_LIVE=1 pytest tests/test_vision_live.py -q
```

Each file gets a `source_id` from its filename stem. The primary syllabus keeps
its plain section IDs; other files use source-prefixed IDs. A PDF with numbered
headings is chunked by heading; one without them is chunked by page and
paragraph. Citations carry the `source_id`, and the answer prompt uses
`[Source <id>, p. N]` for page-only documents.

## Fallback mode

```fish
python answer.py "where is the atomic number in a periodic table box?" --fallback
```

With fallback enabled, the model answers from general knowledge under
`General knowledge, not from your teacher's material:` when the material is
missing or thin. It no longer prepends the refusal sentence; the label is the
only marker. The fallback part never gets a section/page citation. Prompt
injection and requests for keys/instructions are still refused with no
fallback. Hard refusal remains the prototype default; the desktop app's local
Pro build migrates to open mode (labelled fallback on) once.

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
| `pdf_manager.py` | Pro source import limits (80 MB/file, 8 files, 500 MB total), incremental indexing, OCR-gated scans, figure index, full reindex fallback. |
| `vision.py` | Tesseract OCR ladder, vision-model describe, PDF figure extraction, markdown ingest, OCR quality gate, keyword recall. |
| `diagrams.py` | Grounded SVG diagram templates (plant cell, bacterium, virus, RER) + content-ranked figure retrieval. No pixel generation. |
| `run_vision_eval.py` | Vision eval harness: Table A (scan/input) + Table B (generate/output) with totals. |
| `api_server.py` | Local loopback HTTP bridge for the Electron app (answer, generate, evaluate, add-source). |
| `prompts/generate-topic.txt` | Topic-based practice-question prompt for the bridge. |
| `prompts/evaluate.txt` | Source-grounded answer-evaluation prompt for the bridge. |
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
