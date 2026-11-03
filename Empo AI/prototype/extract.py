#!/usr/bin/env python3
"""Extract the 0620 syllabus PDF into data/pages.json.

Usage:
    python extract.py

The output is a list of {"page": <1-based page number>, "text": <raw text>}.
This script only extracts; it does not clean, chunk, or call a model.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PDF_PATH = DATA_DIR / "0620_syllabus.pdf"
OUTPUT_PATH = DATA_DIR / "pages.json"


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
                "  source .venv/bin/activate\n"
                "  pip install -r requirements.txt",
                file=sys.stderr,
            )
            return None


def extract_pdf(pdf_path: Path = PDF_PATH, sort: bool = False) -> list[dict]:
    """Return a list of page dictionaries. Raises FileNotFoundError if missing."""
    if not pdf_path.exists():
        raise FileNotFoundError(
            f"PDF not found: {pdf_path}\n"
            "Put the Cambridge 0620 syllabus PDF at that path, then run again."
        )

    pymupdf = load_pymupdf()
    if pymupdf is None:
        raise RuntimeError("pymupdf is not available")

    pages: list[dict] = []
    with pymupdf.open(pdf_path) as doc:
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text", sort=sort)
            pages.append({"page": index, "text": text})

    if not pages:
        raise RuntimeError(f"The PDF has no pages: {pdf_path}")
    return pages


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        pages = extract_pdf()
    except (FileNotFoundError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    OUTPUT_PATH.write_text(
        json.dumps(pages, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    empty = [p["page"] for p in pages if not p["text"].strip()]
    print(f"Wrote {len(pages)} pages to {OUTPUT_PATH}")
    print(f"Characters: {sum(len(p['text']) for p in pages):,}")
    if empty:
        print(f"WARNING: pages with no text: {empty}")
    print("Next: python report_extract.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
