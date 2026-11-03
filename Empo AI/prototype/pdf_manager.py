"""Small PDF import helper for the prototype TUI.

Limits are intentionally conservative for a local prototype:
- 25 MB per PDF
- at most 8 PDFs in data/
- at most 120 MB total

After a successful copy, run the existing extract.py and chunk.py scripts so
the new source gets the same chunking/search path as the syllabus.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MAX_PDF_MB = 25
MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024
MAX_PDFS = 8
MAX_TOTAL_MB = 120
MAX_TOTAL_BYTES = MAX_TOTAL_MB * 1024 * 1024


class PdfError(ValueError):
    """A user-fixable PDF import problem."""


def list_pdfs() -> list[Path]:
    return sorted(DATA_DIR.glob("*.pdf"))


def _safe_name(name: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(name).stem).strip("-") or "document"
    return f"{stem}.pdf"


def add_pdf(source: str | Path) -> Path:
    """Copy a PDF into data/ and return its destination path."""
    source = Path(source).expanduser().resolve()
    if not source.exists():
        raise PdfError(f"File not found: {source}")
    if not source.is_file():
        raise PdfError(f"Not a file: {source}")
    if source.suffix.lower() != ".pdf":
        raise PdfError("Only PDF files are supported.")
    size = source.stat().st_size
    if size > MAX_PDF_BYTES:
        raise PdfError(
            f"PDF is too large ({size / 1024 / 1024:.1f} MB). "
            f"Limit: {MAX_PDF_MB} MB per file."
        )

    existing = list_pdfs()
    if source.parent == DATA_DIR and source in existing:
        return source

    if len(existing) >= MAX_PDFS:
        raise PdfError(
            f"Data folder already has {len(existing)} PDFs. "
            f"Limit: {MAX_PDFS} files."
        )
    total = sum(path.stat().st_size for path in existing)
    if total + size > MAX_TOTAL_BYTES:
        raise PdfError(
            f"Adding this PDF would exceed the {MAX_TOTAL_MB} MB total limit."
        )

    dest = DATA_DIR / _safe_name(source.name)
    counter = 2
    while dest.exists():
        dest = DATA_DIR / f"{_safe_name(source.name)[:-4]}-{counter}.pdf"
        counter += 1
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, dest)
    return dest


def reindex() -> int:
    """Run extract.py and chunk.py, then return the new chunk count."""
    for script in ("extract.py", "chunk.py"):
        result = subprocess.run(
            [sys.executable, str(BASE_DIR / script)],
            cwd=BASE_DIR,
            text=True,
            capture_output=True,
        )
        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "").strip().splitlines()
            message = detail[-1] if detail else f"{script} failed"
            raise PdfError(f"Indexing failed: {message}")
    import json

    chunks = json.loads((DATA_DIR / "chunks.json").read_text(encoding="utf-8"))
    from search import reset_index

    reset_index()
    return len(chunks)


def add_and_index(source: str | Path) -> tuple[Path, int]:
    dest = add_pdf(source)
    return dest, reindex()
