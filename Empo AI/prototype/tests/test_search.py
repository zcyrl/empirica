"""Tests for BM25 search and normalisation.

Run from the prototype folder:
    .venv/bin/pytest -q
"""

from __future__ import annotations

from normalise import normalise_query, normalise_text, tokenize
from search import search


def test_normalise_joins_split_ions() -> None:
    assert normalise_text("chloride, Cl  –") == "chloride, Cl-"
    assert normalise_text("ammonium, NH4\n+") == "ammonium, NH4+"
    assert normalise_text("carbonate, CO3\n2–") == "carbonate, CO3 2-"
    assert normalise_text("chlorine, Cl\u20092") == "chlorine, Cl2"


def test_cl_minus_finds_chloride_section() -> None:
    results = search("Cl-", k=5)
    assert results, "Cl- should match at least one chunk"
    assert any(result["section"] == "12.5" for result in results[:3]), [
        (result["section"], round(result["score"], 3)) for result in results[:3]
    ]


def test_reactivity_series_returns_section_9_4() -> None:
    results = search("reactivity series", k=5)
    assert results
    assert results[0]["section"] == "9.4", [
        (result["section"], round(result["score"], 3)) for result in results[:3]
    ]


def test_non_chemistry_query_has_low_scores() -> None:
    results = search("football world cup", k=5)
    # No token overlap means no useful results. Empty is the correct outcome.
    assert not results or max(result["score"] for result in results) < 1.0


def test_query_tokens_keep_charge_marks() -> None:
    assert "cl-" in tokenize(normalise_query("Cl-"))
    assert "na+" in tokenize(normalise_query("Na+"))
