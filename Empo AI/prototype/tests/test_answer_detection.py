"""Tests for generic question-paper classification and circled-answer detection."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

import answer_detection
from answer_detection import (
    classify_question_paper,
    detect_pdf_answers,
    detect_answers_for_sources,
)

DATA = Path(__file__).resolve().parents[1] / "data"
QP = DATA / "1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP.pdf"


def _pages() -> dict[str, list[dict]]:
    pages = json.loads((DATA / "pages.json").read_text(encoding="utf-8"))
    grouped: dict[str, list[dict]] = {}
    for page in pages:
        grouped.setdefault(page["source_id"], []).append(page)
    return grouped


def test_classifies_question_paper_and_rejects_notes_and_syllabus() -> None:
    pages = _pages()
    qp = pages["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    result = classify_question_paper(qp)
    assert result["is_question_paper"] is True
    assert result["option_ratio"] >= 0.35
    for source in ("Summary-Notes-9700-unit-1", "0620_syllabus",
                   "AS_biology_Ali_Wael_final"):
        assert classify_question_paper(pages[source])["is_question_paper"] is False


def test_detects_circled_choices_from_pdf_ink() -> None:
    pages = _pages()["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    # Four representative pages: a clean diagram page, a missing-number page,
    # a multi-statement page, and a scribbled-out page.
    result = detect_pdf_answers(QP, pages, page_filter=[2, 5, 24, 27])
    assert result["found"] is True
    assert result["is_question_paper"] is True
    answers = {(item["question"], item["choice"]) for item in result["answers"]}
    assert (1, "B") in answers
    assert (2, "A") in answers
    assert (9, "D") in answers  # question number missed by OCR, inferred from Q10
    assert (60, "C") in answers
    assert (61, "D") in answers
    assert (67, "D") in answers  # latest mark wins over the crossed-out C
    assert (68, "B") in answers


def test_reports_unreadable_marks_instead_of_guessing() -> None:
    pages = _pages()["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    result = detect_pdf_answers(QP, pages, page_filter=[24])
    assert result["unreadable"], "expected at least one unreadable diagram mark"
    assert all("reason" in item for item in result["unreadable"])


def test_plain_notes_are_not_treated_as_answered_papers() -> None:
    pages = _pages()
    notes = pages["Summary-Notes-9700-unit-1"]
    result = detect_pdf_answers(DATA / "Summary-Notes-9700-unit-1.pdf", notes)
    assert result["found"] is False
    assert result["is_question_paper"] is False


def test_detection_returns_page_citations_and_snippets() -> None:
    pages = _pages()["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    result = detect_pdf_answers(QP, pages, page_filter=[2])
    assert result["answers"]
    for answer in result["answers"]:
        assert answer["page"] == 2
        assert 0 <= answer["confidence"] <= 1
        assert answer["question"] in result["snippets"]
        assert answer["question"] in result["snippet_bboxes"]
        bbox = result["snippet_bboxes"][answer["question"]]["bbox"]
        assert len(bbox) == 4
        assert bbox[2] > bbox[0] and bbox[3] > bbox[1]
    assert "Which range of cell diameters" in result["snippets"][1]


def test_a_page_hint_marks_only_that_page() -> None:
    pages = _pages()["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    result = detect_answers_for_sources(
        [QP],
        pages_by_source={QP.stem: pages},
        page_filter=[24],
    )
    assert result["found"] is True
    assert result["marked_pages"] == [24]
    assert result["page_fallback"] is False
    assert result["page_message"] == "Marked page 24."
    assert all(item["page"] == 24 for item in result["answers"])


def test_empty_requested_page_falls_back_and_says_so() -> None:
    pages = _pages()["1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP"]
    # Page 1 is the cover; the first circled answers are on page 2.
    result = detect_answers_for_sources(
        [QP],
        pages_by_source={QP.stem: pages},
        page_filter=[1],
    )
    assert result["found"] is True
    assert result["marked_pages"] == [2]
    assert result["page_fallback"] is True
    assert "page 1" in result["page_message"].lower()
    assert "page 2" in result["page_message"].lower()
    assert all(item["page"] == 2 for item in result["answers"])


def test_context_pages_do_not_limit_a_whole_paper_request(monkeypatch) -> None:
    calls = []

    def fake_detect(path, pages=None, *, page_filter=None, **kwargs):
        calls.append(page_filter)
        return {
            "found": True,
            "is_question_paper": True,
            "answers": [{"question": 1, "choice": "B", "page": 1}],
            "unreadable": [],
            "pages": [1],
            "page_text": {},
            "snippets": {},
            "confidence": 0.9,
        }

    monkeypatch.setattr(answer_detection, "detect_pdf_answers", fake_detect)
    result = answer_detection.detect_answers_for_sources(
        [Path("qp.pdf")],
        context_pages=[2],
    )
    assert calls == [None]
    assert result["marked_pages"] == [1]
