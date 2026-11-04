#!/usr/bin/env python3
"""Image + markdown ingestion for the Empo prototype.

Covers the "scan" side of the vision work: photos of notes, textbook figures,
scanned PDF pages, and `.md` files with image references.

Engine ladder (same shape as the Kensaku OCR ladder in
`01-research/kensaku/03-image-and-ocr.md`):

1. **Tesseract (local, free)** — always tried first for text indexing. Good on
   clean diagrams and photos of notes; fails on noisy micrographs (recorded in
   the vision eval). Never a hard dependency: returns `available=False` when
   the binary is missing.
2. **Vision model (accurate, metered)** — used on demand via
   :func:`describe_image` when the user asks about an image or a page has
   figures but almost no text. Needs `max_tokens>=1500` because the configured
   reasoning model spends ~600-1300 tokens thinking before answering.

Pixel image generation is deliberately **not** part of this module. Generated
visuals are deterministic SVG diagrams in `diagrams.py`, grounded in cited
chunks. See `docs` there for why diffusion output was rejected for study
diagrams.
"""

from __future__ import annotations

import base64
import io
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

IMAGE_EXTS = frozenset({"png", "jpg", "jpeg", "webp", "bmp", "tiff", "tif"})
TEXT_EXTS = frozenset({"md", "markdown", "txt"})
SOURCE_EXTS = frozenset({"pdf"} | set(IMAGE_EXTS) | set(TEXT_EXTS))

# Pages with fewer text chars than this (but with embedded images) are treated
# as scanned and sent through OCR during incremental indexing.
SCANNED_PAGE_MIN_CHARS = 200

_MD_IMAGE_RE = re.compile(r"!\[[^\]]*\]\(([^)]+)\)")


def is_image_file(path: Path) -> bool:
    return path.suffix.lower().lstrip(".") in IMAGE_EXTS


def is_text_source(path: Path) -> bool:
    return path.suffix.lower().lstrip(".") in TEXT_EXTS


def is_supported_source(path: Path) -> bool:
    return path.suffix.lower().lstrip(".") in SOURCE_EXTS


def tesseract_available() -> bool:
    return shutil.which("tesseract") is not None


def _normalise_ocr_text(text: str) -> str:
    text = text.replace("\x0c", "\n")
    lines = [line.strip() for line in text.splitlines()]
    lines = [line for line in lines if line]
    return "\n".join(lines).strip()


def ocr_image(
    path: str | Path,
    *,
    psm: int = 6,
    lang: str = "eng",
    timeout: int = 120,
) -> dict[str, Any]:
    """Run local Tesseract OCR over one image file.

    Returns `{"text", "engine", "available", "word_count"}`. Never raises for
    missing binary or bad images — reports `available=False` / empty text so
    callers can fall through to the vision model.
    """
    path = Path(path)
    if not path.exists():
        return {"text": "", "engine": "tesseract", "available": False, "word_count": 0,
                "reason": f"File not found: {path}"}
    if not tesseract_available():
        return {"text": "", "engine": "tesseract", "available": False, "word_count": 0,
                "reason": "tesseract binary not found"}
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return {"text": "", "engine": "tesseract", "available": False, "word_count": 0,
                "reason": "pillow is not installed"}
    try:
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("L")
            # Upscale small images; Tesseract needs ~300 dpi equivalent.
            if max(im.size) < 1200:
                scale = 2
                im = im.resize((im.width * scale, im.height * scale))
            with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
                im.save(tmp.name, format="PNG")
                proc = subprocess.run(
                    ["tesseract", tmp.name, "stdout", "--psm", str(psm), "-l", lang],
                    capture_output=True, text=True, timeout=timeout,
                )
    except subprocess.TimeoutExpired:
        return {"text": "", "engine": "tesseract", "available": True, "word_count": 0,
                "reason": "tesseract timed out"}
    except Exception as exc:  # noqa: BLE001 - report, don't crash indexing
        return {"text": "", "engine": "tesseract", "available": True, "word_count": 0,
                "reason": f"{type(exc).__name__}: {exc}"}
    if proc.returncode != 0:
        return {"text": "", "engine": "tesseract", "available": True, "word_count": 0,
                "reason": (proc.stderr or "").strip()[:200] or f"exit {proc.returncode}"}
    text = _normalise_ocr_text(proc.stdout)
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9'-]*", text)
    return {"text": text, "engine": "tesseract", "available": True,
            "word_count": len(words), "reason": ""}


def ocr_pdf_page(
    pdf_path: str | Path, pageno: int, *, dpi: int = 150, **kwargs: Any
) -> dict[str, Any]:
    """Render one PDF page to PNG and OCR it. 1-based page numbers."""
    from extract import load_pymupdf  # local import: extract has no vision deps

    pymupdf = load_pymupdf()
    if pymupdf is None:
        return {"text": "", "engine": "tesseract", "available": False, "word_count": 0,
                "reason": "pymupdf is not available"}
    pdf_path = Path(pdf_path)
    try:
        with pymupdf.open(pdf_path) as doc:
            if not 1 <= pageno <= len(doc):
                return {"text": "", "engine": "tesseract", "available": False,
                        "word_count": 0, "reason": f"page {pageno} out of range"}
            page = doc[pageno - 1]
            pix = page.get_pixmap(dpi=dpi)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
                pix.save(tmp.name)
                result = ocr_image(tmp.name, **kwargs)
                result["page"] = pageno
                result["source_file"] = pdf_path.name
                return result
    except Exception as exc:  # noqa: BLE001
        return {"text": "", "engine": "tesseract", "available": False, "word_count": 0,
                "reason": f"{type(exc).__name__}: {exc}"}


def ocr_quality(text: str) -> dict[str, Any]:
    """Heuristic gate so OCR garbage never pollutes the search index.

    Calibrated on the pilot corpus (`run_vision_eval.py`): a clean textbook
    diagram scores ~0.65 alpha-word ratio, a noisy micrograph ~0.06.
    """
    tokens = re.findall(r"\S+", text)
    alpha4 = [t for t in tokens if re.fullmatch(r"[A-Za-z]{4,}", t)]
    ratio = len(alpha4) / max(1, len(tokens))
    return {"alpha4_count": len(alpha4), "ratio": round(ratio, 3),
            "looks_real": len(alpha4) >= 5 and ratio >= 0.25}


def _thumbnail_jpeg(path: str | Path, max_side: int = 768, quality: int = 75) -> bytes:
    from PIL import Image, ImageOps

    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((max_side, max_side))
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=quality)
        return buf.getvalue()


def describe_image(
    path: str | Path,
    prompt: str = "List all text labels visible in this image. Reply as a comma-separated list, nothing else.",
    settings: Any | None = None,
    *,
    max_tokens: int = 4000,
) -> dict[str, Any]:
    """Ask the configured vision-capable chat model to describe an image.

    Vision needs a large output budget: the reasoning model spends ~600-1300
    tokens thinking before the answer. Retries once with a direct nudge on
    empty content (same pattern as `answer.py`).
    """
    from answer import EMPTY_ANSWER_NUDGE, call_model
    from config import load_settings

    settings = settings or load_settings()
    path = Path(path)
    if not path.exists():
        raise ValueError(f"Image not found: {path}")
    if not is_image_file(path) and path.suffix.lower() != ".png":
        raise ValueError(f"Not a supported image file: {path.name}")
    jpeg = _thumbnail_jpeg(path)
    b64 = base64.b64encode(jpeg).decode()
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": "You are an OCR assistant. Reply with only what was requested."},
        {"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
        ]},
    ]
    response = call_model(messages, max_tokens=max_tokens, settings=settings)
    text = (response.choices[0].message.content or "").strip()
    usage = getattr(response, "usage", None)
    tokens_in = int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0
    tokens_out = int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0
    if not text:
        retry = call_model(
            [*messages,
             {"role": "user", "content": EMPTY_ANSWER_NUDGE}],
            max_tokens=min(max_tokens * 2, 16000), settings=settings,
        )
        text = (retry.choices[0].message.content or "").strip()
        retry_usage = getattr(retry, "usage", None)
        if retry_usage:
            tokens_in += int(getattr(retry_usage, "prompt_tokens", 0) or 0)
            tokens_out += int(getattr(retry_usage, "completion_tokens", 0) or 0)
    return {"text": text, "tokens_in": tokens_in, "tokens_out": tokens_out,
            "model": settings.model_name}


def extract_figures(
    pdf_path: str | Path, out_dir: str | Path, *, min_side: int = 200,
    max_figures: int = 120,
) -> list[dict[str, Any]]:
    """Save embedded raster figures from a PDF as display figures.

    Skips icons/logos (smaller than `min_side`) and full-page scans (image
    covers > 80% of the page: the whole AS biology PDF is scanned pages,
    which are handled through the OCR path, not as figures). Question diagrams
    stay in: an exam cell diagram can be a wide strip and is exactly the kind
    of figure retrieval should surface. A per-PDF cap (120) bounds large
    papers. Stored display copies are up to 1200 px / JPEG 82 for the drawer;
    original dimensions are recorded for metadata. Returns index entries with
    source/page/size.
    """
    from extract import load_pymupdf, source_id_for

    pdf_path = Path(pdf_path)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    pymupdf = load_pymupdf()
    if pymupdf is None:
        raise RuntimeError("pymupdf is not available")
    source_id = source_id_for(pdf_path)
    figures: list[dict[str, Any]] = []
    with pymupdf.open(pdf_path) as doc:
        for pageno, page in enumerate(doc, start=1):
            page_area = page.rect.width * page.rect.height
            for index, img in enumerate(page.get_images(full=True)):
                xref = img[0]
                try:
                    pix = pymupdf.Pixmap(doc, xref)
                except Exception:  # noqa: BLE001 - skip corrupt images
                    continue
                try:
                    width, height = pix.width, pix.height
                    if width < min_side or height < min_side:
                        continue
                    try:
                        rects = page.get_image_rects(xref)
                        cover = sum(r.width * r.height for r in rects) / page_area
                        widest = max((r.width for r in rects), default=0.0)
                        tallest = max((r.height for r in rects), default=0.0)
                    except Exception:  # noqa: BLE001 - keep figure on rect failure
                        cover, widest, tallest = 0.0, 0.0, 0.0
                    if cover > 0.8:
                        continue  # full-page scan, not a figure
                    if len(figures) >= max_figures:
                        break  # bound pathological files; rest stay searchable as text
                    if pix.n > 4:
                        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                    name = f"{source_id}-p{pageno}-f{index}.jpg"
                    dest = out_dir / name
                    # 1200 px is enough for a 620 px drawer at 2x while keeping
                    # the payload small; the card displays it downscaled.
                    if max(width, height) > 1200:
                        import tempfile as _tf

                        with _tf.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
                            pix.save(tmp.name)
                            jpeg = _thumbnail_jpeg(tmp.name, max_side=1200, quality=82)
                        dest.write_bytes(jpeg)
                    else:
                        dest.write_bytes(pix.tobytes("jpg", jpg_quality=82))
                    figures.append({
                        "figure_id": f"{source_id}:p{pageno}:f{index}",
                        "source_id": source_id,
                        "source_file": pdf_path.name,
                        "page": pageno,
                        "width": width,
                        "height": height,
                        "path": str(dest),
                    })
                except Exception:  # noqa: BLE001 - one bad image skips, not the import
                    continue
    return figures


def ingest_markdown(path: str | Path) -> dict[str, Any]:
    """Read a markdown/text source: body text plus local image references."""
    path = Path(path)
    text = path.read_text(encoding="utf-8", errors="replace")
    refs = [match.group(1).strip() for match in _MD_IMAGE_RE.finditer(text)]
    # Keep local relative refs; drop http(s) and data: URIs.
    local_refs = [
        ref for ref in refs
        if ref and not re.match(r"(?i)^(https?://|data:)", ref)
    ]
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9'-]*", text)
    return {"text": text.strip(), "image_refs": local_refs,
            "word_count": len(words), "source_file": path.name}


def _norm_token(token: str) -> str:
    token = token.lower()
    token = re.sub(r"[^a-z0-9]", "", token)
    return token


def keyword_recall(expected: list[str], observed: str) -> dict[str, Any]:
    """Score expected label recall with typo tolerance.

    A label counts as hit when its normalised form is a substring of the
    normalised observation, or differs by one edit for labels of length>=6
    (covers OCR slips like `chloroplast` -> `chlovoplast`, `pili` -> `pill`).
    Multi-word labels match when every word hits.
    """
    flat = _norm_token(observed)
    words = [_norm_token(w) for w in re.findall(r"[A-Za-z0-9][A-Za-z0-9'-]*", observed)]
    wordset = set(words)

    def lev1(a: str, b: str) -> bool:
        if a == b:
            return True
        if abs(len(a) - len(b)) > 1:
            return False
        # One substitution/insertion/deletion.
        longer, shorter = (a, b) if len(a) >= len(b) else (b, a)
        for i in range(len(longer)):
            if longer[:i] + longer[i + 1:] == shorter:
                return True
        mismatches = sum(1 for x, y in zip(a, b) if x != y)
        return mismatches <= 1 and abs(len(a) - len(b)) <= 1

    hits: list[str] = []
    missing: list[str] = []
    for label in expected:
        parts = [_norm_token(w) for w in re.findall(r"[A-Za-z0-9][A-Za-z0-9'-]*", label)]
        parts = [p for p in parts if p]
        if not parts:
            continue
        ok = True
        for part in parts:
            if part in flat:
                continue
            if len(part) >= 6 and any(lev1(part, w) for w in wordset):
                continue
            if len(part) >= 4 and any(w.startswith(part[:4]) and abs(len(w) - len(part)) <= 2 for w in wordset):
                continue
            ok = False
            break
        (hits if ok else missing).append(label)
    recall = len(hits) / max(1, len(expected))
    return {"hits": hits, "missing": missing,
            "recall": recall, "score_pct": round(100 * recall)}
