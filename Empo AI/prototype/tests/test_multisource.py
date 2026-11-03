"""Tests for multiple PDF sources and the page/paragraph fallback."""

from __future__ import annotations

import json
from pathlib import Path

from chunk import chunk_source, group_by_source

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
CHUNKS_PATH = PROTOTYPE_DIR / "data" / "chunks.json"


def test_group_by_source_splits_two_documents() -> None:
    pages = [
        {"source_id": "a", "source_file": "a.pdf", "page": 1, "text": "hello"},
        {"source_id": "b", "source_file": "b.pdf", "page": 1, "text": "world"},
    ]
    grouped = group_by_source(pages)
    assert set(grouped) == {"a", "b"}
    assert grouped["a"]["source_file"] == "a.pdf"


def test_page_paragraph_fallback() -> None:
    text = ("This is a paragraph about a topic. " * 20) + "\n\n" + ("Another paragraph. " * 20)
    pages = [{"source_id": "notes", "source_file": "notes.pdf", "page": 4, "text": text}]
    chunks, sections = chunk_source("notes", "notes.pdf", pages, max_chars=500)
    assert sections == 0
    assert len(chunks) >= 2
    for chunk in chunks:
        assert chunk["source_id"] == "notes"
        assert chunk["section"] == "N/A"
        assert chunk["id"].startswith("notes:p4")
        assert chunk["page_start"] == chunk["page_end"] == 4
        assert chunk["text"].strip()


def test_syllabus_ids_remain_plain() -> None:
    chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    syllabus = [chunk for chunk in chunks if chunk["source_id"] == "0620_syllabus"]
    assert syllabus
    assert all(":" not in chunk["id"] for chunk in syllabus)
    assert any(chunk["section"] == "9.4" for chunk in syllabus)
