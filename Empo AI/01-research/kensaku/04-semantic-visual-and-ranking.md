# Kensaku — semantic, visual, and ranking

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/embed/` (`model.rs`, `table.rs`, `units.rs`, `queue.rs`, `scanner.rs`, `provider.rs`, `visual.rs`), `src-tauri/src/search/mod.rs`, `search/fuzzy.rs`, `src-tauri/src/indexer/content.rs`, `src-tauri/src/query/router.rs`.

`[source]` unless labelled otherwise.

## 1. Static semantic tier (default-on)

### 1.1 Model identity

- `EMBEDDING_DIM = 256`; `DEFAULT_MODEL_ID = 1` (hashing fallback), `REAL_MODEL_ID = 2` (potion), `SMART_MODEL_ID = 3` (ORT smart pack) `[source]` `embed/model.rs:8-14`.
- Name on load: `potion-base-8M` `[source]` `model.rs:84`. Provider enum `Static | Smart | None` `[source]` `provider.rs:6-13`.
- Artifacts: `model.safetensors` (`[vocab, 256]` matrix) + `tokenizer.json` (BERT WordPiece) + `config.json` `[source]` `embed/table.rs:1-11,47-121`. Loader rejects `dim != 256`, non-2-D matrices, bad headers (`> 64 MB`), non-F32/F16 `[source]` `table.rs:65-95,432-515`. Downloads from `minishlab/potion-base-8M` `[source]` `models.rs:31-50`.

### 1.2 Quantization and cost

- Per-row symmetric quantization: `scale = max_abs/127`, `q = round(v/scale)` `[source]` `table.rs:340-358`.
- Production table `29,528 × 256`: f32 `30,236,672 B (~28.8 MiB)` → i8 `7,559,168 B + 118,112 B` scales (~7.3 MiB) `[source]` `table.rs:763-768`, `BENCHMARKS.md:139`, `ARCHITECTURE.md:196`.
- Query ~50 µs, ~92 % of MiniLM MTEB average, ~50k docs/s embed throughput `[source]` `ARCHITECTURE.md:196`. Debug-measured p50 embed ~1.23 ms with MRR 1.0/1.0 `[source]` `BENCHMARKS.md:139`.
- Embed: token ids (`MAX_TOKENS = 512`) → mean-pool → L2 normalize `[source]` `table.rs:21,149-191`; `embed_to_i8: round(f*127)`; `cosine_similarity_i8 = dot/16129` `[source]` `model.rs:283-308`.

### 1.3 Chunking into units

`[source]` `embed/units.rs:15-92`, spec `ARCHITECTURE.md:200-208`:

- Files ≤ 240 tokens → one doc-level unit (`byte_start=0`, `byte_end=file_size`).
- Longer files → 240-token windows, stride 192 (48 overlap).
- `max_units` default 20 (`MAX_SEMANTIC_UNITS`), `scan_cap = (max-1)*192+240+1` early stop; `set_max_semantic_units()` for config.
- `Unit{node_id, byte_start, byte_end, model_id}`; `retain_model(model_id)` drops stale vectors on model swap.
- Cost deduped by `content_hash`: identical files share one vector computation (and one vector, referenced twice).
- Queue: bounded, resumable cursor in `nodes.indexed_gen`, priority recently-modified first then small files first; hard rules — stop on battery, stop when a query is in flight, stop during fullscreen apps, max 2 threads `[source]` `embed/queue.rs:72-260`, `ARCHITECTURE.md:214-215`. Battery check itself is an unimplemented `TODO` (see `03-image-and-ocr.md` §8).

### 1.4 Retrieval

- `ExactScanner::scan_with_model`: 8-way rayon, optional `allowed: HashSet<node_id>` prefilter, strict `model_id` isolation, `sim > 0.05` prefilter, group-by-node max, `select_nth_unstable` top-k `[source]` `embed/scanner.rs:15-120`.
- Floors in fusion: semantic `0.28` (real table) else `0.12`; visual `0.20`; semantic-only hits below floor dropped `[source]` `search/mod.rs:1164,1208,1352-1356`.
- HNSW above 400k units (`USearch`, `cos`, i8, `M=16`, `efConstruction=200`, `ef=64`, tombstones, rebuild at 15 %) is **spec-only** (`ARCHITECTURE.md:211-212`); the codebase has no `usearch/HNSW` dependency — shipped path is always `ExactScanner` `[inference]` (verified by grep; no code pointer to give, hence inference, not source).

### 1.5 Optional "smart" pack

- `bge-small-en-v1.5` quantized int8 ONNX via `ort` + `fastembed-rs` with **`load-dynamic`** (never static — prebuilt static ORT needs AVX2 and `SIGILL`s older CPUs; dynamic also fixes macOS codesign and Windows DLL swaps) `[source]` `ARCHITECTURE.md:196-198`, `Cargo.toml` (`ort load-dynamic`).
- ~34.7 MB total (`model.onnx` 34,014,426 B + `tokenizer.json` 711,396 B + `config.json` 683 B); single intra-op thread, max 2 parallel workers, batch ≤ 16; ~45–55 MB peak RSS when active, 0 when off/disabled; `model_id = 3` isolated, missing pack falls back to static with explicit reason `[source]` `ARCHITECTURE.md:198-208`.

## 2. Folded (tolerant) tier

Schema: `content_folded` (trigram `NgramTokenizer(3,3,false)`) + stored `content_raw` + fast `ext`/`size` pushdown fields; `CONTENT_SCHEMA_VERSION = 3` `[source]` `indexer/content.rs:46-155,363-391,458-464`.

- Fold map (`fold`): lowercase + `rn→m, vv→w, cl→d, 0→o, 1/l/|→i, 5/$→s, 8→b`, spaces preserved.
- Verify (`verify_folded`): every alnum-split term len ≥ 3 must match — exact substring wins, else per-term edit budget (4–7 chars → 1, 8+ → 2, < 4 → 0) with whole-word exact-fold for 1-char folds, else word-level `edit_distance_within`.
- Runs **only if** candidates < limit and no `near` operator; weight `0.55 × w_bm25`; folded hits always rank after every exact hit as `match_type = ContentFolded`.
- Index growth 1.61× with stored raw text; synthetic 500-doc corpus `p50 = 172 µs / p95 = 262 µs` `[source]` `BENCHMARKS.md:129`, `search/mod.rs:2176-2222` (`nutsmp → donutsmp.net` but not when exact fills the limit).

## 3. Fusion and ranking

Comment: "4-tier RRF Fusion (k=60.0) with dynamic route weights" `[source]` `search/mod.rs:1248`.

- Per tier: `w · 1/(60 + rank)` — fuzzy, BM25, semantic, visual, folded (`w_folded = w_bm25 × 0.55`).
- Route weights `(fuzzy, bm25, semantic, visual)` `[source]` `search/mod.rs:1282-1287`:
  - `NameCode: (1.3, 0.8, 0.8, 0.5)` · `ContentPhrase: (0.8, 1.3, 1.0, 0.6)` · `SemanticSearch: (0.8, 1.0, 1.5, 1.2)` · `VisualSearch: (0.8, 0.6, 1.0, 2.0)` · default `(1.0, 1.0, 1.0, 0.8)`.
- Each tier fans out `limit × 3` (folded: `TopDocs(limit × 2)` then verify).
- Finalize (`finalize_score`) `[source]` `search/mod.rs:1588-1631`, spec `ARCHITECTURE.md:326-332`:

```
score = rrf/max_rrf + 0.20·exact_substring_in_name + 0.15·prefix_in_name
        + 0.10·exp(-age_days/7) + 0.08·log1p(opens)·exp(-last_open/14)
        - 0.10·min(depth/20, 1);  max(0.0)
```

`max_rrf` normalization, depth penalty bounded so relevance dominates, deterministic path tiebreak (no `HashMap` iteration order) `[source]` `search/mod.rs:1457-1460,2278-2311,451-494`.

## 4. `MatchType` (what the badge means)

```rust
FileName | Content | ContentFolded | Semantic | Visual | Both
```

`[source]` `search/mod.rs:19-28`. Resolution: visual-only, semantic-only, `Both` (fuzzy + any other), `Content`, `ContentFolded`, else `FileName` `[source]` `search/mod.rs:1469-1493`. `≈` badge = semantic-only hits `[source]` `ARCHITECTURE.md:389-404`.

## 5. What this means for Empo

- Copy the **tier order** (exact → folded → semantic) and the **verify-folded** rule: tolerant matching must prove itself against raw text, and never outrank an exact hit `[inference]`.
- Copy **RRF with route weights** instead of fusing raw BM25/vector scores — Empo's teacher corpus will have the same score-calibration problem `[inference]`.
- Copy **model-id isolation** (`units.model_id`): an embedding-model swap must never mix vector spaces; the old index keeps serving while the new one fills `[inference]`.
- Do not copy the 240/48/20 numbers blindly; Empo chunks by syllabus section with page/paragraph offsets for citable spans, not fixed token windows `[inference]`. See `12-empo-reuse-map.md`.
