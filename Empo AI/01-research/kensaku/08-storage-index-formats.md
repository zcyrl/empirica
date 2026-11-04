# Kensaku — storage and index formats

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/indexer/metadata_db.rs`, `src-tauri/src/indexer/content.rs`, `src-tauri/src/embed/units.rs`, `src-tauri/src/indexer/metadata.rs`, `src-tauri/src/indexer/arena.rs`, `src-tauri/src/indexer/mod.rs`.

`[source]` unless labelled otherwise.

## 1. SQLite — durable truth (WAL)

Pragmas: `WAL / NORMAL / foreign_keys=ON / mmap_size=256 MB / journal_size=64 MB` `[source]` `metadata_db.rs:60-66`. Spec `ARCHITECTURE.md:86` says `mmap_size=512 MB` — **code (256 MB) is authoritative** `[inference]`.

```sql
-- shipped DDL (metadata_db.rs:67-99,106-181)
nodes(id, path TEXT UNIQUE, name, extension, size, modified,
      is_dir, created_gen, dev, ino,
      indexed_gen, content_hash,
      width/height/phash/burst/look/text_sig,
      content_pending, vec)
units(id, node_id → nodes CASCADE, byte_start, byte_end, model_id, vec BLOB)
usage(path PK, opens, last_open)
meta(key, value)  -- schema_version, model_id=1, embedding_dim=256, image_hash_version=2
visual_units(node_id PK, model_id, dhash, vec)
```

- Indexes: `nodes_path`, `nodes_burst/phash`, `nodes_dev_ino`, `idx_nodes_unembedded WHERE indexed_gen=0` `[source]` `metadata_db.rs:79,129-130,155-168`.
- Spec-only (not in shipped DDL): `roots(id, path BLOB UNIQUE, mode, added_at)` and the richer `nodes(parent,name_fold,kind,ext,mtime_ns/ctime_ns,file_id,flags,extract_state/attempts/error)` with `nodes_parent/ident/path` indexes `[source]` `ARCHITECTURE.md:88-117` — the shipped schema is flatter (path-keyed, `dev/ino` for identity).
- Ops: `open/open_in_dir/open_at`, `begin/commit`, `upsert RETURNING id`, `remove`, `rename_prefix` (transactional), `clear/count/vector_bytes/count_unembedded`, `checkpoint_passive`, `compact_if_bloated` (`VACUUM` when > 1,000 pages and > 20 % free) `[source]` `metadata_db.rs:20-56,194-477`.
- Image/burst helpers: `image_paths_missing_burst`, `detach_burst`, 10-min-window `assign_burst_for_path`, `burst_duplicate_groups`, `load_bursts`, `mark_images_pending` `[source]` `metadata_db.rs:841-1253`.
- `image_hash_version=2` bump invalidates stored `phash` values `[source]` `metadata_db.rs:132-152`.

## 2. In-memory snapshot — hot path

Spec struct (struct-of-arrays, one allocation each, no per-entry `PathBuf`/`String`) `[source]` `ARCHITECTURE.md:140-162`:

```rust
struct Snapshot {
    names: Vec<u8>, name_off: Vec<u32>, parent: Vec<u32>,
    first_child: Vec<u32>, next_sibling: Vec<u32>,
    kind_ext: Vec<u32>, size: Vec<u64>, mtime: Vec<u64>,
    char_bloom: Vec<u64>, id_map: HashMap<u32,u32>,
}
```

- ~64 bytes/file → ~64 MB per 1M files (vs several hundred MB with `PathBuf`).
- `char_bloom` prefilter: query charset AND-ed per entry; rejects 80–95 % before matching.
- Folder scope = DFS over child lists, cached per `(dir_id, generation)`; targeted scopes visit hundreds of nodes, not millions.
- Mutations go to a small delta buffer, merged at idle; full rebuild ~300 ms per 1M (schema-change only).
- Runtime owner: `IndexerManager{metadata, content_index, unit_store, visual_store, embedding_queue, query_in_flight, config, crawl_start, last_reconcile, watcher_ok}` with `IndexerManager::new_readonly()` (no writer/watcher, read-only Tantivy, `Daemon-backed` status) `[source]` `indexer/mod.rs:1-30,259-277,400-457`.

## 3. Tantivy — content tier

Schema marker `content.schema` v3 automates legacy migration (old index preserved as `index.legacy-*`, full content re-extraction queued) `[source]` `ARCHITECTURE.md`, `content.rs:363-368`.

| Field | Type | Purpose |
| --- | --- | --- |
| `node_id` | u64, fast, indexed | delete-by-term, join to metadata |
| `name` | text (code tokenizer) | filename relevance |
| `content` | text (code + CJK), **not stored** | BM25 |
| `content_folded` | trigram (3,3), not default-indexed alone | tolerant fallback (see `04-semantic-visual-and-ranking.md` §2) |
| `content_raw` | stored, not indexed | folded-candidate verification |
| `ext` | lowercase indexed `STRING` + fast | `ext:` pushdown (`Must` before top-k) |
| `size` | fast u64 | `size:` pushdown |
| `mtime` | u64, fast | `modified:` range |
| `lang` | u8, fast | `lang:` filter |

`[source]` `indexer/content.rs:46-155,363-464,609-620,868-984`. Never `QueryParser` — `Query` objects are built from the AST (no OR-by-default). Commit policy: debounce 2 s or 2,000 docs; 16 MB writer arena; `wait_merging_threads() + garbage_collect_files()` at idle, weekly force-merge. Snippets never read a file inside the query — fetched after ranking, in the blocking pool, for visible rows only, behind a small LRU.

Format decision: the 1M-doc benchmark rejected SQLite FTS5 trigram (918 MB, 258 ms broad BM25) and a sidecar — keep Tantivy + the folded field `[source]` `ARCHITECTURE.md`.

## 4. Vectors — semantic tier

- `units` rows carry `(node_id, byte_start, byte_end, model_id, vec BLOB)`; `load_units_into/load_all_units/insert/delete_for_nodes/reset_semantic_index` `[source]` `metadata_db.rs:517-761`, `embed/units.rs`.
- `model_id` per index (`meta.model_id`); changing the model never mixes spaces — old index keeps serving while the new one fills; `retain_model()` drops stale rows `[source]` `ARCHITECTURE.md`, `units.rs:171-194`.
- ≤ 400k units: exact scan over memory-mapped `Vec<i8>` (256 B/unit → 100 MB at 400k), 8-way parallel, < 2 ms; > 400k HNSW is spec-only (see `04-…` §1.4) `[source]` `ARCHITECTURE.md:211-212`.

## 5. Thumbnails and hashes

- `<config>/kensaku/thumbs/` served over Tauri `assetProtocol`; 240 px JPEGs (see `03-image-and-ocr.md` §2); 64-bit dHash sidecar per image used for burst grouping and `/dupes` without full decodes `[source]` `tauri.conf.json:16-25`, `image.rs:679-727`.

## 6. What this means for Empo

- Copy the **three-store split** (durable SQL + BM25 + vectors) and the **model-id isolation** rule; Empo's split is D1 (entitlements/usage) + Postgres/`pgvector` (chunks/embeddings) + R2 (originals) `[inference]`.
- Copy **fast-field pushdown** (`ext/size/mtime` as `Must` before top-k): teacher/course filters must prune before scoring, not after `[inference]`.
- Do not copy path-keyed `nodes.path UNIQUE`; Empo keys by `(teacher_id, course_id, doc_id, chunk_id)` with per-teacher namespaces so one teacher's material can never answer another teacher's student `[inference]`.
