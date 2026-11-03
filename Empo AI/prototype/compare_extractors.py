#!/usr/bin/env python3
"""Compare PyMuPDF text with `pdftotext -layout` on selected pages.

This is a diagnostic script, not part of the answer pipeline. It helps decide
whether the main extractor should change. It never calls a model.

Usage:
    python compare_extractors.py
    python compare_extractors.py --pages 12 13 14 15 20 39 --chars 1400
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import pymupdf

BASE_DIR = Path(__file__).resolve().parent
PDF_PATH = BASE_DIR / "data" / "0620_syllabus.pdf"


def pymupdf_text(page_number: int) -> str:
    with pymupdf.open(PDF_PATH) as doc:
        return doc[page_number - 1].get_text("text")


def pdftotext_layout(page_number: int) -> str:
    result = subprocess.run(
        [
            "pdftotext",
            "-layout",
            "-f",
            str(page_number),
            "-l",
            str(page_number),
            str(PDF_PATH),
            "-",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return result.stdout


def metrics(label: str, text: str) -> str:
    lines = text.splitlines()
    same_line = sum(
        1 for line in lines if "Core" in line and "Supplement" in line
    )
    wide = sum(1 for line in lines if "   " in line)
    return f"{label}: {len(lines)} lines, Core+Supplement same line={same_line}, wide lines={wide}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages", type=int, nargs="+", default=[12, 13, 14, 15, 20, 39])
    parser.add_argument("--chars", type=int, default=1200)
    args = parser.parse_args()

    if not PDF_PATH.exists():
        print(f"ERROR: {PDF_PATH} is missing", file=sys.stderr)
        return 1
    if shutil.which("pdftotext") is None:
        print("ERROR: pdftotext is not installed", file=sys.stderr)
        return 1
    try:
        for page in args.pages:
            print("=" * 78)
            print(f"PDF page {page}")
            print("=" * 78)
            pymu = pymupdf_text(page)
            pdft = pdftotext_layout(page)
            print(metrics("PyMuPDF", pymu))
            print(metrics("pdftotext -layout", pdft))
            print("\n--- PyMuPDF ---")
            print(pymu[: args.chars])
            print("\n--- pdftotext -layout ---")
            print(pdft[: args.chars])
    except FileNotFoundError:
        print("ERROR: pdftotext is not installed", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as exc:
        print(f"ERROR: pdftotext failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
