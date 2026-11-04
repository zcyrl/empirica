"""Tests for the PDF import limits (no reindex/model calls)."""

from __future__ import annotations

from pathlib import Path

import pytest

import pdf_manager


def test_add_pdf_copies_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_manager, "DATA_DIR", tmp_path)
    source = tmp_path / "notes.pdf"
    source.write_bytes(b"%PDF-1.4 fake")
    dest = pdf_manager.add_pdf(source)
    assert dest == tmp_path / "notes.pdf"
    assert dest.read_bytes() == source.read_bytes()


def test_rejects_non_pdf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_manager, "DATA_DIR", tmp_path)
    source = tmp_path / "notes.txt"
    source.write_text("not a pdf")
    with pytest.raises(pdf_manager.PdfError, match="Only PDF"):
        pdf_manager.add_pdf(source)


def test_rejects_oversized_pdf(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_manager, "DATA_DIR", tmp_path)
    source = tmp_path / "big.pdf"
    with source.open("wb") as handle:
        handle.truncate(pdf_manager.MAX_PDF_BYTES + 1)
    with pytest.raises(pdf_manager.PdfError, match="too large"):
        pdf_manager.add_pdf(source)


def test_accepts_photo_and_note_sources(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_manager, "DATA_DIR", tmp_path)
    photo = tmp_path / "cell-photo.jpg"
    photo.write_bytes(b"\xff\xd8\xff fake-jpeg")
    assert pdf_manager.add_source_file(photo) == tmp_path / "cell-photo.jpg"
    note = tmp_path / "revision.md"
    note.write_text("# Cells\n\nMitochondria release energy.\n")
    assert pdf_manager.add_source_file(note) == tmp_path / "revision.md"


def test_rejects_exe_and_empty_source(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pdf_manager, "DATA_DIR", tmp_path)
    exe = tmp_path / "setup.exe"
    exe.write_bytes(b"MZ fake")
    with pytest.raises(pdf_manager.PdfError, match="Only PDF, image"):
        pdf_manager.add_source_file(exe)
    empty = tmp_path / "empty.png"
    empty.write_bytes(b"")
    with pytest.raises(pdf_manager.PdfError, match="empty or could not be read"):
        pdf_manager.add_source_file(empty)


def test_rejects_too_many_pdfs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    monkeypatch.setattr(pdf_manager, "DATA_DIR", data_dir)
    monkeypatch.setattr(pdf_manager, "MAX_PDFS", 2)
    for index in range(2):
        (data_dir / f"existing-{index}.pdf").write_bytes(b"%PDF")
    source = tmp_path / "new.pdf"
    source.write_bytes(b"%PDF")
    with pytest.raises(pdf_manager.PdfError, match="Limit"):
        pdf_manager.add_pdf(source)
