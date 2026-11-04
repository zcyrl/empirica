"""Source import helper for the prototype TUI and desktop bridge.

Pro limits (all source kinds share one budget):

- 80 MB per file
- at most 8 source files in data/
- at most 500 MB total

Accepted kinds: `.pdf`, raster photos/notes (`.png` `.jpg` `.jpeg` `.webp`
`.bmp` `.tiff` `.tif`), and markdown/text notes (`.md` `.markdown` `.txt`).

A new source is extracted and chunked on its own, then merged into the
existing pages/chunks files. Scanned PDF pages (little text but embedded
images) get local Tesseract OCR appended with an `[OCR]` marker. Standalone
photos are OCR'd the same way. Markdown is indexed as text with its local
image references recorded. This avoids re-reading every source in the corpus
after each upload. A full reindex remains available when the derived files
are missing or corrupt.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
FIGURES_DIR = DATA_DIR / "figures"
FIGURES_INDEX = DATA_DIR / "figures.json"
MAX_PDF_MB = 80
MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024
MAX_PDFS = 8
MAX_TOTAL_MB = 500
MAX_TOTAL_BYTES = MAX_TOTAL_MB * 1024 * 1024


class PdfError(ValueError):
    """A user-fixable source import problem."""


#: Summary of the most recent import (OCR pages, flags, figures). Read by the
#: desktop bridge after `add_and_index` so the UI can say what happened.
LAST_IMPORT: dict[str, int] = {}


def _source_suffixes() -> set[str]:
    from vision import SOURCE_EXTS

    return set(SOURCE_EXTS)


def list_sources() -> list[Path]:
    suffixes = _source_suffixes()
    return sorted(
        path for path in DATA_DIR.iterdir()
        if path.is_file() and path.suffix.lower().lstrip(".") in suffixes
    )


def list_pdfs() -> list[Path]:
    return sorted(DATA_DIR.glob("*.pdf"))


def _safe_name(name: str, keep_suffix: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(name).stem).strip("-") or "document"
    return f"{stem}{keep_suffix.lower()}"


def add_source_file(source: str | Path) -> Path:
    """Copy a supported source into data/ and return its destination path."""
    from vision import is_supported_source

    source = Path(source).expanduser().resolve()
    if not source.exists():
        raise PdfError(f"File not found: {source}")
    if not source.is_file():
        raise PdfError(f"Not a file: {source}")
    if not is_supported_source(source):
        raise PdfError(
            "Only PDF, image (png/jpg/webp/bmp/tiff), and markdown/text "
            "notes (.md/.txt) can be added."
        )
    size = source.stat().st_size
    if size <= 0:
        raise PdfError(f"{source.name} is empty or could not be read.")
    if size > MAX_PDF_BYTES:
        raise PdfError(
            f"File is too large ({size / 1024 / 1024:.1f} MB). "
            f"Limit: {MAX_PDF_MB} MB per file."
        )

    existing = list_sources()
    if source.parent == DATA_DIR and source in existing:
        return source

    if len(existing) >= MAX_PDFS:
        raise PdfError(
            f"Data folder already has {len(existing)} sources. "
            f"Limit: {MAX_PDFS} files."
        )
    total = sum(path.stat().st_size for path in existing)
    if total + size > MAX_TOTAL_BYTES:
        raise PdfError(
            f"Adding this file would exceed the {MAX_TOTAL_MB} MB total limit."
        )

    suffix = source.suffix.lower()
    dest = DATA_DIR / _safe_name(source.name, suffix)
    counter = 2
    while dest.exists():
        dest = DATA_DIR / f"{_safe_name(source.name, suffix)[: -len(suffix)]}-{counter}{suffix}"
        counter += 1
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, dest)
    return dest


def add_pdf(source: str | Path) -> Path:
    """Copy a PDF into data/. Kept for backward compatibility (tests/TUI)."""
    source = Path(source).expanduser().resolve()
    if source.suffix.lower() != ".pdf":
        raise PdfError("Only PDF files are supported.")
    return add_source_file(source)


def _write_json(path: Path, data: object) -> None:
    """Write a JSON file atomically so an interrupted upload cannot corrupt it."""
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temp.replace(path)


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

    chunks = json.loads((DATA_DIR / "chunks.json").read_text(encoding="utf-8"))
    from search import reset_index

    reset_index()
    return len(chunks)


#: Upper bound on Tesseract pages per import. Far above any real case so far
#: (max observed: 47); pathological scans report the remainder as pending.
OCR_MAX_PAGES_PER_IMPORT = 120


def _augment_scanned_pages(pdf_path: Path, pages: list[dict]) -> dict[str, int]:
    """Append local OCR text to low-text pages that contain images.

    Returns the number of pages augmented. Best-effort: OCR failures leave
    the page unchanged rather than failing the import.
    """
    from extract import load_pymupdf
    from vision import SCANNED_PAGE_MIN_CHARS, ocr_pdf_page

    empty: dict[str, int] = {"ocr_pages": 0, "ocr_pending": 0, "flagged": 0}
    pymupdf = load_pymupdf()
    if pymupdf is None:
        return empty
    try:
        with pymupdf.open(pdf_path) as doc:
            image_counts = [len(page.get_images(full=True)) for page in doc]
    except Exception:  # noqa: BLE001
        return empty
    for page, nimgs in zip(pages, image_counts):
        text = str(page.get("text", ""))
        if len(text.strip()) >= SCANNED_PAGE_MIN_CHARS or nimgs <= 0:
            continue
        if empty["ocr_pages"] >= OCR_MAX_PAGES_PER_IMPORT:
            empty["ocr_pending"] += 1
            continue
        result = ocr_pdf_page(pdf_path, int(page.get("page", 0)))
        empty["ocr_pages"] += 1
        ocr_text = str(result.get("text", "")).strip()
        if len(ocr_text) < 20:
            continue
        from vision import ocr_quality

        if ocr_quality(ocr_text)["looks_real"]:
            page["text"] = (text.strip() + "\n\n[OCR]\n" + ocr_text).strip()
            page["ocr"] = True
        else:
            # Noisy micrograph/photo: indexing garbage would pollute BM25.
            # Leave the page text alone and flag it for on-demand vision.
            page["ocr_low_quality"] = True
            empty["flagged"] += 1
    return empty


def _merge_source(source_id: str, new_pages: list[dict], new_chunks: list[dict]) -> int:
    from chunk import CHUNKS_PATH
    from extract import PAGES_PATH
    from search import reset_index

    pages = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
    chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    pages = [p for p in pages if str(p.get("source_id")) != source_id] + new_pages
    chunks = [c for c in chunks if str(c.get("source_id")) != source_id] + new_chunks
    _write_json(PAGES_PATH, pages)
    _write_json(CHUNKS_PATH, chunks)
    reset_index()
    return len(chunks)


def _index_pdf(dest: Path) -> int:
    from chunk import CHUNKS_PATH, DEFAULT_MAX_CHARS, chunk_source
    from extract import PAGES_PATH, extract_pdf, source_id_for
    from vision import extract_figures

    if not PAGES_PATH.exists() or not CHUNKS_PATH.exists():
        total = reindex()
    else:
        try:
            pages = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
            chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return reindex()
        if not isinstance(pages, list) or not isinstance(chunks, list):
            return reindex()
        if not pages or not chunks:
            return reindex()

        global LAST_IMPORT
        source_id = source_id_for(dest)
        new_pages = extract_pdf(dest)
        if not new_pages:
            raise PdfError(f"No pages could be extracted from {dest.name}.")
        # Mutate in place: api_server holds a reference to this same dict.
        LAST_IMPORT.clear()
        LAST_IMPORT["pages"] = len(new_pages)
        LAST_IMPORT.update(_augment_scanned_pages(dest, new_pages))
        new_chunks, _sections = chunk_source(
            source_id, dest.name, new_pages, DEFAULT_MAX_CHARS,
        )
        if not new_chunks:
            raise PdfError(
                f"No searchable text could be extracted from {dest.name}. "
                "Scanned PDFs need OCR first."
            )
        total = _merge_source(source_id, new_pages, new_chunks)
    # Extract display figures for the new PDF (best-effort, never fatal).
    try:
        figures = extract_figures(dest, FIGURES_DIR)
        _merge_figures(dest.stem, figures)
        LAST_IMPORT["figures"] = len(figures)
    except Exception:  # noqa: BLE001
        LAST_IMPORT.setdefault("figures", 0)
    return total


def _merge_figures(source_stem: str, figures: list[dict]) -> None:
    try:
        index = json.loads(FIGURES_INDEX.read_text(encoding="utf-8"))
        if not isinstance(index, list):
            index = []
    except (OSError, json.JSONDecodeError):
        index = []
    index = [f for f in index if str(f.get("source_id")) != source_stem] + figures
    _write_json(FIGURES_INDEX, index)


def _index_image(dest: Path) -> int:
    from chunk import CHUNKS_PATH
    from extract import PAGES_PATH, source_id_for
    from vision import ingest_markdown  # noqa: F401 (keeps import shape obvious)
    from vision import ocr_image

    if not PAGES_PATH.exists() or not CHUNKS_PATH.exists():
        raise PdfError("Index is missing. Reindex PDFs first, then add images.")
    try:
        pages = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
        chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PdfError(f"Index is corrupt: {exc}") from None
    source_id = source_id_for(dest)
    result = ocr_image(dest)
    ocr_text = str(result.get("text", "")).strip()
    if len(ocr_text) < 20:
        raise PdfError(
            f"No readable text found in {dest.name} "
            f"({'tesseract unavailable' if not result.get('available') else 'image may be a diagram without text'}). "
            "Photos of typed/handwritten notes work best."
        )
    page = {"source_id": source_id, "source_file": dest.name, "page": 1,
            "text": f"[OCR image {dest.name}]\n{ocr_text}", "ocr": True,
            "kind": "image-ocr"}
    chunk = {"id": f"{source_id}:img1", "source_id": source_id,
             "source_file": dest.name, "section": "N/A",
             "section_title": f"Image {dest.name}", "page_start": 1, "page_end": 1,
             "text": page["text"], "raw_text": page["text"],
             "levels": [], "level_text": {}, "level_tagging": "unknown",
             "kind": "image-ocr", "image_path": str(dest)}
    return _merge_source(source_id, [page], [chunk])


def _index_markdown(dest: Path) -> int:
    from chunk import CHUNKS_PATH
    from extract import PAGES_PATH, source_id_for
    from vision import ingest_markdown

    if not PAGES_PATH.exists() or not CHUNKS_PATH.exists():
        raise PdfError("Index is missing. Reindex PDFs first, then add notes.")
    try:
        pages = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
        chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise PdfError(f"Index is corrupt: {exc}") from None
    data = ingest_markdown(dest)
    if len(data["text"]) < 20:
        raise PdfError(f"{dest.name} has almost no text to index.")
    source_id = source_id_for(dest)
    page = {"source_id": source_id, "source_file": dest.name, "page": 1,
            "text": data["text"], "kind": "markdown",
            "image_refs": data["image_refs"]}
    chunk = {"id": f"{source_id}:md1", "source_id": source_id,
             "source_file": dest.name, "section": "N/A",
             "section_title": dest.stem.replace("-", " ")[:80],
             "page_start": 1, "page_end": 1,
             "text": data["text"], "raw_text": data["text"],
             "levels": [], "level_text": {}, "level_tagging": "unknown",
             "kind": "markdown", "image_refs": data["image_refs"]}
    return _merge_source(source_id, [page], [chunk])


def index_one(path: Path) -> int:
    """Extract and chunk one source file, then merge it into the corpus."""
    from vision import is_image_file, is_text_source

    path = Path(path)
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return _index_pdf(path)
    if is_image_file(path):
        return _index_image(path)
    if is_text_source(path):
        return _index_markdown(path)
    raise PdfError(f"Unsupported source type: {path.name}")


def load_figures() -> list[dict]:
    try:
        data = json.loads(FIGURES_INDEX.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, json.JSONDecodeError):
        return []


def add_and_index(source: str | Path) -> tuple[Path, int]:
    global LAST_IMPORT
    LAST_IMPORT.clear()
    existing = set(list_sources())
    dest = add_source_file(source)
    is_new = dest not in existing
    try:
        return dest, index_one(dest)
    except Exception:
        if is_new:
            dest.unlink(missing_ok=True)
        raise
