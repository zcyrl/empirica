# Upstream references and licences

This dossier summarises two upstream projects. It does not copy their code.

## DeepTutor

| Field | Value |
| --- | --- |
| Repository | <https://github.com/HKUDS/DeepTutor> |
| Pinned commit | `f7aed0744c36c5afef16a4261c31ebee1208cac2` |
| Version | v1.7.1 |
| Licence | Apache-2.0 |
| Language | Python 3.11–3.14, TypeScript/Next.js |
| Paper | <https://arxiv.org/abs/2604.26962> |
| Docs | <https://deeptutor.info> |

### Key files referenced

| Path | Why |
| --- | --- |
| `AGENTS.md` | The architecture map and the tool/capability rules. |
| `README.md` | Product map, feature list, deployment, multi-user. |
| `pyproject.toml` | Python versions, optional dependencies, packaging. |
| `deeptutor/core/context.py` | `UnifiedContext`. |
| `deeptutor/core/tool_protocol.py` | `BaseTool`, `ToolDefinition`, `ToolResult`. |
| `deeptutor/core/capability_protocol.py` | `TurnCapability`, `CapabilityManifest`. |
| `deeptutor/core/stream.py` | `StreamEvent`, `StreamEventType`. |
| `deeptutor/runtime/orchestrator.py` | `ChatOrchestrator`. |
| `deeptutor/runtime/turn_engine.py` | `TurnEngine`. |
| `deeptutor/app/service.py` | `TurnApplicationService`. |
| `deeptutor/app/facade.py` | `DeepTutorApp` SDK facade. |
| `deeptutor/agents/loop/agent_loop.py` | The single agent loop. |
| `deeptutor/agents/loop/pipeline.py` | Loop host, budgets, tool composition. |
| `deeptutor/agents/chat/prompts/en/agentic_chat.yaml` | Chat prompt pack. |
| `deeptutor/agents/question/pipeline.py` | Explore → plan → quiz. |
| `deeptutor/agents/research/pipeline.py` | Rephrase → decompose → research → report. |
| `deeptutor/services/rag/factory.py` | RAG engine selection. |
| `deeptutor/services/rag/smart_retriever.py` | Query variants + aggregation. |
| `deeptutor/services/memory/paths.py` | L1/L2/L3 layout. |
| `deeptutor/services/memory/store.py` | Memory facade. |
| `deeptutor/services/session/sqlite_store.py` | Session/turn/event schema. |
| `deeptutor/services/llm/usage_ledger.py` | Content-free usage ledger. |
| `deeptutor/api/routers/unified_ws.py` | WebSocket protocol. |
| `deeptutor/multi_user/models.py` | Roles and scopes. |
| `deeptutor/multi_user/identity.py` | File-backed users and first-admin rule. |
| `deeptutor/modules/catalog.py` | Manifest validation. |
| `web/app/` | Next.js route map. |
| `web/features/chat/` | Chat runtime provider/state adapter. |

### What we used

Facts and architecture. The summaries are original. Short phrases (for example
"agent-native", "tool/capability") are used descriptively, not as copied
marketing text.

### If Empo vendors DeepTutor code

1. Keep the Apache-2.0 licence text.
2. Add a `NOTICE` / `THIRD_PARTY_NOTICES` entry with the upstream URL and commit.
3. Mark modified files.
4. Do not relicense the combined work in a way that violates Apache-2.0.
5. Review the `THIRD_PARTY_NOTICES.md` of the upstream for its dependencies.
6. Keep the upstream commit pinned and document the fork point.

## REA

| Field | Value |
| --- | --- |
| Repository | <https://github.com/morluto/rea> |
| Pinned commit | `b912ec184ca2ecbd5b59d046187be5b4a59ca3c1` |
| Version | 6.8.0 |
| Licence | MIT |
| Website | <https://rea.tools> |
| npm | `rea-agents` |

### Key files referenced

| Path | Why |
| --- | --- |
| `.agents/skills/reverse-engineer-anything/SKILL.md` | The method, target routing, evidence rules. |
| `README.md` | Capabilities, setup, showcases, limits. |
| `AGENTS.md` | Contributor rules; evidence/ownership principles. |
| `docs/architecture.mermaid` | Layer ownership and dependency paths. |
| `docs/evidence-workflows.md` | Evidence composition and unknowns. |
| `docs/browser-observation.md` | Browser targets and capture. |
| `docs/javascript-application-workflows.md` | JS/Electron analysis. |
| `docs/cli.md` | CLI commands and provider selection. |
| `DISCLAIMER.md` | Responsible-use guidance. |

### What we used

The **method**: route the target, summary-first, evidence vs inference,
checklist-driven investigations, a finding ledger, and explicit unknowns.

### What we did not do

- We did not run REA against DeepTutor. DeepTutor is a complete source repo;
  REA's own skill says to skip it for that case.
- We did not run a competitor analysis.
- We did not copy REA code or skill text beyond short, attributed descriptions.

### If Empo uses REA

- Install it as a local tool; do not add it as a runtime dependency of Empo.
- Use it only on targets you own or are authorized to inspect.
- Keep evidence outside the repo if it contains sensitive data.
- Follow the upstream disclaimer and the laws that apply to you.

## Kensaku

| Field | Value |
| --- | --- |
| Repository | <https://github.com/yjid/kensaku> |
| Pinned commit | `6f964fa9d7b5bc210ae111abe0bbc44610a9093d` |
| Version | v1.0.12 |
| Licence | MIT |
| Language | Rust (edition 2024) + TypeScript/React 19 + Tauri 2 |

### Key files referenced

| Path | Why |
| --- | --- |
| `docs/ARCHITECTURE.md` | Daemon split, data model, tiers, pipeline, budgets, setup state machine. |
| `docs/USAGE.md` | Query grammar, facets, commands. |
| `docs/LANGUAGES.md` | CJK tokenizer, multilingual and OCR engine claims. |
| `docs/EXTRACTORS.md` | External extractor contract. |
| `docs/CONFIG.md` | Every `config.json` key and default. |
| `docs/BENCHMARKS.md` | Harnesses and measured numbers. |
| `docs/AGENTS.md` | MCP budgets, ignore parity, `/ask` placement. |
| `SECURITY.md`, `docs/PRIVACY.md` | Threat model and local-first guarantees. |
| `src-tauri/src/indexer/extract/` | Per-format text/image extraction (`mod/text/delimited/office/pdf/pdf_image/image/external`). |
| `src-tauri/src/indexer/tokenizer.rs` | CJK unigram+bigram tokenizer. |
| `src-tauri/src/indexer/content.rs` | Tantivy schema, fold/verify, snippet path. |
| `src-tauri/src/search/mod.rs` | RRF fusion, `MatchType`, `Facets`, budgets. |
| `src-tauri/src/query/` | Lexer, AST, parser, intent compiler, router, scope trie. |
| `src-tauri/src/embed/` | Static potion table, units, queue, scanner, visual beta. |
| `src-tauri/src/ocr.rs`, `src-tauri/src/ocr_indra/` | Engine ladder, packs, deskew, script routing. |
| `src-tauri/src/indexer/metadata_db.rs` | Shipped SQLite DDL and burst helpers. |
| `src-tauri/src/agent/mcp.rs`, `http.rs`, `mod.rs` | MCP/HTTP tool contracts, budgets, scope gating. |
| `src-tauri/src/daemon.rs`, `cli/src/bin/kensaku-daemon.rs` | Socket transport, token auth, auto-spawn, lifecycle. |

### What we used

Facts and architecture for the `01-research/kensaku/` notes. The summaries are original. Short phrases (for example "daemon-first", "search first, reconcile after", "exact → folded → semantic") are used descriptively, not as copied text.

### What we did not do

- We did not run the shipped bundle, the daemon, or OCR packs at runtime. Those are `[unknown]` runtime questions routed to REA in `01-research/kensaku/10-rea-routing-and-evidence.md`.
- We did not copy Kensaku code, prompts, screenshots, or fixtures.

### If Empo reuses Kensaku ideas

- Ideas only in this phase: no vendored code, so no licence notice is needed yet.
- If Kensaku code is vendored later, keep the MIT licence text, add the upstream URL + commit to `NOTICE` / `THIRD_PARTY_NOTICES`, and mark modified files.
- Never ship another vendor's bundle, model pack, or asset as Empo's own.

## This repository

The docs in `Empo AI/` are original work for this repository. The repository's
own licence and contribution rules apply. If you add a third-party asset,
record its licence here and in `THIRD_PARTY_NOTICES` if one exists.

## Attribution in product copy

If Empo's UI or docs mention DeepTutor or REA, use factual attribution:

> Built with ideas from DeepTutor (Apache-2.0) and REA (MIT). Empo AI is an
> independent product and is not endorsed by either project.

Do not use their logos or imply endorsement without permission.
