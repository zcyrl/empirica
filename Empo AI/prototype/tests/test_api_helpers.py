"""Tests for the local bridge's marking helpers (no model calls)."""

from __future__ import annotations

from api_server import _friendly_unreadable, _manual_answers


def test_manual_answers_accept_a_dict_and_validate_choices() -> None:
    entries = _manual_answers({"manualAnswers": {"5": "b", "7": "Z", "8": "A"}})
    assert entries == [
        {"question": 5, "choice": "B", "page": 0},
        {"question": 8, "choice": "A", "page": 0},
    ]


def test_manual_answers_accept_a_list_and_keep_pages() -> None:
    entries = _manual_answers({
        "manualAnswers": [
            {"question": 5, "choice": "B", "page": 3},
            {"question": 5, "choice": "C", "page": 3},
            {"question": 9, "choice": "D", "page": 5},
        ]
    })
    assert entries == [
        {"question": 5, "choice": "C", "page": 3},
        {"question": 9, "choice": "D", "page": 5},
    ]


def test_unreadable_marks_get_plain_english_explanations_and_an_action() -> None:
    item = _friendly_unreadable({
        "question": 12,
        "page": 4,
        "reason": "ink mark did not overlap an A-D option",
    })
    assert "didn't clearly cover" in item["explanation"]
    assert item["action"] == "Enter the answer you circled for Q12 (A/B/C/D)."

    unknown = _friendly_unreadable({
        "reason": "option circled, but the question number could not be read",
    })
    assert "couldn't tell which question number" in unknown["explanation"]
    assert "which question" in unknown["action"]


def test_page_answer_keys_are_cached_per_pdf_and_page(monkeypatch) -> None:
    from pathlib import Path

    import api_server
    from config import load_settings

    pdf = (
        Path(__file__).resolve().parents[1]
        / "data"
        / "1.2-Cells-as-the-Basic-Units-of-Living-Organisms-MCQ-QP.pdf"
    )
    if not pdf.exists():
        return
    api_server.SETTINGS = load_settings()
    api_server._PAGE_KEY_CACHE.clear()
    calls = []

    def fake_describe(path, prompt, settings, max_tokens=0):
        calls.append((str(path), max_tokens))
        return {
            "text": '{"answers":{"1":"B","2":"D"}}',
            "tokens_in": 10,
            "tokens_out": 20,
        }

    monkeypatch.setattr("vision.describe_image", fake_describe)
    first = api_server._answer_key_for_page(str(pdf), 2)
    second = api_server._answer_key_for_page(str(pdf), 2)
    assert first[0] == {1: "B", 2: "D"}
    assert second[0] == {1: "B", 2: "D"}
    assert len(calls) == 1
