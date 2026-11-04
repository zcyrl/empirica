#!/usr/bin/env python3
"""Local HTTP bridge between the Empo desktop app and the AI prototype.

The Electron main process starts this server on an ephemeral loopback port and
keeps the random token. The renderer never sees the token or the provider key.
It exists only on this laptop and is not a production service.
"""

from __future__ import annotations

import json
import re
import secrets
import sys
import tempfile
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from answer import (
    ModelError,
    answer_question,
    call_model,
    format_context,
    load_prompt,
)
from config import DATA_DIR, ConfigError, Settings, load_settings, redact
from generate import parse_json
from search import load_chunks, search

import answer_detection
import diagrams
from pdf_manager import FIGURES_INDEX, MAX_PDF_BYTES, load_figures

TOKEN = secrets.token_urlsafe(32)
SETTINGS: Settings
_PAGE_KEY_CACHE: dict[tuple[str, float, int], dict[int, str]] = {}
_QUESTION_KEY_CACHE: dict[tuple[str, float, int, tuple[float, ...], int], str] = {}
_RISKY_QUESTION_RE = re.compile(
    r"(?i)\b(?:diagram|figure|graph|table|row|column|nm|µm|μm|um|mm|10\^|10°|v|x|✓|✗)\b"
)


def _source_allowed(chunk: dict[str, Any], allowed: set[str] | None) -> bool:
    if not allowed:
        return True
    return str(chunk.get("source_id", "0620_syllabus")) in allowed


def _filter_results(
    results: list[dict[str, Any]], source_ids: Any
) -> list[dict[str, Any]]:
    if not isinstance(source_ids, list):
        return results
    allowed = {str(source) for source in source_ids if str(source).strip()}
    if not allowed:
        return []
    return [chunk for chunk in results if _source_allowed(chunk, allowed)]


def _citation(raw: dict[str, Any]) -> dict[str, Any]:
    section = raw.get("section")
    page = int(raw.get("page") or 0)
    return {
        "source": str(raw.get("source_id") or raw.get("source") or "source"),
        "section": None if section in {None, "", "N/A"} else str(section),
        "page": page,
        "pageEnd": int(raw.get("page_end") or raw.get("pageEnd") or page),
        "valid": bool(raw.get("valid", True)),
    }


def _citation_for_chunk(chunk: dict[str, Any]) -> dict[str, Any]:
    section = chunk.get("section")
    page = int(chunk.get("page_start") or 1)
    return {
        "source": str(chunk.get("source_id", "0620_syllabus")),
        "section": None if section in {None, "", "N/A"} else str(section),
        "page": page,
        "pageEnd": int(chunk.get("page_end") or page),
        "valid": True,
    }


def _valid_locations(results: list[dict[str, Any]]) -> set[tuple[str, str, int]]:
    locations: set[tuple[str, str, int]] = set()
    for chunk in results:
        source = str(chunk.get("source_id", "0620_syllabus"))
        section = chunk.get("section")
        section_label = "N/A" if section in {None, "", "N/A"} else str(section)
        start = int(chunk.get("page_start") or 0)
        end = int(chunk.get("page_end") or start)
        for page in range(start, end + 1):
            locations.add((source, section_label, page))
    return locations


def _question_payload(
    data: dict[str, Any], results: list[dict[str, Any]], count: int
) -> list[dict[str, Any]]:
    questions = data.get("questions")
    if not isinstance(questions, list) or not questions:
        raise ValueError("The model did not return a questions list.")
    locations = _valid_locations(results)
    validated: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in questions:
        if not isinstance(item, dict):
            continue
        question = str(item.get("question") or "").strip()
        answer = str(item.get("answer") or "").strip()
        source = str(item.get("source") or item.get("source_id") or "").strip()
        section = str(item.get("section") or "N/A").strip() or "N/A"
        try:
            page = int(item.get("page"))
        except (TypeError, ValueError):
            continue
        if not question or not answer or question.lower() in seen:
            continue
        if (source, section, page) not in locations:
            continue
        seen.add(question.lower())
        validated.append(
            {
                "id": f"q-{len(validated) + 1}",
                "question": question,
                "answer": answer,
                "citation": {
                    "source": source,
                    "section": None if section == "N/A" else section,
                    "page": page,
                    "pageEnd": page,
                    "valid": True,
                },
                "verified": True,
            }
        )
        if len(validated) >= count:
            break
    if not validated:
        raise ValueError("The model did not return questions that match the sources.")
    return validated


def _grade(score: int) -> str:
    if score >= 85:
        return "Strong answer"
    if score >= 60:
        return "Almost there"
    return "Needs more detail"


def _evaluation_payload(
    data: dict[str, Any], results: list[dict[str, Any]]
) -> dict[str, Any]:
    try:
        score = max(0, min(100, int(round(float(data.get("score", 0))))))
    except (TypeError, ValueError):
        score = 0
    raw_points = data.get("points")
    points: list[dict[str, Any]] = []
    if isinstance(raw_points, list):
        for item in raw_points[:6]:
            if not isinstance(item, dict):
                continue
            label = str(item.get("label") or "").strip()
            if label:
                points.append({"label": label, "hit": bool(item.get("hit"))})

    locations = _valid_locations(results)
    source = str(data.get("source") or "").strip()
    section = str(data.get("section") or "N/A").strip() or "N/A"
    try:
        page = int(data.get("page"))
    except (TypeError, ValueError):
        page = 0

    citation = None
    if (source, section, page) in locations:
        citation = {
            "source": source,
            "section": None if section == "N/A" else section,
            "page": page,
            "pageEnd": page,
            "valid": True,
        }
    elif results:
        citation = _citation_for_chunk(results[0])

    matched = [point["label"] for point in points if point["hit"]]
    missing = [point["label"] for point in points if not point["hit"]]
    model_answer = str(data.get("modelAnswer") or "").strip() or None
    if model_answer and citation:
        if citation["section"]:
            label = f"[Section {citation['section']}, p. {citation['page']}]"
        else:
            label = f"[Source {citation['source']}, p. {citation['page']}]"
        if "[Section " not in model_answer and "[Source " not in model_answer:
            model_answer = f"{model_answer} {label}"

    return {
        "score": score,
        "grade": _grade(score),
        "points": points,
        "matched": matched,
        "missing": missing,
        "modelAnswer": model_answer,
        "citation": citation,
        "note": str(data.get("note") or "").strip()
        or "Feedback is based on the indexed teacher material.",
        "model": SETTINGS.model_name,
    }


def _figure_image(fig: dict[str, Any], max_side: int) -> str | None:
    """Encode a figure at a bounded size. Card=480, viewer=1200."""
    try:
        from PIL import Image
        import io, base64

        with Image.open(fig["path"]) as im:
            im = im.convert("RGB")
            im.thumbnail((max_side, max_side))
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=82)
            return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:  # noqa: BLE001 - figures are decorative; never fatal
        return None


def _figure_thumb(fig: dict[str, Any]) -> dict[str, Any]:
    """Small card image; the viewer calls /figure for the 1200 px copy."""
    return {"figure_id": fig.get("figure_id"), "source": fig.get("source_id"),
            "page": fig.get("page"), "image": _figure_image(fig, 480)}


def _pages_by_source() -> dict[str, list[dict[str, Any]]]:
    from extract import PAGES_PATH

    try:
        pages = json.loads(PAGES_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    grouped: dict[str, list[dict[str, Any]]] = {}
    for page in pages if isinstance(pages, list) else []:
        grouped.setdefault(str(page.get("source_id", "")), []).append(page)
    return grouped


def _source_paths(source_ids: Any) -> list[Path]:
    from pdf_manager import list_sources

    paths = list_sources()
    if isinstance(source_ids, list):
        allowed = {str(item) for item in source_ids if str(item).strip()}
        if allowed:
            paths = [
                path for path in paths
                if path.stem in allowed or str(path.stem) in allowed
            ]
    return paths


def _page_hints(payload: dict[str, Any], key: str) -> list[int]:
    values = payload.get(key)
    if not isinstance(values, list):
        values = [values] if values is not None else []
    pages: list[int] = []
    for value in values:
        try:
            page = int(value)
        except (TypeError, ValueError):
            continue
        if page > 0 and page not in pages:
            pages.append(page)
        if len(pages) >= 4:
            break
    return pages


def _friendly_unreadable(item: dict[str, Any]) -> dict[str, Any]:
    reason = str(item.get("reason") or "unreadable")
    explanations = {
        "ink mark did not overlap an A-D option": (
            "the pen mark didn't clearly cover one of the A-D options"
        ),
        "option circled, but the question number could not be read": (
            "I found a circle but couldn't tell which question number it belongs to"
        ),
        "page could not be OCR'd": "the page text was too blurry to read",
        "no readable question text": "I couldn't read the question text",
        "model did not return a letter": (
            "the model couldn't determine the answer for this question"
        ),
    }
    explanation = explanations.get(reason, reason)
    question = item.get("question")
    action = (
        f"Enter the answer you circled for Q{question} (A/B/C/D)."
        if question else
        "Tell Empo which question this mark belongs to and which option you circled."
    )
    return {
        **item,
        "reason": reason,
        "explanation": explanation,
        "action": action,
    }


def _detection_payload(detection: dict[str, Any]) -> dict[str, Any]:
    return {
        "found": bool(detection.get("found")),
        "isQuestionPaper": bool(detection.get("is_question_paper")),
        "method": detection.get("method", "none"),
        "confidence": float(detection.get("confidence", 0) or 0),
        "answers": [
            {
                "question": item.get("question"),
                "choice": item.get("choice"),
                "page": item.get("page"),
                "confidence": item.get("confidence"),
                "optionText": item.get("option_text", ""),
                "alternatives": item.get("alternatives", []),
                "verdict": item.get("verdict", ""),
                "correctAnswer": item.get("correct_answer", ""),
                "reason": item.get("reason", ""),
            }
            for item in detection.get("answers", [])
        ],
        "unreadable": [
            _friendly_unreadable(item)
            for item in detection.get("unreadable", [])[:40]
        ],
        "reason": detection.get("reason", ""),
        "requestedPages": detection.get("requested_pages", []),
        "contextPages": detection.get("context_pages", []),
        "markedPages": detection.get("marked_pages", []),
        "attemptedPages": detection.get("attempted_pages", []),
        "pageFallback": bool(detection.get("page_fallback")),
        "pageMessage": detection.get("page_message", ""),
    }


def _manual_answers(payload: dict[str, Any]) -> list[dict[str, Any]]:
    raw = payload.get("manualAnswers")
    if isinstance(raw, dict):
        raw = [{"question": key, "choice": value} for key, value in raw.items()]
    entries: dict[int, dict[str, Any]] = {}
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        try:
            question = int(item.get("question"))
        except (TypeError, ValueError):
            continue
        choice = str(item.get("choice") or "").strip().upper()[:1]
        if question < 1 or choice not in "ABCD":
            continue
        try:
            page = int(item.get("page") or 0)
        except (TypeError, ValueError):
            page = 0
        entries[question] = {
            "question": question,
            "choice": choice,
            "page": page if page > 0 else 0,
        }
    return [entries[q] for q in sorted(entries)][:40]


def _answer_key_for_page(
    source_path: str,
    page: int,
) -> tuple[dict[int, str], int, int]:
    """Ask the vision model for the clean answer key on one question-paper page."""
    from vision import describe_image

    path = Path(source_path)
    if not path.exists() or page < 1:
        return {}, 0, 0
    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = 0.0
    cache_key = (str(path.resolve()), float(mtime), page)
    cached = _PAGE_KEY_CACHE.get(cache_key)
    if cached:
        return dict(cached), 0, 0
    prompt = (
        "This is one page of a multiple-choice biology question paper. Read "
        "every numbered question and its A-D options carefully, including units, "
        "powers of ten, tables and diagram labels. Ignore any pen marks, circles, "
        "ticks, crossing-out or handwriting on the page, and solve each question "
        "independently. For each question on this page, determine the correct "
        "answer. Return ONLY valid JSON in this shape: "
        '{"answers":{"1":"B","2":"A"}}. Use A/B/C/D. Do not guess: omit any '
        "question you cannot read."
    )
    temp_path = ""
    try:
        if path.suffix.lower() == ".pdf":
            from extract import load_pymupdf

            pymupdf = load_pymupdf()
            if pymupdf is None:
                return {}, 0, 0
            with pymupdf.open(path) as doc:
                if page > len(doc):
                    return {}, 0, 0
                pix = doc[page - 1].get_pixmap(dpi=200, annots=False)
                with tempfile.NamedTemporaryFile(
                    suffix=".png", delete=False
                ) as tmp:
                    pix.save(tmp.name)
                    temp_path = tmp.name
            image_path = Path(temp_path)
        elif path.suffix.lower() in {
            ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".tif"
        }:
            image_path = path
        else:
            return {}, 0, 0
        result = describe_image(image_path, prompt, SETTINGS, max_tokens=8000)
        text = str(result.get("text") or "").strip()
        data = parse_json(text)
        mapping = data.get("answers") if isinstance(data, dict) else None
        key: dict[int, str] = {}
        for raw_question, raw_choice in (
            mapping.items() if isinstance(mapping, dict) else []
        ):
            try:
                question = int(raw_question)
            except (TypeError, ValueError):
                continue
            choice = str(raw_choice or "").strip().upper()[:1]
            if choice in "ABCD":
                key[question] = choice
        if key:
            if len(_PAGE_KEY_CACHE) > 300:
                _PAGE_KEY_CACHE.clear()
            _PAGE_KEY_CACHE[cache_key] = dict(key)
        return key, int(result.get("tokens_in") or 0), int(result.get("tokens_out") or 0)
    except (ConfigError, ModelError, ValueError, json.JSONDecodeError, OSError):
        return {}, 0, 0
    finally:
        if temp_path:
            try:
                Path(temp_path).unlink()
            except OSError:
                pass


def _answer_key_for_question(
    source_path: str,
    page: int,
    bbox: tuple[float, ...],
    dpi: int = 300,
) -> str:
    """Second opinion: render one question region at high resolution."""
    from vision import describe_image

    path = Path(source_path)
    if not path.exists() or path.suffix.lower() != ".pdf" or page < 1:
        return ""
    try:
        mtime = path.stat().st_mtime
    except OSError:
        mtime = 0.0
    cache_key = (str(path.resolve()), float(mtime), page, tuple(bbox), dpi)
    cached = _QUESTION_KEY_CACHE.get(cache_key)
    if cached:
        return cached
    temp_path = ""
    try:
        from extract import load_pymupdf

        pymupdf = load_pymupdf()
        if pymupdf is None:
            return ""
        with pymupdf.open(path) as doc:
            if page > len(doc):
                return ""
            page_obj = doc[page - 1]
            # Use the full text width, not the OCR row bbox: diagrams and
            # numbered labels often extend past the question's text block.
            rect = pymupdf.Rect(
                page_obj.rect.x0 + 20,
                max(page_obj.rect.y0, bbox[1] - 8),
                page_obj.rect.x1 - 20,
                min(page_obj.rect.y1, bbox[3] + 8),
            )
            pix = page_obj.get_pixmap(dpi=dpi, clip=rect, annots=False)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
                pix.save(tmp.name)
                temp_path = tmp.name
        prompt = (
            "This image shows one multiple-choice biology question. Ignore any "
            "pen marks, circles or handwriting. Read the question and all options "
            "carefully, including any diagram labels or table headings. Return "
            "ONLY the correct letter A, B, C or D."
        )
        result = describe_image(Path(temp_path), prompt, SETTINGS, max_tokens=2000)
        raw = str(result.get("text") or "").strip()
        match = re.search(r"\b([A-D])\b", raw.upper())
        choice = match.group(1) if match else ""
        if choice:
            if len(_QUESTION_KEY_CACHE) > 500:
                _QUESTION_KEY_CACHE.clear()
            _QUESTION_KEY_CACHE[cache_key] = choice
        return choice
    except (ConfigError, ModelError, ValueError, OSError):
        return ""
    finally:
        if temp_path:
            try:
                Path(temp_path).unlink()
            except OSError:
                pass


def _answer_extras(question: str, results: list[dict[str, Any]],
                   source_ids: Any) -> dict[str, Any]:
    """Best-effort visuals for an answer: retrieved figures + grounded diagram."""
    extras: dict[str, Any] = {"figures": [], "diagram": None}
    try:
        figures = load_figures()
        if isinstance(source_ids, list) and source_ids:
            allowed = {str(x) for x in source_ids if str(x).strip()}
            figures = [f for f in figures if str(f.get("source_id")) in allowed]
        # Only figures from the sources that actually grounded this answer.
        grounded_sources = {
            str(chunk.get("source_id")) for chunk in results[:2]
            if chunk.get("source_id")
        }
        if grounded_sources:
            figures = [f for f in figures
                       if str(f.get("source_id")) in grounded_sources]
        if figures:
            # Summaries carry no text: rank against the full chunk corpus.
            rank_chunks = results if results and any(c.get("text") for c in results) else None
            if rank_chunks is None:
                try:
                    from search import load_chunks as _load_chunks

                    rank_chunks = _load_chunks()
                except (FileNotFoundError, ValueError):
                    rank_chunks = []
            extras["figures"] = [_figure_thumb(f) for f in
                                 diagrams.retrieve_figures(question, figures, k=2,
                                                           chunks=rank_chunks)]
    except Exception:  # noqa: BLE001
        extras["figures"] = []
    try:
        if diagrams.pick_template(question) is not None and results:
            top = results[0]
            citation = {"source": top.get("source_id", "0620_syllabus"),
                        "section": None if top.get("section") in (None, "", "N/A") else top.get("section"),
                        "page": int(top.get("page_start") or 1)}
            # Summaries carry no text: use the verified template + top citation.
            diagram = diagrams.generate_diagram(question, None, citation=citation)
            extras["diagram"] = {"key": diagram["key"], "title": diagram["title"],
                                 "svg": diagram["svg"], "labels": diagram["labels"],
                                 "citation_text": diagram["citation_text"]}
    except Exception:  # noqa: BLE001
        extras["diagram"] = None
    return extras


class Handler(BaseHTTPRequestHandler):
    server_version = "EmpoBridge/0.2"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *_args: Any) -> None:
        # Keep the Electron console quiet; errors are logged deliberately.
        return

    def _send(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _error(self, message: Any, status: int = 400) -> None:
        self._send(status, {"error": redact(str(message), SETTINGS)})

    def _authorised(self) -> bool:
        return self.headers.get("x-empo-token", "") == TOKEN

    def _body(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("content-length", "0"))
        except ValueError:
            raise ValueError("Invalid content length.")
        if length <= 0:
            return {}
        if length > 16 * 1024 * 1024:
            raise ValueError("Request body is too large.")
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Request body must be a JSON object.")
        return data

    def do_GET(self) -> None:  # noqa: N802 - http.server API
        if self.path.split("?", 1)[0] != "/health":
            self._send(404, {"error": "Not found."})
            return
        if not self._authorised():
            self._send(401, {"error": "Unauthorised."})
            return
        chunks = load_chunks()
        details: dict[str, dict[str, Any]] = {}
        for chunk in chunks:
            source_id = str(chunk.get("source_id", "0620_syllabus"))
            entry = details.setdefault(source_id, {
                "source_id": source_id,
                "source_file": str(chunk.get("source_file") or f"{source_id}.pdf"),
                "chunks": 0,
                "pages": 0,
                "size": 0,
                "kind": str(chunk.get("kind") or "pdf"),
            })
            entry["chunks"] += 1
            entry["pages"] = max(entry["pages"], int(chunk.get("page_end") or 0))
        for entry in details.values():
            path = DATA_DIR / entry["source_file"]
            if not path.exists():
                path = DATA_DIR / f"{entry['source_id']}.pdf"
            if path.exists():
                entry["size"] = path.stat().st_size
        from vision import tesseract_available

        self._send(
            200,
            {
                "ok": True,
                "bridge": "ready",
                "model": SETTINGS.model_name,
                "contextTokens": SETTINGS.max_context_tokens,
                "maxOutputTokens": SETTINGS.max_output_tokens,
                "sources": sorted(details),
                "sourceCount": len(details),
                "sourceDetails": sorted(details.values(), key=lambda d: d["source_id"]),
                "dailyCap": SETTINGS.daily_message_cap,
                "vision": {"tesseract": tesseract_available(),
                           "figureCount": len(load_figures())},
            },
        )

    def do_POST(self) -> None:  # noqa: N802 - http.server API
        if not self._authorised():
            self._send(401, {"error": "Unauthorised."})
            return
        try:
            payload = self._body()
            path = self.path.split("?", 1)[0]
            if path == "/answer":
                self._answer(payload)
            elif path == "/generate":
                self._generate(payload)
            elif path == "/evaluate":
                self._evaluate(payload)
            elif path == "/add-source":
                self._add_source(payload)
            elif path == "/diagram":
                self._diagram(payload)
            elif path == "/figures":
                self._figures(payload)
            elif path == "/figure":
                self._figure(payload)
            elif path == "/detect-answers":
                self._detect_answers(payload)
            elif path == "/mark-answers":
                self._mark_answers(payload)
            elif path == "/describe-image":
                self._describe_image(payload)
            elif path == "/health":
                self.do_GET()
            else:
                self._send(404, {"error": "Not found."})
        except (ConfigError, ModelError, ValueError, FileNotFoundError) as exc:
            self._error(exc)
        except Exception as exc:  # noqa: BLE001 - bridge boundary
            traceback.print_exc(file=sys.stderr)
            self._error(f"Unexpected bridge error ({type(exc).__name__}).", 500)

    def _answer(self, payload: dict[str, Any]) -> None:
        question = str(payload.get("question") or "").strip()
        if not question:
            raise ValueError("Question must not be empty.")
        level = payload.get("level")
        if level == "any":
            level = None
        fallback = bool(payload.get("fallback"))
        history = payload.get("history")
        result = answer_question(
            question,
            level=level,
            settings=SETTINGS,
            fallback=fallback,
            source_ids=payload.get("sourceIds"),
            history=history if isinstance(history, list) else None,
        )
        if result.get("refused"):
            extras = {"figures": [], "diagram": None}
        else:
            extras = _answer_extras(question, result.get("chunks_used", []),
                                    payload.get("sourceIds"))
        self._send(
            200,
            {
                "text": result["answer"],
                "citations": [_citation(item) for item in result["citations"]],
                "figures": extras["figures"],
                "diagram": extras["diagram"],
                "tokens": {
                    "in": int(result.get("tokens_in") or 0),
                    "out": int(result.get("tokens_out") or 0),
                    "estimated": False,
                },
                "preview": False,
                "refused": result.get("refused", False),
                "reason": result.get("reason", ""),
                "fallbackUsed": result.get("fallback_used", False),
                "model": result.get("model", SETTINGS.model_name),
            },
        )

    def _generate(self, payload: dict[str, Any]) -> None:
        topic = str(payload.get("topic") or "").strip()
        if not topic:
            raise ValueError("Topic must not be empty.")
        try:
            count = max(1, min(8, int(payload.get("count", 3))))
        except (TypeError, ValueError):
            count = 3
        style = str(payload.get("style") or "Practice")
        level = payload.get("level")
        if level == "any":
            level = None
        results = _filter_results(
            search(topic, k=max(6, count), level=level), payload.get("sourceIds")
        )
        if not results:
            raise ValueError("No indexed source matched that topic.")
        best_score = float(results[0].get("score", 0.0))
        if best_score < SETTINGS.min_retrieval_score:
            raise ValueError("The indexed material does not contain enough on that topic.")

        system = load_prompt("generate-topic.txt")
        context = format_context(results, level)
        user = (
            f"Topic: {topic}\n"
            f"Style: {style}\n"
            f"Number of questions: {count}\n\n"
            f"{context}\n\n"
            "Return only the JSON object described in the system prompt."
        )
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ]
        last_error = ""
        for attempt in range(2):
            response = call_model(
                messages,
                max_tokens=min(SETTINGS.max_output_tokens * 2, 1800),
                settings=SETTINGS,
            )
            raw = (response.choices[0].message.content or "").strip()
            try:
                data = parse_json(raw)
                questions = _question_payload(data, results, count)
                note = (
                    "Grounded in your indexed sources. Check the cited page before revising."
                    if len(questions) == count
                    else f"Only {len(questions)} source-grounded questions were available for this topic."
                )
                self._send(
                    200,
                    {
                        "topic": topic,
                        "style": style,
                        "verified": True,
                        "label": "your sources",
                        "questions": questions,
                        "note": note,
                        "model": SETTINGS.model_name,
                    },
                )
                return
            except (ValueError, json.JSONDecodeError) as exc:
                last_error = str(exc)
                if attempt == 0:
                    messages.extend(
                        [
                            {"role": "assistant", "content": raw},
                            {
                                "role": "user",
                                "content": (
                                    "That reply was not valid JSON for the required "
                                    f"shape: {last_error}. Return only the JSON object."
                                ),
                            },
                        ]
                    )
        raise ValueError(f"The model did not return valid questions: {last_error}")

    def _evaluate(self, payload: dict[str, Any]) -> None:
        question = str(payload.get("question") or "").strip()
        answer = str(payload.get("answer") or "").strip()
        if not question:
            raise ValueError("Question must not be empty.")
        if not answer:
            self._send(
                200,
                {
                    "score": 0,
                    "grade": "No answer yet",
                    "points": [],
                    "matched": [],
                    "missing": [],
                    "modelAnswer": None,
                    "citation": None,
                    "note": "Write an answer first, then run the check.",
                    "model": SETTINGS.model_name,
                },
            )
            return
        level = payload.get("level")
        if level == "any":
            level = None
        results = _filter_results(
            search(question, k=SETTINGS.max_context_chunks, level=level),
            payload.get("sourceIds"),
        )
        if not results:
            raise ValueError("No indexed source matched that question.")

        system = load_prompt("evaluate.txt")
        context = format_context(results, level)
        user = (
            f"{context}\n\n"
            f"Question: {question}\n\n"
            f"Student answer:\n{answer}\n\n"
            "Return only the JSON object described in the system prompt."
        )
        response = call_model(
            [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            max_tokens=SETTINGS.max_output_tokens,
            settings=SETTINGS,
        )
        raw = (response.choices[0].message.content or "").strip()
        try:
            data = parse_json(raw)
        except (ValueError, json.JSONDecodeError) as exc:
            raise ValueError(f"The evaluator returned invalid JSON: {exc}") from None
        result = _evaluation_payload(data, results)
        usage = getattr(response, "usage", None)
        result["tokens"] = {
            "in": int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0,
            "out": int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0,
            "estimated": False,
        }
        self._send(200, result)

    def _diagram(self, payload: dict[str, Any]) -> None:
        topic = str(payload.get("topic") or payload.get("question") or "").strip()
        if not topic:
            raise ValueError("A topic is required.")
        level = payload.get("level")
        if level == "any":
            level = None
        results = _filter_results(
            search(topic, k=SETTINGS.max_context_chunks, level=level),
            payload.get("sourceIds"),
        )
        key = diagrams.pick_template(topic)
        if key is None:
            raise ValueError("No diagram template matches that topic.")
        if results:
            top = results[0]
            citation = {"source": top.get("source_id", "0620_syllabus"),
                        "section": None if top.get("section") in (None, "", "N/A") else top.get("section"),
                        "page": int(top.get("page_start") or 1)}
        else:
            citation = {"source": "Summary-Notes-9700-unit-1", "section": None, "page": 3}
        diagram = diagrams.generate_diagram(topic, results or None, citation=citation)
        self._send(200, {"key": diagram["key"], "title": diagram["title"],
                         "svg": diagram["svg"], "labels": diagram["labels"],
                         "citation_text": diagram["citation_text"],
                         "grounded": diagram["grounded"]})

    def _figures(self, payload: dict[str, Any]) -> None:
        query = str(payload.get("query") or payload.get("topic") or "").strip()
        if not query:
            raise ValueError("A query is required.")
        try:
            k = max(1, min(4, int(payload.get("k", 2))))
        except (TypeError, ValueError):
            k = 2
        figures = load_figures()
        if isinstance(payload.get("sourceIds"), list):
            allowed = {str(x) for x in payload["sourceIds"] if str(x).strip()}
            if allowed:
                figures = [f for f in figures
                           if str(f.get("source_id")) in allowed]
        from search import load_chunks

        try:
            chunks = load_chunks()
        except (FileNotFoundError, ValueError):
            chunks = []
        hits = diagrams.retrieve_figures(query, figures, k=k, chunks=chunks)
        self._send(200, {"figures": [_figure_thumb(f) for f in hits]})

    def _figure(self, payload: dict[str, Any]) -> None:
        figure_id = str(payload.get("figureId") or payload.get("figure_id") or "").strip()
        if not figure_id:
            raise ValueError("A figure id is required.")
        match = next((f for f in load_figures()
                      if str(f.get("figure_id")) == figure_id), None)
        if match is None:
            raise ValueError("That figure is no longer in the index. Re-add its source.")
        image = _figure_image(match, 1200)
        if not image:
            raise ValueError("That figure could not be read.")
        self._send(200, {"figure_id": figure_id, "source": match.get("source_id"),
                         "page": match.get("page"), "image": image})

    def _describe_image(self, payload: dict[str, Any]) -> None:
        from vision import describe_image, is_image_file

        path = Path(str(payload.get("path") or "").strip())
        if not path.exists():
            raise ValueError("Image file not found.")
        if not is_image_file(path):
            raise ValueError("Only image files (png/jpg/webp/bmp/tiff) can be described.")
        if path.stat().st_size > MAX_PDF_BYTES:
            raise ValueError("Image is too large (Pro limit is 80 MB per file).")
        prompt = str(payload.get("prompt") or
                     "Describe this study image for a student: name the type of "
                     "figure, then list all visible text labels.").strip()
        result = describe_image(path, prompt, SETTINGS, max_tokens=6000)
        self._send(200, {"text": result["text"],
                         "tokens": {"in": result["tokens_in"], "out": result["tokens_out"],
                                    "estimated": False},
                         "preview": False, "model": result["model"]})

    def _detect_answers(self, payload: dict[str, Any]) -> None:
        paths = _source_paths(payload.get("sourceIds"))
        if not paths:
            raise ValueError("No sources to inspect.")
        detection = answer_detection.detect_answers_for_sources(
            paths,
            pages_by_source=_pages_by_source(),
            allow_vision_pdf=bool(payload.get("allowVision")),
            settings=SETTINGS,
            page_filter=_page_hints(payload, "page"),
            context_pages=_page_hints(payload, "contextPages"),
        )
        self._send(200, _detection_payload(detection))

    def _mark_answers(self, payload: dict[str, Any]) -> None:
        paths = _source_paths(payload.get("sourceIds"))
        if not paths:
            raise ValueError("No sources to inspect.")
        manual = _manual_answers(payload)
        requested = _page_hints(payload, "page")
        if manual and not requested:
            manual_pages: list[int] = []
            for entry in manual:
                page = int(entry.get("page") or 0)
                if page > 0 and page not in manual_pages:
                    manual_pages.append(page)
            requested = manual_pages[:4]
        detection = answer_detection.detect_answers_for_sources(
            paths,
            pages_by_source=_pages_by_source(),
            allow_vision_pdf=True,
            settings=SETTINGS,
            page_filter=requested,
            context_pages=_page_hints(payload, "contextPages"),
        )
        detected = _detection_payload(detection)
        page_note = str(detected.get("pageMessage") or "").strip()

        if manual:
            existing = {
                int(item["question"]): item
                for item in detected["answers"]
                if item.get("question") is not None
            }
            answers = []
            for entry in manual:
                question = int(entry["question"])
                page = int(entry.get("page") or 0)
                base = existing.get(question)
                if base:
                    base = dict(base)
                    base["choice"] = entry["choice"]
                    base["confidence"] = 1.0
                    base["manual"] = True
                    if page:
                        base["page"] = page
                else:
                    base = {
                        "question": question,
                        "choice": entry["choice"],
                        "page": page,
                        "confidence": 1.0,
                        "optionText": "",
                        "alternatives": [],
                        "manual": True,
                    }
                answers.append(base)
            detected["answers"] = answers
            detected["manual"] = True
            detected["unreadable"] = []
            detected["markedPages"] = sorted({
                int(item.get("page") or 0)
                for item in answers
                if int(item.get("page") or 0) > 0
            })
            detected["pageFallback"] = False
            detected["pageMessage"] = "Checking the answer(s) you entered."
        else:
            answers = detected["answers"]

        if not answers:
            if detection.get("is_question_paper"):
                reasons = "; ".join(
                    str(item.get("reason") or "unreadable")
                    for item in detection.get("unreadable", [])[:3]
                )
                text = (
                    (f"{page_note} " if page_note else "")
                    + "I recognised this as a question paper, but I couldn't read "
                    "the circled or handwritten answers reliably enough to mark them."
                    + (f" ({reasons})" if reasons else "")
                    + " Please attach a clearer photo of the answered pages, or circle "
                    "the options with the PDF pen and try again."
                )
            else:
                text = (
                    (f"{page_note} " if page_note else "")
                    + "I couldn't find a question paper with circled answers in Sources. "
                    "Add the paper to Sources or attach a photo/PDF of the answered "
                    "pages, then ask me to mark it."
                )
            detected["text"] = text
            detected["tokens"] = {"in": 0, "out": 0, "estimated": False}
            self._send(200, detected)
            return

        snippets = detection.get("snippets", {})
        if not manual and not snippets:
            detected["text"] = (
                f"I detected {len(answers)} circled answer(s), but I couldn't read "
                "enough of the question text to mark them reliably. Please attach a "
                "clearer photo of the answered pages."
            )
            detected["tokens"] = {"in": 0, "out": 0, "estimated": False}
            self._send(200, detected)
            return

        answer_key: dict[int, str] = {}
        failed: list[dict[str, Any]] = []
        token_in = token_out = 0
        usable = []
        for item in answers:
            question = int(item["question"])
            if item.get("manual") or question in snippets:
                usable.append(item)
            else:
                failed.append({
                    "question": question,
                    "page": item.get("page"),
                    "reason": "no readable question text",
                })

        # Primary key: the vision model reads the clean page and solves the
        # questions independently of the student's circles. This is far more
        # reliable than OCR text alone for units, superscripts and diagrams.
        source_path = str(detection.get("source_path") or "")
        page_questions: dict[int, list[int]] = {}
        if source_path:
            for item in usable:
                page = int(item.get("page") or 0)
                if page > 0:
                    page_questions.setdefault(page, []).append(int(item["question"]))
        if page_questions:
            from concurrent.futures import ThreadPoolExecutor, as_completed

            with ThreadPoolExecutor(max_workers=4) as pool:
                futures = {
                    pool.submit(_answer_key_for_page, source_path, page): page
                    for page in page_questions
                }
                for future in as_completed(futures):
                    page = futures[future]
                    try:
                        key, used_in, used_out = future.result()
                    except Exception:  # noqa: BLE001 - fall back to text marking
                        key, used_in, used_out = {}, 0, 0
                    token_in += used_in
                    token_out += used_out
                    allowed = set(page_questions.get(page, []))
                    for question, choice in key.items():
                        if int(question) in allowed and choice:
                            answer_key[int(question)] = choice

        # Fallback: one compact OCR question per call, only for questions the
        # page-level vision pass could not answer.
        remaining = [
            item for item in usable
            if int(item["question"]) not in answer_key
            and int(item["question"]) in snippets
        ]

        def mark_one(item: dict[str, Any]) -> tuple[int, str | None, int, int]:
            question = int(item["question"])
            snippet = snippets[question]
            messages = [
                {"role": "system", "content":
                 "You are answering a biology multiple-choice question. "
                 "Read units, powers of ten and diagrams carefully. "
                 "Reply with only the correct letter A, B, C, or D."},
                {"role": "user", "content":
                 "Answer this question. Reply with only the letter.\n\n"
                 f"{snippet[:6000]}"},
            ]
            used_in = used_out = 0
            for attempt in range(2):
                try:
                    response = call_model(messages, max_tokens=1200, settings=SETTINGS)
                    raw = (response.choices[0].message.content or "").strip()
                    usage = getattr(response, "usage", None)
                    used_in += int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0
                    used_out += int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0
                    match = re.search(r"\b([A-D])\b", raw.upper())
                    if match:
                        return question, match.group(1), used_in, used_out
                except (ConfigError, ModelError):
                    if attempt == 1:
                        return question, None, used_in, used_out
                if attempt == 0:
                    messages.append({"role": "user", "content":
                                     "Reply with only the final letter now."})
            return question, None, used_in, used_out

        if remaining:
            from concurrent.futures import ThreadPoolExecutor, as_completed

            with ThreadPoolExecutor(max_workers=4) as pool:
                futures = [pool.submit(mark_one, item) for item in remaining]
                for future in as_completed(futures):
                    question, choice, used_in, used_out = future.result()
                    token_in += used_in
                    token_out += used_out
                    if choice:
                        answer_key[question] = choice
                    else:
                        if not any(
                            item.get("question") == question
                            for item in failed
                        ):
                            failed.append({
                                "question": question,
                                "page": next(
                                    (item.get("page") for item in usable
                                     if int(item["question"]) == question),
                                    None,
                                ),
                                "reason": "model did not return a letter",
                            })

        for item in usable:
            if int(item["question"]) not in answer_key and not any(
                entry.get("question") == int(item["question"]) for entry in failed
            ):
                failed.append({
                    "question": int(item["question"]),
                    "page": item.get("page"),
                    "reason": "no reliable answer key for this question",
                })

        # Verify the consequential verdicts (a possible wrong answer) with a
        # high-resolution crop of just that question. If the page key and the
        # crop disagree, report it as needing review instead of confidently
        # shading an answer wrong.
        snippet_bboxes = detection.get("snippet_bboxes", {})
        to_verify = []
        if source_path:
            for item in answers:
                question = int(item["question"])
                key = answer_key.get(question)
                snippet = snippets.get(question, "")
                if (
                    key
                    and key != item["choice"]
                    and question in snippet_bboxes
                    and _RISKY_QUESTION_RE.search(snippet)
                ):
                    to_verify.append(item)
        ambiguous: set[int] = set()
        if to_verify:
            from concurrent.futures import ThreadPoolExecutor, as_completed

            with ThreadPoolExecutor(max_workers=4) as pool:
                futures = {}
                for item in to_verify:
                    question = int(item["question"])
                    meta = snippet_bboxes[question]
                    futures[pool.submit(
                        _answer_key_for_question,
                        source_path,
                        int(meta.get("page") or item.get("page") or 0),
                        tuple(meta.get("bbox") or ()),
                    )] = question
                for future in as_completed(futures):
                    question = futures[future]
                    try:
                        crop_key = future.result()
                    except Exception:  # noqa: BLE001 - keep the page key
                        crop_key = ""
                    if not crop_key or crop_key == answer_key.get(question):
                        continue
                    # The page answer and the focused crop disagree. Ask a
                    # second crop at a different resolution before calling it
                    # ambiguous.
                    meta = snippet_bboxes[question]
                    confirm = _answer_key_for_question(
                        source_path,
                        int(meta.get("page") or 0),
                        tuple(meta.get("bbox") or ()),
                        dpi=250,
                    )
                    if confirm and confirm == crop_key:
                        answer_key[question] = crop_key
                        continue
                    ambiguous.add(question)
                    failed.append({
                        "question": question,
                        "page": next(
                            (item.get("page") for item in answers
                             if int(item["question"]) == question),
                            0,
                        ),
                        "reason": (
                            f"the page and question crops disagreed "
                            f"({answer_key.get(question)} vs {crop_key})"
                        ),
                    })

        lines: list[str] = []
        correct_count = 0
        incorrect_count = 0
        for item in answers:
            question = int(item["question"])
            key = answer_key.get(question)
            if not key or question in ambiguous:
                item["verdict"] = "review"
                item["correctAnswer"] = ""
                item["reason"] = (
                    "The page and question crops disagreed; enter the answer you circled."
                    if question in ambiguous else
                    "I could not read the correct answer for this question."
                )
                lines.append(
                    f"Q{question}: circled {item['choice']} — needs review — "
                    + item["reason"]
                )
                continue
            correct = key == item["choice"]
            correct_count += 1 if correct else 0
            incorrect_count += 0 if correct else 1
            verdict = "correct" if correct else "incorrect"
            item["verdict"] = verdict
            item["correctAnswer"] = key
            item["reason"] = (
                "Your choice matches the answer key."
                if correct else
                f"The correct answer is {key}."
            )
            lines.append(
                f"Q{question}: circled {item['choice']} — {verdict} — answer {key}"
            )

        if failed:
            detected["unreadable"] = detected["unreadable"] + [
                _friendly_unreadable(item) for item in failed
            ]

        if manual:
            entered = ", ".join(
                f"Q{item['question']} {item['choice']}" for item in answers
            )
            prefix = f"Checked your entered answer(s): {entered}."
        else:
            prefix = f"Detected {len(answers)} circled answer(s)."
            if page_note:
                prefix = f"{page_note}\n\n{prefix}"
        if detected["unreadable"]:
            detected_questions = {
                int(item["question"]) for item in answers
                if item.get("question") is not None
            }
            review_questions = {
                int(item["question"]) for item in answers
                if item.get("verdict") == "review" and item.get("question") is not None
            }
            missing_questions = sorted({
                int(item["question"])
                for item in detected["unreadable"]
                if item.get("question") is not None
                and (int(item["question"]) not in detected_questions
                     or int(item["question"]) in review_questions)
            })
            note = (
                f" {len(detected['unreadable'])} mark(s) could not be read or matched "
                "reliably."
            )
            if missing_questions:
                shown = ", ".join(f"Q{q}" for q in missing_questions[:8])
                if len(missing_questions) > 8:
                    shown += ", …"
                note += (
                    f" Enter the missing answers for {shown} below and I'll mark them."
                )
            else:
                note += " Open the unreadable list for the reason on each one."
            prefix += note
        needs_review = sum(
            1 for item in answers if item.get("verdict") == "review"
        )
        score_line = f"Score: {correct_count}/{len(answers)}"
        if needs_review:
            score_line += f" ({needs_review} needs review)"
        ask_explain = incorrect_count > 0
        detected["text"] = (
            f"{prefix}\n\n" + "\n".join(lines)
            + f"\n\n{score_line}\nMarked by solving the paper independently; "
              "verify against the official mark scheme."
            + ("\n\nWant me to explain why the incorrect answers are wrong?"
               if ask_explain else "")
        )
        detected["tokens"] = {"in": token_in, "out": token_out, "estimated": False}
        detected["score"] = {
            "correct": correct_count,
            "incorrect": incorrect_count,
            "total": len(answers),
            "needsReview": needs_review,
        }
        detected["askExplain"] = ask_explain
        detected["model"] = SETTINGS.model_name
        self._send(200, detected)

    def _add_source(self, payload: dict[str, Any]) -> None:
        import time

        path = str(payload.get("path") or "").strip()
        if not path:
            raise ValueError("A source file path is required.")
        import pdf_manager
        from pdf_manager import PdfError, add_and_index

        started = time.time()
        print(f"[bridge] add-source start: {Path(path).name}", file=sys.stderr, flush=True)
        try:
            destination, chunks = add_and_index(Path(path))
        except PdfError as exc:
            raise ValueError(str(exc)) from None
        elapsed = round(time.time() - started, 1)
        print(f"[bridge] add-source done: {destination.name} "
              f"{chunks} chunks in {elapsed}s stats={pdf_manager.LAST_IMPORT!r}",
              file=sys.stderr, flush=True)
        self._send(
            200,
            {
                "ok": True,
                "name": destination.name,
                "sourceId": destination.stem,
                "chunks": chunks,
                "ocrPages": int(pdf_manager.LAST_IMPORT.get("ocr_pages", 0)),
                "ocrPending": int(pdf_manager.LAST_IMPORT.get("ocr_pending", 0)),
                "figures": int(pdf_manager.LAST_IMPORT.get("figures", 0)),
            },
        )


def main() -> int:
    global SETTINGS
    try:
        SETTINGS = load_settings()
    except ConfigError as exc:
        print(json.dumps({"error": str(exc)}), flush=True)
        return 1
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    except OSError as exc:
        print(json.dumps({"error": f"Could not start bridge: {exc}"}), flush=True)
        return 1
    print(
        json.dumps(
            {
                "port": server.server_address[1],
                "token": TOKEN,
                "model": SETTINGS.model_name,
            }
        ),
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
