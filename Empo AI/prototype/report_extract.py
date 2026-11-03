#!/usr/bin/env python3
"""Eyeball the extracted PDF text before chunking.

Usage:
    python report_extract.py
    python report_extract.py --seed 7 --chars 3000
    python report_extract.py --pages 12 13 14 20 39 --full

The report prints page count, characters per page, five sample pages, and
heuristics for tables, bullets, chemical formulae, subscripts/superscripts,
and special symbols. It also writes the selected pages to
data/extract_preview.txt so they can be opened in an editor.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PAGES_PATH = DATA_DIR / "pages.json"
PREVIEW_PATH = DATA_DIR / "extract_preview.txt"

CHEMICAL_TERMS = [
    "H2O",
    "CO2",
    "O2",
    "N2",
    "H2",
    "Na+",
    "Cl-",
    "OH-",
    "SO4",
    "NO3",
    "CH4",
    "NH4+",
    "cm3",
    "dm3",
    "mol dm-3",
]
SPACED_CHEMICAL_RE = re.compile(
    r"\b(?:H|C|N|O|S|Na|Cl|OH|SO|NO|CH|NH)\s*[0-9]\s*(?:H|C|N|O|S|Cl)?\b"
)
SPECIAL_SYMBOLS = ["→", "⇌", "Δ", "°", "μ", "×", "÷", "≤", "≥", "±"]
UNICODE_SUB_SUP_RE = re.compile(r"[₀-₉⁰-⁹⁺⁻]")
BULLET_RE = re.compile(r"^\s*(?:[•●▪◦]|[-–—])\s+")
TABLE_LIKE_RE = re.compile(r"\S(?:\t| {3,})\S")


def load_pages() -> list[dict]:
    if not PAGES_PATH.exists():
        raise FileNotFoundError(
            f"{PAGES_PATH} is missing. Run `python extract.py` first."
        )
    data = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError("data/pages.json must contain a list of page objects")
    for page in data:
        page.setdefault("source_id", "0620_syllabus")
        page.setdefault("source_file", "0620_syllabus.pdf")
    return data


def count_examples(pages: list[dict], pattern: re.Pattern, limit: int = 5) -> list[dict]:
    examples = []
    for page in pages:
        for line in page["text"].splitlines():
            if pattern.search(line):
                examples.append({"page": page["page"], "line": line.strip()})
                if len(examples) >= limit:
                    return examples
    return examples


def page_stats(pages: list[dict]) -> None:
    print(f"Pages: {len(pages)}")
    print(f"Total characters: {sum(len(p['text']) for p in pages):,}")
    print("Characters per page:")
    for page in pages:
        text = page["text"]
        label = "EMPTY" if not text.strip() else f"{len(text):,}"
        print(f"  p.{page['page']:>2}: {label}")

    empty = [p["page"] for p in pages if not p["text"].strip()]
    if empty:
        print(f"\nWARNING: pages with no extracted text: {empty}")
    else:
        print("\nNo empty pages.")


def quality_checks(pages: list[dict]) -> None:
    print("\nQuality checks (heuristics, not proof):")

    bullet_count = sum(
        1 for p in pages for line in p["text"].splitlines() if BULLET_RE.match(line)
    )
    table_like_count = sum(
        1 for p in pages for line in p["text"].splitlines() if TABLE_LIKE_RE.search(line)
    )
    print(f"  bullet-like lines: {bullet_count}")
    print(f"  table-like lines (3+ spaces between words): {table_like_count}")

    print("\nChemical terms:")
    for term in CHEMICAL_TERMS:
        hits = [
            p["page"]
            for p in pages
            if re.search(re.escape(term), p["text"], flags=re.IGNORECASE)
        ]
        if hits:
            print(f"  {term:<10} found on pages {hits[:12]}{'...' if len(hits) > 12 else ''}")
    missing = [
        term
        for term in CHEMICAL_TERMS
        if not any(re.search(re.escape(term), p["text"], flags=re.IGNORECASE) for p in pages)
    ]
    if missing:
        print(f"  not found: {', '.join(missing)}")

    spaced = count_examples(pages, SPACED_CHEMICAL_RE, limit=5)
    if spaced:
        print("\n  Possible spaced-out formulae (check whether subscripts were flattened):")
        for item in spaced:
            print(f"    p.{item['page']}: {item['line'][:160]}")

    print("\nSpecial symbols:")
    for symbol in SPECIAL_SYMBOLS:
        hits = [p["page"] for p in pages if symbol in p["text"]]
        if hits:
            print(f"  {symbol!r:<6} found on pages {hits[:12]}{'...' if len(hits) > 12 else ''}")

    unicode_hits = count_examples(pages, UNICODE_SUB_SUP_RE, limit=5)
    if unicode_hits:
        print("\n  Unicode sub/superscripts found:")
        for item in unicode_hits:
            print(f"    p.{item['page']}: {item['line'][:160]}")
    else:
        print("  Unicode sub/superscripts: none found (subscripts are likely plain digits)")

    zero_width = sum(p["text"].count("\u200b") for p in pages)
    if zero_width:
        print(
            f"\n  Zero-width spaces: {zero_width} found. They often mark a subscript "
            "(for example 'Cl\\u20092'); chunk cleaning removes them, producing 'Cl2'."
        )

    print("\nIonic charges to spot-check:")
    for term in ["Na+", "Cl-", "OH-", "NH4+", "NO3-", "SO4 2-", "SO42-"]:
        hits = [p["page"] for p in pages if term in p["text"]]
        print(f"  {term:<8} {'pages ' + str(hits[:8]) if hits else 'NOT FOUND (may be lost)'}")


    print("\nHonest read:")
    all_text = "\n".join(p["text"] for p in pages)
    has_formula = any(term.lower() in all_text.lower() for term in ["H2O", "CO2", "Na+"])
    has_symbols = any(symbol in all_text for symbol in SPECIAL_SYMBOLS)
    if not all_text.strip():
        print("  BAD: no text layer. OCR or a different PDF is required.")
    elif has_formula and has_symbols:
        print(
            "  USABLE: a text layer with chemical formulae and common symbols was found.\n"
            "  Tables still need a manual check: two-column Core/Supplement content can\n"
            "  be flattened or interleaved. Read the sample pages before trusting chunks."
        )
    elif has_formula:
        print(
            "  PARTIAL: formulae survive, but some special symbols may be missing.\n"
            "  Check arrows and reaction symbols; they matter for chemistry answers."
        )
    elif spaced:
        print(
            "  POOR: formulae may be spaced out (for example 'H 2 O'). A different\n"
            "  extraction mode or a parser with layout awareness is needed before RAG."
        )
    else:
        print(
            "  UNCERTAIN: no obvious chemical formulae were found. The text layer may be\n"
            "  incomplete, or this PDF may not contain the expected subject content."
        )


def show_samples(pages: list[dict], selected: list[int], max_chars: int) -> None:
    by_page = {p["page"]: p["text"] for p in pages}
    print(f"\nSample pages: {selected}")
    chunks = []
    for number in selected:
        text = by_page.get(number, "")
        print(f"\n{'=' * 72}\nPDF page {number}\n{'=' * 72}")
        if max_chars and len(text) > max_chars:
            print(text[:max_chars])
            print(f"\n[... truncated at {max_chars} characters; use --full for all ...]")
        else:
            print(text)
        chunks.append(f"{'=' * 72}\nPDF page {number}\n{'=' * 72}\n{text}")
    PREVIEW_PATH.write_text("\n\n".join(chunks) + "\n", encoding="utf-8")
    print(f"\nFull selected pages written to {PREVIEW_PATH}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=620, help="random seed (default: 620)")
    parser.add_argument(
        "--pages",
        type=int,
        nargs="+",
        help="specific pages to print instead of five random pages",
    )
    parser.add_argument(
        "--chars",
        type=int,
        default=3000,
        help="max characters per sample page; 0 means no limit (default: 3000)",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="print full sample pages (same as --chars 0)",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        pages = load_pages()
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    page_stats(pages)
    quality_checks(pages)

    if args.pages:
        selected = [p for p in args.pages if 1 <= p <= len(pages)]
        invalid = [p for p in args.pages if p < 1 or p > len(pages)]
        if invalid:
            print(f"\nWARNING: ignoring pages outside 1..{len(pages)}: {invalid}")
    else:
        selected = sorted(random.Random(args.seed).sample(range(1, len(pages) + 1), k=min(5, len(pages))))

    show_samples(pages, selected, 0 if args.full else args.chars)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
