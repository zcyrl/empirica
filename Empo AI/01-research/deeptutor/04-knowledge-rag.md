# DeepTutor — knowledge and RAG

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## The important idea

A knowledge base is **not** one global vector index. Each KB is bound to **one
retrieval engine** at creation time, and that binding is enforced for later
adds and queries. This prevents a half-migrated KB from silently mixing
incompatible indexes.

File: `deeptutor/services/rag/factory.py` (module docstring).

## Engines

| Provider | What it is | Local index? | Notes |
| --- | --- | --- | --- |
| `llamaindex` (default) | LlamaIndex hybrid vector + BM25, optional rerank, FAISS flat or HNSW | Yes | Most mature path; embedding signature selects the index version. |
| `pageindex` | PageIndex Cloud via deployment credential + MCP tools | No | Reasoning retrieval with page-level citations. |
| `pageindex-oss` | Local PageIndex library using the active chat LLM | Yes | No ranked chunks; excluded from `kb eval`. |
| `graphrag` | Microsoft GraphRAG knowledge graph | Yes | Optional dependency; Python < 3.14. |
| `lightrag` | LightRAG graph + vector, multimodal | Yes | Optional `deeptutor[rag-lightrag]`. |
| `lightrag-server` | External LightRAG server over HTTP | No | Each KB is a connection pointer. |
| `ima` | Tencent IMA knowledge base over OpenAPI | No | Searched/browsed/written back. |
| `weknora` | Tencent WeKnora self-hosted KB over REST | No | No local index or document copy. |
| `kiwix` | A ZIM archive served by `kiwix-serve` | No | Only matched articles are fetched. |

Related but outside the factory: Obsidian (read/write a vault in place),
MarginNote 4 (push study data from the app), and linked GitHub/docs sources
that sync into a KB.

## Why multiple engines

Different school material rewards different retrieval:

- A textbook with clear pages → PageIndex gives page-level citations.
- A set of lesson notes with names and formulas → hybrid vector + BM25 works
  well.
- A large interconnected subject → GraphRAG or LightRAG can surface
  relationships.
- A documentation site or GitHub repo → a synced source with hash-diffing.

Empo should start with **one** engine. The default should be hybrid retrieval
(vector + BM25) with a reranker, because school questions contain exact terms
(formula names, dates, command words) and paraphrases. Multiple engines are a
later differentiator, not a pilot requirement.

## Ingestion and versioning

`deeptutor/services/rag/service.py` and `pipelines/llamaindex/`:

- `initialize` and `add_documents` both go through `_index`.
- A `IndexingRun` records the operation (`upload` or `rebuild`), provider, task
  ID, and per-document completion.
- A re-index writes a new flat `version-N` directory and keeps prior versions.
  A working index is never destroyed mid-rebuild.
- `index_probe.py` checks whether a provider version is ready and has real
  output.
- `embedding_binding.py` / `embedding_signature.py` record the embedding model,
  dimension, and endpoint identity. A changed embedding requires a rebuild or
  the original configuration.
- `provider_binding.py` resolves the KB's bound provider.
- `file_routing.py`, `source_pages.py`, `source_visuals.py`,
  `visual_coverage.py` handle document/page/image assets.

This is a strong model for Empo: **versioned indexes, explicit embedding
identity, and a rebuild that never breaks the live index.**

## Retrieval

`deeptutor/services/rag/smart_retriever.py`:

- generates up to `max_queries` query variants (default 3);
- runs them in parallel;
- aggregates the passages with a synthesis call;
- returns `answer` and `sources`.

The LlamaIndex pipeline has `retrievers.py`, `vector_store.py`, `rerank.py`,
and `config.py`. The default is hybrid retrieval with optional cross-encoder
reranking and exact-flat or HNSW FAISS.

`query_rewrite.py` supports original vs standalone query modes. The KB eval
command can compare them.

## Citations

`deeptutor/agents/research/utils/citation_manager.py`:

- extracts citation metadata from tool calls;
- normalizes heterogeneous RAG payloads (`chunks`, `documents`, `sources`,
  `context`, `retrieved_docs`);
- assigns stable IDs (`PLAN-XX`, `CIT-<block>-XX`) and reference numbers;
- stores a `citations.json` per research task;
- is async-lock protected for parallel research blocks.

For a chat answer, the tool's `sources` field is surfaced through a
`stream.sources` event. The frontend renders the source cards.

## Evaluation

DeepTutor ships `deeptutor kb eval`:

- dataset: JSONL, one `{"query": "...", "gold": ["..."]}` per line;
- metrics: Recall@k, Precision@k, nDCG@k, MRR, MAP, Hit@k;
- modes: hybrid/naive; query rewrite on/off;
- saved reports can be diffed per metric and per case;
- cases with search failure are reported separately, not scored as zero;
- PageIndex is excluded because it returns no ranked chunks.

This is exactly the kind of evaluation Empo needs before charging. A 50-question
golden set per pilot course is the minimum.

## Data layout (typical)

`deeptutor/services/rag/kb_paths.py` resolves a KB directory. The shape is
roughly:

```
data/.../knowledge_bases/<kb-name>/
  <provider>/
    version-N/
      index files, docstore, vectors
  metadata / config
```

The exact files depend on the provider. Do not treat this as a stable public
contract; read `kb_paths.py` and the provider pipeline before depending on it.

## Security boundary

- A KB belongs to a user/workspace. `RAGService` requires an explicit
  `kb_base_dir` in multi-user mode; the fallback warns that it is for single-user
  or CLI only.
- The orchestrator validates KB selection before a turn.
- The retrieval tool receives the KB name from the context, not from arbitrary
  model output.
- The provider binding prevents a request from switching a KB to a different
  engine mid-flight.

For Empo, this becomes a hard rule: **the tenant ID comes from the authenticated
session, never from the request body or the model.**

## What Empo should reuse conceptually

- One KB bound to one engine, with an explicit provider field.
- Versioned indexes and a rebuild that keeps the old index live.
- Embedding identity recorded with the index; a mismatch means rebuild.
- Hybrid retrieval + rerank as the default for school material.
- A retrieval evaluation command with per-case reports.
- Citation metadata normalized into one shape.
- A clear separation between "index" and "source file".

## What Empo should avoid

- Nine engines at launch.
- PageIndex/GraphRAG/LightRAG before the simple hybrid baseline is measured.
- A hidden global index shared by teachers.
- Re-indexing in the request path.
- Treating a vector score as a citation. A citation needs a source, a locator,
  and a supporting passage.

## Open questions

- `[unknown]` Which embedding model handles English + Arabic school material
  best at a reasonable cost? Benchmark on 100 real passages.
- `[unknown]` Does a reranker improve citation precision enough to justify the
  latency? Measure p95 with and without.
- `[inference]` Hybrid retrieval will beat pure vector on formula/name queries;
  confirm with the golden set.
- `[unknown]` How often does a student question need more than one retrieval
  round? This decides the loop budget.
