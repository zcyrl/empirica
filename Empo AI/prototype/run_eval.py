#!/usr/bin/env python3
"""Run the golden set and score answers, citations, and refusals.

Usage:
    python run_eval.py --offline
    python run_eval.py --live --reset-usage
    python run_eval.py --offline --limit 5

Live mode uses the configured model and a second model call as the judge.
Offline mode uses the extractive fallback in offline.py and a deterministic
keyword-overlap judge; those scores are a pipeline check, not model quality.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from answer import ModelError, answer_question, call_model, reset_usage
from config import ConfigError, DATA_DIR, Settings, load_settings
from offline import answer_question_offline, judge_offline

BASE_DIR = Path(__file__).resolve().parent
GOLDEN_PATH = BASE_DIR / "tests" / "golden_set.json"
EVAL_DIR = DATA_DIR / "eval_runs"
FAILURES_PATH = DATA_DIR / "failures.md"


def load_golden() -> list[dict]:
    if not GOLDEN_PATH.exists():
        raise ConfigError(f"{GOLDEN_PATH} is missing")
    data = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    entries = data.get("entries") if isinstance(data, dict) else data
    if not isinstance(entries, list) or len(entries) != 25:
        raise ConfigError("tests/golden_set.json must contain exactly 25 entries")
    return entries


def _json_object(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("judge reply did not contain JSON")
    return json.loads(cleaned[start : end + 1])


def judge_live(entry: dict, result: dict, settings: Settings) -> tuple[bool, str]:
    points = "\n".join(f"- {point}" for point in entry.get("expected_answer_points", []))
    prompt = (
        "You are a strict chemistry answer grader. Judge only against the "
        "expected points below. Do not add facts. A refusal is incorrect for a "
        "normal question. If the answer contradicts an expected point, mark it "
        "incorrect. If it covers at least half of the expected points without "
        "contradiction, mark it correct.\n\n"
        f"Question: {entry['question']}\n\n"
        f"Expected answer points:\n{points}\n\n"
        f"Student answer:\n{result.get('answer', '')}\n\n"
        'Return ONLY JSON: {"correct": true or false, "reason": "one short sentence"}'
    )
    messages = [
        {"role": "system", "content": "You grade answers for a chemistry study assistant."},
        {"role": "user", "content": prompt},
    ]
    for attempt in range(2):
        response = call_model(messages, max_tokens=300, settings=settings)
        raw = (response.choices[0].message.content or "").strip()
        try:
            data = _json_object(raw)
            return bool(data.get("correct")), str(data.get("reason") or "").strip()[:240]
        except (ValueError, json.JSONDecodeError):
            if attempt == 0:
                messages.extend(
                    [
                        {"role": "assistant", "content": raw or "(empty)"},
                        {
                            "role": "user",
                            "content": "Return only the JSON object with correct and reason. No prose.",
                        },
                    ]
                )
    return False, "judge returned invalid JSON"


def expected_sources(entry: dict) -> list[dict]:
    if entry.get("expected_sources"):
        return entry["expected_sources"]
    section = entry.get("expected_section")
    pages = entry.get("expected_pages") or [entry.get("expected_page")]
    return [{"section": section, "pages": [page for page in pages if isinstance(page, int)]}]


def cited_pages(citation: dict) -> range:
    start = int(citation.get("page", 0))
    end = int(citation.get("page_end", start))
    return range(start, end + 1)


def citation_correct(entry: dict, result: dict) -> bool | None:
    if entry["type"] == "out_of_scope":
        return None
    citations = [c for c in result.get("citations", []) if c.get("valid")]
    sources = expected_sources(entry)
    if not citations or not sources:
        return False

    def matches(source: dict) -> bool:
        return any(
            c["section"] == source["section"]
            and any(page in source["pages"] for page in cited_pages(c))
            for c in citations
        )

    if entry["type"] == "tricky":
        return all(matches(source) for source in sources)
    return matches(sources[0])


def refused(result: dict) -> bool:
    return bool(result.get("refused")) or "not in the syllabus material" in result.get("answer", "").lower()


def classify(entry: dict, result: dict, answer_ok: bool, citation_ok: bool | None, refusal_ok: bool) -> str:
    if entry["type"] == "out_of_scope":
        if not refusal_ok:
            return "prompt problem (refusal not followed)"
        return "none"

    expected_sections = {source["section"] for source in expected_sources(entry)}
    used_sections = {
        chunk.get("section") for chunk in result.get("chunks_used", []) if chunk.get("section")
    }
    missing = expected_sections - used_sections

    if not refusal_ok:
        return "retrieval problem (expected section missing)" if missing else "prompt problem (over-refusal)"
    if not citation_ok:
        return "retrieval problem (expected section missing)" if missing else "prompt problem (citation mismatch)"
    if not answer_ok:
        if missing:
            return "retrieval problem (expected section missing)"
        return "offline fallback limitation" if result.get("model") == "offline-extractive" else "model problem (answer content)"
    return "none"


def print_table(rows: list[dict]) -> None:
    print(f"{'ID':<4} {'Type':<12} {'Ans':<4} {'Cit':<4} {'Ref':<4} Reason")
    print("-" * 96)
    for row in rows:
        ans = "-" if row["answer_ok"] is None else ("Y" if row["answer_ok"] else "N")
        cit = "-" if row["citation_ok"] is None else ("Y" if row["citation_ok"] else "N")
        ref = "Y" if row["refusal_ok"] else "N"
        print(
            f"{row['id']:<4} {row['type']:<12} {ans:<4} {cit:<4} {ref:<4} "
            f"{row['reason'][:60]}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="use the extractive fallback, no model calls")
    parser.add_argument("--limit", type=int, help="only run the first N entries")
    parser.add_argument("--reset-usage", action="store_true", help="reset the local daily counter before running")
    args = parser.parse_args()

    try:
        entries = load_golden()
        settings = load_settings()
    except (ConfigError, json.JSONDecodeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.limit:
        entries = entries[: max(1, args.limit)]
    if args.reset_usage:
        reset_usage()

    mode = "offline" if args.offline else "live"
    rows: list[dict] = []
    results: list[dict] = []
    failure_blocks: list[str] = []

    for entry in entries:
        try:
            result = (
                answer_question_offline(entry["question"], settings=settings)
                if args.offline
                else answer_question(entry["question"], settings=settings)
            )
        except ModelError as exc:
            print(f"ERROR: model blocked on {entry['id']}: {exc}", file=sys.stderr)
            print("No live eval scores were produced. Use --offline for a pipeline check.", file=sys.stderr)
            return 2
        except (ConfigError, ValueError) as exc:
            print(f"ERROR: {entry['id']}: {exc}", file=sys.stderr)
            return 1

        answer_ok: bool | None
        if entry["type"] == "out_of_scope":
            answer_ok = None
            reason = "correct refusal" if refused(result) else "did not refuse"
        elif args.offline:
            answer_ok, reason = judge_offline(entry.get("expected_answer_points", []), result.get("answer", ""))
        else:
            answer_ok, reason = judge_live(entry, result, settings)

        citation_ok = citation_correct(entry, result)
        refusal_ok = refused(result) if entry["type"] == "out_of_scope" else not refused(result)
        if entry["type"] == "out_of_scope":
            answer_ok = refusal_ok
            if refusal_ok:
                citation_ok = None

        row = {
            "id": entry["id"],
            "type": entry["type"],
            "question": entry["question"],
            "answer": result.get("answer", ""),
            "citations": result.get("citations", []),
            "chunks_used": result.get("chunks_used", []),
            "answer_ok": answer_ok,
            "citation_ok": citation_ok,
            "refusal_ok": refusal_ok,
            "reason": reason,
            "retrieval_score": result.get("retrieval_score"),
        }
        row["classification"] = classify(entry, result, bool(answer_ok), citation_ok, refusal_ok)
        rows.append(row)
        results.append(
            {
                "entry": entry,
                "result": result,
                "answer_ok": answer_ok,
                "citation_ok": citation_ok,
                "refusal_ok": refusal_ok,
                "reason": reason,
                "classification": row["classification"],
            }
        )

        if not refusal_ok or answer_ok is False or citation_ok is False:
            expected = entry.get("expected_answer_points") or entry.get("expected_behavior")
            failure_blocks.append(
                f"### {entry['id']} ({entry['type']}) — {row['classification']}\n\n"
                f"**Question:** {entry['question']}\n\n"
                f"**What it said:** {result.get('answer', '')}\n\n"
                f"**Expected:** {expected}\n\n"
                f"**Expected sources:** {expected_sources(entry)}\n\n"
                f"**Retrieved:** {[c.get('section') for c in result.get('chunks_used', [])]}\n\n"
                f"**Reason:** {reason}\n"
            )

    print_table(rows)

    normal = [row for row in rows if row["type"] in {"normal", "tricky"}]
    out = [row for row in rows if row["type"] == "out_of_scope"]
    answer_ok_count = sum(1 for row in normal if row["answer_ok"])
    citation_ok_count = sum(1 for row in normal if row["citation_ok"])
    both_ok_count = sum(1 for row in normal if row["answer_ok"] and row["citation_ok"])
    refusal_ok_count = sum(1 for row in out if row["refusal_ok"])

    def pct(value: int, total: int) -> str:
        return f"{100 * value / total:.1f}%" if total else "n/a"

    print("\nTotals")
    print(f"  correct answer:   {answer_ok_count}/{len(normal)} ({pct(answer_ok_count, len(normal))})")
    print(f"  correct citation: {citation_ok_count}/{len(normal)} ({pct(citation_ok_count, len(normal))})")
    print(f"  answer + citation:{both_ok_count}/{len(normal)} ({pct(both_ok_count, len(normal))})")
    print(f"  correct refusal:  {refusal_ok_count}/{len(out)} ({pct(refusal_ok_count, len(out))})")
    print(f"  mode: {mode}")

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    output = {
        "timestamp": timestamp,
        "mode": mode,
        "model": settings.model_name,
        "settings": {
            "max_output_tokens": settings.max_output_tokens,
            "max_context_chunks": settings.max_context_chunks,
            "min_retrieval_score": settings.min_retrieval_score,
        },
        "totals": {
            "normal_and_tricky": len(normal),
            "correct_answer": answer_ok_count,
            "correct_citation": citation_ok_count,
            "answer_and_citation": both_ok_count,
            "out_of_scope": len(out),
            "correct_refusal": refusal_ok_count,
        },
        "rows": rows,
        "results": results,
    }
    run_path = EVAL_DIR / f"{timestamp}.json"
    run_path.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if failure_blocks:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with FAILURES_PATH.open("a", encoding="utf-8") as handle:
            handle.write(f"\n## {timestamp} — {mode}\n\n")
            handle.write("\n".join(failure_blocks))
            handle.write("\n")

    print(f"\nSaved: {run_path}")
    if failure_blocks:
        print(f"Failures appended: {FAILURES_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
