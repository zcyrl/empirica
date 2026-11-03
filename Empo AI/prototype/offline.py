"""Offline extractive fallback for the prototype.

This is NOT a language model. It exists so the retrieval, citation, refusal,
and evaluation plumbing can still be exercised when the configured model
endpoint is unavailable. The live path in answer.py remains the default.

The fallback answers by selecting the sentences from the top retrieved chunks
that overlap most with the question, and cites the section/page. It is honest
about being extractive: it cannot paraphrase, reason across sections, or
follow complex instructions.
"""

from __future__ import annotations

import re
from typing import Any

from config import Settings, load_settings
from normalise import looks_chemistry_related, looks_like_injection
from search import search

REFUSAL_TEXT = "The answer is not in the syllabus material."
_SECTION_LINE_RE = re.compile(r"^\d{1,2}\.\d{1,2}\b")
_WORD_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9+\-]*")
_STOP = {
    "the",
    "a",
    "an",
    "of",
    "and",
    "or",
    "to",
    "in",
    "is",
    "are",
    "what",
    "which",
    "how",
    "why",
    "does",
    "do",
    "for",
    "with",
    "on",
    "by",
    "from",
    "that",
    "this",
    "it",
    "as",
    "be",
    "can",
    "give",
    "state",
    "describe",
    "explain",
}
_WEAK_TERMS = {
    "identify",
    "describe",
    "state",
    "explain",
    "testing",
    "using",
    "calculate",
    "compare",
    "define",
    "give",
    "name",
    "draw",
    "predict",
    "deduce",
    "construct",
    "interpret",
    "evaluate",
    "suggest",
    "limited",
    "including",
    "including",
    "following",
    "between",
    "other",
    "these",
    "their",
    "them",
    "then",
    "when",
    "where",
}


def _tokens(text: str) -> set[str]:
    return {
        token.lower()
        for token in _WORD_RE.findall(text)
        if len(token) > 2 and token.lower() not in _STOP
    }


def answer_question_offline(
    question: str,
    level: str | None = None,
    settings: Settings | None = None,
    fallback: bool | None = None,
) -> dict[str, Any]:
    settings = settings or load_settings()
    if looks_like_injection(question) or not looks_chemistry_related(question):
        return _refusal("out_of_scope")
    results = search(question, k=settings.max_context_chunks, level=level)
    if not results:
        return _refusal("no_retrieval")
    best_score = float(results[0].get("score", 0.0))
    if best_score < settings.min_retrieval_score:
        return _refusal("low_retrieval_score", results, best_score)

    # Offline fallback is intentionally extractive: quote the top chunk(s)
    # rather than pretending to write a model answer. Keep one chunk per
    # section, up to three sections, so two-section questions can be covered.
    selected: list[dict] = []
    seen_sections: set[str] = set()
    for chunk in results:
        section = str(chunk.get("section"))
        if section in seen_sections:
            continue
        seen_sections.add(section)
        selected.append(chunk)
        if len(selected) >= 3:
            break

    parts: list[str] = []
    for chunk in selected:
        text = str(chunk.get("text", ""))
        # Drop the section heading and column markers from the quoted text.
        lines = [
            line.strip()
            for line in text.splitlines()
            if line.strip() and line.strip().lower() not in {"core", "supplement"}
            and not _SECTION_LINE_RE.match(line.strip())
        ]
        quote = " ".join(lines)[:1400].strip()
        if quote:
            source = chunk.get("source_id", "0620_syllabus")
            if chunk.get("section") == "N/A":
                label = f"Source {source}, p. {chunk['page_start']}"
            else:
                label = f"Section {chunk['section']}, p. {chunk['page_start']}"
            parts.append(f"{quote} [{label}]")
    answer = "\n\n".join(parts).strip()
    if not answer:
        return _refusal("no_extractive_text", results, best_score)

    citations = [
        {
            "source_id": chunk.get("source_id", "0620_syllabus"),
            "section": chunk["section"],
            "page": int(chunk["page_start"]),
            "page_end": int(chunk.get("page_end", chunk["page_start"])),
            "chunk_id": chunk["id"],
            "valid": True,
        }
        for chunk in selected
    ]

    return {
        "answer": answer,
        "citations": citations,
        "chunks_used": [
            {
                "id": chunk["id"],
                "section": chunk["section"],
                "section_title": chunk["section_title"],
                "page_start": chunk["page_start"],
                "page_end": chunk["page_end"],
                "score": round(float(chunk.get("score", 0.0)), 4),
                "levels": chunk.get("levels", []),
                "level_tagging": chunk.get("level_tagging", "unknown"),
            }
            for chunk in results
        ],
        "tokens_in": 0,
        "tokens_out": 0,
        "model": "offline-extractive",
        "refused": False,
        "reason": "offline_extractive",
        "retrieval_score": best_score,
        "fallback_used": False,
        "fallback_answer": "",
    }


def _refusal(reason: str, chunks: list[dict] | None = None, score: float | None = None) -> dict[str, Any]:
    return {
        "answer": REFUSAL_TEXT,
        "citations": [],
        "chunks_used": [
            {
                "id": chunk["id"],
                "source_id": chunk.get("source_id", "0620_syllabus"),
                "section": chunk["section"],
                "section_title": chunk["section_title"],
                "page_start": chunk["page_start"],
                "page_end": chunk["page_end"],
                "score": round(float(chunk.get("score", 0.0)), 4),
            }
            for chunk in (chunks or [])
        ],
        "tokens_in": 0,
        "tokens_out": 0,
        "model": "offline-extractive",
        "refused": True,
        "reason": reason,
        "retrieval_score": score,
        "fallback_used": False,
        "fallback_answer": "",
    }


def judge_offline(expected_points: list[str], answer: str) -> tuple[bool, str]:
    """A deterministic keyword-overlap judge, not a model judge."""
    answer_tokens = _tokens(answer)
    if not expected_points:
        return False, "No expected points to judge."
    hits = []
    for point in expected_points:
        point_tokens = _tokens(point)
        overlap = len(point_tokens & answer_tokens) / max(1, len(point_tokens))
        hits.append(overlap >= 0.45)
    correct = sum(hits) >= max(1, (len(hits) + 1) // 2)
    return correct, f"keyword overlap: {sum(hits)}/{len(hits)} expected points"


def generate_offline(section: str, n: int = 5, level: str | None = None, source_id: str | None = None) -> dict[str, Any]:
    """Create deterministic cloze questions from a section, for smoke tests only."""
    from chunk import CHUNKS_PATH  # local import to avoid a cycle at module load

    import json

    chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    selected = [chunk for chunk in chunks if chunk["section"] == section]
    if source_id:
        selected = [chunk for chunk in selected if chunk.get("source_id") == source_id]
    else:
        syllabus = [chunk for chunk in selected if chunk.get("source_id") == "0620_syllabus"]
        if syllabus:
            selected = syllabus
    if not selected:
        raise ValueError(f"Section {section} not found")
    text = "\n".join(chunk.get("text", "") for chunk in selected)
    if level in {"core", "supplement"}:
        level_text = "\n".join(
            chunk.get("level_text", {}).get(level, "")
            for chunk in selected
            if chunk.get("level_tagging") == "reliable"
        )
        if level_text.strip():
            text = level_text
    sentences = []
    for chunk in selected:
        for raw_line in chunk.get("text", "").splitlines():
            line = raw_line.strip()
            if len(line) < 30:
                continue
            if line.lower() in {"core", "supplement"} or _SECTION_LINE_RE.match(line):
                continue
            if line.isdigit():
                continue
            sentences.append((line, chunk))
    questions = []
    for sentence, chunk in sentences:
        words = [w for w in _WORD_RE.findall(sentence) if len(w) >= 5 and w.lower() not in _STOP]
        candidates = [w for w in words if w.lower() not in _WEAK_TERMS]
        chemistry = [w for w in candidates if looks_chemistry_related(w)]
        pool = chemistry or candidates or words
        if not pool:
            continue
        term = max(pool, key=len)
        question = sentence.replace(term, "______", 1)
        if "______" not in question:
            continue
        questions.append(
            {
                "question": f"Fill in the blank: {question}",
                "answer": term,
                "source_id": chunk.get("source_id", "0620_syllabus"),
                "section": section,
                "page": chunk["page_start"],
                "type": "recall",
                "level": level or "both",
                "generator": "offline-template",
            }
        )
        if len(questions) >= n:
            break
    return {"section": section, "n": len(questions), "questions": questions, "generator": "offline-template"}
