# Glossary

Every term is defined once, in plain English. The first mention in a document
may link here.

| Term | Meaning in this project |
| --- | --- |
| **Agent loop** | One turn of an AI agent: the model may call tools, read the results, and call more tools until it writes a final answer. DeepTutor's chat is one loop with a round budget. |
| **Capability** | A multi-stage workflow that owns a whole turn, such as deep research or quiz generation. In DeepTutor it is Level 2 of the plugin model. |
| **Tool** | A single function the model can call, such as `rag`, `web_search`, or `read_source`. In DeepTutor it is Level 1. |
| **RAG** | Retrieval-augmented generation: search the teacher's material first, then answer using the retrieved passages. |
| **Chunk** | A small piece of a document, usually a few hundred tokens, stored with its source location so it can be retrieved and cited. |
| **Embedding** | A numeric vector representing text meaning. Similar text has nearby vectors. Used for semantic search. |
| **Hybrid retrieval** | Combining vector search with keyword search (BM25) and optionally a reranker. Better than either alone for school material. |
| **Reranker** | A second model that reorders the first-pass search results by relevance. More accurate, more expensive; use on a short list. |
| **Citation** | A link from an answer claim back to the exact source: document, page, section, or timestamp. |
| **Grounding** | The rule that an answer must be supported by retrieved teacher material, not the model's general knowledge. |
| **Refusal** | A deliberate "I cannot answer that from your teacher's material" response. A correct refusal is a success, not a failure. |
| **Tenant** | An isolation boundary. Here: a teacher, or a teacher's workspace. A student must never retrieve another tenant's chunks. |
| **Entitlement** | A user's right to use a feature, with limits and an expiry. Example: `plus`, active until 2026-12-01, 300 messages/day. |
| **Quota** | A concrete counter attached to an entitlement: messages, tokens, uploads, or cost. |
| **Free tier** | The limited access every verified student gets without paying. |
| **Paid tier** | The subscription that raises quotas and unlocks features. |
| **Fair use** | A high cap that is not truly unlimited. It exists to stop a single account from burning the model budget. |
| **Turn** | One user message and everything the system does to answer it, including retrieval, tool calls, and the final response. |
| **Thread** | A conversation: an ordered set of turns with a title and an owner. |
| **Stream event** | A small message emitted while a turn runs: stage start, content delta, tool call, sources, error, done. |
| **System of record** | The database that is authoritative for a fact. Here: D1 for users, teachers, courses, entitlements, and usage. |
| **Workspace** | A teacher's content boundary. In DeepTutor, a workspace holds chats, books, knowledge bases, and memory. In Empo, a teacher workspace is the retrieval boundary. |
| **Knowledge base (KB)** | A collection of indexed documents with one retrieval engine. DeepTutor binds each KB to one engine. Empo uses one KB per teacher/course in the first release. |
| **Memory** | Stored information about a learner that can shape later answers. Empo starts with a small, inspectable profile, not an open-ended memory system. |
| **Prompt injection** | An attack where text inside a document or user message tries to override the system instructions. Retrieved teacher material is data, never authority. |
| **Golden set** | A hand-checked set of questions and expected sources/answers used to measure retrieval and answer quality. |
| **Groundedness** | The share of answer claims that are supported by a cited source. |
| **Citation precision** | The share of citations that actually support the claim they are attached to. |
| **p95 latency** | The time within which 95% of requests finish. A better user-experience metric than the average. |
| **Unit economics** | Revenue per paying student minus model, storage, and infrastructure cost per student. |
| **`[domain]`** | A task that needs the custom domain. It is postponed until the domain is live. |
| **D1** | Cloudflare's SQLite-based database used by Empirica. |
| **R2** | Cloudflare's object storage, used for uploaded files and video. |
| **Pages Function** | A Cloudflare Pages serverless function. Empirica's API lives here. |
| **pgvector** | A PostgreSQL extension for storing and searching embeddings. |
| **BM25** | A classic keyword-ranking algorithm. Good for exact terms, names, and formulas. |
| **nDCG** | A ranking-quality metric that rewards relevant results near the top. |
| **Recall@k** | The share of relevant passages that appear in the top *k* results. |
| **MRR** | Mean reciprocal rank: how high the first relevant result appears, averaged over questions. |
