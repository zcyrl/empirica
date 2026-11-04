"""Offline vision tests: OCR ingestion + grounded SVG diagrams (no model calls).

The live vision-model probes live in `test_vision_live.py` and only run with
`--live` plus a configured key. Everything here must pass on a plain checkout
with tesseract installed (graceful skip otherwise).
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

import diagrams
import vision
from vision import SCANNED_PAGE_MIN_CHARS, ingest_markdown, keyword_recall, ocr_image

DATA = Path(__file__).resolve().parents[1] / "data"

CLEAN_LABELS = ["cell wall", "mitochondria", "vacuole", "cytoplasm",
                "cell membrane", "chloroplast", "nucleus", "ribosomes"]
NOTE_KEYWORDS = ["mitochondria", "ribosomes", "proteins", "membrane",
                 "vacuole", "chloroplast"]


def _render_summary_diagram(tmp_path: Path) -> Path:
    from extract import load_pymupdf

    pymupdf = load_pymupdf()
    assert pymupdf is not None, "pymupdf is required for vision fixtures"
    with pymupdf.open(DATA / "Summary-Notes-9700-unit-1.pdf") as doc:
        pix = doc[4].get_pixmap(dpi=150)  # page 5: plant-cell diagram
        full = tmp_path / "summary-p5.png"
        pix.save(full)
    from PIL import Image

    with Image.open(full) as im:
        w, h = im.size
        crop = im.crop((0, int(h * 0.52), w, int(h * 0.92)))
        dest = tmp_path / "summary-p5-diagram.png"
        crop.save(dest)
    return dest


def _synthetic_handwritten_note(tmp_path: Path) -> Path:
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (900, 420), "white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
    except OSError:
        font = ImageFont.load_default()
    lines = ["Mitochondria release energy", "Ribosomes make proteins",
             "Cell membrane controls entry", "Vacuole stores water",
             "Chloroplast traps light"]
    y = 30
    for line in lines:
        draw.text((40, y), line, fill="black", font=font)
        y += 70
    dest = tmp_path / "handwritten-note.png"
    img.save(dest)
    return dest


def test_clean_diagram_ocr_reads_labels(tmp_path: Path) -> None:
    if not vision.tesseract_available():
        pytest.skip("tesseract binary not found")
    dest = _render_summary_diagram(tmp_path)
    result = ocr_image(dest)
    assert result["available"], result.get("reason", "")
    score = keyword_recall(CLEAN_LABELS, result["text"])
    assert score["score_pct"] >= 75, (
        f"OCR recall {score['score_pct']}% too low; "
        f"missing={score['missing']} text={result['text'][:300]!r}"
    )


def test_handwritten_note_ocr_reads_keywords(tmp_path: Path) -> None:
    if not vision.tesseract_available():
        pytest.skip("tesseract binary not found")
    dest = _synthetic_handwritten_note(tmp_path)
    result = ocr_image(dest)
    assert result["available"], result.get("reason", "")
    score = keyword_recall(NOTE_KEYWORDS, result["text"])
    assert score["score_pct"] >= 66, (
        f"note OCR recall {score['score_pct']}%; missing={score['missing']}"
    )


def test_ocr_quality_gate_passes_clean_and_rejects_garbage(tmp_path: Path) -> None:
    """The quality gate keeps micrograph garbage out of the search index."""
    from vision import ocr_quality

    clean = ocr_image(_render_summary_diagram(tmp_path))
    assert ocr_quality(clean["text"])["looks_real"]
    noisy = ocr_image(_render_micrograph(tmp_path))
    assert noisy["text"] is not None
    assert not ocr_quality(noisy["text"] or "x")["looks_real"]


def _render_micrograph(tmp_path: Path) -> Path:
    from extract import load_pymupdf

    pymupdf = load_pymupdf()
    assert pymupdf is not None
    with pymupdf.open(DATA / "AS_biology_Ali_Wael_final.pdf") as doc:
        pix = doc[34].get_pixmap(dpi=120)
        dest = tmp_path / "micrograph.png"
        pix.save(dest)
    return dest


def test_noisy_micrograph_ocr_is_graceful() -> None:
    """The AS p35 micrograph defeats Tesseract: assert graceful reporting.

    Documents the known limitation (vision eval Table A row 3). The live
    vision model covers this case in `test_vision_live.py`.
    """
    pytest.importorskip("PIL")
    if not vision.tesseract_available():
        pytest.skip("tesseract binary not found")
    # Render is expensive; reuse the checked-in PDF directly through ocr_pdf_page.
    from vision import ocr_pdf_page

    result = ocr_pdf_page(DATA / "AS_biology_Ali_Wael_final.pdf", 35)
    assert isinstance(result, dict) and "text" in result
    # Must not crash and must not hallucinate: either empty or low recall.
    score = keyword_recall(["golgi apparatus", "mitochondria", "nucleus"], result["text"])
    assert score["score_pct"] < 75, (
        "unexpectedly high OCR recall on the noisy micrograph; "
        "recheck the fixture"
    )


def test_markdown_ingest_finds_text_and_image_refs(tmp_path: Path) -> None:
    md = tmp_path / "revision.md"
    md.write_text(
        "# Cell structure\n\nMitochondria release energy from glucose.\n\n"
        "![plant cell](./plant-cell.png)\n\n![virus](figures/virus.png)\n",
        encoding="utf-8",
    )
    data = ingest_markdown(md)
    assert "Mitochondria" in data["text"]
    assert data["image_refs"] == ["./plant-cell.png", "figures/virus.png"]
    assert data["word_count"] > 5


def test_scanned_page_threshold_flags_low_text_pages() -> None:
    import json

    pages = json.loads((DATA / "pages.json").read_text(encoding="utf-8"))
    as_pages = [p for p in pages if p["source_id"] == "AS_biology_Ali_Wael_final"]
    assert as_pages, "AS biology pages missing from pages.json"
    low = [p for p in as_pages if len(str(p.get("text", "")).strip()) < SCANNED_PAGE_MIN_CHARS]
    assert low, "expected some low-text scanned pages in the AS biology PDF"
    assert any(p["page"] == 2 for p in low)


def test_diagram_templates_are_valid_and_cited() -> None:
    cases = {
        "plant cell vacuole chloroplast": ("plant_cell", ["cell wall", "vacuole", "chloroplast"]),
        "prokaryotic bacterium flagellum": ("bacterium", ["flagellum", "plasmid", "capsule"]),
        "virus capsid envelope": ("virus", ["capsid", "envelope", "genetic material"]),
        "RER rough endoplasmic reticulum": ("rer", ["ribosomes", "flattened sacs"]),
    }
    for topic, (key, labels) in cases.items():
        diagram = diagrams.generate_diagram(topic)
        assert diagram["key"] == key
        root = ET.fromstring(diagram["svg"])  # raises on malformed XML
        assert root.tag.endswith("svg")
        score = keyword_recall(labels, diagram["svg"])
        assert score["score_pct"] == 100, f"{key}: missing {score['missing']}"
        assert "Source" in diagram["citation_text"] and "p." in diagram["citation_text"]
        assert diagram["citation_text"] in diagram["svg"]


def test_diagram_rejects_non_visual_topics() -> None:
    with pytest.raises(ValueError, match="No diagram template"):
        diagrams.generate_diagram("What is the test for hydrogen?")


def test_figure_extraction_finds_summary_figures(tmp_path: Path) -> None:
    figures = vision.extract_figures(
        DATA / "Summary-Notes-9700-unit-1.pdf", tmp_path / "figures")
    assert len(figures) >= 3, f"expected >=3 figures, got {len(figures)}"
    for fig in figures:
        assert Path(fig["path"]).exists()
        assert isinstance(fig["page"], int) and fig["page"] >= 1
        assert fig["width"] >= 200 and fig["height"] >= 200


def test_figure_extraction_skips_text_bands(tmp_path: Path) -> None:
    """A full-width text band (aspect >= 3) is not a figure; a diagram is."""
    from extract import load_pymupdf

    from vision import extract_figures

    pymupdf = load_pymupdf()
    assert pymupdf is not None
    pdf = tmp_path / "bands.pdf"
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    band = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 600, 150))
    band.set_rect(band.irect, pymupdf.PDF_RED if hasattr(pymupdf, "PDF_RED") else (255, 0, 0))
    page.insert_image(pymupdf.Rect(20, 20, 575, 170), pixmap=band)
    square = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 300, 300))
    page.insert_image(pymupdf.Rect(20, 200, 320, 500), pixmap=square)
    doc.save(pdf)
    doc.close()
    figures = extract_figures(pdf, tmp_path / "figures")
    assert len(figures) == 1, f"expected only the diagram, got {len(figures)}"
    assert figures[0]["width"] == 300 and figures[0]["height"] == 300


def test_figure_display_copy_preserves_aspect_and_resolution(tmp_path: Path) -> None:
    from PIL import Image

    figures = vision.extract_figures(
        DATA / "Summary-Notes-9700-unit-1.pdf", tmp_path / "figures")
    for fig in figures[:2]:
        with Image.open(fig["path"]) as im:
            assert max(im.size) <= 1200
            ratio_file = im.width / im.height
            ratio_source = fig["width"] / fig["height"]
            assert abs(ratio_file - ratio_source) < 0.02, (
                f"{fig['figure_id']} aspect changed: {ratio_file:.2f} vs {ratio_source:.2f}"
            )


def test_figure_retrieval_returns_cited_figure(tmp_path: Path) -> None:
    import json

    figures = vision.extract_figures(
        DATA / "Summary-Notes-9700-unit-1.pdf", tmp_path / "figures")
    chunks = json.loads((DATA / "chunks.json").read_text(encoding="utf-8"))
    hits = diagrams.retrieve_figures("plant cell vacuole", figures, k=2, chunks=chunks)
    assert hits, "expected at least one figure for a cell query"
    assert hits[0]["source_id"] == "Summary-Notes-9700-unit-1"
    assert isinstance(hits[0]["page"], int)


def test_figure_retrieval_returns_nothing_without_text_overlap(tmp_path: Path) -> None:
    import json

    figures = vision.extract_figures(
        DATA / "Summary-Notes-9700-unit-1.pdf", tmp_path / "figures")
    chunks = json.loads((DATA / "chunks.json").read_text(encoding="utf-8"))
    hits = diagrams.retrieve_figures(
        "check my answers on QP 1.2 mark all of them", figures, k=2, chunks=chunks)
    assert hits == [], "a marking request must not attach a random figure"
