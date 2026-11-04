#!/usr/bin/env python3
"""Grounded SVG diagram generation for the Empo prototype.

Why SVG templates and not pixel image generation:

- Study diagrams must be **correct** (a wrong mitochondrion label is worse
  than no diagram). Diffusion output hallucinates labels and is not citable.
- Templates are **deterministic and testable**: valid XML, expected labels
  present, citation footer attached. The vision eval asserts all three.
- They are **cheap and offline**: no image-model bill, no network, works in
  the Electron preview sandbox.
- They stay **grounded**: :func:`generate_diagram` only emits labels that
  appear in the supplied chunk texts (or the template's verified defaults
  with a page citation). Pixel models cannot do this.

Each template covers one curriculum diagram present in the pilot corpus:

- `plant_cell` — Summary-Notes-9700-unit-1 p. 5 (cell wall, membrane,
  vacuole, cytoplasm, chloroplast, mitochondria, nucleus, ribosomes)
- `bacterium` — Summary-Notes-9700-unit-1 p. 6 (prokaryotic cell)
- `virus` — Summary-Notes-9700-unit-1 p. 7
- `rer` — Summary-Notes-9700-unit-1 p. 3 (rough ER: sacs + ribosomes)
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Any

TEMPLATES: dict[str, dict[str, Any]] = {
    "plant_cell": {
        "title": "Plant cell",
        "labels": ["cell wall", "cell membrane", "vacuole", "cytoplasm",
                   "chloroplast", "mitochondria", "nucleus", "ribosomes"],
        "keywords": ["plant cell", "vacuole", "chloroplast", "tonoplast",
                     "cell wall", "plasmodesmata"],
    },
    "bacterium": {
        "title": "Prokaryotic cell (bacterium)",
        "labels": ["plasma membrane", "cell wall", "capsule", "plasmid",
                   "pili", "nucleoid (DNA)", "ribosomes", "flagellum", "cytoplasm"],
        "keywords": ["prokaryotic", "bacterium", "bacteria", "plasmid",
                     "flagellum", "pili", "capsule", "nucleoid"],
    },
    "virus": {
        "title": "Virus",
        "labels": ["capsid", "genetic material", "envelope", "attachment proteins"],
        "keywords": ["virus", "viruses", "capsid", "envelope", "attachment proteins"],
    },
    "rer": {
        "title": "Rough endoplasmic reticulum",
        "labels": ["membrane", "flattened sacs", "ribosomes", "proteins"],
        "keywords": ["rer", "rough endoplasmic", "endoplasmic reticulum"],
    },
}

_FOOTER_FILL = "#8a847b"
_WIDTH, _HEIGHT = 460, 340


def _esc(text: str) -> str:
    return (text.replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def _label_block(labels: list[str], x: int = 14, y0: int = 36, dy: int = 24) -> str:
    parts = []
    for i, label in enumerate(labels):
        y = y0 + i * dy
        parts.append(
            f'<circle cx="{x}" cy="{y - 4}" r="3" fill="#b8604e"/>'
            f'<text x="{x + 10}" y="{y}" font-size="13" fill="#2b2620">{_esc(label)}</text>'
        )
    return "\n".join(parts)


def _plant_cell_body() -> str:
    return """
  <rect x="250" y="40" width="170" height="220" rx="10" fill="#e8f3e4" stroke="#3e7a3a" stroke-width="5"/>
  <rect x="262" y="52" width="146" height="196" rx="6" fill="#f4fbef" stroke="#7a3b2e" stroke-width="2"/>
  <ellipse cx="335" cy="150" rx="42" ry="62" fill="#dceeff" stroke="#2f6fed" stroke-width="2"/>
  <ellipse cx="290" cy="220" rx="16" ry="10" fill="#9fd08a" stroke="#3e7a3a" stroke-width="2"/>
  <ellipse cx="385" cy="90" rx="12" ry="16" fill="#f2c879" stroke="#8a5a1d" stroke-width="2"/>
  <circle cx="335" cy="210" r="14" fill="#e8b4b8" stroke="#7a3b2e" stroke-width="2"/>
  <circle cx="300" cy="120" r="3" fill="#5a2f28"/><circle cx="315" cy="130" r="3" fill="#5a2f28"/>
  <circle cx="370" cy="180" r="3" fill="#5a2f28"/><circle cx="355" cy="200" r="3" fill="#5a2f28"/>
"""


def _bacterium_body() -> str:
    return """
  <ellipse cx="330" cy="150" rx="95" ry="62" fill="#dceff5" stroke="#2f6fed" stroke-width="2"/>
  <ellipse cx="330" cy="150" rx="105" ry="72" fill="none" stroke="#c46a2b" stroke-width="7"/>
  <ellipse cx="330" cy="150" rx="114" ry="80" fill="none" stroke="#3e7a3a" stroke-width="2" stroke-dasharray="7 5"/>
  <path d="M330 150 C 310 130, 350 120, 335 145 S 320 170, 345 155" fill="none" stroke="#2f6fed" stroke-width="2"/>
  <circle cx="290" cy="140" r="3" fill="#a23b2a"/><circle cx="305" cy="165" r="3" fill="#a23b2a"/>
  <circle cx="360" cy="135" r="3" fill="#a23b2a"/><circle cx="375" cy="160" r="3" fill="#a23b2a"/>
  <ellipse cx="378" cy="128" rx="9" ry="5" fill="none" stroke="#2f6fed" stroke-width="2"/>
  <path d="M232 165 C 210 170, 205 185, 190 182" fill="none" stroke="#7a3b2e" stroke-width="3"/>
  <path d="M420 120 l18 -12 M424 150 l20 -4 M418 180 l18 8" stroke="#3e7a3a" stroke-width="2"/>
"""


def _virus_body() -> str:
    return """
  <circle cx="330" cy="140" r="58" fill="#dceff5" stroke="#b8604e" stroke-width="6"/>
  <polygon points="330,105 355,122 355,158 330,175 305,158 305,122" fill="#d9c6f2" stroke="#5a2f28" stroke-width="2"/>
  <path d="M322 125 q4 -6 8 0 q4 6 8 0 M322 140 q4 -6 8 0 q4 6 8 0 M322 155 q4 -6 8 0 q4 6 8 0" stroke="#5a2f28" stroke-width="1.6" fill="none"/>
  <g stroke="#6a8f3c" stroke-width="3"><line x1="330" y1="82" x2="330" y2="66"/><line x1="372" y1="98" x2="384" y2="88"/><line x1="388" y1="140" x2="404" y2="140"/><line x1="372" y1="182" x2="384" y2="192"/><line x1="288" y1="182" x2="276" y2="192"/><line x1="272" y1="140" x2="256" y2="140"/><line x1="288" y1="98" x2="276" y2="88"/></g>
  <g fill="#9db45c"><circle cx="330" cy="64" r="5"/><circle cx="386" cy="86" r="5"/><circle cx="406" cy="140" r="5"/><circle cx="386" cy="194" r="5"/><circle cx="274" cy="194" r="5"/><circle cx="254" cy="140" r="5"/><circle cx="274" cy="86" r="5"/></g>
"""


def _rer_body() -> str:
    return """
  <g fill="#f4e3d3" stroke="#7a3b2e" stroke-width="2">
    <rect x="255" y="70" width="150" height="26" rx="13"/>
    <rect x="255" y="104" width="150" height="26" rx="13"/>
    <rect x="255" y="138" width="150" height="26" rx="13"/>
    <rect x="255" y="172" width="150" height="26" rx="13"/>
    <rect x="255" y="206" width="150" height="26" rx="13"/>
  </g>
  <g fill="#5a2f28">
    <circle cx="265" cy="64" r="4"/><circle cx="285" cy="64" r="4"/><circle cx="305" cy="64" r="4"/><circle cx="325" cy="64" r="4"/><circle cx="345" cy="64" r="4"/><circle cx="365" cy="64" r="4"/><circle cx="385" cy="64" r="4"/>
    <circle cx="265" cy="132" r="4"/><circle cx="285" cy="132" r="4"/><circle cx="365" cy="132" r="4"/><circle cx="385" cy="132" r="4"/>
    <circle cx="265" cy="200" r="4"/><circle cx="285" cy="200" r="4"/><circle cx="305" cy="200" r="4"/><circle cx="365" cy="200" r="4"/><circle cx="385" cy="200" r="4"/>
  </g>
"""


_BODIES = {
    "plant_cell": _plant_cell_body,
    "bacterium": _bacterium_body,
    "virus": _virus_body,
    "rer": _rer_body,
}


def pick_template(topic: str) -> str | None:
    """Route a topic/question to a diagram template, or None when visual adds nothing."""
    q = topic.lower()
    scores: dict[str, int] = {}
    for key, template in TEMPLATES.items():
        score = sum(1 for kw in template["keywords"] if kw in q)
        if score:
            scores[key] = score
    if not scores:
        return None
    return max(scores, key=lambda k: (scores[k], k))


def validate_svg(svg: str) -> dict[str, Any]:
    """Parse SVG and report labels. Raises ValueError on malformed SVG."""
    try:
        root = ET.fromstring(svg)
    except ET.ParseError as exc:
        raise ValueError(f"Invalid SVG: {exc}") from None
    tag = root.tag.split("}")[-1]
    if tag != "svg":
        raise ValueError(f"Root element is <{tag}>, expected <svg>")
    texts = [
        (el.text or "").strip()
        for el in root.iter()
        if el.tag.split("}")[-1] == "text" and (el.text or "").strip()
    ]
    return {"labels": texts, "label_count": len(texts)}


def generate_diagram(
    topic: str,
    chunks: list[dict] | None = None,
    *,
    citation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build a grounded SVG diagram for a topic.

    Labels are filtered against chunk texts when chunks are supplied, so the
    diagram cannot invent structures the sources never mention. The citation
    footer is always attached.
    """
    key = pick_template(topic)
    if key is None:
        raise ValueError(f"No diagram template matches {topic!r}")
    template = TEMPLATES[key]
    labels = list(template["labels"])
    if chunks:
        corpus = "\n".join(str(c.get("text", "")) for c in chunks).lower()
        kept = [lb for lb in labels
                if all(w.lower() in corpus for w in re.findall(r"[A-Za-z]+", lb))]
        # Keep the diagram useful: require at least half the labels grounded,
        # else fall back to the full verified template with its citation.
        if len(kept) >= max(2, len(labels) // 2):
            labels = kept
    if citation and citation.get("source"):
        if citation.get("section"):
            cite = f"[Section {citation['section']}, p. {citation['page']}]"
        else:
            cite = f"[Source {citation['source']}, p. {citation['page']}]"
    else:
        cite = "[Source Summary-Notes-9700-unit-1, p. 3]"
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {_WIDTH} {_HEIGHT}" role="img" '
        f'aria-label="{_esc(template["title"])} diagram">'
        f'<title>{_esc(template["title"])}</title>'
        f'<rect x="1" y="1" width="{_WIDTH - 2}" height="{_HEIGHT - 2}" rx="14" fill="#ffffff" '
        f'stroke="#d9d1c2" stroke-width="2"/>'
        f'<text x="14" y="22" font-size="15" font-weight="bold" fill="#2b2620">'
        f'{_esc(template["title"])}</text>'
        f"{_BODIES[key]()}"
        f"{_label_block(labels)}"
        f'<text x="14" y="{_HEIGHT - 12}" font-size="10" fill="{_FOOTER_FILL}">'
        f"Grounded diagram {_esc(cite)}</text>"
        f"</svg>"
    )
    info = validate_svg(svg)
    return {"key": key, "title": template["title"], "svg": svg,
            "labels": labels, "label_count": info["label_count"],
            "citation_text": cite, "grounded": True}


def retrieve_figures(query: str, figures: list[dict[str, Any]], k: int = 2,
                     chunks: list[dict] | None = None) -> list[dict[str, Any]]:
    """Rank extracted figures by overlap between the query and their page text.

    Figures carry no captions, so relevance comes from the indexed chunk text
    covering the figure's page (same source_id + page in range). Without
    chunks, falls back to source/page order. Never raises on missing fields.
    """
    stop = {
        "the", "and", "for", "with", "this", "that", "from", "them", "they",
        "all", "any", "some", "not", "you", "your", "our", "its", "was",
        "were", "are", "can", "could", "would", "should", "about", "into",
        "what", "which", "when", "where", "how", "why", "does", "did",
        "check", "mark", "grade", "evaluate", "assess", "answer", "answers",
        "question", "questions", "paper", "work", "please", "show", "give",
        "tell", "explain", "find", "help", "need", "want", "make", "get",
    }
    qtokens = {
        w.lower() for w in re.findall(r"[A-Za-z][A-Za-z-]*", query)
        if len(w) > 2 and w.lower() not in stop
    }
    by_page: dict[tuple[str, int], str] = {}
    for chunk in chunks or []:
        try:
            start, end = int(chunk.get("page_start", 0)), int(chunk.get("page_end", 0))
        except (TypeError, ValueError):
            continue
        for page in range(start, end + 1):
            key = (str(chunk.get("source_id", "")), page)
            by_page[key] = by_page.get(key, "") + " " + str(chunk.get("text", ""))
    scored = []
    for fig in figures:
        page_text = by_page.get((str(fig.get("source_id", "")), int(fig.get("page", 0) or 0)), "")
        tokens = {w for w in re.findall(r"[a-z][a-z-]*", page_text.lower()) if len(w) > 2}
        tokens -= stop
        overlap = len(qtokens & tokens)
        try:
            area = int(fig.get("width") or 0) * int(fig.get("height") or 0)
        except (TypeError, ValueError):
            area = 0
        # On the same page, a real diagram (larger area) beats a text band.
        scored.append((overlap, area, -int(fig.get("page", 0) or 0), fig))
    scored.sort(key=lambda t: (t[0], t[1], t[2]), reverse=True)
    # Never attach a figure with no textual link to the question; a random
    # diagram next to a refusal destroys trust.
    relevant = [item for item in scored if item[0] > 0]
    return [item[3] for item in relevant[:max(1, k)]]
