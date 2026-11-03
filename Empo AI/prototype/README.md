# Empo AI — PDF grounding prototype

A small, standalone prototype for the Phase 1 question: **can an AI answer
from one PDF, cite the exact section/page, refuse when the answer is not in the
PDF, and generate useful practice questions?**

It is not wired into Empirica. It uses plain Python, files on disk, BM25
search, and an OpenAI-compatible chat endpoint.

## Status

- Extraction, chunking, normalisation, search, grounded answering, question
  generation, and a 25-question evaluation harness are implemented.
- The new model-call key was verified against `deepseek-v4.1-flash`. The live
  evaluation passed the target: **95% answer + citation (19/20)** and **100%
  refusal (5/5)**. One live question missed part of a two-section answer.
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

## Current scores

**Live model:** 19/20 answer (95%), 19/20 citation (95%), 19/20 answer +
citation (95%), 5/5 refusal (100%). Target met. The one failure is `t04`
(Group I + Group VII trends): the answer covered only Group I.

**Offline extractive fallback** (final run, 25 questions):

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
| `chunk.py` | Numbered-section chunks → `data/chunks.json`; stores `text`, `raw_text`, pages, Core/Supplement tags. |
| `normalise.py` | Joins split charges/subscripts, removes zero-width spaces, unifies dashes, tokenises, scope guard. |
| `search.py` | BM25 search + CLI; section-number boost. |
| `config.py` | `.env` loading, model client, limits, key redaction. |
| `answer.py` | Grounded answer, citation parsing, refusal pre-check, daily cap, retries. |
| `offline.py` | Deterministic extractive fallback and offline judge. |
| `generate.py` | Practice-question generation with JSON validation and one retry. |
| `run_eval.py` | 25-question evaluation, JSON runs, failure log. |
| `compare_extractors.py` | PyMuPDF vs `pdftotext -layout` diagnostic. |
| `tests/golden_set.json` | 15 normal, 5 tricky, 5 out-of-scope entries. |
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
- There is no authentication, tenancy, database, or streaming UI. This is a
  CLI prototype.
- The live evaluation has one failure (`t04`, incomplete two-section answer);
  the judge is the same model as the answerer, so its scores may be lenient.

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

1. Fix the API key permission (model-call, not read-only). If using OpenCode
   Go with DeepSeek V4.1 Flash, the workspace may also need the `Global` region
   enabled under Settings → Privacy.
2. Run `python run_eval.py --reset-usage` live and compare with the offline
   pipeline check. Review every failure and tune the prompt/retrieval.
3. Replace the syllabus-only corpus with a teacher's lesson notes/homework,
   which contain explanations and examples.
4. Add hybrid retrieval (BM25 + embeddings) and a reranker; keep the citation
   contract.
5. Improve table extraction and Core/Supplement parsing.
6. Add a small backend with auth, entitlements, and a daily quota.
7. Add streaming and a minimal web UI.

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

## Parent index updates (proposed, not applied)

The task asked not to edit parent README/index files. When approved:

- `Empo AI/README.md`: add a `prototype/` entry to the folder map and a short
  "Prototype" section.
- `Empo AI/reference/file-index.md`: add the prototype files and the
  `FINAL_REPORT.md` link.
- `EMPO_AI.md`: add one paragraph linking to `Empo AI/prototype/README.md` and
  the final report.
