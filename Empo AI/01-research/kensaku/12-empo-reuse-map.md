# Kensaku — Empo reuse map

How Kensaku's ideas port to Empo AI. Proposals, not commitments — the decision log in `03-delivery/risks-decisions-open-questions.md` is authoritative.

`[inference]` throughout unless a row cites a product decision already made.

## Borrow (thin vertical slice first)

| Kensaku idea | Empo port | Why |
| --- | --- | --- |
| Daemon-first, clients-thin | Warm Python AI service + thin Pages Functions proxy (signed token, short TTL) | Index/retrieval work never competes with page rendering; CLI/MCP lesson proves the split scales to new surfaces |
| Deterministic intent → grammar + chips | Deterministic syllabus-query compiler → teacher/course/unit filters + visible chips | Students see what was assumed; explicit grammar always bypasses inference |
| Exact → folded → semantic, verify-folded | BM25 → tolerant fallback (verified vs raw chunk) → static-vector semantic | OCR look-alikes and typos in learner queries must prove themselves, never outrank exact |
| RRF(k=60) + route weights | Same fusion over `(lexical, vector)` with per-route weights | BM25 and vector scores are corpus-dependent; ranks fuse cleanly |
| `model_id` isolation + re-embed at idle | `embedding_model_id` per teacher corpus; old index serves while new fills | Model swaps must never mix vector spaces or break citations |
| `pending → ok/skipped/failed` + retries + counts | Ingestion states per `(doc, chunk)` surfaced to the teacher ("38 pages need attention") | Silent drops destroy trust in a paid grounded product |
| OCR-before-vision + engine ladder | Tesseract/fast-OCR default, better pack optional, `Text/NoText/Unavailable` + revision re-queue | Text in slides/scans pays first; vision stays beta until OCR is measured |
| Thumbnail-hash-then-compare | R2 originals + small previews; dHash for near-duplicate homework briefs | Never full-decode (or full-download) just to hash |
| Token-budgeted read-only tools + scope gating | `search`/`read_snippet`/`index_state` shape with `(teacher_id, course_id)` gating and `max_tokens` windows | Same safety shape; tenant replaces folder scope |
| Bottom-bar honesty (latency · corpus · freshness · tier) | Answer footer (cited pages · retrieval ms · index age · tier badges) | A grounded product must show its work |
| Golden set + chaos + latency gates | 50-question teacher golden set (hand-answered first), recall@5/MRR/NDCG gates, `kill -9`/quota chaos | Cannot charge before measuring groundedness |

## Adapt (same problem, different boundary)

| Kensaku | Empo change | Reason |
| --- | --- | --- |
| Single-user `~/.config/kensaku` | Per-teacher Postgres namespaces + D1 entitlements | One teacher's material must never answer another teacher's student (existing decision) |
| 100 MB / 4 MB desktop caps | Per-tenant ingestion caps + per-turn token caps + daily quotas | The bill is per student, not per laptop |
| Folder-scope trie (`in:…`, `@`) | Enrollment scope (`teacher → course → unit`) resolved server-side | Students do not pick folders; enrollment picks the corpus |
| 240/48/20 token windows | Syllabus-section chunks with page/paragraph offsets | Citations need "page 14, §3", not arbitrary windows |
| Frecency recents | Small explicit profile (course, weak topics, pins) | L1/L2/L3 memory is overkill for the pilot (existing decision) |
| `/ask` via local Ollama | Grounded answer endpoint behind entitlement + quota, never on the search transport | Cloud model billing needs a control plane |

## Leave (correct at Kensaku scale, wrong for the pilot)

- Tray/summon/blur-hide launcher shell, drag-out, burst groups, version groups, app search, internet quick search.
- HNSW > 400k (spec-only even in Kensaku); start with exact scan.
- Full visual tier + face clustering; keep as beta research.
- 25-module-style packaging; Empo pilot is one loop + three tools (`search`, `read`, `ask`).

## Open questions this dossier does not answer

- Real OCR accuracy on Empirica teacher scans (Arabic + English + handwriting?) `[unknown]` — needs the pilot corpus + golden set.
- Real retrieval quality (recall@5/NDCG) on that corpus `[unknown]` — needs hand-answered questions first.
- Real per-turn cost (tokens, latency p95) under the pilot caps `[unknown]` — needs the thin slice running.
- Whether the folded tier earns its 1.61× index growth on school material `[unknown]` — measure, then decide.

Next step per the existing roadmap: pick the pilot teacher/course, collect 20 real questions, hand-answer from the files, build the 50-question golden set — then implement the thin slice. Do not turn this folder into the implementation.
