# Kensaku — upstream file map

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Licence:** MIT (`LICENSE`) — summaries only; no upstream code copied `[source]`

`[source]` throughout. Paths are repo-relative at the pinned commit. "Why" tells an Empo implementer what to open first.

## Entry points and docs

| Path | Why |
| --- | --- |
| `README.md` | Install, feature table, query language teaser, MCP one-liner, performance numbers, status/limitations, roadmap Discussions #36–40 |
| `PLAN.md` | Pre-1.0 work plan (OCR gate, memory-while-hidden, onboarding, power saving) — context for `ARCHITECTURE.md` gaps |
| `docs/ARCHITECTURE.md` | The spec: daemon split, data model, five tiers, query pipeline, three surfaces, budgets, degradation, phase plan, setup state machine |
| `docs/USAGE.md` | Full query grammar + facets + commands reference for the intent/router notes |
| `docs/LANGUAGES.md` | CJK tokenizer + multilingual/OCR engine claims backing `02-…` §9 and `03-…` §3 |
| `docs/EXTRACTORS.md` | External-extractor contract backing `02-…` §8 |
| `docs/CONFIG.md` | Every `config.json` key backing `09-…` §3 |
| `docs/BENCHMARKS.md`, `docs/BENCHMARK_PAGE.md` | Harnesses + numbers backing `09-…` §1 |
| `docs/AGENTS.md` | Agent-facing guide backing `07-…` (budgets, parity, `/ask` placement) |
| `SECURITY.md`, `docs/PRIVACY.md` | Threat model + local-first claims backing `09-…` §2 |
| `Makefile` | `install/dev/build/cli/test/check/bench/reset/reset-index/clean/data-dir` commands |

## Rust core — indexing and extraction

| Path | Why |
| --- | --- |
| `src-tauri/src/indexer/mod.rs` | `IndexerManager`, crawl scheduling, `new_readonly()` fallback, retry paths |
| `src-tauri/src/indexer/metadata.rs`, `metadata_db.rs` | Snapshot store + shipped SQLite DDL (`nodes/units/usage/meta/visual_units`), burst helpers |
| `src-tauri/src/indexer/arena.rs` | Compact arena backing the snapshot discussion |
| `src-tauri/src/indexer/content.rs` | Tantivy schema (`node_id/name/content/ext/size/mtime/lang` + folded/raw), `fold`/`verify_folded`, snippet path |
| `src-tauri/src/indexer/tokenizer.rs` | `KensakuTokenizer` (CJK unigram+bigram, offsets, `RemoveLongFilter(40)`) |
| `src-tauri/src/indexer/walker.rs` | `FileEntry`, crawl walk |
| `src-tauri/src/indexer/watcher.rs` | Journal watcher, coalescing, overflow → rescan, burst hooks |
| `src-tauri/src/indexer/ignore.rs` | `.gitignore/.cursorignore/.kensakuignore` parity |
| `src-tauri/src/indexer/extract/mod.rs` | `sniff_format`, caps, slot pool, timeouts, cache, head/tail, state machine |
| `src-tauri/src/indexer/extract/text.rs` | UTF-16 BOM, binary reject, frontmatter, RTF stripper |
| `src-tauri/src/indexer/extract/delimited.rs` | CSV/TSV sniff, header-paired rows, truncation |
| `src-tauri/src/indexer/extract/office.rs` | DOCX/PPTX/XLSX/EPUB/ODT streaming extractors |
| `src-tauri/src/indexer/extract/pdf.rs` | `lopdf` text layer, 50-char scanned rule, OCR page budgets |
| `src-tauri/src/indexer/extract/pdf_image.rs` | Raw image-stream decode (DCT/JPEG ok; JPX/fax/JBIG2 unsupported) |
| `src-tauri/src/indexer/extract/image.rs` | Raster gate, 50 MP/240 px budgets, OCR dispatch, dHash, thumbnails |
| `src-tauri/src/indexer/extract/external.rs` | Opt-in plugin registry, timeouts, Doctor surfacing |
| `src-tauri/src/indexer/burst.rs` | `line_signature`/`text_overlap`/`is_same_burst` (10-min screenshot bursts) |
| `src-tauri/src/ocr.rs` | Engine ladder (`accurate/indra/tesseract/none`), packs, `OCR_REVISION=2`, self-test |
| `src-tauri/src/ocr_indra/` | Deskew, orientation, script routing, CTC, RTL/Hangul text |
| `src-tauri/src/models.rs` | Pack manifests (OCR ~6 MB, Indra ~27 MB, visual ~155 MB) + byte counts |
| `src-tauri/src/embed/model.rs`, `table.rs`, `provider.rs` | potion-8M identity, safetensors+WordPiece loader, i8 quantization |
| `src-tauri/src/embed/units.rs`, `queue.rs`, `scanner.rs` | 240/48/20 chunking, embed queue, `ExactScanner` |
| `src-tauri/src/embed/visual.rs` | Beta visual scaffolding (mock-only in live builds) |
| `src-tauri/src/embed/smart.rs`, `wordpiece.rs` | ORT smart-pack path + tokenizer support |
| `src-tauri/src/search/mod.rs`, `search/fuzzy.rs` | 4-tier RRF fusion, `MatchType`, `Facets`, budgets, `EXHAUSTIVE_LIMIT=10_000` |
| `src-tauri/src/query/lexer.rs`, `ast.rs`, `parser.rs`, `intent.rs`, `router.rs`, `scope_trie.rs` | Grammar, deterministic intent, 7-route router, directory trie |

## Runtime, agents, and app shell

| Path | Why |
| --- | --- |
| `src-tauri/src/lib.rs`, `main.rs`, `main_window.rs` | Tauri setup, tray, summon, hide/destroy, `release_memory()` |
| `src-tauri/src/commands.rs` | All `#[tauri::command]`s (search, snippets, preview, dupes, setup, doctor, autostart) |
| `src-tauri/src/daemon.rs` | Socket path, JSON-RPC + token, `DaemonClient::ensure()` auto-spawn |
| `cli/src/bin/kensaku-daemon.rs` | Single-instance lock, listener, dispatch, graceful shutdown |
| `src-tauri/src/agent/mcp.rs`, `http.rs`, `mod.rs` | Stdio MCP, loopback HTTP/SSE, `AgentSession{Daemon,Local,None}`, budgets, scope gating |
| `src-tauri/src/agent/connect.rs`, `symbols.rs` | One-click Cursor/Claude setup; tree-sitter `find_symbol` |
| `src-tauri/src/cli.rs`, `cli/src/main.rs`, `cli/src/bin/kensaku-quick.rs` | `search/state/mcp/serve/connect` CLI surface |
| `src-tauri/src/preview.rs`, `doctor.rs`, `config.rs`, `crashlog.rs` | Preview types, Doctor checks, config defaults/migrations, crash log |
| `src-tauri/src/util/memory.rs`, `power.rs`, `priority.rs` | `release_memory()`, battery/load pacing inputs |
| `src-tauri/tauri.conf.json`, `capabilities/default.json` | Asset protocol (`thumbs/**`), window/tray permissions |
| `src/App.tsx`, `src/App.css` | Shell wiring (setup gate, search, chips, grid, modals, hints) |
| `src/components/SearchBar.tsx`, `VirtualGrid.tsx`, `ResultItem.tsx`, `FileRow.tsx` | Input, virtualized results, rows |
| `src/components/PreviewDialog.tsx`, `HoverDetails.tsx`, `DetailsDialog.tsx` | Preview + details surfaces |
| `src/components/SlashMenu.tsx`, `ScopeMenu.tsx`, `FilterChips.tsx`, `CategoryChips.tsx`, `ResultControls.tsx` | Commands, scopes, filters, facets, sort |
| `src/components/SetupModal.tsx`, `SettingsModal.tsx`, `settings/*.tsx` | Guided setup + progressive-disclosure settings |
| `src/lib/query.ts`, `thumbnails.ts`, `format.ts`, `hints.ts`, `categories.ts` | Frontend query/format/thumbnail helpers |
| `src-tauri/tests/golden_set.rs`, `tests/fixtures/ocr-ui-text/` | Golden queries + OCR screenshot fixtures |
| `src-tauri/examples/bench.rs`, `crawl_bench.rs`, `facet_bench.rs`, `index_bench.rs`, `mem_probe.rs` | Benchmark harnesses behind the §9 numbers |
