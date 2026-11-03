# Empo AI — RAG and memory design

**Status:** proposal. This is the retrieval and memory design for the pilot.

## Corpus

Index only material a teacher explicitly makes available:

- lesson title, description, and teacher-provided notes;
- homework title, description, rubric, and due-date context;
- files the teacher uploads for AI use (PDF, DOCX, PPTX, images with text);
- later: approved external links and video transcripts.

Do not index student submissions, messages, therapy data, admin notes, or
another teacher's material.

## Tenant model

Every source and chunk carries:

- `teacher_id` (the tenant);
- `course_id` (the retrieval scope);
- `source_id` (the document);
- `locator` (page, section, heading, timestamp).

Every retrieval query filters on `teacher_id` and `course_id` **before** vector
similarity. The IDs come from the signed token, not from the request body or
the model. This is the most important security rule in the design.

A student enrolled in two courses of the same teacher can retrieve from both
only if the turn is scoped to both; the default is one course per thread.

## Ingestion pipeline

```
1. Receive source (R2 key or lesson/homework text)
2. Validate type/size; virus scan if available
3. Parse to text + layout
4. Clean (headers/footers, repeated page numbers, boilerplate)
5. Chunk at headings/paragraphs, 400–800 tokens, 15% overlap
6. Attach locator metadata
7. Embed each chunk (batch)
8. Write chunks + embeddings under a new index version
9. Mark source ready; make the version active
10. Keep the previous version until the new one is verified
```

### Parsing

| Type | Parser | Notes |
| --- | --- | --- |
| PDF (text) | PyMuPDF / pdfplumber | Preserve page numbers. |
| PDF (scanned) | OCR (Tesseract or a vision model) | Mark `ocr=true`; lower confidence. |
| DOCX | python-docx / mammoth | Preserve headings. |
| PPTX | python-pptx | One chunk per slide; slide number as locator. |
| Images | Vision model or OCR | Only if the teacher uploads them; paid feature. |
| Lesson/homework | Existing text fields | Use the DB row as the source. |

Do not use a parser that silently drops pages. If parsing coverage is below a
threshold, mark the source `failed` and tell the teacher.

### Chunking

- Target 400–800 tokens, 15% overlap.
- Split on headings first, then paragraphs, then sentences. Never cut a
  formula or a table row mid-way.
- Keep a short heading prefix in each chunk so a retrieved chunk is readable
  out of context.
- Store `token_count` and a checksum.
- A chunk's locator must be specific enough to render a citation card: page,
  section, slide, or timestamp.

### Embeddings

Choose one model per index version and record it. Options:

| Model | Pros | Cons |
| --- | --- | --- |
| OpenAI `text-embedding-3-small` | Cheap, good English, easy | Arabic quality needs testing; data leaves the region. |
| Cohere multilingual | Strong multilingual | Cost; provider dependency. |
| BGE-M3 / multilingual-e5 (self-hosted) | Good multilingual, no per-call fee | Ops cost; GPU or slow CPU. |
| Gemini embedding | Good multilingual, integrated | Provider-specific limits. |

For the pilot, benchmark two models on 100 real English/Arabic passages before
choosing. Do not choose on reputation alone.

The embedding dimension is fixed by the model. Changing it requires a new index
version and a re-embed. Record the model, dimension, and normalization in the
index metadata.

## Retrieval

Default pipeline:

1. **Query rewrite** (optional): turn the student's message plus recent context
   into a standalone search query.
2. **Hybrid search**: vector top 30 + BM25 top 30, filtered by tenant/course.
3. **Fusion**: reciprocal rank fusion or a weighted score.
4. **Rerank**: cross-encoder on the top 20 → top 8.
5. **Context assembly**: dedupe, order by relevance and source, include
   locators, cap total tokens.
6. **Answer**: the model must cite the chunk IDs it used.

Start without query rewrite if the questions are short. Add it when the golden
set shows multi-turn references failing.

### Why hybrid

School questions contain both paraphrases ("why does the car slow down?") and
exact terms ("coefficient of friction", "mitochondria", "9700/41"). Vector-only
search misses exact terms; BM25 misses paraphrases. Hybrid covers both.

### Why rerank

The first-pass recall can be broad; the reranker improves precision. It costs
one extra call on a short list. Measure citation precision and p95 latency with
and without it before keeping it.

## Citation contract

A citation is an object, not a footnote string:

```json
{
  "id": "S1",
  "source_id": "uuid",
  "chunk_id": "uuid",
  "title": "Lesson 4 — Motion",
  "locator": { "page": 14, "section": "3.2" },
  "quote": "Acceleration points opposite to velocity when the object slows down.",
  "url": "/app/lesson/88",
  "score": 0.82
}
```

Rules:

- Every factual claim drawn from teacher material gets a citation.
- The quote must be an exact substring of the chunk (or a normalized substring);
  do not let the model invent a quote.
- A citation must point to a source the student is allowed to see.
- If the source is removed, keep the citation but mark `removed=true`.
- If the answer uses general knowledge (not allowed by default), it must be
  labelled "not from your teacher's material".

## Refusal

Refuse when:

- retrieval returns nothing above a relevance threshold;
- the retrieved passages do not answer the question;
- the question is outside the course scope;
- the question asks for a prediction/guarantee about an exam;
- the question is unsafe or asks for personal data about another student.

A refusal should be useful:

> "I could not find this in your teacher's lesson or homework. The closest
> material is Lesson 4, page 14, but it covers speed, not this case. Try asking
> your teacher, or ask me about the example on page 15."

## Memory (pilot)

Start small and explicit:

- `ai_student_profiles`: grade, curriculum, language, subjects.
- `ai_learning_events`: topics the student asked about, wrong answers, practice
  results.
- The tutor receives a compact summary, not raw history.
- The student can view and clear it.

Do not build L1/L2/L3 in the pilot. Add a layer only when the summary is
insufficient for a measured use case.

## Evaluation

### Golden set

For each pilot course, 50 questions:

- 20 answerable from one source;
- 10 answerable from two sources;
- 10 unanswerable from the material (correct refusal);
- 5 ambiguous (should ask a clarifying question or state an assumption);
- 5 adversarial (prompt injection, out-of-scope, personal data).

Each case has a reference answer, the expected source(s), and a short rationale.

### Metrics

| Metric | Target (pilot) |
| --- | --- |
| Recall@5 | ≥ 0.85 |
| nDCG@10 | ≥ 0.75 |
| Citation precision | ≥ 0.90 |
| Groundedness | ≥ 0.90 |
| Correct refusal | ≥ 0.90 |
| First-token latency p95 | ≤ 2.5 s |
| Full answer p95 | ≤ 12 s |
| Cost per turn | ≤ the budget in `billing-cost-observability.md` |

Measure retrieval and answer quality separately. A bad answer can come from a
bad retrieval or a bad prompt; do not tune the prompt before checking recall.

### Evaluation loop

1. Run the golden set on every prompt/model/retrieval change.
2. Save the run and a per-case diff.
3. Inspect the worst 10 cases by hand.
4. Fix the producer (chunking, parser, retrieval filter) before adding prompt
   patches.
5. Do not ship a change that lowers citation precision or groundedness.

## Deletion and re-index

- Removing a source deletes its chunks and embeddings from the active version
  and future retrieval.
- Existing citations remain readable but show "source removed".
- A teacher can re-index one source without rebuilding the course.
- A full course rebuild creates a new version and switches atomically.
- A student account deletion removes threads, messages, profile, and learning
  events; usage rows are anonymised and aggregated.

## Open questions

- `[unknown]` Which embedding model wins on English/Arabic school text?
- `[unknown]` Does a reranker improve citation precision enough to keep?
- `[unknown]` How often do students ask multi-turn follow-ups that need query
  rewrite?
- `[unknown]` Do teachers upload clean PDFs, or scans that need OCR? Test with
  the pilot teacher's real material.
- `[inference]` One course per thread is the right default; it keeps retrieval
  and citations simple. Add multi-course threads only if students ask.
