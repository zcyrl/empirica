#!/usr/bin/env python3
"""Chunk extracted PDF text into searchable chunks.

Usage:
    python chunk.py
    python chunk.py --max-chars 3000

Input:  data/pages.json  (from extract.py)
Output: data/chunks.json

Multiple PDFs are supported. Each chunk stores a source_id. The primary
Cambridge syllabus keeps its existing plain section IDs (1.1, 9.4, ...); other
documents use source-prefixed IDs. A PDF with numbered headings is chunked by
heading; a PDF without them is chunked by page and paragraph.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from normalise import normalise_text

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PAGES_PATH = DATA_DIR / "pages.json"
CHUNKS_PATH = DATA_DIR / "chunks.json"
PRIMARY_SOURCE = "0620_syllabus"
DEFAULT_MAX_CHARS = 3500

# "1.1 Solids, liquids and gases", "10.3 Air quality and climate continued"
HEADING_RE = re.compile(r"^\s*(\d{1,2}\.\d{1,2})\s+([A-Z][^\n]{1,100}?)\s*$")
CONTINUED_RE = re.compile(r"\s+(?:continued|cont\.?)\s*$", re.IGNORECASE)

# Running header/footer from the Cambridge PDF. Remove them before chunking.
HEADER_RE = re.compile(
    r"^\s*Cambridge IGCSE Chemistry 0620 syllabus for 2026, 2027 and 2028\.",
    re.IGNORECASE,
)
FOOTER_RE = re.compile(
    r"^\s*Back to contents page\s+www\.cambridgeinternational\.org/igcse\s+\d+\s*$",
    re.IGNORECASE,
)
FOOTER_ONLY_RE = re.compile(
    r"^\s*(?:Back to contents page|www\.cambridgeinternational\.org/igcse(?:\s+\d+)?)\s*$",
    re.IGNORECASE,
)

# The subject content ends before the assessment chapter. Stop there so the
# last syllabus section does not swallow the glossary/periodic table.
END_HEADING_RE = re.compile(
    r"^\s*[4-9]\s+(?:Details of the assessment|What else you need to know)\s*$",
    re.IGNORECASE,
)


def clean_page_text(text: str, page_number: int | None = None) -> str:
    """Remove running headers/footers and normalize whitespace, keeping lines."""
    text = text.replace("\u00a0", " ").replace("\u200b", "")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    kept: list[str] = []
    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        if HEADER_RE.match(line) or FOOTER_RE.match(line) or FOOTER_ONLY_RE.match(line):
            continue
        kept.append(line)

    # The running page number sits near the top. Drop a standalone number that
    # matches this page, but only in the first few non-empty lines.
    if page_number is not None:
        cleaned: list[str] = []
        seen = 0
        for line in kept:
            if line.strip():
                seen += 1
                if seen <= 6 and line.strip() == str(page_number):
                    continue
            cleaned.append(line)
        kept = cleaned

    out: list[str] = []
    blank = False
    for line in kept:
        if line.strip():
            out.append(line)
            blank = False
        elif not blank:
            out.append("")
            blank = True
    return "\n".join(out).strip("\n")


def plausible_heading(number: str, title: str) -> bool:
    """Reject table rows and prose that happen to start with a number."""
    title = title.strip()
    if not title or len(title) < 3 or len(title) > 100:
        return False
    if not any(ch.isalpha() for ch in title):
        return False
    if not title[0].isupper():
        return False
    if title.endswith((".", ",", ";")):
        return False
    if "|" in title or "\t" in title:
        return False
    if title.lower() in {"core", "supplement", "continued"}:
        return False
    if not re.search(r"[A-Za-z]{2,}", title):
        return False
    return True


def collect_sections(pages: list[dict], stop_at_assessment: bool = True) -> list[dict]:
    """Return sections with their raw lines and page numbers."""
    sections: list[dict] = []
    current: dict | None = None

    for page in pages:
        page_number = int(page["page"])
        text = clean_page_text(str(page.get("text", "")), page_number)
        for line in text.splitlines():
            if current is not None and stop_at_assessment and END_HEADING_RE.match(line):
                sections.append(current)
                return sections

            match = HEADING_RE.match(line)
            if match and plausible_heading(match.group(1), match.group(2)):
                number = match.group(1)
                raw_title = match.group(2).strip()
                is_continued = bool(CONTINUED_RE.search(raw_title))
                title = CONTINUED_RE.sub("", raw_title).strip()

                if current is not None and current["section"] == number:
                    current["lines"].append((page_number, line.strip()))
                    if not is_continued and title != current["section_title"]:
                        print(
                            f"WARNING: section {number} heading repeated with a different "
                            f"title on page {page_number}: {title!r}",
                            file=sys.stderr,
                        )
                    continue

                if current is not None:
                    sections.append(current)

                current = {
                    "section": number,
                    "section_title": title,
                    "lines": [(page_number, line.strip())],
                }
                continue

            if current is not None:
                current["lines"].append((page_number, line))

    if current is not None:
        sections.append(current)
    return sections


def _paragraphs(lines: list[tuple[int, str]]) -> list[list[tuple[int, str]]]:
    """Group non-empty lines into paragraphs, keeping blank lines as separators."""
    paragraphs: list[list[tuple[int, str]]] = []
    buf: list[tuple[int, str]] = []
    for page, line in lines:
        if line.strip():
            buf.append((page, line))
        elif buf:
            paragraphs.append(buf)
            buf = []
    if buf:
        paragraphs.append(buf)
    return paragraphs


def tag_levels(raw_text: str) -> tuple[list[str], dict[str, str], str]:
    """Split a chunk into Core/Supplement segments when the markers are clear."""
    segments: dict[str, list[str]] = {"core": [], "supplement": []}
    markers: list[str] = []
    current: str | None = None

    for line in raw_text.splitlines():
        marker = line.strip().lower()
        if marker in {"core", "supplement"}:
            current = marker
            markers.append(marker)
            continue
        if current is not None:
            segments[current].append(line)

    level_text: dict[str, str] = {}
    for level, lines in segments.items():
        text = normalise_text("\n".join(lines)).strip()
        if len(text) >= 60:
            level_text[level] = text

    if not markers or not level_text:
        return [], {}, "unknown"

    ambiguous = markers.count("core") > 1 or markers.count("supplement") > 1
    empty_marker = any(marker in markers and marker not in level_text for marker in ("core", "supplement"))
    status = "partial" if ambiguous or empty_marker else "reliable"
    levels = [level for level in ("core", "supplement") if level in level_text]
    return levels, level_text, status


def split_section(
    section: dict,
    max_chars: int,
    *,
    source_id: str = PRIMARY_SOURCE,
    source_file: str = "",
    id_base: str | None = None,
) -> list[dict]:
    """Split one section (or page) into one or more chunks at paragraph boundaries."""
    paragraphs = _paragraphs(section["lines"])
    if not paragraphs:
        return []

    parts: list[list[tuple[int, str]]] = []
    current: list[tuple[int, str]] = []
    current_len = 0

    def flush() -> None:
        nonlocal current, current_len
        if current:
            parts.append(current)
            current = []
            current_len = 0

    for paragraph in paragraphs:
        paragraph_text = "\n".join(line for _, line in paragraph)
        paragraph_len = len(paragraph_text) + 1

        if current and current_len + paragraph_len > max_chars:
            flush()

        if paragraph_len > max_chars:
            for page, line in paragraph:
                add = len(line) + 1
                if current and current_len + add > max_chars:
                    flush()
                current.append((page, line))
                current_len += add
            flush()
            continue

        current.extend(paragraph)
        current_len += paragraph_len

    flush()

    chunks: list[dict] = []
    total = len(parts)
    for index, part in enumerate(parts, start=1):
        raw_text = "\n".join(line for _, line in part).strip()
        pages = [page for page, line in part if line.strip()]
        if not raw_text or not pages:
            continue
        text = normalise_text(raw_text)
        levels, level_text, level_tagging = tag_levels(raw_text)
        if id_base:
            chunk_id = id_base if total == 1 else f"{id_base}-{index}"
        elif source_id == PRIMARY_SOURCE:
            chunk_id = section["section"] if total == 1 else f"{section['section']}-{index}"
        else:
            base = f"{source_id}:{section['section']}"
            chunk_id = base if total == 1 else f"{base}-{index}"
        chunks.append(
            {
                "id": chunk_id,
                "source_id": source_id,
                "source_file": source_file,
                "section": section["section"],
                "section_title": section["section_title"],
                "page_start": min(pages),
                "page_end": max(pages),
                "text": text,
                "raw_text": raw_text,
                "levels": levels,
                "level_text": level_text,
                "level_tagging": level_tagging,
            }
        )
    return chunks


def chunk_by_pages(
    pages: list[dict], source_id: str, source_file: str, max_chars: int
) -> list[dict]:
    """Fallback chunking: page-by-page, packed at paragraph boundaries."""
    chunks: list[dict] = []
    for page in pages:
        page_number = int(page["page"])
        text = clean_page_text(str(page.get("text", "")), page_number)
        lines = [(page_number, line) for line in text.splitlines()]
        fake = {
            "section": "N/A",
            "section_title": f"Page {page_number}",
            "lines": lines,
        }
        chunks.extend(
            split_section(
                fake,
                max_chars,
                source_id=source_id,
                source_file=source_file,
                id_base=f"{source_id}:p{page_number}",
            )
        )
    return chunks


def group_by_source(pages: list[dict]) -> dict[str, dict]:
    grouped: dict[str, dict] = {}
    for page in pages:
        source_id = str(page.get("source_id") or PRIMARY_SOURCE)
        source_file = str(page.get("source_file") or f"{source_id}.pdf")
        grouped.setdefault(
            source_id, {"source_file": source_file, "pages": []}
        )["pages"].append(page)
    return grouped


def chunk_source(source_id: str, source_file: str, pages: list[dict], max_chars: int) -> tuple[list[dict], int]:
    sections = collect_sections(pages, stop_at_assessment=(source_id == PRIMARY_SOURCE))
    if sections:
        chunks: list[dict] = []
        # Textbooks reuse section numbers across chapters (e.g. two "3.6"
        # blocks). Suffix repeat occurrences so chunk IDs stay unique;
        # citations match on section+page, so existing references keep working.
        seen: dict[str, int] = {}
        for section in sections:
            seen[section["section"]] = seen.get(section["section"], 0) + 1
            occurrence = seen[section["section"]]
            if occurrence > 1:
                if source_id == PRIMARY_SOURCE:
                    id_base = f"{section['section']}-r{occurrence}"
                else:
                    id_base = f"{source_id}:{section['section']}-r{occurrence}"
            else:
                id_base = None
            chunks.extend(
                split_section(
                    section,
                    max_chars,
                    source_id=source_id,
                    source_file=source_file,
                    id_base=id_base,
                )
            )
        if chunks:
            return chunks, len(sections)
    return chunk_by_pages(pages, source_id, source_file, max_chars), 0


def page_ranges(numbers: list[int]) -> str:
    if not numbers:
        return "none"
    ranges: list[str] = []
    start = prev = numbers[0]
    for number in numbers[1:]:
        if number == prev + 1:
            prev = number
            continue
        ranges.append(str(start) if start == prev else f"{start}-{prev}")
        start = prev = number
    ranges.append(str(start) if start == prev else f"{start}-{prev}")
    return ", ".join(ranges)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--max-chars",
        type=int,
        default=DEFAULT_MAX_CHARS,
        help=f"split sections/paragraphs longer than this (default: {DEFAULT_MAX_CHARS})",
    )
    parser.add_argument(
        "--pages",
        type=Path,
        default=PAGES_PATH,
        help="input pages JSON (default: data/pages.json)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=CHUNKS_PATH,
        help="output chunks JSON (default: data/chunks.json)",
    )
    args = parser.parse_args()

    if args.max_chars < 500:
        print("ERROR: --max-chars must be at least 500", file=sys.stderr)
        return 1
    if not args.pages.exists():
        print(
            f"ERROR: {args.pages} is missing. Run `python extract.py` first.",
            file=sys.stderr,
        )
        return 1

    try:
        pages = json.loads(args.pages.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        print(f"ERROR: could not read {args.pages}: {exc}", file=sys.stderr)
        return 1
    if not isinstance(pages, list) or not pages:
        print(f"ERROR: {args.pages} must contain a non-empty list of pages", file=sys.stderr)
        return 1

    grouped = group_by_source(pages)
    all_chunks: list[dict] = []
    print(f"Sources: {len(grouped)}")
    for source_id, source in grouped.items():
        source_pages = source["pages"]
        chunks, section_count = chunk_source(
            source_id, source["source_file"], source_pages, args.max_chars
        )
        all_chunks.extend(chunks)
        covered: set[int] = set()
        for chunk in chunks:
            covered.update(range(chunk["page_start"], chunk["page_end"] + 1))
        max_page = max(int(p["page"]) for p in source_pages)
        missing = sorted(set(range(1, max_page + 1)) - covered)
        print(
            f"  {source_id}: {len(chunks)} chunks, "
            f"{section_count or 'page'} sections, pages 1-{max_page}"
        )
        if missing:
            print(f"    pages in no chunk: {page_ranges(missing)}")

    if not all_chunks:
        print("ERROR: no non-empty chunks were produced.", file=sys.stderr)
        return 1

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(all_chunks, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    shortest = min(all_chunks, key=lambda c: len(c["text"]))
    longest = max(all_chunks, key=lambda c: len(c["text"]))
    print(f"\nWrote {len(all_chunks)} chunks to {args.output}")
    print(
        f"Shortest: {shortest['id']} — {len(shortest['text'])} chars, "
        f"pages {shortest['page_start']}-{shortest['page_end']}"
    )
    print(
        f"Longest:  {longest['id']} — {len(longest['text'])} chars, "
        f"pages {longest['page_start']}-{longest['page_end']}"
    )
    oversized = [c["id"] for c in all_chunks if len(c["text"]) > args.max_chars + 200]
    if oversized:
        print(f"WARNING: chunks over the size limit: {oversized}")
    empty = [c["id"] for c in all_chunks if not c["text"].strip()]
    if empty:
        print(f"WARNING: empty chunks: {empty}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
