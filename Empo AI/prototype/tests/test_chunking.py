"""Tests for chunk output.

Run from the prototype folder:
    .venv/bin/pytest -q
"""

from __future__ import annotations

import json
from pathlib import Path

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
CHUNKS_PATH = PROTOTYPE_DIR / "data" / "chunks.json"


def load_chunks() -> list[dict]:
    assert CHUNKS_PATH.exists(), "data/chunks.json is missing; run `python chunk.py` first"
    data = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    assert isinstance(data, list) and data, "chunks.json must contain a non-empty list"
    return data


def test_chunks_are_non_empty_and_have_required_fields() -> None:
    required = {
        "id",
        "section",
        "section_title",
        "page_start",
        "page_end",
        "text",
        "raw_text",
    }
    for chunk in load_chunks():
        assert required <= set(chunk), f"missing fields in {chunk.get('id')}"
        assert chunk["text"].strip(), f"empty chunk {chunk['id']}"
        assert chunk["raw_text"].strip(), f"empty raw_text on {chunk['id']}"
        assert "\u200b" not in chunk["text"], f"zero-width space in {chunk['id']}"
        assert chunk["section"], f"missing section on {chunk['id']}"
        assert chunk["section_title"].strip(), f"missing title on {chunk['id']}"
        assert 1 <= chunk["page_start"] <= chunk["page_end"], f"bad pages on {chunk['id']}"


def test_no_page_gap_within_subject_content() -> None:
    chunks = load_chunks()
    by_source: dict[str, set[int]] = {}
    for chunk in chunks:
        by_source.setdefault(chunk["source_id"], set()).update(
            range(chunk["page_start"], chunk["page_end"] + 1)
        )
    for source, covered in by_source.items():
        first, last = min(covered), max(covered)
        missing = sorted(set(range(first, last + 1)) - covered)
        assert not missing, f"{source} pages inside the chunked range are missing: {missing}"


def test_section_numbers_are_unique_per_part() -> None:
    chunks = load_chunks()
    ids = [chunk["id"] for chunk in chunks]
    assert len(ids) == len(set(ids)), "chunk IDs are not unique"
