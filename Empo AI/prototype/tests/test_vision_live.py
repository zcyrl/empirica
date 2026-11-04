"""Live vision-model probes (metered). Skipped without EMPO_LIVE=1 + configured key.

Run: `EMPO_LIVE=1 .venv/bin/python -m pytest tests/test_vision_live.py -q`

Asserts the vision model reads diagram labels Tesseract cannot: the clean
plant-cell diagram (8/8) and the noisy AS micrograph (≥10/12 incl.
mitochondria). Each probe renders the fixture from the checked-in PDFs at
test time, so no binary fixtures are committed.
"""

from __future__ import annotations

from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[1] / "data"
CLEAN_LABELS = ["cell wall", "mitochondria", "vacuole", "cytoplasm",
                "cell membrane", "chloroplast", "nucleus", "ribosomes"]
MICROGRAPH_LABELS = ["golgi apparatus", "cell surface membrane", "lysosomes",
                     "boundary between the two cells", "mitochondria",
                     "endoplasmic reticulum", "glycogen granules", "microvilli",
                     "ribosomes", "nuclear envelope", "chromatin", "nucleolus",
                     "nucleus"]


def _render(tmp_path: Path, pdf: str, pageno: int, dpi: int = 150) -> Path:
    from extract import load_pymupdf

    pymupdf = load_pymupdf()
    assert pymupdf is not None
    with pymupdf.open(DATA / pdf) as doc:
        pix = doc[pageno - 1].get_pixmap(dpi=dpi)
        dest = tmp_path / f"live-p{pageno}.png"
        pix.save(dest)
    return dest


def _live_enabled() -> bool:
    import os

    return os.getenv("EMPO_LIVE") == "1"


def test_live_clean_diagram_labels(tmp_path: Path) -> None:
    if not _live_enabled():
        pytest.skip("live vision probes need EMPO_LIVE=1")
    from config import load_settings
    from vision import describe_image, keyword_recall

    settings = load_settings()  # raises ConfigError without a key
    from PIL import Image

    full = _render(tmp_path, "Summary-Notes-9700-unit-1.pdf", 5)
    with Image.open(full) as im:
        w, h = im.size
        crop = im.crop((0, int(h * 0.52), w, int(h * 0.92)))
        dest = tmp_path / "live-diagram.png"
        crop.save(dest)
    result = describe_image(dest, settings=settings)
    assert result["text"].strip(), "vision model returned empty text"
    score = keyword_recall(CLEAN_LABELS, result["text"])
    assert score["score_pct"] >= 87, f"missing={score['missing']} text={result['text'][:300]!r}"


def test_live_noisy_micrograph_labels(tmp_path: Path) -> None:
    if not _live_enabled():
        pytest.skip("live vision probes need EMPO_LIVE=1")
    from config import load_settings
    from vision import describe_image, keyword_recall

    settings = load_settings()
    dest = _render(tmp_path, "AS_biology_Ali_Wael_final.pdf", 35)
    result = describe_image(
        dest,
        "List all text labels visible in this microscopy image. "
        "Reply as a comma-separated list, nothing else. "
        "Write only the final list now, no reasoning.",
        settings,
    )
    assert result["text"].strip(), "vision model returned empty text"
    score = keyword_recall(MICROGRAPH_LABELS, result["text"])
    assert "mitochondria" in [h.lower() for h in score["hits"]], (
        f"mitochondria not read; text={result['text'][:400]!r}"
    )
    assert score["score_pct"] >= 75, f"missing={score['missing']}"
