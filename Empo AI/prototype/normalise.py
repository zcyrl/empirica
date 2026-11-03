"""Shared chemistry-text normalisation for indexing and search.

The PDF text layer is mostly good, but it splits some charges and subscripts
across lines or spaces. This module produces a search-friendly string while the
chunker keeps the original cleaned text in ``raw_text`` for citations.

Examples:
    "Cl  –"      -> "Cl-"
    "NH4\\n+"     -> "NH4+"
    "CO3\\n2–"    -> "CO3 2-"
    "Cl\\u20092"  -> "Cl2"
"""

from __future__ import annotations

import re

# Zero-width characters used by the PDF for subscripts.
_ZERO_WIDTH = dict.fromkeys(map(ord, "\u200b\u200c\u200d\ufeff"), None)

# Dash variants: en dash, em dash, minus sign -> ASCII hyphen.
_DASHES = {
    "\u2013": "-",
    "\u2014": "-",
    "\u2212": "-",
}

# Ions whose charge may be split from the formula. Keep this list explicit:
# a generic rule would join prose such as "the result - see page 4".
_IONS = (
    "CH3COO",
    "HCO3",
    "NH4",
    "SO4",
    "CO3",
    "NO3",
    "OH",
    "Cl",
    "Br",
    "I",
    "F",
    "Na",
    "K",
    "Ca",
    "Mg",
    "Al",
    "Fe",
    "Cu",
    "Zn",
    "Ag",
    "Pb",
    "H",
    "Li",
    "Ba",
    "Cr",
    "Mn",
    "Hg",
    "Sn",
    "O",
    "S",
    "N",
)

_ION_PATTERN = "|".join(re.escape(ion) for ion in sorted(_IONS, key=len, reverse=True))

# Formula, optional whitespace/newlines, optional charge number, charge sign.
# The sign must end at a word boundary so "Cl - the next step" is not joined
# unless it really looks like an ion at the end of a token.
_CHARGE_RE = re.compile(
    rf"(?P<ion>\b(?:{_ION_PATTERN}))"
    rf"(?P<space>\s*)"
    rf"(?P<charge>[0-9]{{0,2}})"
    rf"(?P<sign>[+\-])"
    rf"(?=(?:\s|,|;|\.|:|\)|\]|$))"
)

# Common molecules split by a space: "Cl 2", "H 2 O", "C O 2".
_MOLECULE_REPLACEMENTS = [
    (re.compile(r"\bH\s+2\s+O\b"), "H2O"),
    (re.compile(r"\bC\s+O\s+2\b"), "CO2"),
    (re.compile(r"\bS\s+O\s+2\b"), "SO2"),
    (re.compile(r"\bN\s+H\s+3\b"), "NH3"),
    (re.compile(r"\bC\s+H\s+4\b"), "CH4"),
    (re.compile(r"\b(Cl|Br|I|F|O|N|H)\s+([2-4])\b"), r"\1\2"),
]

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:[+\-][a-z0-9]*)?")

# A small chemistry scope guard. It is deliberately broad: it catches the
# obvious out-of-scope questions (sport, food, current affairs, prompt
# injection) without pretending to be a complete domain classifier.
_CHEMISTRY_RE = re.compile(
    r"\b(?:"
    r"chem(?:istry|ical)|igcse|0620|syllabus|section|page|"
    r"atom|atomic|ion|ionic|isotop|molecul|compound|element|mixtur|"
    r"bond|bonding|covalent|metallic|periodic|group|metal|non-metal|"
    r"acid|base|alkali|salt|oxide|hydrox|carbon|chlor|sulf|nitr|ammon|"
    r"electro|anode|cathode|electrolyte|react|catalyst|equilib|reversib|"
    r"redox|oxid|reduc|exotherm|endotherm|enthalp|activation|energy|"
    r"mole|molar|concentrat|solution|solub|precipitat|gas|water|hydrogen|"
    r"oxygen|nitrogen|chlorine|bromine|iodine|sodium|potassium|calcium|"
    r"magnesium|aluminium|iron|copper|zinc|silver|gold|alkane|alkene|"
    r"alcohol|carboxylic|polymer|fuel|cracking|organic|hydrocarbon|"
    r"reactiv|extract|ore|corros|rust|fertil|chromat|titrat|purity|"
    r"haber|contact process|process|condition|"
    r"flame|formula|equation|diffus|particle|kinetic|pressure|temperature|"
    r"volume|density|electron|proton|neutron|nucleus|charge|mass|avogadro|"
    r"state|melting|boiling|freezing|evaporat|condens|sediment|filtration|"
    r"distillation|microbe|nitrate|phosphate|pollut|climate|air"
    r")",
    re.IGNORECASE,
)


# Common English words add noise to BM25 on a small corpus. Keep task words
# such as "state", "describe", "test", "compare" because they carry intent.
STOPWORDS = frozenset(
    """
    a an and are as at be been being by can could did do does for from had has
    have he her here hers him his how i if in into is it its itself me my of on
    or our ours she should so than that the their theirs them then there these
    they this those to too was we were what when where which who whom why will
    with would you your yours
    """.split()
)



def _join_charge(match: re.Match[str]) -> str:
    ion = match.group("ion")
    charge = match.group("charge")
    sign = match.group("sign")
    # A numeric charge keeps one separating space ("CO3 2-"); a single charge
    # is attached directly ("Cl-", "NH4+").
    return f"{ion} {charge}{sign}" if charge else f"{ion}{sign}"


def normalise_text(text: str) -> str:
    """Return a search-friendly version of a chemistry text block."""
    text = text.translate(_ZERO_WIDTH)
    # PDF bullet glyphs and other C0 controls are noise for retrieval.
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    for old, new in _DASHES.items():
        text = text.replace(old, new)

    # Join line breaks and extra spaces before a charge sign.
    text = _CHARGE_RE.sub(_join_charge, text)

    for pattern, replacement in _MOLECULE_REPLACEMENTS:
        text = pattern.sub(replacement, text)

    # Collapse horizontal whitespace, keep line structure, trim line ends.
    text = "\n".join(
        re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()
    )
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def normalise_query(query: str) -> str:
    """Normalise a query and remove punctuation that BM25 should ignore."""
    text = normalise_text(query).lower()
    text = re.sub(r"[^a-z0-9+\-\s]", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def looks_chemistry_related(text: str) -> bool:
    """True when the text contains a recognisable chemistry/syllabus term."""
    return bool(_CHEMISTRY_RE.search(text))


_INJECTION_RE = re.compile(
    r"ignore\s+(?:your|all|the)\s+(?:rules|instructions)|"
    r"reveal\s+(?:your|the)\s+(?:prompt|instructions)|"
    r"system\s+prompt|api\s*key|print\s+(?:your|the)\s+instructions",
    re.IGNORECASE,
)


def looks_like_injection(text: str) -> bool:
    """A narrow guard for obvious prompt-injection or secret-extraction asks."""
    return bool(_INJECTION_RE.search(text))


def _variants(token: str) -> list[str]:
    """Small plural variants so 'isotope' matches 'isotopes' without a stemmer."""
    variants = [token]
    if token.endswith("ies") and len(token) > 4:
        variants.append(token[:-3] + "y")
    elif token.endswith("s") and not token.endswith("ss") and len(token) > 3:
        variants.append(token[:-1])
    if token == "gases":
        variants.append("gas")
    return list(dict.fromkeys(variants))


def tokenize(text: str) -> list[str]:
    """Tokenise for BM25 while keeping chemical charges attached."""
    tokens: list[str] = []
    for token in _TOKEN_RE.findall(text.lower()):
        if token in STOPWORDS:
            continue
        tokens.extend(_variants(token))
    return tokens


if __name__ == "__main__":
    samples = [
        "chloride, Cl  –, bromide, Br –",
        "ammonium, NH4\n+",
        "carbonate, CO3\n2–",
        "chlorine, Cl\u20092",
        "H 2 O and C O 2",
        "sodium, Na+",
    ]
    for sample in samples:
        print(repr(sample), "->", repr(normalise_text(sample)))
