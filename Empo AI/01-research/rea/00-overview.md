# REA — overview

**Upstream:** <https://github.com/morluto/rea>
**Pinned commit:** `b912ec184ca2ecbd5b59d046187be5b4a59ca3c1` (v6.8.0)
**Licence:** MIT
**Stack:** TypeScript/Node.js, MCP server + CLI, local analysis bridges.

`[source]` unless labelled otherwise.

## What REA is

REA ("Reverse Engineer Anything") is a **local-only reverse-engineering tool**
that connects an agent to analysis tools for:

- native binaries (Hopper, Ghidra, IDA, Kuna);
- JavaScript/Electron apps and ASARs;
- .NET assemblies;
- Android APKs and devices;
- browser pages and recorded network captures;
- firmware, packets, signals, SQLite databases, model artifacts, and more.

It returns **Evidence** with provenance and unknowns. It is not a magic
"understand this app" button. It is a disciplined way to ask a specific
question, choose the right inspection tool, and keep the evidence separate from
the inference.

The README's framing:

> See a feature in an app that you want in your own product? Ask your agent to
> investigate it with REA. It can inspect the app without its source code,
> explain how the feature works, show the evidence, and build a version for your
> project.

## What REA is not

- **Not for ordinary analysis of a complete source repository.** The skill's
  own metadata says: "Skip REA for ordinary source-repository architecture
  analysis." The first section says: "For ordinary analysis of a complete source
  repository, use normal repository tools and do not run REA readiness or
  provider commands."
- Not a hosted service. Analysis runs locally.
- Not a licence for commercial tools. Hopper, IDA, and JEB remain the user's
  responsibility.
- Not proof of runtime behaviour when the tool only did static analysis.
- Not a replacement for product judgement.

This matters for Empo: DeepTutor is a complete source repo, so we read it with
normal tools. REA is for the things source cannot tell us: a competitor's
shipped app, a running UI, a network protocol, or a packaged artifact.

## How it fits an agent

REA exposes an MCP server (stdio by default, optional streamable HTTP) and a
CLI. The agent calls a tool, gets Evidence, and decides whether to ask a
follow-up question. The workflow is **summary-first**: ask for a small overview,
then page into retained evidence only where a specific question remains.

The architecture (from `docs/architecture.mermaid`) separates:

- entry points: CLI, MCP, dispatcher;
- application workflows (analysis, investigation, evidence);
- provider adapters (Hopper, Ghidra, IDA, JADX, browser/CDP, etc.);
- contracts (schemas, error algebra);
- domain (pure rules, Evidence, comparisons);
- process/file ownership (bounded reads, cleanup).

The design principle is **ownership**: every process, file, and analysis session
has an owner; cleanup failures are retained for retry; a PID alone is not proof
of ownership.

## Setup in one minute

```bash
# Node.js 22.x / 24.x / 26.x, npm
npx rea-agents setup          # register MCP + install the skill
rea doctor                    # check readiness (optional)
rea --help
```

For a JavaScript/Electron tree without MCP:

```bash
npx -y rea-agents@latest analyze-javascript-application /absolute/path/to/app --json
```

For browser work, REA can list targets, capture a scenario (click/type/navigate),
and inspect a HAR/SAZ capture. For native work, it needs a configured provider
and the user's own tool installation.

## Why we are reading it

Empo's research questions fall into two buckets:

1. **Source questions** — how does DeepTutor implement a turn, RAG, memory,
   multi-user? → normal repository reading. Done in
   [`../deeptutor/`](../deeptutor/).
2. **Runtime questions** — how does a shipped study app behave on a phone? What
   requests does it send? What does the stream look like? How does a competitor
   handle citations? → REA, with evidence.

The second bucket is not needed to write the Empo blueprint, but it is needed
before claiming a behaviour is "how the market works". The workflow and
evidence template are in
[`01-method.md`](01-method.md), [`02-empo-workflow.md`](02-empo-workflow.md),
and [`03-evidence-ledger.md`](03-evidence-ledger.md).

## Files to read upstream

| File | Why |
| --- | --- |
| `.agents/skills/reverse-engineer-anything/SKILL.md` | The actual method: route the target, summary-first, evidence rules, finish. |
| `README.md` | What it can analyze, setup, showcases, limitations. |
| `AGENTS.md` | Repository rules for contributors; less relevant to using it. |
| `docs/architecture.mermaid` | Layer ownership and dependency paths. |
| `docs/evidence-workflows.md` | Evidence paging, composition, residual unknowns. |
| `docs/browser-observation.md` | Browser target and scenario capture. |
| `docs/javascript-application-workflows.md` | JS/Electron analysis. |
| `docs/cli.md` | CLI commands, provider selection, exit statuses. |
| `docs/mcp-contracts.md` | Tool result and session contracts. |
| `DISCLAIMER.md` | Responsible-use guidance. |

## Licence and use

REA is MIT. Its README says it is for lawful research, education,
interoperability, preservation, and analysis of software you own or are
authorized to examine. Do not use it to bypass licences, DRM, or access
controls.

For Empo, the lawful use is:

- analyse our own app and our own deployment;
- observe a public competitor's UI/behaviour for product research, within its
  terms and applicable law;
- inspect a packaged artifact we are authorized to inspect.

Do not use it to extract another company's private data, credentials, or
proprietary source code. Do not ship reverse-engineered code from a competitor.

See [`../../reference/upstream-and-licenses.md`](../../reference/upstream-and-licenses.md).
