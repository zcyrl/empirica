# Kensaku — architecture and lifecycle

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Map:** `docs/ARCHITECTURE.md` §§3–4, 6–7, 9–13, 18.4; `src-tauri/src/daemon.rs`; `cli/src/bin/kensaku-daemon.rs`; `src-tauri/src/indexer/mod.rs`.

`[source]` unless labelled otherwise.

## 1. Two binaries, one core idea

Kensaku is split into a **warm daemon** and **thin clients** `[source]` `docs/ARCHITECTURE.md:46-80`:

```
GUI ─┐
CLI ─┼─► kensaku-daemon (Unix socket / Windows named pipe, 0600 + token)
MCP ─┘        ├── indexer + watcher + embed queue
              └── query planner + snippets
```

- Rationale: "The GUI becomes a client — index work never competes with webview paint" (short quotation, `ARCHITECTURE.md:76`). Building the daemon first makes CLI/MCP possible without a rewrite `[inference]`.
- Current state (v1.0): GUI connects to the daemon for search, snippets, status, config, home, duplicates, scopes, pins; it keeps a read-only `IndexerManager` only as fallback when the daemon is absent `[source]` `ARCHITECTURE.md:78-80`, `src-tauri/src/indexer/mod.rs:400-457`.

## 2. Transport and lifecycle

### 2.1 Primary IPC: local socket / named pipe

- Socket path: `XDG_RUNTIME_DIR/kensaku.sock` else `<config>/kensaku.sock` `[source]` `src-tauri/src/daemon.rs:14-20`.
- Name mapping: `GenericFilePath::to_fs_name` (Unix) vs namespaced `kensaku` (Windows) `[source]` `src-tauri/src/daemon.rs:33-43`, `cli/src/bin/kensaku-daemon.rs:12-30`.
- Wire: newline-delimited JSON-RPC 2.0; each request injects `token + protocol_version` (`PROTOCOL_VERSION=1`); 30 s timeout; `KENSAKU_NO_DAEMON` bypasses `[source]` `src-tauri/src/daemon.rs:1-6,12,45-81`.
- Auth: daemon checks every request; `-32001` bad token, `-32002` version mismatch `[source]` `src-tauri/src/daemon.rs:87-106`, `cli/src/bin/kensaku-daemon.rs:230-239`.
- Secrets: `daemon.token` under config dir, `0600` on Unix; generated as `pid-nanos` hex `[source]` `src-tauri/src/daemon.rs:22-31`, `cli/src/bin/kensaku-daemon.rs:36-55,52-53`.
- Lifecycle: single-instance `kensaku.lock` (`try_lock_exclusive`), stale-socket unlink, `0600` socket perms, `daemon.pid` file, `SIGTERM/SIGINT` unlink `[source]` `cli/src/bin/kensaku-daemon.rs:57-114,128-179`.
- Auto-spawn: `DaemonClient::ensure()` looks beside `current_exe`, in `PATH`, then `target/{debug,release}/kensaku-daemon` `[source]` `src-tauri/src/daemon.rs:131-163`.

### 2.2 Loopback HTTP/SSE (for web-capable MCP clients)

Shipped as `kensaku-cli serve`: `127.0.0.1`-only, bearer token, read-only; `/ask` is never exposed here `[source]` `docs/ARCHITECTURE.md:425-428,731-735`, `src-tauri/src/agent/http.rs:1-30`.

- Token: `<config>/http.token`, `0600`; port default `8765` (`--port` override) `[source]` `src-tauri/src/agent/http.rs:86-107,48,579-599`.
- Server: binds `127.0.0.1`, max 16 conns (else `503 busy`), per-conn thread, 30 s timeouts, one-request-one-response-close `[source]` `src-tauri/src/agent/http.rs:140-197,42-43`.
- Double loopback check on `peer_addr.is_loopback`; `401` on bad `Authorization: Bearer` `[source]` `src-tauri/src/agent/http.rs:199-241,242-375`.
- Routes: `POST /mcp` (Streamable HTTP, JSON or `Accept:text/event-stream` single `event:message` frame; `202` for notifications; `400` parse error), `GET /mcp → 405`, `GET /health`, `GET /search?q=&limit≤50`, `GET /events` SSE keepalive 15 s/300 s `[source]` `src-tauri/src/agent/http.rs:15-26,357-374,406-451,453-502,565-577`.
- Limits: `MAX_BODY 1 MB`, `MAX_CONCURRENT 16` `[source]` `src-tauri/src/agent/http.rs:41-42`.

## 3. Freshness and correctness model

The section that makes the speed claims hold `[source]` `docs/ARCHITECTURE.md:336-370`:

1. **Identity, not paths.** Every node is keyed by `(dev, ino)` / `file_id`. A rename updates one row; content is never re-extracted on a move.
2. **Three generations.** `meta_gen` (metadata), `content_gen` (BM25), `vector_gen`. Every response carries all three plus `as_of` timestamps.
3. **Search first, reconcile after.** Startup loads the durable snapshot and is searchable in < 400 ms; a background stat-only reconcile (`jwalk` without reads; ~20–40 s for 1M files warm) patches gaps. Until then the UI shows `index Ns old`.
4. **Watcher is a hint, not the truth.** Per-path 150 ms coalescing; `IN_Q_OVERFLOW` / FSEvents `MustScanSubDirs` / Windows buffer overflow → scoped rescan; watch failure → poll mode (30 s) with banner.
5. **Reconcile-on-resume.** After sleep, replay from the last event cursor; invalid cursor (USN rollover) → full rescan.
6. **Repair pass** every 6 h or on boot: random 1 % sample by `(size, mtime)`; mismatch → re-extract. Full integrity check is manual.
7. **Content diff rule:** re-extract only if `(size, mtime_ns, ino)` changed or `content_hash` mismatches after a settle re-read. `chmod`/`atime`-only events never trigger work.
8. **Junk filter:** `.swp`, `4913`, `~$*.docx`, `.git/index.lock`, `*.tmp`, `.DS_Store`, `.goutputstream-*` filtered before any work.
9. **Deletes are tombstoned**, purged in batches at idle (Tantivy delete-by-term, vector tombstone, SQLite delete).
10. **Crash safety:** SQLite WAL + Tantivy crash recovery; `kill -9` mid-crawl leaves resumable `pending` state, never presented as indexed.

## 4. Index tiers at a glance

| Tier | Store | Budget (warm) | Purpose |
| --- | --- | --- | --- |
| Metadata | In-memory snapshot (SoA arena) | 2–4 ms | Filename search, scoping, filters, dedupe |
| Content | Tantivy BM25, batched commits | 1–3 ms | Full-text relevance |
| Folded | Trigram `content_folded` + raw verify | only on shortfall | OCR look-alikes, partial words |
| Semantic | Memory-mapped i8 vectors, exact scan | 0.5–2 ms | Meaning ("the PDF about indexing") |
| Visual | Beta, not in results | — | Future fourth tier (see `04-semantic-visual-and-ranking.md`) |

Detail: `docs/ARCHITECTURE.md:164-276`; snapshot struct: `docs/ARCHITECTURE.md:140-162` (~64 bytes/file → ~64 MB per 1M).

## 5. Query pipeline

```
input ──► Lexer ──► AST ──► Router ──► Planner ──► Executors ──► RRF ──► Rank ──► Snip ──► IPC
         (0.02ms)          (0ms)        (0.05ms)    ┌ fuzzy  2–4ms │  0.1ms   0.2ms   5–20ms
                                                   │ BM25   1–3ms │         (visible rows only,
                                                   └ vector 0.5–2ms        post-paint)
```

`[source]` `docs/ARCHITECTURE.md:278-284`. Rules: one `Arc<Snapshot>` + one Tantivy `Searcher` per query (consistent snapshot, no write locks); per-stage time budget with `partial:true` fallback; monotonic `seq` cancels stale scans (`AtomicBool` checked every 1k iterations); `mode:exhaustive` streams pages with total `[source]` `docs/ARCHITECTURE.md:336-344`.

## 6. What this means for Empo

- Borrow the **daemon/client split** as an idea (warm Python service + thin Pages Functions proxy), not the socket protocol — Empo's boundary is HTTP with signed tokens, not a local socket `[inference]`.
- Borrow **search-first-then-reconcile** for teacher uploads: index synchronously enough to answer, backfill embeddings/OCR at idle `[inference]`.
- Borrow **identity-by-inode** as **identity-by-(teacher,course,doc,chunk)**: rename/move must never duplicate vectors or break citations `[inference]`.
- Do not borrow the single-user local trust model. Every Empo turn must re-check `(teacher_id, course_id, entitlement)` server-side `[inference]`.
