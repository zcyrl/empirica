# DeepTutor — upstream file map

A curated navigation index for the pinned commit `f7aed07` (v1.7.1). It is not
a complete file listing; it names the files that explain the architecture. Use
`git ls-tree` or the GitHub tree for the full 5,000-file inventory.

## Top level

| Path | Role |
| --- | --- |
| `README.md` | Product map, features, deployment, multi-user, CLI. |
| `AGENTS.md` | Architecture map, tool/capability rules, dependency layers. |
| `SKILL.md` | CLI skill for agents. |
| `pyproject.toml` | Python versions, optional dependencies, packaging. |
| `deeptutor/` | Python core. |
| `deeptutor_cli/` | Typer CLI. |
| `deeptutor_web/` | Packaged Web entry (if present). |
| `web/` | Next.js frontend. |
| `apps/desktop/` | Electron desktop shell. |
| `requirements/` | Generated requirement sets. |
| `scripts/` | Build, module, install helpers. |
| `tests/` | Python and integration tests. |
| `docs-for-dev/` | Developer and agent setup docs. |
| `data/` | Runtime data root (created at runtime; not committed). |

## Core contracts

| Path | Role |
| --- | --- |
| `deeptutor/core/context.py` | `UnifiedContext`, `Attachment`, runtime/interaction state. |
| `deeptutor/core/tool_protocol.py` | `BaseTool`, `ToolDefinition`, `ToolParameter`, `ToolResult`. |
| `deeptutor/core/capability_protocol.py` | `TurnCapability`, `CapabilityManifest`, `StreamBusProtocol`. |
| `deeptutor/core/stream.py` | `StreamEvent`, `StreamEventType`. |
| `deeptutor/core/__init__.py` | Core exports. |

## Application and runtime

| Path | Role |
| --- | --- |
| `deeptutor/app/service.py` | `TurnApplicationService`: durable turns, submissions, replay. |
| `deeptutor/app/facade.py` | `DeepTutorApp` SDK facade. |
| `deeptutor/app/container.py` | Application container: stores, registries, coordinator. |
| `deeptutor/app/contracts.py` | `TurnRequest` and application contracts. |
| `deeptutor/runtime/orchestrator.py` | `ChatOrchestrator`: route context to capability, stream lifecycle. |
| `deeptutor/runtime/turn_engine.py` | `TurnEngine`: the shared execution seam. |
| `deeptutor/runtime/capability_catalog.py` | Canonical capability catalog. |
| `deeptutor/runtime/stream_bus.py` | Async event fan-out per turn. |
| `deeptutor/runtime/coordination/` | Runtime coordination/leader recovery. |
| `deeptutor/runtime/bootstrap/builtin_capabilities.py` | Capability specs from module manifests. |
| `deeptutor/runtime/registry/tool_registry.py` | Lazy built-in/plugin tool registry. |
| `deeptutor/runtime/registry/capability_registry.py` | Legacy facade over the capability catalog. |
| `deeptutor/runtime/registry/deferred_tools.py` | Progressive tool disclosure. |
| `deeptutor/runtime/request_contracts.py` | Per-capability request schemas. |

## Agent loop

| Path | Role |
| --- | --- |
| `deeptutor/agents/loop/agent_loop.py` | The single loop: rounds, tools, finish, settlement. |
| `deeptutor/agents/loop/pipeline.py` | Loop host: tools, prompt, budgets, dispatch, hooks. |
| `deeptutor/agents/loop/loop_host.py` | Provider/tool/capability effects shared by schedulers. |
| `deeptutor/agents/loop/loop_state.py` | Round values and provider-message replay. |
| `deeptutor/agents/loop/context_budget.py` | What the model actually received. |
| `deeptutor/agents/loop/prompt_blocks.py` | Structured prompt assembly. |
| `deeptutor/agents/loop/ask_user_drafts.py` | Streaming `ask_user` card previews. |
| `deeptutor/agents/loop/dsml_tool_calls.py` | DeepSeek text tool-call fallback. |
| `deeptutor/agents/loop/native_adapter.py` | TypeScript/native turn adapter. |
| `deeptutor/agents/loop/native_seed.py` | Scoped native turn seed. |
| `deeptutor/agents/loop/native_tools.py` | Server-owned args for native tools. |
| `deeptutor/agents/loop/native_memory.py` | Memory grants for native turns. |
| `deeptutor/agents/loop/python_scheduler.py` | Reference scheduler without Node. |

## Chat and capabilities

| Path | Role |
| --- | --- |
| `deeptutor/agents/chat/agentic_pipeline.py` | Chat's binding of the loop. |
| `deeptutor/agents/chat/capability.py` | Chat capability. |
| `deeptutor/agents/chat/prompts/en/agentic_chat.yaml` | Chat prompt pack. |
| `deeptutor/agents/question/capability.py` | Deep Question routing (followup/custom/mimic). |
| `deeptutor/agents/question/pipeline.py` | Explore → plan → per-question quiz. |
| `deeptutor/agents/question/coordinator.py` | Question coordination/history. |
| `deeptutor/agents/research/capability.py` | Deep Research capability shim. |
| `deeptutor/agents/research/pipeline.py` | Rephrase → decompose → research → report. |
| `deeptutor/agents/research/utils/citation_manager.py` | Citation IDs, JSON, references. |
| `deeptutor/agents/research/data_structures.py` | Topic queue, blocks, traces. |
| `deeptutor/agents/visualize/capability.py` | Visualize pipeline and Manim routing. |
| `deeptutor/agents/visualize/agents/` | Analyze, generate, review agents. |
| `deeptutor/agents/math_animator/` | Concept → code → retry → render. |
| `deeptutor/agents/video_lesson/` | Lesson writer, Remotion, narration, layout. |
| `deeptutor/agents/notebook/` | Notebook analysis/summarize agents. |
| `deeptutor/agents/vision_solver/` | Math image → GeoGebra. |
| `deeptutor/capabilities/` | Module-owned capabilities: mastery, reading, solve, etc. |
| `deeptutor/capabilities/mastery/` | Mastery loop, gate tools, engine bindings. |
| `deeptutor/capabilities/reading/` | Immersive reading tools and UI bridge. |
| `deeptutor/capabilities/solve/` | Deep Solve loop and tools. |
| `deeptutor/capabilities/audio_overview/` | Audio overview pipeline. |

## Tools

| Path | Role |
| --- | --- |
| `deeptutor/tools/builtin_specs.py` | Built-in tool catalog + aliases. |
| `deeptutor/tools/builtin/__init__.py` | Built-in tool classes and toggle lists. |
| `deeptutor/tools/rag_tool.py` | RAG tool. |
| `deeptutor/tools/exec_tool.py` | Sandboxed execution tool. |
| `deeptutor/tools/workspace.py` | Workspace list/read/search/present/export. |
| `deeptutor/tools/question_bank.py` | Question-bank tools. |
| `deeptutor/tools/vision/` | Vision/image tools. |
| `deeptutor/tools/prompting/` | Tool prompt hints/composition. |
| `deeptutor/capabilities/*/tools.py` | Capability-owned tools. |
| `deeptutor/agents/_shared/tool_composition.py` | Mount rules (`ToolMountFlags`). |

## Services

| Path | Role |
| --- | --- |
| `deeptutor/services/llm/config.py` | LLM config from `model_catalog.json`. |
| `deeptutor/services/llm/provider_registry.py` | Provider specs and API formats. |
| `deeptutor/services/llm/factory.py` | Client construction. |
| `deeptutor/services/llm/metrics.py` | `TurnUsage`, token/latency collection. |
| `deeptutor/services/llm/usage_ledger.py` | Content-free SQLite usage ledger. |
| `deeptutor/services/llm/traffic_control.py` | Concurrency/rate control. |
| `deeptutor/services/prompt/manager.py` | YAML prompt loading + language fallback. |
| `deeptutor/services/config/runtime_settings.py` | System/auth/integration settings. |
| `deeptutor/services/rag/factory.py` | RAG provider selection. |
| `deeptutor/services/rag/service.py` | Unified RAG entry point. |
| `deeptutor/services/rag/smart_retriever.py` | Query variants + aggregation. |
| `deeptutor/services/rag/pipelines/llamaindex/` | Default hybrid pipeline. |
| `deeptutor/services/rag/pipelines/pageindex/` | PageIndex Cloud/OSS. |
| `deeptutor/services/rag/pipelines/graphrag/` | GraphRAG. |
| `deeptutor/services/rag/pipelines/lightrag/` | LightRAG. |
| `deeptutor/services/rag/eval/` | KB evaluation metrics. |
| `deeptutor/services/memory/paths.py` | L1/L2/L3 paths. |
| `deeptutor/services/memory/store.py` | Memory facade. |
| `deeptutor/services/memory/consolidator/` | L1→L2→L3 runs, chunking, prompts. |
| `deeptutor/services/session/sqlite_store.py` | Sessions/messages/turns/events schema. |
| `deeptutor/services/session/turn_runtime.py` | Turn execution/ownership/replay. |
| `deeptutor/services/session/protocol.py` | Store protocol. |
| `deeptutor/services/session/usage_statistics.py` | Usage aggregation. |
| `deeptutor/services/sandbox/` | Pluggable execution isolation. |
| `deeptutor/services/mcp/` | MCP client/service integration. |
| `deeptutor/services/subagent/` | Local/remote agent connectors. |
| `deeptutor/services/search/` | Web search providers. |
| `deeptutor/services/parsing/` | Document parsers. |
| `deeptutor/services/embedding/` | Embedding providers/registry. |
| `deeptutor/services/workspace/` | Workspace scope and activity. |

## API and CLI

| Path | Role |
| --- | --- |
| `deeptutor/api/main.py` | FastAPI app, lifespan, middleware, router mounting. |
| `deeptutor/api/router_loader.py` | Manifest-driven router loading. |
| `deeptutor/api/module_routes.py` | Mount module routes with auth policy. |
| `deeptutor/api/routers/unified_ws.py` | WebSocket commands, subscriptions, replay. |
| `deeptutor/api/routers/auth.py` | Login/logout/register/profile/device/handoff. |
| `deeptutor/api/routers/sessions.py` | Session CRUD. |
| `deeptutor/api/routers/knowledge.py` | KB lifecycle. |
| `deeptutor/api/routers/memory.py` | Memory workbench. |
| `deeptutor/api/routers/book.py` | Book engine. |
| `deeptutor/api/routers/mastery_path.py` | Mastery paths. |
| `deeptutor/api/routers/reading.py` | Immersive reading. |
| `deeptutor/api/routers/partners.py` | Partners. |
| `deeptutor/api/routers/settings.py` | Settings. |
| `deeptutor/api/routers/system.py` | Runtime status. |
| `deeptutor/api/security_guard.py` | Optional fastapi-guard middleware. |
| `deeptutor_cli/main.py` | Typer entry point. |
| `deeptutor_cli/` | CLI command modules. |

## Multi-user

| Path | Role |
| --- | --- |
| `deeptutor/multi_user/models.py` | Roles, presets, scopes. |
| `deeptutor/multi_user/identity.py` | File-backed users, first-admin rule. |
| `deeptutor/multi_user/paths.py` | Per-user path service. |
| `deeptutor/multi_user/grants.py` | Per-user grants. |
| `deeptutor/multi_user/model_access.py` | Model access. |
| `deeptutor/multi_user/knowledge_access.py` | KB access. |
| `deeptutor/multi_user/skill_access.py` | Skill access. |
| `deeptutor/multi_user/tool_access.py` | Tool access. |
| `deeptutor/multi_user/partner_access.py` | Partner access. |
| `deeptutor/multi_user/book_access.py` | Shared-book access. |
| `deeptutor/multi_user/learning_access.py` | Learner policy. |
| `deeptutor/multi_user/device_credentials.py` | Device credentials. |
| `deeptutor/multi_user/session_handoff.py` | Public-origin handoff. |
| `deeptutor/multi_user/audit.py` | Admin/usage audit. |

## Modules and packaging

| Path | Role |
| --- | --- |
| `deeptutor/modules/catalog.py` | Manifest validation, dependencies, readiness. |
| `deeptutor/modules/lifecycle.py` | Install/enable/disable. |
| `deeptutor/modules/manifests/*.json` | 25 module manifests. |
| `deeptutor/modules/manifests/core.json` | Core capabilities/tools. |
| `deeptutor/modules/manifests/knowledge.json` | RAG tools + KB routes. |
| `deeptutor/modules/manifests/books.json` | Book module and dependencies. |
| `deeptutor/modules/manifests/partners.json` | Partners + IM channels. |
| `deeptutor/modules/manifests/server.json` | FastAPI routes. |
| `deeptutor/modules/manifests/web.json` | Web app. |
| `pyproject.toml` | Optional dependency groups. |
| `requirements/full.txt` | Source install dependency set. |
| `scripts/install_extras.py` | Install optional extras. |

## Web app

| Path | Role |
| --- | --- |
| `web/app/(workspace)/chat/` | Chat and session routes. |
| `web/app/(workspace)/learning/` | Books, mastery, reading, practice. |
| `web/app/(workspace)/partners/` | Partner UI. |
| `web/app/(utility)/memory/` | Memory workbench and graph. |
| `web/app/(utility)/knowledge-bases/` | KB management. |
| `web/app/(settings)/settings/` | Settings navigator. |
| `web/app/(admin)/admin/users/` | User administration. |
| `web/app/(auth)/login/` | Login/register. |
| `web/features/chat/ChatRuntimeProvider.tsx` | Chat runtime state. |
| `web/features/chat/ChatStateAdapter.tsx` | Stream/state adapter. |
| `web/features/capabilities/` | Capability catalog UI. |
| `web/features/multi-user/` | Multi-user UI. |
| `web/contracts/` | Shared/generated types. |
| `web/proxy.ts` | API/WS proxy to the Python backend. |

## How to regenerate

From a fresh clone at the same commit:

```bash
git ls-tree -r --name-only HEAD | sort > /tmp/deeptutor-files.txt
find deeptutor -maxdepth 2 -type d | sort
python - <<'PY'
import json, glob
for p in sorted(glob.glob('deeptutor/modules/manifests/*.json')):
    m = json.load(open(p))
    print(m['id'], m['requires'], list(m.get('capabilities', {})), len(m.get('tools', {})))
PY
```

For a full inventory, use `git ls-tree`. For behaviour, read the file, not just
the name.
