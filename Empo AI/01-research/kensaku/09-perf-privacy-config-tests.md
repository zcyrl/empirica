# Kensaku — performance, privacy, config, tests

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Docs/code:** `docs/BENCHMARKS.md`, `docs/BENCHMARK_PAGE.md`, `README.md` (Performance), `docs/PRIVACY.md`, `SECURITY.md`, `docs/CONFIG.md`, `src-tauri/src/config.rs`, `src-tauri/src/doctor.rs`, `src-tauri/examples/` (`bench.rs`, `crawl_bench.rs`, `facet_bench.rs`, `index_bench.rs`, `mem_probe.rs`), `src-tauri/tests/golden_set.rs`, `Makefile`.

`[source]` unless labelled otherwise.

## 1. Performance (measured, release Linux 8-vCPU SSD, 100k-file folder unless noted)

Harnesses in `docs/BENCHMARKS.md`; build with `make bench` (`BENCH_DIR=…`), `make test`, `make check` `[source]` `Makefile`.

| What | Result |
| --- | --- |
| Name search, in memory (avg of 8 queries) | **1.3 ms** (best 0.5 ms, worst 2.4 ms) |
| Index 101,101 files, first run | 184 s, peak 183 MB |
| Re-index, nothing changed | **0.56 s** |
| Names + metadata, 100k files | ~12 MB |

Same folder, same machine, cold process per run: Kensaku 1.3 ms avg vs `plocate` 34 ms / 6 ms vs `fd` 109 ms / 98 ms for `invoice` / `deploy_error` `[source]` `README.md`. Caveat stated upstream: Kensaku is fuzzy inside a running app while `plocate`/`fd` start a new process per search; Spotlight/Everything/Listary not measured; Linux numbers, not macOS/Windows `[source]` `README.md`.

Windows (1.0.6, release, Win 11): installer **9 MB**; 24.5k-file index idles in tray at **~20 MB private** (~150 MB while browsing, trimmed on hide) `[source]` `README.md`.

Budgets (1M files, warm, p50) `[source]` `ARCHITECTURE.md:451-470`: parse+route+plan 0.1 ms; scope resolve 0.02 ms; prefilter+match 2–4 ms; BM25 1–3 ms; embed+exact-scan (≤ 400k) 0.5–2 ms; fusion+rank 0.2 ms; IPC-50 0.5 ms; React 3–8 ms; facets 3.1/17.3 ms (100k/1M); first paint ≈ 8–18 ms; snippets 5–20 ms post-paint. Gates: p50 < 15 ms, p95 < 40 ms, p99 < 60 ms. Known gap: full 1M query path still materializes the metadata arena per query (~207 ms p50 in `mem_probe`, down from 675 ms) — tracked as the next optimization.

Isolated measurements `[source]` `BENCHMARKS.md:126-150`: fuzzy ~2.8 ms/100k, 3.5–5.2 ms @1M; `search_response_fast` p50 207 ms @1M; facets 3.1/3.4 ms @100k, 17.3/18.4 ms @1M; folded p50 172 µs / p95 262 µs; `PARALLEL_THRESHOLD = 20,000` for fuzzy/facets.

Indexing: single pass (each file read once feeds name + text); bounded batches keep memory flat; throughput > 2,000 files/s metadata, > 150 files/s text content (OCR-bound images limited by Tesseract); semantic > 2,000 docs/s; indexer peak RSS ≤ 100 MB target (measured ~73 MB mixed 700-file crawl); daemon idle ≤ 150 MB interim at 1M (≤ 60 MB once mmap'd) `[source]` `ARCHITECTURE.md`, `README.md`, `BENCHMARKS.md`.

## 2. Privacy and security

- **Local by default.** No telemetry, no account, no cloud search; index stays in the OS config dir; zero bytes leave the machine `[source]` `README.md`, `PRIVACY.md:1-27`.
- **You choose what is indexed.** Watched folders + exclusions are yours; hidden files and common build folders skipped by default; credential files (`.pem`, `.key`, `.pfx`, plus default-deny `.*,.ssh/.gnupg/.aws/.kube/.docker/.password-store,*.crt/.cer,.env*`) excluded `[source]` `README.md`, `SECURITY.md:55-59`.
- **Bounded processing.** Per-file time + size limits so one bad file cannot stall the index; untrusted-doc parsing with 8 s timeout + panic isolation; no XXE/DTD; 50 MP / indexed-text / 100 MB ceilings `[source]` `README.md`, `SECURITY.md:10-66`.
- **Read-only agents.** Agent tools cannot change files; `reindex` off unless explicitly enabled; token-budgeted output reads as data, never instructions; UI is text-only (no `dangerouslySetInnerHTML`); `.gitignore` parity default `[source]` `README.md`, `SECURITY.md`, `PRIVACY.md`.
- **Treat the index as sensitive.** It contains file names + extracted text; do not sync it to a shared location `[source]` `README.md`.
- Full threat model: `SECURITY.md`; responsible disclosure via `SECURITY.md` (private report, no public exploit).

## 3. Configuration (`~/.config/kensaku/config.json`)

`[source]` `docs/CONFIG.md:1-46`, `src-tauri/src/config.rs:102-208` (Linux `~/.config/kensaku`, macOS `~/Library/Application Support/kensaku`, Windows `%APPDATA%/kensaku`; `KENSAKU_DATA_DIR` / portable-marker override):

`watched_dirs[]`, `excluded_dirs[]`, `excluded_extensions[]`, `shortcut=Alt+Space`, `max_results=200`, `is_setup_complete=false`, `first_scan_done=false`, `skip_hidden=true`, `semantic_enabled=true`, `semantic_model=static (static|smart|none)`, `semantic_f32_table=false`, `crawl_mode=full (full|balanced|eco)`, `pause_indexing=false`, `mcp_allow_reindex=false`, `ocr_enabled=true`, `ocr_engine=accurate (accurate|indra|tesseract)`, `extractors[]`, `ocr_max_image_bytes=0`, `visual_search_beta_enabled=false`, `content_depth=balanced`, `content_max_file_size_mb=100`, `content_max_text_bytes=4M`, `content_max_semantic_units=48`, `agent_scoped_roots[]`, `include_ignored=false`, `theme=dark`, `aliases[]`, `saved_searches[]`, `pins[]`, `show_thumbnails=true`, `results_view=grid`, `config_version`, `app_mode=launcher`, `start_at_login=false`.

Data-dir helper: `make data-dir`; destructive helpers `make reset` (all data) / `make reset-index` (index only, keep `config.json`) / `make clean` (build outputs) `[source]` `Makefile`.

## 4. Tests and harnesses

- **Corpus generator:** seeded 10k/100k/1M synthetic files (code, prose, CJK, minified, binary, deep nesting, duplicates) `[source]` `ARCHITECTURE.md:564-572`.
- **Golden set:** 50 real queries with human-labelled expected files, versioned in git; gates recall@5 ≥ 0.90, MRR, NDCG@10; `src-tauri/tests/golden_set.rs` + `tests/fixtures/ocr-ui-text/` (numbered UI screenshots + `labels.txt`) `[source]` `ARCHITECTURE.md`, `PLAN.md`.
- **Latency gates in CI** (`criterion` + thresholds): fail on > 20 % regression `[source]` `ARCHITECTURE.md`.
- **Chaos suite:** `kill -9` mid-crawl, disk full, permission flips, clock jumps, watcher overflow, index dir deleted at runtime `[source]` `ARCHITECTURE.md`.
- **Platform matrix:** ext4, APFS (case-insensitive), NTFS; non-UTF-8 names; CJK; emoji; cloud placeholders; 2-core no-AVX2 `[source]` `ARCHITECTURE.md`.
- **24 h soak:** RSS drift, fd leaks, watcher threads, segment counts `[source]` `ARCHITECTURE.md`.
- **240+ Rust tests** run on every push (`make test`) `[source]` `README.md`.
- **Doctor:** `kensaku doctor` / Settings → Doctor surfaces engine status, extractor failures, model packs, watcher/index health `[source]` `src-tauri/src/doctor.rs`, `commands.rs:1426`.

## 5. Status and roadmap (at pin)

Shipping in 1.0.x: desktop app (Win/macOS/Linux, light+dark, grid/list, infinite scroll, thumbnails, hover, context menu), true launcher (tray, summon, memory trim), frecency recents, name/content/semantic/typo search, documents/code/images+CJK, incremental rename/delete tracking, MCP + loopback HTTP + one-click Cursor/Claude setup, `.gitignore`/`.cursorignore` parity, guided setup flow `[source]` `README.md`.

Known limitations at pin: builds not code-signed, auto-updater not wired; OCR defaults to PP-OCRv6 (~6 MB pack) with optional Indra (~27 MB) and Tesseract fallback (Intel Macs → Tesseract); JPEG 2000 / fax / JBIG2 scans not decoded; thumbnails image-only; visual search beta-download only, not in results; Windows best-tested, macOS/Linux need hands `[source]` `README.md`.

Explored next (vote-gated Discussions #36–40): glass theme + density/accents, app search + launch, opt-in internet quick search (off by default, separated), ask-your-files answers (local-first, cloud key opt-in), signed auto-updater `[source]` `README.md`.
