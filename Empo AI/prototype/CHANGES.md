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
  conversation list, chips, status bar, chunks panel, and an Empo four-point
  star ASCII mark. Model calls run in workers; fallback is yellow. `Empo` is a
  symlink-friendly launcher installed at `~/.local/bin/Empo`.
- **Pro PDF import:** the TUI's **＋ Add PDF** copies a PDF into `data/` and
  indexes it in a worker. Limits: 80 MB per file, 8 PDFs, 500 MB total. The new
  source is extracted/chunked on its own and merged into `pages.json` and
  `chunks.json`; a full reindex is only the fallback when those files are
  missing or corrupt.
- **Vision (scan in):** `vision.py` ingests photos (png/jpg/webp/bmp/tiff) and
  notes (.md/.txt) alongside PDFs under the same Pro budget (80 MB/file,
  8 sources, 500 MB). Scanned PDF pages get Tesseract OCR only through a
  quality gate (dictionary-word ratio); noisy micrograph garbage is flagged,
  never indexed. Vision-model describe runs on demand (4,000-token budget,
  12,000 on retry, because reasoning tokens can consume the first pass).
- **Vision (diagrams out):** `diagrams.py` emits deterministic grounded SVG
  (plant cell, bacterium, virus, RER) with page citations — diffusion pixel
  generation was rejected (hallucinates labels, uncitable). Answers also carry
  top-2 content-ranked PDF figures. Eval: `run_vision_eval.py` Table A 7/7
  (incl. 2 live vision probes) + Table B 6/6.
- **Chunk IDs:** repeat section numbers across chapters (AS biology "3.6"
  twice) get `-r2` suffixes so IDs stay unique; citations match on
  section+page and are unaffected.
- **Import progress (large scans):** a 9.6 MB / 47-page scanned MCQ paper took
  ~80 s silently (44 OCR pages + 111 image thumbnails including text strips),
  which looked stuck. Now: OCR at 150 dpi, figure cap 120 (keeps wide question
  diagrams, drops full-page scans and icons; 111 figures / 7 MB for this
  paper), per-import stats (`ocrPages`, `figures`) returned by the bridge and
  shown in the UI toast, elapsed ticker while indexing, staged bridge logs, and
  an OCR page budget (120) with pending counts. Fixed a stale `LAST_IMPORT`
  reference that zeroed the stats in `/add-source` responses.
- **Trust fixes after the first MCQ import:** sources indexed by the bridge but
  missing from the app list are synced on connect (with tombstones so a
  deliberate removal is not undone). Figures/diagrams are attached only to
  grounded answers, only from the cited source, and only when the query has
  real text overlap — a random diagram next to a refusal was the visible bug.
  Retrieval is also strict about stopwords, so "all/them/answers" cannot pull a
  figure.
- **Open mode:** the local Pro app migrates to labelled general-knowledge
  fallback on. No-retrieval and low-retrieval questions now call the model
  under `General knowledge, not from your teacher's material:` instead of
  hard-refusing. The fallback prompt no longer prepends the refusal sentence.
  Hard refusal remains available by switching the toggle off.
- **Attachments:** drag/drop or Ctrl/Cmd+V attaches files/photos to the next
  message. Images go to the vision model with the user's actual question (so
  image Q&A and marking solved sheets no longer depend on retrieval); PDFs and
  notes are indexed into Sources on send. Clipboard files without a path are
  staged as temporary files in the Electron main process.
- **Question-paper recognition:** `answer_detection.py` classifies QP layout
  (option/question ratio), maps PDF ink strokes to clean-OCR option lines,
  infers a missed first question number, and keeps the latest mark. Pilot QP:
  89 answers, 30 unreadable. Raster/photo pages use vision with an explicit
  unreadable list. Table C in `run_vision_eval.py`: 6/6.
- **Marking accuracy:** the answer key is now solved by the vision model from a
  200 dpi clean page, not only by OCR snippets. Potential wrong answers get a
  300 dpi question-crop second opinion; when it disagrees with the page key, a
  250 dpi crop must confirm the crop answer, otherwise the question becomes
  "needs review" with a manual-entry action. Page/question answer keys are
  cached.
- **Marking UI:** correct answers are green, wrong answers red with the correct
  letter, and unresolved answers amber. Unreadable marks explain why they could
  not be read and offer an A-D entry that calls `/mark-answers` with
  `manualAnswers`. When wrong answers exist, the report asks whether to explain
  why they are wrong.
- **Full model context:** `MAX_CONTEXT_TOKENS=1000000` (DeepSeek V4.1 Flash's
  full window), `MAX_CONTEXT_CHUNKS=400`, and `MAX_OUTPUT_TOKENS=16384`. The
  answer prompt now treats sources as primary evidence rather than the only
  permitted knowledge, and longer multi-part answers are allowed. The footer
  shows `context: 1M`.
- **Conversation context:** `/answer` accepts up to 200 recent turns,
  length-capped and token-budgeted; `/mark-answers` accepts `page` +
  `contextPages`. Follow-ups like "mark page number 1" or "mark this page"
  resolve against the last figure/citation page; a page hint scans that page
  first, then nearby/recent pages, and reports which page it actually marked.
- **Vision reliability:** empty vision replies no longer masquerade as "bridge
  unavailable". The bridge stays connected after a model/vision error, vision
  uses a 6,000-token budget (12,000 on retry), and model errors keep their real
  message instead of flipping the whole app into preview mode.
- **Figure UX:** aspect-preserving cards (max 420 px, 480 px source) with
  source/page + View pill; clicking opens a smooth right-hand drawer that
  fetches the 1200 px copy on demand (`/figure?id=...`) so localStorage stays
  small. Backdrop/Escape/close all dismiss; refusals never render visuals.
  Figure ranking breaks ties by image area, so a diagram beats a text band on
  the same page.
- **Prompt:** answers are 1–3 sentences, and expected results/observations are
  included with the method.
- **Indexes:** applied the three parent-index updates.

## Verification

- `pytest -q`: 22 passed.
- Live 28-question eval: 20/20 answer+citation, 5/5 refusal, 3/3 fallback
  answer, 3/3 fallback label.
- Offline eval: normal/tricky/refusal unchanged; fallback cases are skipped
  because offline mode has no general knowledge.
