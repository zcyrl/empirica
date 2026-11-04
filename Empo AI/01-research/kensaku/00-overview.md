# Kensaku — overview

**Upstream:** <https://github.com/yjid/kensaku>
**Pinned commit:** `6f964fa9d7b5bc210ae111abe0bbc44610a9093d` (2026-11-03, PR #75 merge) `[source]`
**Version:** `1.0.12` (`package.json`) `[source]`
**Licence:** MIT (`LICENSE`) `[source]`
**Stack:** Rust (`src-tauri/`, edition 2024) + Tauri 2 + React 19 + Vite + Tantivy + SQLite (rusqlite, bundled) `[source]`

`[source]` for everything in this file unless labelled otherwise.

## What it is

Kensaku (検索 = "search") is a **local-first desktop file finder**: filename search in milliseconds plus full text inside documents, code, multilingual text, images via OCR, and meaning via static embeddings — with no account, no telemetry, and no cloud search `[source]` `README.md`.

The pitch in one line: "Search 100,000 file names in about a millisecond, using roughly 12 MB of memory" and "Search inside documents, images, and code too. Nothing leaves your machine" `[source]` `README.md` (short quotation with attribution).

What makes it different from filename tools (Everything, Listary, PowerToys Run) is the **content tiers**: full text in PDF/DOCX/PPTX/XLSX/EPUB/ODT/ODS/ODP/RTF/plain text, 50+ code and data formats, CJK-aware tokenization, OCR text in screenshots, semantic search, natural-language time, and an MCP surface so local AI agents can search the same index `[source]` `README.md`, `docs/ARCHITECTURE.md` §5.

## Product surfaces

| Surface | What it is | Entry point |
| --- | --- | --- |
| Desktop launcher | Hidden-to-tray app, global summon keystroke, grid/list, preview, chips, `/` commands, `@` scopes | `src/App.tsx`, `src-tauri/src/main_window.rs` |
| CLI | `kensaku-cli search/state/mcp/serve/connect` | `cli/`, `src-tauri/src/cli.rs` |
| MCP / HTTP | Stdio MCP server + loopback HTTP/SSE (`kensaku-cli serve`) for agents | `src-tauri/src/agent/mcp.rs`, `agent/http.rs` |
| Daemon | Warm `kensaku-daemon` owning the index; GUI/CLI/MCP are clients with read-only fallback | `cli/src/bin/kensaku-daemon.rs`, `src-tauri/src/daemon.rs` |

The important lesson for Empo is not the launcher chrome. It is the shape: **one warm index process, three client surfaces, four retrieval tiers (name, BM25, folded, semantic), deterministic query compilation, and a read-only agent contract** `[inference]`.

## Design philosophy

`[source]` `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/PRIVACY.md`:

1. **Daemon-first, GUI-as-client.** Index work never competes with webview paint; CLI and MCP reuse the same warm index.
2. **SQLite is truth, arena is speed.** Durable rows in SQLite/WAL; a compact in-memory snapshot for the hot path.
3. **Identity by inode/file_id, never by path.** Renames update one row; content is never re-extracted on a move.
4. **Static embeddings by default, ONNX optional.** Semantic search at ~50 µs/query with a ~7 MB i8 table; a ~35–40 MB "smart" pack is a one-click upgrade.
5. **No ANN until 400k units.** Exact i8 scan is faster and exact at desktop scale; HNSW is spec-only above that.
6. **RRF over score fusion.** BM25 scores are corpus-dependent; `1/(60+rank)` per tier with route weights is robust without calibration data.
7. **Read-only agents.** Five-plus-one tools, token-budgeted, `.gitignore`-aware; only `reindex` writes and it is opt-in plus daemon-only.
8. **Local-only.** No telemetry, no account, no update checks; network happens only on an explicit model/OCR download.

## Key numbers

`[source]` pinned commit:

- **11 query keys**: `type/ext/in/path/modified/size/is/lang/name/content/mode` plus `re:`, `near:`, `visual:`, `-` negation, quoted phrases `[source]` `src-tauri/src/query/parser.rs:165-436`.
- **4 retrieval tiers**: fuzzy name, BM25 (`content`), folded trigram fallback, static-vector semantic; visual is beta and not in results `[source]` `src-tauri/src/search/mod.rs:1248`, `docs/ARCHITECTURE.md` §5, §18.3.
- **8 text format families**: plain/code, CSV/TSV, DOCX, PPTX, XLSX, EPUB, ODT/ODS/ODP, RTF, plus PDF text layer + scanned-PDF OCR + opt-in external extractors `[source]` `src-tauri/src/indexer/extract/`.
- **3 OCR engines**: PP-OCRv6 accurate (~6 MB pack, default), Indra (~27 MB pack, optional deskew + multi-script), Tesseract fallback `[source]` `src-tauri/src/ocr.rs`, `src-tauri/src/ocr_indra/`, `src-tauri/src/indexer/extract/image.rs`.
- **1 static embedding**: `potion-base-8M`, 256-dim, i8-quantized (~7.3 MiB), WordPiece tokenizer, 48-unit cap/file `[source]` `src-tauri/src/embed/table.rs`, `embed/units.rs`.
- **SQLite + Tantivy + i8 vectors**: `nodes/units/usage/meta/visual_units` tables; `node_id/name/content/ext/mtime/size/lang` Tantivy fields; `units.model_id` isolates vector spaces `[source]` `src-tauri/src/indexer/metadata_db.rs:60-192`, `indexer/content.rs:363-391`.

## What Empo should learn from it

| Lesson | Why it matters for Empo |
| --- | --- |
| Separate the warm index from the UI | A student chat must stay fast while indexing runs; Kensaku's daemon split is the pattern. |
| Deterministic intent → grammar → chips | "screenshots from last week" compiles to `type:image modified:<7d` and shows the inference as a removable chip — inspectable, not magic. |
| Exact → folded → semantic, in that order | Tolerant matching only runs when exact results run short; verified against raw text. |
| Content policy is a product decision | 100 MB file ceiling, 4 MB text cap, head+tail for huge files, `pending/ok/skipped/failed` with retries — stated, not silent. |
| OCR before CLIP | Text in screenshots is higher-value and cheaper than visual embeddings; Kensaku ships OCR, keeps vision beta. |
| Token-budgeted, read-only agent tools | `search` (~1,500 tokens, 100-char snippets) + `read_snippet` (32–1,024 tokens) with scope gating is a safe shape to copy. |
| Measure per tier, gate in CI | Fuzzy/BM25/semantic/facet budgets plus a golden set and chaos suite — Empo needs the same before charging. |

## What Empo should not copy

- The full launcher surface (tray, summon key, drag-out, burst groups, version groups). Empo needs one grounded chat, not a Spotlight replacement.
- The local-only single-user filesystem assumptions. Empirica is multi-tenant and Cloudflare-hosted; the retrieval boundary is teacher/course, not `~/Projects`.
- The 25+-file extractor + tokenizer + embed stack on day one. Start with one text pipeline, one OCR path, one embedding.
- The "everything is a local file" identity. Empo's identity is `(teacher_id, course_id, doc_id, chunk_id)` with server-validated citations.

## Continue reading

1. [`01-architecture-and-lifecycle.md`](01-architecture-and-lifecycle.md)
2. [`02-text-extraction.md`](02-text-extraction.md) — how texts are analyzed
3. [`03-image-and-ocr.md`](03-image-and-ocr.md) — how images are analyzed
4. [`04-semantic-visual-and-ranking.md`](04-semantic-visual-and-ranking.md)
5. [`05-query-language-and-intent.md`](05-query-language-and-intent.md)
6. [`06-frontend-launcher.md`](06-frontend-launcher.md)
7. [`07-agent-surface-mcp-cli.md`](07-agent-surface-mcp-cli.md)
8. [`08-storage-index-formats.md`](08-storage-index-formats.md)
9. [`09-perf-privacy-config-tests.md`](09-perf-privacy-config-tests.md)
10. [`10-rea-routing-and-evidence.md`](10-rea-routing-and-evidence.md) — where REA applies
11. [`11-upstream-file-map.md`](11-upstream-file-map.md)
12. [`12-empo-reuse-map.md`](12-empo-reuse-map.md)
