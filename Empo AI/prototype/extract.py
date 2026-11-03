#!/usr/bin/env python3
"""Extract every PDF in data/ into data/pages.json.

Usage:
    python extract.py

Each page record contains:
    source_id, source_file, page, text

The source_id is the PDF filename stem, so chunks and citations can point to the
right document when more than one PDF is present.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PAGES_PATH = DATA_DIR / "pages.json"
PRIMARY_SOURCE = "0620_syllabus"


def load_pymupdf():
    try:
        import pymupdf  # type: ignore

        return pymupdf
    except ImportError:
        try:
            import fitz as pymupdf  # type: ignore

            return pymupdf
        except ImportError:
            print(
                "ERROR: pymupdf is not installed.\n"
                "Activate the venv and run:\n"
                "  source .venv/bin/activate.fish\n"
                "  pip install -r requirements.txt",
                file=sys.stderr,
            )
            return None


def source_id_for(path: Path) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", path.stem).strip("-")
    return cleaned or PRIMARY_SOURCE


def extract_pdf(pdf_path: Path, sort: bool = False) -> list[dict]:
    """Return page records for one PDF. Raises FileNotFoundError if missing."""
    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    pymupdf = load_pymupdf()
    if pymupdf is None:
        raise RuntimeError("pymupdf is not available")

    source_id = source_id_for(pdf_path)
    pages: list[dict] = []
    with pymupdf.open(pdf_path) as doc:
        for index, page in enumerate(doc, start=1):
            pages.append(
                {
                    "source_id": source_id,
                    "source_file": pdf_path.name,
                    "page": index,
                    "text": page.get_text("text", sort=sort),
                }
            )
    if not pages:
        raise RuntimeError(f"The PDF has no pages: {pdf_path}")
    return pages


def extract_all_pdfs(data_dir: Path = DATA_DIR, sort: bool = False) -> list[dict]:
    pdf_paths = sorted(data_dir.glob("*.pdf"))
    if not pdf_paths:
        raise FileNotFoundError(
            f"No PDFs found in {data_dir}. Put one or more PDFs there, then run again."
        )
    pages: list[dict] = []
    for path in pdf_paths:
        pages.extend(extract_pdf(path, sort=sort))
    return pages


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        pages = extract_all_pdfs()
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    PAGES_PATH.write_text(
        json.dumps(pages, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    by_source: dict[str, list[dict]] = {}
    for page in pages:
        by_source.setdefault(page["source_id"], []).append(page)
    print(f"Wrote {len(pages)} pages from {len(by_source)} source(s) to {PAGES_PATH}")
    for source_id, rows in by_source.items():
        empty = [r["page"] for r in rows if not r["text"].strip()]
        print(f"  {source_id}: {len(rows)} pages, {sum(len(r['text']) for r in rows):,} chars")
        if empty:
            print(f"    WARNING: pages with no text: {empty}")
    print("Next: python report_extract.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
