#!/usr/bin/env python3
"""BM25 search over the syllabus chunks.

Usage:
    python search.py "reactivity series"
    python search.py "Cl-" --k 5 --level core

The index is built from the normalised ``text`` field. ``raw_text`` is kept in
chunks.json for citations, but search uses the normalised version so split
charges and subscripts still match.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from rank_bm25 import BM25Okapi

from normalise import normalise_query, tokenize

BASE_DIR = Path(__file__).resolve().parent
CHUNKS_PATH = BASE_DIR / "data" / "chunks.json"
SECTION_RE = re.compile(r"\b(\d{1,2}\.\d{1,2})\b")

_index_cache: tuple[list[dict], BM25Okapi] | None = None


def load_chunks(path: Path = CHUNKS_PATH) -> list[dict]:
    if not path.exists():
        raise FileNotFoundError(
            f"{path} is missing. Run `python chunk.py` first."
        )
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list) or not data:
        raise ValueError(f"{path} must contain a non-empty list of chunks")
    return data


def get_index(path: Path = CHUNKS_PATH) -> tuple[list[dict], BM25Okapi]:
    global _index_cache
    if _index_cache is None:
        chunks = load_chunks(path)
        tokenized = [tokenize(str(chunk.get("text", ""))) for chunk in chunks]
        _index_cache = (chunks, BM25Okapi(tokenized))
    return _index_cache


def search(
    query: str,
    k: int = 5,
    level: str | None = None,
    path: Path = CHUNKS_PATH,
) -> list[dict]:
    """Return the top k chunks with a ``score`` field, highest first."""
    chunks, bm25 = get_index(path)
    query_tokens = tokenize(normalise_query(query))
    if not query_tokens:
        return []

    # Filtering by level is a preference, not a hard restriction: a section
    # whose tagging is partial still falls back to the full text.
    eligible_indices = list(range(len(chunks)))
    if level in {"core", "supplement"}:
        filtered = [
            index
            for index, chunk in enumerate(chunks)
            if chunk.get("level_tagging") == "reliable"
            and chunk.get("level_text", {}).get(level)
        ]
        if filtered:
            eligible_indices = filtered

    scores = bm25.get_scores(query_tokens)
    # A section number in the question is a strong signal ("section 6.1").
    query_sections = set(SECTION_RE.findall(query))
    if query_sections:
        for index in eligible_indices:
            if chunks[index].get("section") in query_sections:
                scores[index] += 50.0
    ranked = sorted(eligible_indices, key=lambda index: scores[index], reverse=True)[: max(1, k)]

    results: list[dict] = []
    for index in ranked:
        if scores[index] <= 0:
            continue
        chunk = dict(chunks[index])
        chunk["score"] = float(scores[index])
        results.append(chunk)
    return results


def preview(text: str, limit: int = 220) -> str:
    flat = " ".join(text.split())
    return flat[:limit] + ("..." if len(flat) > limit else "")


def reset_index() -> None:
    """Clear the cached BM25 index after chunks.json is rebuilt."""
    global _index_cache
    _index_cache = None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query", help="search query")
    parser.add_argument("-k", type=int, default=5, help="number of results (default: 5)")
    parser.add_argument(
        "--level",
        choices=["core", "supplement"],
        help="prefer sections with a reliable Core/Supplement tag",
    )
    args = parser.parse_args()

    try:
        results = search(args.query, k=args.k, level=args.level)
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if not results:
        print("No results. Try a chemistry term from the syllabus.")
        return 0

    print(f'Query: "{args.query}"  (normalised: "{normalise_query(args.query)}")')
    for rank, result in enumerate(results, start=1):
        source = result.get("source_id", "0620_syllabus")
        source_label = f"[{source}] " if source != "0620_syllabus" else ""
        print(
            f"\n{rank}. {source_label}Section {result['section']}: {result['section_title']}\n"
            f"   pages {result['page_start']}-{result['page_end']} | "
            f"score {result['score']:.3f} | levels {result.get('levels') or 'unknown'}\n"
            f"   {preview(result.get('text', ''))}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
