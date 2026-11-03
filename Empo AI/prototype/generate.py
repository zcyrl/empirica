#!/usr/bin/env python3
"""Generate practice questions from one syllabus section.

Usage:
    python generate.py --section 6.1 --n 5
    python generate.py --section 6.1 --n 5 --level core
    python generate.py --section 6.1 --n 5 --offline

Live mode uses the configured model and retries once if the JSON is malformed.
Offline mode uses deterministic cloze templates; it is a smoke test, not model
output.
"""

from __future__ import annotations

import argparse
import json
import re
import sys

from answer import ModelError, call_model, load_prompt
from config import BASE_DIR, ConfigError, load_settings

CHUNKS_PATH = BASE_DIR / "data" / "chunks.json"
VALID_TYPES = {"recall", "short_explanation"}


def load_section(section: str, level: str | None = None, source_id: str | None = None) -> tuple[list[dict], str]:
    if not CHUNKS_PATH.exists():
        raise ConfigError("data/chunks.json is missing. Run `python chunk.py` first.")
    chunks = json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))
    selected = [chunk for chunk in chunks if chunk["section"] == section]
    if source_id:
        selected = [chunk for chunk in selected if chunk.get("source_id") == source_id]
    else:
        syllabus = [chunk for chunk in selected if chunk.get("source_id") == "0620_syllabus"]
        if syllabus:
            selected = syllabus
    if not selected:
        raise ValueError(f"Section {section} was not found in chunks.json")
    text_parts = []
    for chunk in selected:
        if (
            level in {"core", "supplement"}
            and chunk.get("level_tagging") == "reliable"
            and chunk.get("level_text", {}).get(level)
        ):
            text_parts.append(chunk["level_text"][level])
        else:
            text_parts.append(chunk.get("text", ""))
    return selected, "\n\n".join(text_parts).strip()


def parse_json(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("model reply did not contain a JSON object")
    return json.loads(cleaned[start : end + 1])


def validate(data: dict, section: str, selected: list[dict], n: int) -> list[dict]:
    questions = data.get("questions")
    if not isinstance(questions, list) or not questions:
        raise ValueError("JSON must contain a non-empty questions list")
    pages = set()
    for chunk in selected:
        pages.update(range(int(chunk["page_start"]), int(chunk["page_end"]) + 1))
    source_id = selected[0].get("source_id", "0620_syllabus")
    validated: list[dict] = []
    for item in questions:
        if not isinstance(item, dict):
            raise ValueError("each question must be an object")
        required = {"question", "answer", "section", "page", "type"}
        if not required <= set(item):
            raise ValueError(f"question missing fields: {sorted(required - set(item))}")
        if item["section"] != section:
            raise ValueError(f"question section {item['section']!r} does not match {section!r}")
        try:
            page = int(item["page"])
        except (TypeError, ValueError) as exc:
            raise ValueError("page must be an integer") from exc
        if page not in pages:
            raise ValueError(f"page {page} is outside section {section} pages {sorted(pages)}")
        if item["type"] not in VALID_TYPES:
            raise ValueError(f"type must be one of {sorted(VALID_TYPES)}")
        if not str(item["question"]).strip() or not str(item["answer"]).strip():
            raise ValueError("question and answer must be non-empty")
        validated.append(
            {
                "question": str(item["question"]).strip(),
                "answer": str(item["answer"]).strip(),
                "source_id": source_id,
                "section": section,
                "page": page,
                "type": item["type"],
                "generator": "model",
            }
        )
    if len(validated) > n:
        validated = validated[:n]
    return validated


def generate_live(section: str, n: int, level: str | None = None, source_id: str | None = None) -> dict:
    settings = load_settings()
    selected, text = load_section(section, level, source_id)
    system = load_prompt("generate.txt")
    user = (
        f"Section: {section}\n"
        f"Pages: {selected[0]['page_start']}-{selected[-1]['page_end']}\n"
        f"Level: {level or 'both'}\n"
        f"Number of questions: {n}\n\n"
        "SECTION DATA:\n"
        f"{text}\n\n"
        "Return only the JSON object described in the system prompt."
    )
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    last_error = ""
    for attempt in range(2):
        response = call_model(messages, max_tokens=min(settings.max_output_tokens * 2, 1600), settings=settings)
        raw = (response.choices[0].message.content or "").strip()
        try:
            data = parse_json(raw)
            questions = validate(data, section, selected, n)
            if len(questions) < n:
                print(
                    f"WARNING: model returned {len(questions)} questions, requested {n}",
                    file=sys.stderr,
                )
            return {"section": section, "n": len(questions), "questions": questions, "generator": "model"}
        except (ValueError, json.JSONDecodeError) as exc:
            last_error = str(exc)
            if attempt == 0:
                messages.extend(
                    [
                        {"role": "assistant", "content": raw},
                        {
                            "role": "user",
                            "content": (
                                "That reply was not valid JSON for the required shape: "
                                f"{last_error}. Return only the JSON object, no Markdown."
                            ),
                        },
                    ]
                )
    raise ValueError(f"model did not return valid JSON after one retry: {last_error}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--section", required=True, help="section number, e.g. 6.1")
    parser.add_argument("--n", type=int, default=5, help="number of questions (default: 5)")
    parser.add_argument("--level", choices=["core", "supplement"], help="prefer a syllabus level")
    parser.add_argument("--source", help="source_id when multiple PDFs are loaded")
    parser.add_argument("--offline", action="store_true", help="use deterministic offline templates")
    parser.add_argument("--json", action="store_true", help="print raw JSON")
    args = parser.parse_args()
    if not 1 <= args.n <= 20:
        print("ERROR: --n must be between 1 and 20", file=sys.stderr)
        return 1

    try:
        if args.offline:
            from offline import generate_offline

            result = generate_offline(args.section, n=args.n, level=args.level, source_id=args.source)
        else:
            result = generate_live(args.section, n=args.n, level=args.level, source_id=args.source)
    except (ConfigError, ModelError, ValueError, FileNotFoundError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"Section {result['section']} — {result['n']} questions")
        for index, item in enumerate(result["questions"], start=1):
            print(f"\n{index}. [{item['type']}] {item['question']}")
            print(f"   Answer: {item['answer']}")
            print(f"   Source: Section {item['section']}, p. {item['page']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
