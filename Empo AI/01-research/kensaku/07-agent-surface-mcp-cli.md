# Kensaku — agent surface (MCP + CLI)

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/agent/` (`mcp.rs`, `http.rs`, `mod.rs`, `connect.rs`, `symbols.rs`), `src-tauri/src/cli.rs`, `cli/` (`Cargo.toml`, `src/main.rs`, `src/bin/kensaku-daemon.rs`, `src/bin/kensaku-quick.rs`), `src-tauri/src/commands.rs`; docs `docs/AGENTS.md`, `docs/ARCHITECTURE.md:405-448`.

`[source]` unless labelled otherwise.

## 1. MCP over stdio (primary agent transport)

- Wire: newline JSON-RPC on stdin/stdout; stdout reserved for protocol, logs on stderr; `PROTOCOL_VERSION = 2024-11-05`; JSON-RPC parse/invalid/method/params errors `[source]` `agent/mcp.rs:1-28`.
- Daemon preference: `serve()` pings the daemon; without one opens a read-only `HeadlessIndex`; without either still answers `initialize` (never hard-fails) `[source]` `agent/mcp.rs:40-72`, `agent/mod.rs:348-451`.
- `AgentSession{Daemon, Local, None}` forwards `search/search_page_after/state/health/snippets/find_similar_images/reindex` or opens read-only locally `[source]` `agent/mod.rs:348-451`.

### Tool catalog

`tool_definitions(reindex_enabled, visual_available)` `[source]` `agent/mcp.rs:185-387` (7 default tools; tests assert this count):

| Tool | Contract | Source |
| --- | --- | --- |
| `health_check` | daemon/db/index/model state, pid, watcher, phase → `ok` or a reason (never a tool error) | `mcp.rs:187-195,469-495` |
| `search` | `query*`, `page_size\|limit` 1–50 (def 10), `cursor`, `mode: ranked\|exhaustive`, `path?`, `ext?`, `modified_after?` → path, score, bounded `snippet`, `snippet_truncated`, `next_cursor`, `total`, `as_of` | `mcp.rs:196-245,497-681` |
| `read_snippet` | `path*`, `query?`, `max_tokens` 32–1,024 (def 256) → window + `truncated`, **never whole files** (`max_tokens*4` chars, ¼ context before) | `mcp.rs:246-271,780-839,994-1055` |
| `index_state` | counts, content docs, semantic units, model ids, phase/progress, roots, queue freshness | `mcp.rs:272-280,841-866` |
| `regex_search` | bounded `pattern ≤ 512 B`, no control chars, pre-compiled, literal-fallback snippet | `mcp.rs:281-318,509-551` |
| `find_symbol` | tree-sitter definitions (Rust, Python, JS, TS); `query*`, `language?`, `path?`, `page_size ≤ 50` | `mcp.rs:320-350`, `agent/symbols.rs` |
| `similar_images` | only listed when `visual_available` | `mcp.rs:351-374` |
| `reindex` | only listed when `mcp_allow_reindex=true` **and** daemon-backed | `mcp.rs:375-385,66-72,438-450` |

### Budgets and paging

- `DEFAULT_PAGE_SIZE 10`, `MAX_PAGE_SIZE 50`, `SNIPPET_CHARS 100`, `SEARCH_TOKEN_BUDGET ≈ 1,500` (~6,000 chars), `MAX_OFFSET 10,000` `[source]` `mcp.rs:30-37`.
- Cursor encoding `k1-hex offset` / `k2-hex path` (`encode`), decoded with validation (`decode`); offset past cap → keyset switch (`total_is_lower_bound`) `[source]` `mcp.rs:885-981,656-778`.
- Ranked vs exhaustive is the key distinction: humans get relevance, agents get completeness (cursor-paginated, OOM-safe) `[source]` `ARCHITECTURE.md`.

### Read-only rules

- Only `reindex` writes; `Local → Err(requires daemon)`; HTTP never offers/honors `reindex` `[source]` `mcp.rs:6-10`, `agent/mod.rs:504-514`, `http.rs:422-424`.
- `agent_scoped_roots` restricts results and single-path reads: paths canonicalized (symlinks + `..` resolved, lexical fallback), out-of-scope rejected, `in:"…"` composed with scope `[source]` `agent/mod.rs:518-631,637-706`.
- `.gitignore` / `.cursorignore` parity by default (`include_ignored` opts out) — "agents assume parity and produce garbage context otherwise" (short paraphrase, `ARCHITECTURE.md`) `[source]` `agent/mod.rs`, `ARCHITECTURE.md`.
- Responses are token-budgeted and delimited so file content reads as data, never instructions `[source]` `SECURITY.md`.

One-click connect: `connect <claude-desktop|claude-code|cursor> [--write]` merges config atomically with `.bak` `[source]` `cli.rs:58`, `agent/connect.rs`, `AGENTS.md:174-188`.

## 2. HTTP/SSE (for web-capable MCP clients)

See `01-architecture-and-lifecycle.md` §2.2 for transport; the tool semantics are identical to stdio. `GET /search?q=&limit≤50` and `GET /events` (SSE keepalive) are convenience views over the same `AgentSession` `[source]` `agent/http.rs:453-577`.

## 3. CLI

`USAGE`, exit `0/1/2/3` `[source]` `src-tauri/src/cli.rs:10-30,34-70`:

```bash
kensaku search "docker error" --type png --since 7d --json
kensaku search "resume" --json
kensaku state --json
kensaku index add ~/Projects
kensaku doctor
kensaku mcp            # stdio MCP server
kensaku-cli serve       # loopback HTTP (see above)
```

- `search "<query>" [--json][--limit N][--exhaustive][--path P][--ext E][--since 7d]` → `compose_query` builds `in:/ext:/modified:/mode:exhaustive`; default `path<TAB>score<TAB>snippet`, `--json` full `SearchResponse` `[source]` `cli.rs:72-227`, `AGENTS.md:131-141`.
- `state [--json]` → files/dirs/content docs/semantic units/index bytes/units model/active model/roots/last reconcile `[source]` `cli.rs:229-312`.
- `mcp` → `mcp::serve()`; `serve [--port N]` → `http::serve`; `connect` → one-click installer `[source]` `cli.rs:50-58,314-339`.
- Doc-only `find --name/--in` (`ARCHITECTURE.md:411`) is **not** in shipped `USAGE`; `/ask` ("Ask about this folder", CLI/GUI only, Ollama-backed) is documented in `AGENTS.md:189-193` without a matching `cli.rs` branch — treat as planned, not shipped `[inference]`.

## 4. Tauri commands (GUI backend)

`#[tauri::command]` selection `[source]` `src-tauri/src/commands.rs`:

- `search(seq,sort,offset)`, `legacy_search`; `get_snippets(paths ≤ 50, query)`; `get_indexing_status`; `get_stats → stats_for` (p50/p95/p99, files/dirs/content/semantic/vector bytes/queue/watcher/model).
- `get_file_preview` (dir/image/pdf/doc/presentation/sheet/text/binary), `get_thumbnail`, `get_file_details`, `read_file_content`, `open_file` (records `usage`), `open_folder`.
- `find_duplicates` (content/burst/image), `find_similar_images` (beta-gated).
- `execute_command` (`/reindex/doctor/model/add folder/dupes/settings`); `rebuild_index` (daemon-running → `Err`, must stop daemon).
- Setup/config: `get_config/save_config`, `is_setup_complete/is_setup_configured/run_setup_again/complete_setup`, `get_home_data` (recent-12 by `max(last_open,modified)`), `toggle_pin`, `get_scope_suggestions`, `get_suggested_directories`, `validate_directory`.
- AI/settings: `set_theme`, `hide_window`, `remember_query/last_query`, `reset_all` (`.reset-requested` + restart), `get_reset_pending`, `get/set_autostart` (dev refuses), `run_doctor`, `agent_connect_*`.
- Daemon RPC (`kensaku-daemon.rs:241-428`) mirrors most of the above.

## 5. What this means for Empo

- Copy the **ranked/exhaustive split**, the **cursor contract** (`next_cursor/total/as_of`), and the **`read_snippet` window rule** (never whole files) — a homework-coach agent needs the same paged, citable reads `[inference]`.
- Copy **scope gating + ignore parity** as tenant gating + course scoping: every tool call resolves `(teacher, course)` before touching the index `[inference]`.
- Copy **`/ask` placement** (CLI/GUI only, never on the HTTP transport): Empo's answer-generation endpoint must live behind entitlement + quota, not beside the search endpoint `[inference]`.
