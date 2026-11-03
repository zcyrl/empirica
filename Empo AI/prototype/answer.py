#!/usr/bin/env python3
"""Grounded answering over the syllabus chunks.

Usage:
    python answer.py "What is the test for hydrogen?"
    python answer.py "What is an isotope?" --level core
    python answer.py "What is the reactivity series?" --json

The model is called only after retrieval and the daily cap check. If the best
BM25 score is below the configured threshold, the script refuses without a
model call.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import date
from pathlib import Path
from typing import Any

from openai import APIConnectionError, APIStatusError, APITimeoutError

from config import (
    DATA_DIR,
    PROMPTS_DIR,
    ConfigError,
    Settings,
    load_settings,
    redact,
)
from search import search
from normalise import looks_chemistry_related

USAGE_PATH = DATA_DIR / "usage.json"
REFUSAL_TEXT = "The answer is not in the syllabus material."
CAP_TEXT = "Daily message cap reached. Please try again tomorrow."
EMPTY_ANSWER_NUDGE = (
    "Your previous answer was empty. Write only the final answer now, in under "
    "120 words. Do not write reasoning or analysis. Use the citations required "
    "by the system prompt."
)

CITATION_RE = re.compile(
    r"\[Section\s+(\d{1,2}\.\d{1,2}),\s*pp?\.\s*(\d{1,3})(?:\s*[-\u2013]\s*(\d{1,3}))?\]",
    re.IGNORECASE,
)


class ModelError(RuntimeError):
    """The model call failed after retries."""


def _log(event: dict[str, Any]) -> None:
    print(json.dumps(event, ensure_ascii=False), file=sys.stderr)


def load_prompt(name: str) -> str:
    path = PROMPTS_DIR / name
    if not path.exists():
        raise ConfigError(f"Prompt file is missing: {path}")
    return path.read_text(encoding="utf-8").strip()


def call_model(
    messages: list[dict[str, str]],
    max_tokens: int,
    settings: Settings | None = None,
    *,
    temperature: float = 0.0,
) -> Any:
    """Call the configured model with up to 3 retries on transient errors.

    Logs only model name, attempt, status code, and token counts. It never logs
    request headers, the key, or the full exception body.
    """
    settings = settings or load_settings()
    client = settings.client()
    last_error: Exception | None = None

    for attempt in range(4):
        try:
            response = client.chat.completions.create(
                model=settings.model_name,
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature,
            )
            usage = getattr(response, "usage", None)
            _log(
                {
                    "event": "model_call",
                    "model": settings.model_name,
                    "attempt": attempt + 1,
                    "status": "ok",
                    "tokens_in": getattr(usage, "prompt_tokens", 0) if usage else 0,
                    "tokens_out": getattr(usage, "completion_tokens", 0) if usage else 0,
                }
            )
            return response
        except (APITimeoutError, APIConnectionError) as exc:
            last_error = exc
            status = type(exc).__name__
        except APIStatusError as exc:
            last_error = exc
            status = f"http_{exc.status_code}"
            if exc.status_code not in {429, 500, 502, 503, 504}:
                raise ModelError(
                    redact(f"Model call failed ({status}).", settings)
                ) from None
        except Exception as exc:  # noqa: BLE001 - redact before surfacing
            last_error = exc
            raise ModelError(
                redact(f"Model call failed ({type(exc).__name__}).", settings)
            ) from None

        if attempt >= 3:
            break
        delay = 2 ** (attempt + 1)
        _log(
            {
                "event": "model_retry",
                "model": settings.model_name,
                "attempt": attempt + 1,
                "status": status,
                "sleep_seconds": delay,
            }
        )
        time.sleep(delay)

    raise ModelError(
        redact(
            f"Model call failed after 4 attempts ({type(last_error).__name__}).",
            settings,
        )
    )


def _today() -> str:
    return date.today().isoformat()


def _read_usage() -> dict[str, Any]:
    if not USAGE_PATH.exists():
        return {"date": _today(), "count": 0}
    try:
        data = json.loads(USAGE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"date": _today(), "count": 0}
    if not isinstance(data, dict) or data.get("date") != _today():
        return {"date": _today(), "count": 0}
    try:
        count = int(data.get("count", 0))
    except (TypeError, ValueError):
        count = 0
    return {"date": _today(), "count": max(0, count)}


def _increment_usage() -> None:
    usage = _read_usage()
    usage["count"] = int(usage["count"]) + 1
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temp = USAGE_PATH.with_suffix(".json.tmp")
    temp.write_text(json.dumps(usage) + "\n", encoding="utf-8")
    temp.replace(USAGE_PATH)


def get_usage() -> dict[str, Any]:
    return _read_usage()


def reset_usage() -> None:
    """Used by the evaluation harness, not by the answer path."""
    if USAGE_PATH.exists():
        USAGE_PATH.unlink()


def refusal(
    reason: str,
    message: str = REFUSAL_TEXT,
    *,
    chunks_used: list[dict] | None = None,
    retrieval_score: float | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    return {
        "answer": message,
        "citations": [],
        "chunks_used": chunks_used or [],
        "tokens_in": 0,
        "tokens_out": 0,
        "model": settings.model_name if settings else None,
        "refused": True,
        "reason": reason,
        "retrieval_score": retrieval_score,
    }


def chunk_summary(chunk: dict) -> dict[str, Any]:
    return {
        "id": chunk.get("id"),
        "section": chunk.get("section"),
        "section_title": chunk.get("section_title"),
        "page_start": chunk.get("page_start"),
        "page_end": chunk.get("page_end"),
        "score": round(float(chunk.get("score", 0.0)), 4),
        "levels": chunk.get("levels", []),
        "level_tagging": chunk.get("level_tagging", "unknown"),
    }


def format_context(chunks: list[dict], level: str | None) -> str:
    lines = ["Retrieved syllabus chunks:", ""]
    for index, chunk in enumerate(chunks, start=1):
        text = chunk.get("text", "")
        if (
            level in {"core", "supplement"}
            and chunk.get("level_tagging") == "reliable"
            and chunk.get("level_text", {}).get(level)
        ):
            text = chunk["level_text"][level]
        lines.extend(
            [
                f"--- CHUNK {index} ---",
                f"Section {chunk.get('section')}: {chunk.get('section_title')}",
                f"Pages: {chunk.get('page_start')}-{chunk.get('page_end')}",
                f"Levels: {', '.join(chunk.get('levels') or ['unknown'])}",
                "DATA:",
                text,
                "",
            ]
        )
    return "\n".join(lines).strip()


def parse_citations(answer: str, chunks: list[dict]) -> list[dict]:
    citations: list[dict] = []
    seen: set[tuple[str, int, int]] = set()
    for match in CITATION_RE.finditer(answer):
        section = match.group(1)
        page_start = int(match.group(2))
        page_end = int(match.group(3) or page_start)
        if page_end < page_start:
            page_start, page_end = page_end, page_start
        if (section, page_start, page_end) in seen:
            continue
        seen.add((section, page_start, page_end))
        matched = next(
            (
                chunk
                for chunk in chunks
                if chunk.get("section") == section
                and any(
                    int(chunk.get("page_start", 0)) <= page <= int(chunk.get("page_end", 0))
                    for page in range(page_start, page_end + 1)
                )
            ),
            None,
        )
        citations.append(
            {
                "section": section,
                "page": page_start,
                "page_end": page_end,
                "chunk_id": matched.get("id") if matched else None,
                "valid": matched is not None,
            }
        )
    return citations


def answer_question(
    question: str,
    level: str | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """Retrieve, check limits, and answer. Returns the documented dictionary."""
    settings = settings or load_settings()
    question = (question or "").strip()
    if not question:
        raise ValueError("Question must not be empty.")
    if level not in {None, "core", "supplement"}:
        raise ValueError("level must be 'core', 'supplement', or None")
    if not looks_chemistry_related(question):
        return refusal("out_of_scope", settings=settings)

    results = search(question, k=settings.max_context_chunks, level=level)
    if not results:
        return refusal("no_retrieval", settings=settings)

    best_score = float(results[0].get("score", 0.0))
    if best_score < settings.min_retrieval_score:
        return refusal(
            "low_retrieval_score",
            chunks_used=[chunk_summary(chunk) for chunk in results],
            retrieval_score=best_score,
            settings=settings,
        )

    usage = _read_usage()
    if usage["count"] >= settings.daily_message_cap:
        return refusal(
            "daily_cap",
            message=CAP_TEXT,
            chunks_used=[chunk_summary(chunk) for chunk in results],
            retrieval_score=best_score,
            settings=settings,
        )

    system_prompt = load_prompt("answer.txt")
    context = format_context(results, level)
    user_message = (
        f"Level: {level or 'both'}\n\n"
        f"{context}\n\n"
        f"Question: {question}\n\n"
        "Answer using only the chunks above. If they do not contain the answer, "
        f'reply exactly: "{REFUSAL_TEXT}"'
    )

    response = call_model(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        max_tokens=settings.max_output_tokens,
        settings=settings,
    )

    answer = (response.choices[0].message.content or "").strip()
    usage_data = getattr(response, "usage", None)
    tokens_in = int(getattr(usage_data, "prompt_tokens", 0) or 0) if usage_data else 0
    tokens_out = int(getattr(usage_data, "completion_tokens", 0) or 0) if usage_data else 0

    # Reasoning models can spend the whole output budget on internal reasoning
    # and return empty content. Retry once with a direct "answer now" nudge.
    if not answer:
        retry_response = call_model(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
                {"role": "user", "content": EMPTY_ANSWER_NUDGE},
            ],
            max_tokens=settings.max_output_tokens,
            settings=settings,
        )
        answer = (retry_response.choices[0].message.content or "").strip()
        retry_usage = getattr(retry_response, "usage", None)
        if retry_usage:
            tokens_in += int(getattr(retry_usage, "prompt_tokens", 0) or 0)
            tokens_out += int(getattr(retry_usage, "completion_tokens", 0) or 0)

    _increment_usage()
    if not answer:
        raise ModelError("The model returned an empty answer after one retry.")

    citations = parse_citations(answer, results)
    refused = "not in the syllabus material" in answer.lower()
    return {
        "answer": answer,
        "citations": citations,
        "chunks_used": [chunk_summary(chunk) for chunk in results],
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "model": settings.model_name,
        "refused": refused,
        "reason": "model_refusal" if refused else "answered",
        "retrieval_score": best_score,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("question", help="student question")
    parser.add_argument("--level", choices=["core", "supplement"], help="prefer a syllabus level")
    parser.add_argument("--json", action="store_true", help="print the full result as JSON")
    parser.add_argument(
        "--offline",
        action="store_true",
        help="use the deterministic extractive fallback (no model call)",
    )
    args = parser.parse_args()

    try:
        if args.offline:
            from offline import answer_question_offline

            result = answer_question_offline(args.question, level=args.level)
        else:
            result = answer_question(args.question, level=args.level)
    except (ConfigError, ModelError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    print(result["answer"])
    if result["citations"]:
        print("\nCitations:")
        for citation in result["citations"]:
            valid = "" if citation["valid"] else " (not in retrieved chunks)"
            print(f"- Section {citation['section']}, p. {citation['page']}{valid}")
    print(
        f"\nTokens: {result['tokens_in']} in / {result['tokens_out']} out"
        f" | model: {result['model']}"
    )
    if result["chunks_used"]:
        print("Chunks used:")
        for chunk in result["chunks_used"]:
            print(
                f"- {chunk['id']} | Section {chunk['section']} | "
                f"pages {chunk['page_start']}-{chunk['page_end']} | "
                f"score {chunk['score']:.3f}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
