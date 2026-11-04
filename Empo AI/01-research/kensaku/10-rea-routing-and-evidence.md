# Kensaku — REA routing and evidence

**Upstream REA:** <https://github.com/morluto/rea> — dossier pins `b912ec1` (v6.8.0, MIT); observed latest at analysis date 2026-11-03 is `c3647ad` (fix `objdump` identity, 2026-11-04) `[source]` local clone + `SKILL.md` metadata `version: "59"` `[runtime]` (command `git log --oneline -3` in `/tmp/opencode/rea`, 2026-11-03).
**Method:** `.agents/skills/reverse-engineer-anything/SKILL.md` — "Skip REA for ordinary source-repository architecture analysis" (short quotation with attribution) `[source]`.

`[source]` / `[runtime]` / `[inference]` / `[unknown]` labels follow `01-research/method.md`.

## 1. Routing decision (where REA is and is not used)

Kensaku at `6f964fa` is a **complete source repository** (Rust + React + docs + tests). Per REA's own skill, ordinary architecture analysis uses normal repository tools; REA readiness/provider commands are not run for that case `[source]` `SKILL.md` (route-the-target-first section) and `01-research/rea/02-empo-workflow.md`.

| Question | Use REA? | Why | Evidence so far |
| --- | --- | --- | --- |
| How does the text/OCR/semantic pipeline work? | **No** | Complete source; read the code | Done in `02-…`, `03-…`, `04-…` with file:line pointers `[source]` |
| How does the query/Bundle rank? | **No** | Source + unit tests | Done in `04-…`, `05-…` `[source]` |
| What does the shipped installer do on first run (tray, summon key, TCC prompts, SmartScreen/Gatekeeper)? | **Yes, if run** | Shipped artifact + OS behaviour; source cannot prove it | `[unknown]` — no runtime pass yet |
| What is inside the shipped bundle (ASAR-less Tauri: webview assets, sidecar daemon, ONNX packs)? | **Yes, if run** | Package member inventory | `[unknown]` — `analyze_javascript_application` / `open_binary` + `inspect_artifact` on the built `.AppImage/.dmg/.msi` |
| What does the running app send over loopback HTTP/SSE (`kensaku-cli serve`)? | **Yes, if run** | Runtime network behaviour | `[unknown]` — `capture_browser_scenario` / `inspect_web_network_capture` on `127.0.0.1:8765` |
| What is in the on-disk index (`metadata.db`, Tantivy segments, `thumbs/`)? | **Yes, if authorized** | Local artifact the user owns | `[unknown]` — inspect owned `~/.config/kensaku/` with SQLite + bundle tools |
| Does the tray-hidden WebKit helper tree meet the memory target per OS? | **Yes, if run** | Live process behaviour (`PLAN.md` §1.1 explicitly lists per-OS WebKit processes) | `[unknown]` — process-tree RSS recipe, not source |

No REA provider commands were run for this dossier: installing the skill supplies instructions but does not register the MCP server or engines, and the target was source-complete `[source]` `SKILL.md` (connect-only-when-needed) `[inference]`.

## 2. What a runtime pass would look like (checklist, not results)

Before any investigation (per `01-research/rea/02-empo-workflow.md`):

1. Write the question as a checklist (example: does the OCR gate block Start before a pack download? what is hidden RSS on Win 11 vs Linux? what does `GET /health` return with a bad bearer?).
2. Define the target: bundle version + hash, OS/webview version, account type (local, no account), date.
3. Confirm authorization: own build / own install; for a public competitor, a legitimate free account within its terms.
4. Decide the evidence: screenshot, HAR entry, console log, bundle hash, SQL row, process RSS.
5. Check existing evidence first (this dossier's source notes answer the logic questions; do not re-prove them at runtime).

During: smallest tool first (`analyze_javascript_application` for the Tauri frontend tree without MCP; `list_browser_targets` → `capture_browser_scenario` for web behaviour; `inspect_web_network_capture` for a saved HAR); summary-first paging; record action + observation separately from inference; diagnose blockers (registration, provider, policy, timeout) before retrying `[source]` `SKILL.md`, `01-research/rea/02-empo-workflow.md`.

After: fill the ledger below; link (don't paste) evidence bundles; file unresolved questions in `03-delivery/risks-decisions-open-questions.md`; keep bundles outside the repo; never ship another vendor's code/prompts/assets.

## 3. Evidence ledger (Kensaku source pass — the REA-compatible record)

| # | Target + version | Action / request | Observation | Evidence location | Inference | Unknown |
| --- | --- | --- | --- | --- | --- | --- |
| K-01 | `yjid/kensaku` `6f964fa` source | Read `extract/mod.rs:109-179` + `text.rs` + `delimited.rs` + `office.rs` + `pdf.rs` + `external.rs` | Magic-first sniffing; per-format caps; row-atomic CSV; head+tail only for plain text | `02-text-extraction.md` §§1–8 | Text pipeline is deterministic and bounded; safe to spec from | Visual-quality of rendering (needs running app) |
| K-02 | same | Read `extract/image.rs` + `ocr.rs` + `ocr_indra/` + `embed/visual.rs` | 8 raster exts; 50 MP cap; 240 px thumbs; accurate→tesseract ladder; Indra deskew+routing; visual beta-off | `03-image-and-ocr.md` §§1–8 | OCR-before-vision is the right order for Empo | EXIF rotation; real OCR accuracy on teacher scans |
| K-03 | same | Read `embed/table.rs` + `units.rs` + `scanner.rs` + `search/mod.rs` fusion | potion-8M 256-d i8 (~7.3 MiB); 240/48/20 chunking; exact scan; RRF(k=60)+route weights; `ContentFolded` after exact | `04-semantic-visual-and-ranking.md` §§1–4 | RRF + verify-folded ports directly to Empo | HNSW > 400k (spec-only); NDCG on Empirica material |
| K-04 | same | Read `query/` + `USAGE.md` | 11 keys + `re/near/visual`; deterministic intent → chips; 7-route router | `05-query-language-and-intent.md` §§1–5 | Chip contract + bypass rule ports directly | Intent precision on Arabic/learner phrasing |
| K-05 | same | Read `mcp.rs` + `http.rs` + `cli.rs` + `AGENTS.md` | 7 default tools; token budgets; cursor paging; read-only + scope gating | `07-agent-surface-mcp-cli.md` §§1–3 | `search`/`read_snippet`/`index_state` shape ports to Empo | MCP round-trip from Empirica clients |
| K-06 | same | Read `ARCHITECTURE.md` + `daemon.rs` + `kensaku-daemon.rs` | Daemon-first; socket+token; loopback HTTP; dual-mode fallback | `01-architecture-and-lifecycle.md` §§1–2 | Warm-service + thin-proxy ports; socket does not | Daemon packaging; hidden-RSS per OS |
| K-07 | `morluto/rea` `b912ec1`→`c3647ad` | Read `SKILL.md` route + connect sections + `docs/` index | Source repos skip REA; ASAR/JS → `analyze_javascript_application`; archives → `open_binary`+`inspect_artifact`; JS-tree CLI fallback needs no MCP | This file §1–2 | Routing above is correct; runtime pass is future work | Provider availability on the pilot machine |

Each row keeps evidence (file:line pointers in the linked note) separate from inference and names the residual unknown `[source]` method per `docs/evidence-workflows.md` and `01-research/rea/03-evidence-ledger.md`.

## 4. Concrete REA follow-ups (only when a shipped question blocks Empo)

1. **Bundle inventory.** `open_binary` on the built Kensaku bundle → `inspect_artifact` (summary first): what ships (webview assets, daemon sidecar, ONNX packs), sizes, hashes. Answers: what would an Empo desktop bridge need to ship? `[unknown]`
2. **Frontend behaviour.** `analyze_javascript_application` on the built frontend tree (CLI fallback `npx -y rea-agents@latest analyze-javascript-application /absolute/path/to/app --json` needs no MCP) + `capture_browser_scenario` for summon/hide/blur, chips, preview, `/dupes`. Answers: which launcher interactions are worth copying into the Empo app? `[unknown]`
3. **Loopback API.** `inspect_web_network_capture` on a `kensaku-cli serve` session (own machine): request/response shapes, token handling, budgets on the wire. Answers: what does a safe local AI bridge look like on the wire? `[unknown]`
4. **Index forensics (own data only).** SQLite + segment inspection of `~/.config/kensaku/` after indexing teacher-like PDFs: row counts, `extract_state` distribution, folded-tier growth, vector bytes. Answers: what are honest per-file cost numbers for Empo's billing model? `[unknown]`

None of these is needed to write the Empo blueprint; all of them are needed before claiming "this is how the market behaves" or copying wire/bundle details.
