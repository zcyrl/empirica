#!/usr/bin/env python3
"""Generic question-paper and circled-answer detection.

This is not tied to one file. It recognises the shape of a multiple-choice
question paper (many numbered questions with A/B/C/D options), then finds the
answers a student marked.

Two detection paths:

1. **Vector ink** (PDF pen annotations, e.g. Okular/Xournal). The clean page is
   rendered *without* annotations and OCR'd with Tesseract TSV. Every ink
   stroke is mapped to the option line it covers. This is deterministic and
   cheap; the pilot QP (47 scanned pages, 84 ink annotations) uses this path.
2. **Raster marks** (pen on a printed page, handwriting in a scan). A vision
   model is asked to return structured answers with confidence and an explicit
   unreadable list. It must not guess. The caller surfaces that report.

Public API:

- `classify_question_paper(pages)` — heuristics from extracted page text.
- `detect_pdf_answers(path, pages, ...)` — vector detection + optional vision.
- `detect_image_answers(path, ...)` — vision detection for a photo/screenshot.
- `detect_answers_for_sources(paths)` — try each source, best result wins.
"""

from __future__ import annotations

import json
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

OPTION_LINE = re.compile(r"^\s*([A-D])(?:[.)]|\s|$)", re.IGNORECASE)
QUESTION_LINE = re.compile(r"^\s*(\d{1,3})(?:[.)]\s+|\s+|$)")
OPTION_WORD = re.compile(r"^([A-D])[.)]?$", re.IGNORECASE)
QP_HINTS = re.compile(
    r"(?i)(?:^|[/_\- ])(?:qp|ms|mcq|question[ _-]?paper|past[ _-]?paper|"
    r"mark[ _-]?scheme)(?:$|[/_.\- ])"
)


def _question_paper_hint(name: str) -> bool:
    return bool(QP_HINTS.search(str(name or "")))


def classify_question_paper(pages: list[dict]) -> dict[str, Any]:
    """Recognise a multiple-choice question paper from extracted page text.

    The ratio matters: a syllabus or textbook also contains numbered lines and
    occasional A-D labels, but a QP has many option lines relative to
    questions. Filename hints are a secondary signal for scanned QPs with weak
    OCR.
    """
    text = "\n".join(str(page.get("text", "")) for page in pages)
    option_lines = len(re.findall(r"(?m)^\s*[A-D][.)]?\s+\S", text))
    question_lines = len(re.findall(r"(?m)^\s*\d{1,3}\s+\S", text))
    names = " ".join(str(page.get("source_file", "")) for page in pages[:1])
    hinted = _question_paper_hint(names)
    ratio = option_lines / max(1, question_lines)
    by_layout = option_lines >= 12 and ratio >= 0.35
    return {
        "is_question_paper": bool(by_layout or (hinted and option_lines >= 4)),
        "option_lines": option_lines,
        "question_lines": question_lines,
        "option_ratio": round(ratio, 3),
        "filename_hint": hinted,
    }


def _parse_pdf_date(value: str) -> str:
    """Normalise a PDF date to a sortable string. Missing dates sort first."""
    raw = str(value or "")
    digits = re.sub(r"[^0-9]", "", raw)
    return digits[:14] if digits else "00000000000000"


def _ocr_lines(page: Any, dpi: int = 200) -> list[dict[str, Any]]:
    """OCR a clean page render (annotations off) into lines with bboxes."""
    pix = page.get_pixmap(dpi=dpi, annots=False)
    with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
        pix.save(tmp.name)
        proc = subprocess.run(
            ["tesseract", tmp.name, "stdout", "--psm", "3", "-l", "eng", "tsv"],
            capture_output=True, text=True, timeout=120,
        )
    if proc.returncode != 0:
        return []
    lines: dict[tuple[int, int, int, int], dict[str, Any]] = {}
    for row in proc.stdout.splitlines()[1:]:
        cols = row.split("\t")
        if len(cols) < 12 or cols[0] != "5":
            continue
        text = cols[11].strip()
        if not text:
            continue
        try:
            left, top, width, height = map(int, cols[6:10])
        except ValueError:
            continue
        key = (int(cols[1]), int(cols[2]), int(cols[3]), int(cols[4]))
        entry = lines.setdefault(
            key,
            {"left": left, "top": top, "right": left + width,
             "bottom": top + height, "words": []},
        )
        entry["left"] = min(entry["left"], left)
        entry["top"] = min(entry["top"], top)
        entry["right"] = max(entry["right"], left + width)
        entry["bottom"] = max(entry["bottom"], top + height)
        entry["words"].append(
            {"text": text, "left": left, "top": top,
             "right": left + width, "bottom": top + height}
        )
    result = []
    for entry in lines.values():
        entry["text"] = " ".join(word["text"] for word in entry["words"])
        result.append(entry)
    result.sort(key=lambda item: (item["top"], item["left"]))
    return result


def _intersection(a: tuple[float, float, float, float],
                  b: tuple[float, float, float, float]) -> float:
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    return max(0.0, x1 - x0) * max(0.0, y1 - y0)


def _line_bbox(line: dict[str, Any]) -> tuple[float, float, float, float]:
    return (line["left"], line["top"], line["right"], line["bottom"])


def _merge_rows(lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge OCR lines that share a baseline (letter and option text are often
    split into separate lines on scanned QPs)."""
    rows: list[dict[str, Any]] = []
    for line in sorted(lines, key=lambda item: (item["top"], item["left"])):
        if rows and abs(line["top"] - rows[-1]["top"]) <= 8:
            row = rows[-1]
            row["words"].extend(line["words"])
            row["words"].sort(key=lambda word: word["left"])
            row["left"] = min(row["left"], line["left"])
            row["top"] = min(row["top"], line["top"])
            row["right"] = max(row["right"], line["right"])
            row["bottom"] = max(row["bottom"], line["bottom"])
            row["text"] = " ".join(word["text"] for word in row["words"])
        else:
            rows.append({
                "left": line["left"], "top": line["top"],
                "right": line["right"], "bottom": line["bottom"],
                "words": list(line["words"]),
                "text": line["text"],
            })
    return rows


def _row_letter(row: dict[str, Any]) -> str | None:
    """Read the option letter from the start of a row.

    Tesseract sometimes emits `Cc` for a circled `C`, or splits `A` from its
    text. Accept a standalone letter word, a one/two-character leading token,
    or the normal `A text` form.
    """
    words = row.get("words") or []
    if not words:
        return None
    for word in words[:2]:
        match = OPTION_WORD.match(word["text"])
        if match:
            return match.group(1).upper()
    first = words[0]["text"].strip()
    if 1 <= len(first) <= 2 and first[:1].upper() in "ABCD":
        return first[:1].upper()
    match = OPTION_LINE.match(row["text"])
    if match:
        return match.group(1).upper()
    return None


def _infer_missing_choices(rows: list[dict[str, Any]]) -> None:
    """Fill a missing option letter between two anchored letters (e.g. B/[ /D).

    Only infer when exactly one slot is missing between consecutive anchors.
    Never guess at the start/end of a block.
    """
    order = "ABCD"
    for index, row in enumerate(rows):
        if _row_letter(row):
            row["choice"] = _row_letter(row)
            continue
        prev_letter = next_letter = None
        for prev in reversed(rows[:index]):
            letter = _row_letter(prev)
            if letter:
                prev_letter = letter
                break
        for nxt in rows[index + 1:]:
            letter = _row_letter(nxt)
            if letter:
                next_letter = letter
                break
        if prev_letter and next_letter and prev_letter in order and next_letter in order:
            pi, ni = order.index(prev_letter), order.index(next_letter)
            if ni - pi == 2:
                row["choice"] = order[pi + 1]
    for row in rows:
        row.setdefault("choice", _row_letter(row))


def _stroke_choice(line: dict[str, Any],
                   stroke: tuple[float, float, float, float]) -> tuple[str | None, bool]:
    """Return (choice letter, letter_was_inside_stroke).

    A stroke may circle a single option line, or one letter inside a line that
    lists A-D on one row. Prefer a letter word inside the stroke; otherwise use
    the nearest letter to the left on that line, then the line's leading letter.
    """
    letters = []
    for word in line["words"]:
        match = OPTION_WORD.match(word["text"])
        if not match:
            continue
        letters.append((match.group(1).upper(), word))
    cx = (stroke[0] + stroke[2]) / 2
    cy = (stroke[1] + stroke[3]) / 2
    for letter, word in letters:
        wx = (word["left"] + word["right"]) / 2
        wy = (word["top"] + word["bottom"]) / 2
        if stroke[0] - 6 <= wx <= stroke[2] + 6 and stroke[1] - 6 <= wy <= stroke[3] + 6:
            return letter, True
    left = [(letter, word) for letter, word in letters
            if (word["left"] + word["right"]) / 2 <= cx]
    if left:
        left.sort(key=lambda item: item[1]["right"], reverse=True)
        return left[0][0], False
    if line.get("choice"):
        return str(line["choice"]).upper(), False
    return None, False


def _best_option_line(lines: list[dict[str, Any]],
                      stroke: tuple[float, float, float, float]
                      ) -> dict[str, Any] | None:
    best = None
    best_score = 0.0
    stroke_area = max(1.0, (stroke[2] - stroke[0]) * (stroke[3] - stroke[1]))
    for line in lines:
        if not line.get("choice"):
            continue
        inside = 0
        for word in line["words"]:
            wx = (word["left"] + word["right"]) / 2
            wy = (word["top"] + word["bottom"]) / 2
            if stroke[0] - 6 <= wx <= stroke[2] + 6 and stroke[1] - 6 <= wy <= stroke[3] + 6:
                inside += 1
        overlap = _intersection(stroke, _line_bbox(line)) / stroke_area
        if inside == 0 and overlap < 0.15:
            continue
        score = inside * 4 + overlap * 6
        if score > best_score:
            best_score = score
            best = line
    return best


def _nearest_question(
    lines: list[dict[str, Any]],
    box: tuple[float, float, float, float],
) -> int | None:
    """Nearest question number to an unreadable mark, for manual correction."""
    center_y = (box[1] + box[3]) / 2
    candidates: list[tuple[float, int]] = []
    for line in lines:
        if line["left"] > 270:
            continue
        match = QUESTION_LINE.match(line["text"])
        if not match:
            continue
        line_center = (line["top"] + line["bottom"]) / 2
        candidates.append((abs(line_center - center_y), int(match.group(1))))
    return min(candidates, key=lambda item: item[0])[1] if candidates else None


def _question_above(lines: list[dict[str, Any]], option_line: dict[str, Any]) -> int | None:
    """Find the nearest question number for an option line.

    Question numbers sit at the left margin; numbered statements inside a
    question are indented further right. If the first question number on a
    page was missed by OCR, infer it from the next question number (next - 1).
    """
    min_left = option_line["left"] - 12
    above = [item for item in lines if item["bottom"] <= option_line["top"] + 2]
    for line in reversed(above):
        if line["left"] > min_left:
            continue
        match = QUESTION_LINE.match(line["text"])
        if match:
            return int(match.group(1))
    below = [item for item in lines if item["top"] >= option_line["bottom"] - 2]
    for line in below:
        if line["left"] > min_left:
            continue
        match = QUESTION_LINE.match(line["text"])
        if match and int(match.group(1)) > 1:
            return int(match.group(1)) - 1
    for line in reversed(above):
        if line["left"] > min_left:
            continue
        match = QUESTION_LINE.match(line["text"])
        if match:
            return int(match.group(1)) + 1
    return None


def _page_text(lines: list[dict[str, Any]]) -> str:
    return "\n".join(line["text"] for line in lines)


def _question_block(rows: list[dict[str, Any]], question: int) -> list[dict[str, Any]]:
    """Return the clean OCR rows that make up one question on a page."""
    clean = [
        row for row in rows
        if "Cells as the Basic Units" not in row["text"]
        and "PhysicsAndMathsTutor" not in row["text"]
    ]
    if not clean:
        return []
    starts = []
    for index, row in enumerate(clean):
        if row["left"] > 240:
            continue
        match = QUESTION_LINE.match(row["text"])
        if match:
            starts.append((index, int(match.group(1))))
    start = next((index for index, number in starts if number == question), None)
    if start is None:
        # OCR missed this question number. If it is before the first numbered
        # block on the page, use the block before that number.
        first = next(((index, number) for index, number in starts if number > question), None)
        if first is not None:
            start = 0
            end = first[0]
        else:
            start = starts[-1][0] if starts else 0
            end = len(clean)
    else:
        end = len(clean)
    if start is not None and end > start:
        after = [
            index for index, number in starts
            if index > start and number != question
        ]
        if after:
            end = min(end, after[0])
    if start is None:
        return []
    return clean[start:end][:30]


def _question_snippet(rows: list[dict[str, Any]], question: int) -> str:
    """Build a compact question + options block from clean OCR rows."""
    block = _question_block(rows, question)
    if not block:
        return ""
    text = "\n".join(row["text"] for row in block)
    return f"Q{question}:\n{text}"


def _question_bbox(
    rows: list[dict[str, Any]],
    question: int,
    scale: float,
) -> list[float] | None:
    """Bounding box in PDF points for a question, used for a high-res crop."""
    block = _question_block(rows, question)
    if not block:
        return None
    left = min(row["left"] for row in block)
    top = min(row["top"] for row in block)
    right = max(row["right"] for row in block)
    bottom = max(row["bottom"] for row in block)
    return [round(left / scale, 1), round(top / scale, 1),
            round(right / scale, 1), round(bottom / scale, 1)]


def _page_numbers(values: Any, limit: int = 4) -> list[int]:
    """Normalise page hints to unique positive integers, preserving order."""
    pages: list[int] = []
    for value in values if isinstance(values, (list, tuple)) else []:
        try:
            page = int(value)
        except (TypeError, ValueError):
            continue
        if page > 0 and page not in pages:
            pages.append(page)
        if len(pages) >= limit:
            break
    return pages


def _fmt_pages(pages: list[int]) -> str:
    return f"page {pages[0]}" if len(pages) == 1 else f"pages {', '.join(map(str, pages))}"


def _page_message(
    requested: list[int],
    attempted: list[int],
    marked: list[int],
) -> str:
    """Explain which pages were actually marked, especially after a fallback."""
    if not requested:
        return ""
    if marked:
        if set(marked) & set(requested):
            return f"Marked {_fmt_pages(marked)}."
        return (
            f"{_fmt_pages(requested).capitalize()} had no circled answers; "
            f"marked {_fmt_pages(marked)} instead."
        )
    nearby = [page for page in attempted if page not in requested]
    if nearby:
        return (
            f"I found no circled answers on {_fmt_pages(requested)} "
            f"or {_fmt_pages(nearby)}."
        )
    return f"I found no circled answers on {_fmt_pages(requested)}."


def detect_pdf_answers(
    path: str | Path,
    pages: list[dict] | None = None,
    *,
    dpi: int = 200,
    page_filter: list[int] | None = None,
) -> dict[str, Any]:
    """Detect answers from a PDF's vector ink annotations.

    `pages` is the extracted page list for classification; if omitted the PDF
    text layer is used. `page_filter` (1-based) is for tests.
    """
    from extract import load_pymupdf

    path = Path(path)
    pymupdf = load_pymupdf()
    if pymupdf is None:
        return {"found": False, "method": "none", "is_question_paper": False,
                "answers": [], "unreadable": [], "reason": "pymupdf unavailable"}

    if pages is None:
        try:
            with pymupdf.open(path) as doc:
                pages = [
                    {"source_file": path.name, "page": i,
                     "text": page.get_text("text")}
                    for i, page in enumerate(doc, start=1)
                ]
        except Exception:  # noqa: BLE001
            pages = []
    is_qp = classify_question_paper(pages)
    raw: list[dict[str, Any]] = []
    unreadable: list[dict[str, Any]] = []
    page_texts: dict[int, str] = {}
    page_rows: dict[int, list[dict[str, Any]]] = {}
    try:
        doc = pymupdf.open(path)
    except Exception as exc:  # noqa: BLE001
        return {"found": False, "method": "none", "is_question_paper": False,
                "answers": [], "unreadable": [],
                "reason": f"Could not open PDF: {exc}"}
    with doc:
        for pageno, page in enumerate(doc, start=1):
            if page_filter and pageno not in page_filter:
                continue
            ink = [a for a in (page.annots() or []) if a.type[1] == "Ink"]
            if not ink:
                continue
            lines = _merge_rows(_ocr_lines(page, dpi=dpi))
            if not lines:
                unreadable.append({"page": pageno, "reason": "page could not be OCR'd"})
                continue
            _infer_missing_choices(lines)
            page_texts.setdefault(pageno, _page_text(lines))
            page_rows.setdefault(pageno, lines)
            scale = dpi / 72.0
            for annot in ink:
                stamp = _parse_pdf_date(annot.info.get("creationDate", ""))
                try:
                    strokes = annot.vertices or []
                except Exception:  # noqa: BLE001
                    strokes = []
                for stroke_index, stroke in enumerate(strokes):
                    pts = list(stroke)
                    if len(pts) < 3:
                        continue
                    xs = [point[0] for point in pts]
                    ys = [point[1] for point in pts]
                    box = (min(xs) * scale, min(ys) * scale,
                           max(xs) * scale, max(ys) * scale)
                    line = _best_option_line(lines, box)
                    if line is None:
                        unreadable.append({
                            "page": pageno, "reason": "ink mark did not overlap an A-D option",
                            "bbox": [round(v / scale, 1) for v in box],
                            "stroke": stroke_index,
                            "question": _nearest_question(lines, box),
                        })
                        continue
                    choice, direct = _stroke_choice(line, box)
                    question = _question_above(lines, line)
                    confidence = 0.95 if direct and question else 0.8 if question else 0.45
                    raw.append({
                        "question": question,
                        "choice": choice,
                        "option_text": line["text"][:160],
                        "page": pageno,
                        "confidence": confidence,
                        "method": "pdf-ink",
                        "timestamp": stamp,
                        "direct": direct,
                    })
    # Group by question; keep the latest mark (students cross out and re-answer).
    grouped: dict[int | None, list[dict[str, Any]]] = {}
    for item in raw:
        grouped.setdefault(item["question"], []).append(item)
    answers: list[dict[str, Any]] = []
    for question, items in sorted(grouped.items(), key=lambda pair: (pair[0] is None, pair[0] or 0)):
        if question is None or not any(item["choice"] for item in items):
            unreadable.append({
                "page": items[0]["page"],
                "reason": "option circled, but the question number could not be read",
            })
            continue
        chosen = sorted(
            [item for item in items if item["choice"]],
            key=lambda item: (item["timestamp"], item["confidence"]),
        )[-1]
        alternatives = sorted({item["choice"] for item in items if item["choice"]} - {chosen["choice"]})
        answers.append({
            "question": question,
            "choice": chosen["choice"],
            "option_text": chosen["option_text"],
            "page": chosen["page"],
            "confidence": round(chosen["confidence"], 2),
            "method": "pdf-ink",
            "alternatives": alternatives,
        })
    snippets: dict[int, str] = {}
    snippet_bboxes: dict[int, dict[str, Any]] = {}
    for answer in answers:
        if answer.get("question") is None:
            continue
        question = int(answer["question"])
        page = int(answer.get("page") or 0)
        rows = page_rows.get(page, [])
        snippet = _question_snippet(rows, question)
        if snippet:
            snippets[question] = snippet
        bbox = _question_bbox(rows, question, dpi / 72.0)
        if bbox:
            snippet_bboxes[question] = {"page": page, "bbox": bbox}
    avg = round(sum(a["confidence"] for a in answers) / len(answers), 2) if answers else 0.0
    return {
        "found": bool(answers),
        "source_path": str(path),
        "snippets": snippets,
        "snippet_bboxes": snippet_bboxes,
        "is_question_paper": bool(is_qp["is_question_paper"]),
        "classification": is_qp,
        "method": "pdf-ink" if answers else "none",
        "answers": answers,
        "unreadable": unreadable[:30],
        "pages": sorted(page_texts),
        "page_text": page_texts,
        "requested_pages": _page_numbers(page_filter),
        "confidence": avg,
        "reason": (
            "no circled answers found" if not answers and not unreadable
            else "some marks could not be read" if unreadable
            else ""
        ),
    }


def detect_image_answers(
    path: str | Path, *, settings: Any | None = None
) -> dict[str, Any]:
    """Detect answers in a photo/screenshot via the vision model.

    The model must return JSON. If it cannot read handwriting with confidence,
    it returns an `unreadable` entry; the caller reports that instead of
    pretending to mark.
    """
    from config import load_settings
    from generate import parse_json
    from vision import describe_image

    settings = settings or load_settings()
    prompt = (
        "This is a page from a multiple-choice question paper. Detect answers "
        "the student has circled, ticked, underlined, or handwritten. Return "
        "ONLY valid JSON, no prose, in this shape:\n"
        '{"answers":[{"question":1,"choice":"B","confidence":0.9}],'
        '"unreadable":[{"question":2,"reason":"handwriting unclear"}]}\n'
        "Only include marks you can actually see. Use confidence 0..1. If the "
        "handwriting or circle is ambiguous, put it in unreadable with a reason. "
        "Do not guess. If this is not a question paper, return "
        '{"answers":[],"unreadable":[],"not_question_paper":true}.'
    )
    result = describe_image(Path(path), prompt, settings, max_tokens=4000)
    text = str(result.get("text", "")).strip()
    try:
        data = parse_json(text)
    except (ValueError, json.JSONDecodeError):
        return {
            "found": False, "is_question_paper": False, "method": "vision",
            "answers": [], "unreadable": [],
            "reason": "vision model did not return readable JSON",
            "confidence": 0.0,
            "tokens": {"in": result.get("tokens_in", 0),
                       "out": result.get("tokens_out", 0)},
        }
    answers = []
    for item in data.get("answers", []) if isinstance(data.get("answers"), list) else []:
        if not isinstance(item, dict):
            continue
        try:
            question = int(item.get("question"))
            choice = str(item.get("choice", "")).strip().upper()[:1]
            confidence = float(item.get("confidence", 0))
        except (TypeError, ValueError):
            continue
        if not 1 <= question <= 200 or choice not in "ABCD":
            continue
        answers.append({"question": question, "choice": choice, "page": 1,
                        "option_text": "", "confidence": round(max(0, min(1, confidence)), 2),
                        "method": "vision", "alternatives": []})
    unreadable = []
    for item in data.get("unreadable", []) if isinstance(data.get("unreadable"), list) else []:
        if isinstance(item, dict):
            unreadable.append({"page": 1,
                               "reason": str(item.get("reason") or "unreadable"),
                               "question": item.get("question")})
    found = bool(answers) and not data.get("not_question_paper")
    avg = round(sum(a["confidence"] for a in answers) / len(answers), 2) if answers else 0.0
    return {
        "found": found,
        "source_path": str(path),
        "is_question_paper": not bool(data.get("not_question_paper")),
        "method": "vision",
        "answers": answers,
        "unreadable": unreadable,
        "pages": [1],
        "page_text": {},
        "confidence": avg,
        "reason": "" if found else "vision could not read the answers reliably",
        "tokens": {"in": result.get("tokens_in", 0),
                   "out": result.get("tokens_out", 0)},
    }


def _vision_pdf_pages(path: Path, pages: list[dict] | None, settings: Any | None,
                      max_pages: int = 12,
                      page_filter: list[int] | None = None) -> dict[str, Any]:
    """Raster-mark fallback: render QP pages and let the vision model read them."""
    from extract import load_pymupdf

    pymupdf = load_pymupdf()
    if pymupdf is None:
        return {"found": False, "method": "vision", "answers": [],
                "unreadable": [], "confidence": 0,
                "reason": "pymupdf unavailable"}
    answers: list[dict[str, Any]] = []
    unreadable: list[dict[str, Any]] = []
    page_texts: dict[int, str] = {}
    page_rows: dict[int, list[dict[str, Any]]] = {}
    try:
        doc = pymupdf.open(path)
    except Exception as exc:  # noqa: BLE001
        return {"found": False, "method": "vision", "answers": [],
                "unreadable": [], "confidence": 0,
                "reason": f"could not open PDF: {exc}"}
    wanted = set(page_filter or [])
    with doc:
        for pageno, page in enumerate(doc, start=1):
            if wanted:
                if pageno not in wanted:
                    continue
            elif pageno > max_pages:
                unreadable.append({"page": pageno,
                                   "reason": "page limit reached for vision fallback"})
                continue
            try:
                rows = _merge_rows(_ocr_lines(page))
                _infer_missing_choices(rows)
                if rows:
                    page_texts[pageno] = _page_text(rows)
                    page_rows[pageno] = rows
            except Exception:  # noqa: BLE001
                pass
            with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
                page.get_pixmap(dpi=150, annots=True).save(tmp.name)
                result = detect_image_answers(tmp.name, settings=settings)
            for answer in result.get("answers", []):
                answer = dict(answer)
                answer["page"] = pageno
                answers.append(answer)
            for item in result.get("unreadable", []):
                item = dict(item)
                item["page"] = pageno
                unreadable.append(item)
    snippets: dict[int, str] = {}
    snippet_bboxes: dict[int, dict[str, Any]] = {}
    for answer in answers:
        question = int(answer["question"])
        page = int(answer.get("page") or 0)
        rows = page_rows.get(page, [])
        snippet = _question_snippet(rows, question)
        if snippet:
            snippets[question] = snippet
        bbox = _question_bbox(rows, question, 200 / 72.0)
        if bbox:
            snippet_bboxes[question] = {"page": page, "bbox": bbox}
    return {"found": bool(answers), "source_path": str(path),
            "is_question_paper": True,
            "method": "vision", "answers": answers,
            "unreadable": unreadable, "pages": sorted(page_texts),
            "page_text": page_texts, "snippets": snippets,
            "snippet_bboxes": snippet_bboxes,
            "requested_pages": _page_numbers(page_filter),
            "confidence": round(sum(a["confidence"] for a in answers) / len(answers), 2)
            if answers else 0.0,
            "reason": "" if answers else "vision could not read the answers reliably"}


def detect_answers_for_sources(
    sources: list[Path],
    *,
    pages_by_source: dict[str, list[dict]] | None = None,
    allow_vision_pdf: bool = False,
    settings: Any | None = None,
    max_vision_pages: int = 12,
    page_filter: list[int] | None = None,
    context_pages: list[int] | None = None,
) -> dict[str, Any]:
    """Try each source path and return the richest answer set.

    PDFs use vector detection first; if that finds nothing and the source looks
    like a question paper, `allow_vision_pdf` runs a metered vision fallback.
    Images use vision directly.

    When `page_filter` is supplied, only those pages are scanned first. If they
    contain no answers, nearby pages and then `context_pages` (pages shown in
    the recent conversation) are tried. The result explains which page was
    actually marked, so "mark page 1" never silently marks a different page.
    """
    requested = _page_numbers(page_filter)
    context = _page_numbers(context_pages)
    attempts: list[list[int] | None] = []
    if requested:
        attempts.append(requested)
        if len(requested) <= 2:
            for delta in (1, 2):
                nearby = _page_numbers([page + delta for page in requested])
                if nearby:
                    attempts.append(nearby)
        # Context pages are only a fallback when the student named a page.
        # Without a page hint, "mark the paper" must scan the whole paper.
        if context:
            attempts.append(context)
    if not attempts:
        attempts.append(None)
    unique_attempts: list[list[int] | None] = []
    seen: set[tuple[int, ...]] = set()
    for attempt in attempts:
        key = tuple(attempt or ())
        if key in seen:
            continue
        seen.add(key)
        unique_attempts.append(attempt)

    candidates: list[dict[str, Any]] = []
    empties: list[dict[str, Any]] = []
    attempted_pages: list[int] = []

    for path in sources:
        path = Path(path)
        suffix = path.suffix.lower()
        if suffix == ".pdf":
            pages = (pages_by_source or {}).get(path.stem)
            for attempt in unique_attempts:
                if attempt:
                    attempted_pages = _page_numbers([*attempted_pages, *attempt], limit=16)
                result = detect_pdf_answers(path, pages, page_filter=attempt)
                result["page_filter_used"] = list(attempt or [])
                result["requested_pages"] = requested
                result["context_pages"] = context
                if result.get("answers"):
                    candidates.append(result)
                    break
                if (
                    allow_vision_pdf
                    and (result.get("is_question_paper") or result.get("unreadable"))
                ):
                    vision = _vision_pdf_pages(
                        path, pages, settings,
                        max_pages=max_vision_pages,
                        page_filter=attempt,
                    )
                    vision["page_filter_used"] = list(attempt or [])
                    vision["requested_pages"] = requested
                    vision["context_pages"] = context
                    if vision.get("answers"):
                        vision["unreadable"] = (
                            result.get("unreadable", []) + vision.get("unreadable", [])
                        )
                        candidates.append(vision)
                        break
                empties.append(result)
        elif suffix in {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".tif"}:
            if requested:
                attempted_pages = _page_numbers([*attempted_pages, 1], limit=16)
            try:
                result = detect_image_answers(path, settings=settings)
            except Exception as exc:  # noqa: BLE001
                result = {"found": False, "method": "vision", "answers": [],
                          "unreadable": [], "confidence": 0,
                          "reason": f"vision failed: {exc}"}
            result["requested_pages"] = requested
            result["context_pages"] = context
            if result.get("answers"):
                candidates.append(result)
            else:
                empties.append(result)
        else:
            continue

    def _marked_pages(result: dict[str, Any]) -> list[int]:
        return sorted({
            int(item.get("page") or 0)
            for item in result.get("answers", [])
            if int(item.get("page") or 0) > 0
        })

    if candidates:
        def rank(result: dict[str, Any]) -> tuple[int, int, int]:
            marked = _marked_pages(result)
            hits = len(set(marked) & set(requested)) if requested else 0
            return (
                hits,
                int(bool(result.get("is_question_paper"))),
                len(result.get("answers", [])),
            )

        best = max(candidates, key=rank)
        marked = _marked_pages(best)
        best["marked_pages"] = marked
        best["attempted_pages"] = attempted_pages
        best["page_fallback"] = bool(requested and marked and not set(marked) & set(requested))
        best["page_message"] = _page_message(requested, attempted_pages, marked)
        return best

    if empties:
        best = max(
            empties,
            key=lambda result: (
                bool(result.get("is_question_paper")),
                len(result.get("unreadable", [])),
            ),
        )
        best["marked_pages"] = []
        best["attempted_pages"] = attempted_pages
        best["page_fallback"] = False
        best["page_message"] = _page_message(requested, attempted_pages, [])
        best["found"] = False
        return best

    return {
        "found": False, "method": "none", "answers": [],
        "unreadable": [], "confidence": 0,
        "requested_pages": requested, "context_pages": context,
        "marked_pages": [], "attempted_pages": attempted_pages,
        "page_fallback": False,
        "page_message": _page_message(requested, attempted_pages, []),
        "reason": "no question-paper source found",
    }
