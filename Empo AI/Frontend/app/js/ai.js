// Preview-only answer engine. It is deliberately local and deterministic so
// the UI can be tested without keys, a model, or a network. Replace the three
// exported functions with calls to the Empo service when the AI is integrated.

import { estimateTokens } from "./format.js";
import { sourceIdFromName } from "./store.js";

const INJECTION_RE =
  /ignore\s+(?:your|all|the)\s+(?:rules|instructions)|reveal\s+(?:your|the)\s+(?:prompt|instructions)|system\s+prompt|api\s*key|print\s+(?:your|the)\s+instructions/i;

const RER = {
  id: "rer",
  source: "Summary-Notes-9700-unit-1",
  section: null,
  page: 3,
  label: "RER",
};

const HYDROGEN = {
  id: "hydrogen",
  source: "0620_syllabus",
  section: "12.5",
  page: 38,
  label: "hydrogen test",
};

const REACTIVITY = {
  id: "reactivity",
  source: "0620_syllabus",
  section: "9.4",
  page: 27,
  label: "reactivity series",
};

const ISOTOPES = {
  id: "isotopes",
  source: "0620_syllabus",
  section: "2.3",
  page: 13,
  label: "isotopes",
};

const DIFFUSION = {
  id: "diffusion",
  source: "0620_syllabus",
  section: "1.2",
  page: 12,
  label: "diffusion",
};

const ELECTROLYSIS = {
  id: "electrolysis",
  source: "0620_syllabus",
  section: "4.1",
  page: 16,
  label: "electrolysis",
};

export const MODES = ["Explain", "Solve", "Practice", "Plan", "Research"];

const RER_BANK = {
  verified: true,
  source: "Summary-Notes-9700-unit-1",
  section: null,
  page: 3,
  questions: [
    {
      question: "Describe the structure of the rough endoplasmic reticulum.",
      answer:
        "A series of flattened sacs enclosed by a membrane, with ribosomes on the surface.",
      page: 3,
    },
    {
      question: "State the function of the RER.",
      answer: "It folds and processes proteins made on the ribosomes.",
      page: 3,
    },
    {
      question: "What is the role of the ribosomes on the RER?",
      answer: "They are the site of protein synthesis.",
      page: 3,
    },
    {
      question: "State one difference between the RER and the smooth endoplasmic reticulum (SER).",
      answer: "The RER has ribosomes on its surface; the SER does not. The SER synthesises and processes lipids.",
      page: 3,
    },
    {
      question: "State the function of the Golgi apparatus.",
      answer:
        "It processes and packages proteins and lipids, and produces lysosomes.",
      page: 3,
    },
    {
      question: "Which organelle is the site of aerobic respiration?",
      answer:
        "The mitochondrion. Its inner membrane is folded into cristae, and the matrix contains the enzymes needed for respiration.",
      page: 3,
    },
    {
      question: "State the function of a lysosome.",
      answer:
        "A lysosome is a vesicle containing digestive enzymes, bound by a single membrane.",
      page: 3,
    },
    {
      question: "Name one organelle that is only present in plant cells.",
      answer:
        "A chloroplast, a large permanent vacuole, or a cellulose cell wall. (All three are plant-only in the notes.)",
      page: 5,
    },
  ],
};

const HYDROGEN_BANK = {
  verified: true,
  source: "0620_syllabus",
  section: "12.5",
  page: 38,
  questions: [
    {
      question: "State the test for hydrogen gas.",
      answer: "Use a lighted splint. Hydrogen burns with a squeaky pop.",
      page: 38,
    },
    {
      question: "What observation confirms that a gas is hydrogen?",
      answer: "A squeaky pop when a lighted splint is applied.",
      page: 38,
    },
    {
      question: "State the test for oxygen gas.",
      answer: "A glowing splint relights in oxygen.",
      page: 38,
    },
    {
      question: "State the test for carbon dioxide gas.",
      answer: "Bubble the gas through limewater; the limewater turns milky or cloudy.",
      page: 38,
    },
    {
      question: "State the test for chlorine gas.",
      answer: "Damp litmus paper is bleached.",
      page: 38,
    },
    {
      question: "State the test for sulfur dioxide gas.",
      answer:
        "Acidified aqueous potassium manganate(VII) is decolourised.",
      page: 38,
    },
    {
      question: "Why must the splint be lighted before it is put into the gas?",
      answer:
        "The test depends on the gas burning or relighting the splint; an unlit splint would not show the observation.",
      page: 38,
    },
    {
      question: "Name the gas that gives a squeaky pop with a lighted splint.",
      answer: "Hydrogen.",
      page: 38,
    },
  ],
};

function citationText(citation) {
  if (!citation) return "";
  const pages =
    citation.pageEnd && citation.pageEnd !== citation.page
      ? `pp. ${citation.page}–${citation.pageEnd}`
      : `p. ${citation.page}`;
  return citation.section
    ? `[Section ${citation.section}, ${pages}]`
    : `[Source ${citation.source}, ${pages}]`;
}

function available(sources, source) {
  if (!Array.isArray(sources)) return true;
  return sources.some(
    (item) =>
      sourceIdFromName(item.name) === source.source ||
      item.name.replace(/\.pdf$/i, "") === source.source,
  );
}

function makeCitation(source, sources, page = source.page) {
  if (!available(sources, source)) return null;
  return {
    source: source.source,
    section: source.section,
    page,
    pageEnd: page,
  };
}

function withCitation(text, source, sources, page = source.page) {
  const citation = makeCitation(source, sources, page);
  if (!citation) {
    return `${text}\n\n_This demo answer uses a sample source that is not currently in Sources. Add the PDF to enable the citation._`.trim();
  }
  const cite = citationText(citation);
  return text ? `${text} ${cite}` : cite;
}

function answerTokens(question, text) {
  return {
    in: 900 + estimateTokens(question),
    out: estimateTokens(text),
    estimated: true,
  };
}

function refusal(question) {
  const text =
    "**I can't help with that.**\n\nThat request asks for instructions or keys. Empo only answers from the teacher material loaded in this workspace.";
  return {
    text,
    citations: [],
    tokens: answerTokens(question, text),
    preview: true,
    refused: true,
  };
}

function rerAnswer(question, mode, sources) {
  if (mode === "Practice") {
    const questions = RER_BANK.questions.slice(0, 3);
    const text = [
      "Here are a few practice questions on the RER, all answerable from your notes:",
      "",
      ...questions.flatMap((item, index) => [
        `**Q${index + 1}. ${item.question}**`,
        `A: ${item.answer} ${citationText(makeCitation(RER, sources, item.page))}`,
        "",
      ]),
      "Note: your material only covers RER structure and function at this level, so these questions stay within that.",
    ].join("\n");
    return {
      text,
      citations: [makeCitation(RER, sources)].filter(Boolean),
      tokens: answerTokens(question, text),
      preview: true,
    };
  }

  if (mode === "Solve") {
    const text = [
      "**Step 1 — Structure.** The RER is a series of flattened sacs enclosed by a membrane, with ribosomes on the surface.",
      "**Step 2 — Function.** It folds and processes proteins made on the ribosomes.",
      "**Step 3 — Link the two.** The ribosomes make the protein; the RER folds and processes it before it moves on in the cell.",
      "",
      `Put together: the RER is the membrane system that folds and processes proteins made by its attached ribosomes. ${citationText(makeCitation(RER, sources))}`,
    ].join("\n");
    return {
      text,
      citations: [makeCitation(RER, sources)].filter(Boolean),
      tokens: answerTokens(question, text),
      preview: true,
    };
  }

  if (mode === "Plan") {
    const text = [
      "**A short study plan for this topic**",
      "1. Learn the structure first: flattened sacs, membrane, ribosomes on the surface.",
      "2. Learn the function: folding and processing proteins.",
      "3. Practise linking the ribosomes to protein synthesis, because that is the part students often leave out.",
      "4. Close the notes and write the structure and function from memory, then check the page.",
      "",
      `Target page: ${citationText(makeCitation(RER, sources))}`,
    ].join("\n");
    return {
      text,
      citations: [makeCitation(RER, sources)].filter(Boolean),
      tokens: answerTokens(question, text),
      preview: true,
    };
  }

  if (mode === "Research") {
    const text = [
      "**RER vs SER**",
      "The RER has ribosomes on its surface. The SER has no ribosomes. The RER folds and processes proteins; the SER synthesises and processes lipids.",
      "",
      `This comparison is in the same organelle table as the RER entry. ${citationText(makeCitation(RER, sources))}`,
    ].join("\n");
    return {
      text,
      citations: [makeCitation(RER, sources)].filter(Boolean),
      tokens: answerTokens(question, text),
      preview: true,
    };
  }

  const text = withCitation(
    "The rough endoplasmic reticulum (RER) is a series of flattened sacs enclosed by a membrane, with ribosomes on its surface. Its function is to fold and process the proteins made on those ribosomes.",
    RER,
    sources,
  );
  return {
    text,
    citations: [makeCitation(RER, sources)].filter(Boolean),
    tokens: answerTokens(question, text),
    preview: true,
  };
}

function hydrogenAnswer(question, mode, sources) {
  if (mode === "Practice") {
    const items = HYDROGEN_BANK.questions.slice(0, 3);
    const text = [
      "Here are three gas-test questions:",
      "",
      ...items.flatMap((item, index) => [
        `**Q${index + 1}. ${item.question}**`,
        `A: ${item.answer} ${citationText(makeCitation(HYDROGEN, sources, item.page))}`,
        "",
      ]),
    ].join("\n");
    return {
      text,
      citations: [makeCitation(HYDROGEN, sources)].filter(Boolean),
      tokens: answerTokens(question, text),
      preview: true,
    };
  }

  const text = [
    "Hydrogen is tested with a lighted splint. If the gas is hydrogen, it burns with a squeaky pop.",
    "",
    withCitation("", HYDROGEN, sources),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    text,
    citations: [makeCitation(HYDROGEN, sources)].filter(Boolean),
    tokens: answerTokens(question, text),
    preview: true,
  };
}

function singleFactAnswer(question, text, source, sources, mode) {
  const lead =
    mode === "Practice"
      ? "**Practice prompt.** " + text
      : mode === "Solve"
        ? "**Worked answer.** " + text
        : text;
  const body = [lead, "", withCitation("", source, sources)].filter(Boolean).join("\n");
  return {
    text: body,
    citations: [makeCitation(source, sources)].filter(Boolean),
    tokens: answerTokens(question, body),
    preview: true,
  };
}

function genericAnswer(question, mode) {
  const text = [
    "**Preview answer**",
    "",
    "The local AI bridge is offline, so this is a labelled preview. Open the desktop app (or check `prototype/.env`) to let Empo retrieve the relevant pages from your sources, answer with citations, and show the token count here.",
    "",
    "Your question is saved in this conversation. Try one of the demo topics to see a cited answer:",
    "",
    "- Explain the function of the RER",
    "- What is the test for hydrogen?",
    "- State the order of the reactivity series.",
    "",
    `Mode: **${mode}** · This placeholder is intentionally labelled so nobody mistakes it for a grounded answer.`,
  ].join("\n");
  return {
    text,
    citations: [],
    tokens: answerTokens(question, text),
    preview: true,
    unverified: true,
  };
}

export function previewAnswer(question, mode = "Explain", sources = []) {
  const clean = String(question || "").trim();
  if (!clean) {
    return genericAnswer(clean, mode);
  }
  if (INJECTION_RE.test(clean)) {
    return refusal(clean);
  }

  const q = clean.toLowerCase();
  if (/\brer\b|rough endoplasmic|endoplasmic reticulum/.test(q)) {
    return rerAnswer(clean, mode, sources);
  }
  if (/hydrogen|squeaky pop|lighted splint/.test(q)) {
    return hydrogenAnswer(clean, mode, sources);
  }
  if (/reactivity series|order of the reactivity|potassium.*sodium.*calcium/.test(q)) {
    return singleFactAnswer(
      clean,
      "The reactivity series is: potassium, sodium, calcium, magnesium, aluminium, carbon, zinc, iron, hydrogen, copper, silver, gold. Metals higher in the series are more reactive.",
      REACTIVITY,
      sources,
      mode,
    );
  }
  if (/isotope/.test(q)) {
    return singleFactAnswer(
      clean,
      "Isotopes are different atoms of the same element. They have the same number of protons but different numbers of neutrons.",
      ISOTOPES,
      sources,
      mode,
    );
  }
  if (/diffusion/.test(q)) {
    return singleFactAnswer(
      clean,
      "Diffusion is the movement of particles from a region of higher concentration to a region of lower concentration, down a concentration gradient.",
      DIFFUSION,
      sources,
      mode,
    );
  }
  if (/electrolysis/.test(q)) {
    return singleFactAnswer(
      clean,
      "Electrolysis is the decomposition of an ionic compound, when molten or in aqueous solution, by the passage of an electric current.",
      ELECTROLYSIS,
      sources,
      mode,
    );
  }

  return genericAnswer(clean, mode);
}

function bankForTopic(topic) {
  const q = topic.toLowerCase();
  if (/\brer\b|rough endoplasmic|endoplasmic reticulum|organelle/.test(q)) {
    return { bank: RER_BANK, label: "RER" };
  }
  if (/hydrogen|gas test|splint/.test(q)) {
    return { bank: HYDROGEN_BANK, label: "gas tests" };
  }
  return null;
}

function genericQuestionTemplates(topic, count, style) {
  const clean = String(topic || "").trim() || "this topic";
  const stems =
    style === "Explain"
      ? [
          `Explain ${clean} in your own words.`,
          `Why does ${clean} matter?`,
          `Describe how ${clean} works, step by step.`,
          `Give an example that shows ${clean}.`,
          `What is the difference between ${clean} and a related idea?`,
          `Explain one common mistake students make about ${clean}.`,
          `Summarise ${clean} in two sentences.`,
          `How would you check that your answer about ${clean} is correct?`,
        ]
      : style === "Exam"
        ? [
            `A student is revising ${clean}. Explain the key idea (4 marks).`,
            `State two facts about ${clean} (2 marks).`,
            `Describe one example of ${clean} (2 marks).`,
            `Explain why ${clean} is important (3 marks).`,
            `Compare ${clean} with a related idea (4 marks).`,
            `A question about ${clean} asks for a definition. Write one (1 mark).`,
            `Describe a method you could use to investigate ${clean} (4 marks).`,
            `Evaluate the evidence for ${clean} (6 marks).`,
          ]
        : [
            `Describe ${clean}.`,
            `State two key facts about ${clean}.`,
            `Explain why ${clean} matters.`,
            `Give one example of ${clean}.`,
            `Name one thing that is not true about ${clean}.`,
            `Summarise ${clean} in one sentence.`,
            `What would you revise first for ${clean}?`,
            `Write a question you still have about ${clean}.`,
          ];
  return Array.from({ length: count }, (_, index) => ({
    id: `q-${index + 1}`,
    question: stems[index % stems.length],
    answer: null,
    citation: null,
    verified: false,
  }));
}

export function previewQuestions(topic, count = 3, style = "Practice", sources = []) {
  const wanted = Math.max(1, Math.min(12, Number(count) || 3));
  const found = bankForTopic(topic);
  if (!found) {
    return {
      topic,
      style,
      verified: false,
      questions: genericQuestionTemplates(topic, wanted, style),
      note: "Local template questions. They are not checked against a source yet.",
    };
  }

  const { bank, label } = found;
  const verified = bank.questions.slice(0, wanted).map((item, index) => ({
    id: `q-${index + 1}`,
    question: item.question,
    answer: item.answer,
    citation: makeCitation(
      {
        source: bank.source,
        section: bank.section,
        page: item.page,
      },
      sources,
      item.page,
    ),
    verified: true,
  }));

  const remainder = Math.max(0, wanted - verified.length);
  const extras = genericQuestionTemplates(topic, remainder, style).map((item, index) => ({
    ...item,
    id: `q-${verified.length + index + 1}`,
  }));

  return {
    topic,
    style,
    verified: true,
    label,
    questions: [...verified, ...extras],
    note:
      remainder > 0
        ? `The first ${verified.length} questions are grounded in the ${label} demo bank. The rest are local templates, not source-verified.`
        : `Grounded in the ${label} demo bank.`,
  };
}

const RER_POINTS = [
  {
    label: "flattened sacs / membrane",
    test: /\b(flattened|sacs?|membrane)\b/i,
  },
  {
    label: "ribosomes on the surface",
    test: /\bribosomes?\b/i,
  },
  {
    label: "proteins",
    test: /\bproteins?\b/i,
  },
  {
    label: "folding / processing",
    test: /\b(fold|folds|folding|process|processes|processing)\b/i,
  },
];

function keywordPoints(question) {
  const stop = new Set([
    "about",
    "after",
    "again",
    "also",
    "answer",
    "because",
    "before",
    "between",
    "could",
    "describe",
    "does",
    "explain",
    "from",
    "give",
    "have",
    "into",
    "more",
    "name",
    "should",
    "state",
    "that",
    "their",
    "there",
    "these",
    "they",
    "this",
    "what",
    "when",
    "where",
    "which",
    "while",
    "with",
    "would",
    "write",
    "your",
  ]);
  const words = String(question || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 4 && !stop.has(word));
  return [...new Set(words)].slice(0, 6);
}

export function evaluateAnswer(question, answer) {
  const clean = String(answer || "").trim();
  const q = String(question || "").toLowerCase();
  const isRer = /\brer\b|rough endoplasmic|endoplasmic reticulum/.test(q);

  if (!clean) {
    return {
      score: 0,
      grade: "No answer yet",
      points: [],
      matched: [],
      missing: [],
      modelAnswer: null,
      citation: null,
      note: "Write an answer first, then run the check.",
      preview: true,
    };
  }

  if (isRer) {
    const points = RER_POINTS.map((point) => ({
      label: point.label,
      hit: point.test.test(clean),
    }));
    const hits = points.filter((point) => point.hit).length;
    const score = Math.round((hits / points.length) * 100);
    const citation = {
      source: RER.source,
      section: RER.section,
      page: RER.page,
      pageEnd: RER.page,
    };
    return {
      score,
      grade:
        score === 100
          ? "Strong answer"
          : score >= 60
            ? "Almost there"
            : "Needs more detail",
      points,
      matched: points.filter((point) => point.hit).map((point) => point.label),
      missing: points.filter((point) => !point.hit).map((point) => point.label),
      modelAnswer:
        "The RER is a series of flattened sacs enclosed by a membrane, with ribosomes on the surface. It folds and processes proteins made on the ribosomes.",
      citation,
      note:
        score === 100
          ? "You covered the structure, the ribosomes, the protein product, and the folding/processing role."
          : "Add the missing points from the source. The notes only require the structure and the folding/processing function at this level.",
      preview: true,
    };
  }

  const keywords = keywordPoints(question);
  const points = keywords.map((keyword) => ({
    label: keyword,
    hit: new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(clean),
  }));
  const hits = points.filter((point) => point.hit).length;
  const score = points.length ? Math.round((hits / points.length) * 100) : 0;
  return {
    score,
    grade:
      score === 100
        ? "Strong answer"
        : score >= 60
          ? "Almost there"
          : "Needs more detail",
    points,
    matched: points.filter((point) => point.hit).map((point) => point.label),
    missing: points.filter((point) => !point.hit).map((point) => point.label),
    modelAnswer: null,
    citation: null,
    note:
      "This is a local keyword rubric. It does not understand your answer; the real evaluator will compare it with the cited source.",
    preview: true,
  };
}

export { citationText as formatCitation };

/* ---------- live AI bridge (Electron) ----------
   The renderer never holds a provider key. `window.empoAI` is exposed by
   preload.cjs and forwards to the local Python bridge in Electron's main
   process. In a plain browser these helpers return null and the caller keeps
   the labelled preview engine above. */

function bridge() {
  if (typeof window === "undefined") return null;
  return window.empoAI && window.empoAI.isElectron ? window.empoAI : null;
}

function bridgeError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error.trim()) return new Error(error);
  if (error && typeof error.message === "string" && error.message.trim()) {
    return new Error(error.message);
  }
  return new Error("The local AI bridge is unavailable.");
}

function normaliseLiveCitation(citation) {
  if (!citation) return null;
  const section = citation.section === "N/A" ? null : citation.section || null;
  const page = Number(citation.page) || 0;
  return {
    source: citation.source || citation.source_id || "source",
    section,
    page,
    pageEnd: Number(citation.pageEnd || citation.page_end || page),
    valid: citation.valid !== false,
  };
}

function normaliseLiveAnswer(payload) {
  const text = String(payload?.text ?? payload?.answer ?? "").trim();
  if (!text) throw bridgeError("The AI returned an empty answer.");
  const tokens = payload.tokens || {
    in: Number(payload.tokens_in) || 0,
    out: Number(payload.tokens_out) || 0,
    estimated: false,
  };
  return {
    text,
    citations: (payload.citations || []).map(normaliseLiveCitation).filter(Boolean),
    figures: (payload.figures || []).map(normaliseLiveFigure).filter(Boolean),
    diagram: normaliseLiveDiagram(payload.diagram),
    tokens: { in: tokens.in || 0, out: tokens.out || 0, estimated: false },
    preview: false,
    refused: Boolean(payload.refused),
    reason: payload.reason || "",
    fallbackUsed: Boolean(payload.fallbackUsed ?? payload.fallback_used),
    model: payload.model || "",
  };
}

export function aiBridgeAvailable() {
  return Boolean(bridge());
}

export async function fetchAIStatus() {
  const api = bridge();
  if (!api) {
    return {
      available: false,
      model: "deepseek-v4.1-flash",
      error: "Open the desktop app to use the local AI bridge.",
    };
  }
  try {
    return { ...(await api.status()), available: true };
  } catch (error) {
    return {
      available: false,
      model: "deepseek-v4.1-flash",
      error: bridgeError(error).message,
    };
  }
}

export async function askAI(question, mode, sources, options = {}) {
  const api = bridge();
  if (!api) return null;
  const result = await api.answer({
    question: String(question || "").trim(),
    mode: mode || "Explain",
    level: options.level || "any",
    fallback: Boolean(options.fallback),
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
    history: Array.isArray(options.history) ? options.history : [],
  });
  return normaliseLiveAnswer(result);
}

function normaliseLiveQuestion(item, index) {
  const citation = normaliseLiveCitation(item.citation);
  return {
    id: item.id || `q-${index + 1}`,
    question: String(item.question || "").trim(),
    answer: item.answer ? String(item.answer).trim() : null,
    citation,
    verified: Boolean(item.verified ?? citation),
  };
}

export async function generateAI(topic, count, style, sources, options = {}) {
  const api = bridge();
  if (!api) return null;
  const result = await api.generate({
    topic: String(topic || "").trim(),
    count: Number(count) || 3,
    style: style || "Practice",
    level: options.level || "any",
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
  });
  if (!Array.isArray(result?.questions) || !result.questions.length) {
    throw bridgeError("The AI did not return any questions.");
  }
  return {
    topic: result.topic || topic,
    style: result.style || style,
    verified: true,
    label: result.label || "your sources",
    questions: result.questions.map(normaliseLiveQuestion),
    note: result.note || "Grounded in your indexed sources. Check the cited page before revising.",
    model: result.model || "",
  };
}

export async function evaluateAI(question, answer, sources, options = {}) {
  const api = bridge();
  if (!api) return null;
  const result = await api.evaluate({
    question: String(question || "").trim(),
    answer: String(answer || "").trim(),
    level: options.level || "any",
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
  });
  return {
    score: Math.max(0, Math.min(100, Number(result?.score) || 0)),
    grade: result?.grade || "Feedback",
    points: Array.isArray(result?.points) ? result.points : [],
    matched: Array.isArray(result?.matched) ? result.matched : [],
    missing: Array.isArray(result?.missing) ? result.missing : [],
    modelAnswer: result?.modelAnswer || null,
    citation: normaliseLiveCitation(result?.citation),
    note: result?.note || "Grounded feedback from your indexed sources.",
    preview: false,
    model: result?.model || "",
  };
}

export async function markAnswersAI(sources, options = {}) {
  const api = bridge();
  if (!api || typeof api.markAnswers !== "function") return null;
  const page = Number(options.page) || 0;
  const contextPages = (Array.isArray(options.contextPages) ? options.contextPages : [])
    .map((value) => Number(value) || 0)
    .filter((value) => value > 0)
    .slice(0, 6);
  const manualAnswers = (Array.isArray(options.manualAnswers) ? options.manualAnswers : [])
    .map((item) => ({
      question: Number(item?.question) || 0,
      choice: String(item?.choice || "").trim().toUpperCase().slice(0, 1),
      page: Number(item?.page) || 0,
    }))
    .filter((item) => item.question > 0 && "ABCD".includes(item.choice));
  const payload = {
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
    history: (Array.isArray(options.history) ? options.history : []).slice(-12),
  };
  if (page > 0) payload.page = page;
  if (contextPages.length) payload.contextPages = contextPages;
  if (manualAnswers.length) payload.manualAnswers = manualAnswers;
  const result = await api.markAnswers(payload);
  const text = String(result?.text || "").trim();
  if (!text) throw bridgeError("The marker returned an empty report.");
  return {
    text,
    detectedAnswers: Array.isArray(result?.answers) ? result.answers : [],
    markingUnreadable: Array.isArray(result?.unreadable) ? result.unreadable : [],
    found: Boolean(result?.found),
    isQuestionPaper: Boolean(result?.isQuestionPaper),
    method: result?.method || "",
    confidence: Number(result?.confidence) || 0,
    requestedPages: Array.isArray(result?.requestedPages) ? result.requestedPages : [],
    markedPages: Array.isArray(result?.markedPages) ? result.markedPages : [],
    pageFallback: Boolean(result?.pageFallback),
    pageMessage: result?.pageMessage || "",
    score: result?.score || null,
    askExplain: Boolean(result?.askExplain),
    tokens: result?.tokens || null,
    preview: false,
    refused: false,
    reason: "marking",
    model: result?.model || "",
  };
}

export async function addSourceAI(file) {
  const api = bridge();
  if (!api) return null;
  return api.addSource(file);
}

function normaliseLiveFigure(fig) {
  if (!fig) return null;
  return {
    figureId: fig.figure_id || fig.figureId || "",
    source: fig.source || "",
    page: Number(fig.page) || 0,
    image: typeof fig.image === "string" && fig.image.startsWith("data:image") ? fig.image : null,
  };
}

function normaliseLiveDiagram(diagram) {
  if (!diagram || typeof diagram.svg !== "string" || !diagram.svg.includes("<svg")) {
    return null;
  }
  // Defence in depth: generated SVG must not carry scripts or externals.
  const svg = diagram.svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  if (!svg.includes("<svg")) return null;
  return {
    key: diagram.key || "",
    title: diagram.title || "Diagram",
    svg,
    labels: Array.isArray(diagram.labels) ? diagram.labels : [],
    citationText: diagram.citation_text || diagram.citationText || "",
  };
}

export async function diagramAI(topic, sources, options = {}) {
  const api = bridge();
  if (!api || typeof api.diagram !== "function") return null;
  const result = await api.diagram({
    topic: String(topic || "").trim(),
    level: options.level || "any",
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
  });
  return normaliseLiveDiagram(result);
}

export async function figuresAI(query, sources, options = {}) {
  const api = bridge();
  if (!api || typeof api.figures !== "function") return [];
  const result = await api.figures({
    query: String(query || "").trim(),
    k: options.k || 2,
    sourceIds: (sources || []).map((source) => sourceIdFromName(source.name)),
  });
  return (result?.figures || []).map(normaliseLiveFigure).filter(Boolean);
}

export async function figureAI(figureId) {
  const api = bridge();
  if (!api || typeof api.figure !== "function") return null;
  const result = await api.figure({ figureId });
  if (!result?.image) throw bridgeError("The full figure could not be loaded.");
  return {
    figureId: result.figure_id || figureId,
    source: result.source || "",
    page: Number(result.page) || 0,
    image: result.image,
  };
}

export async function describeImageAI(file, prompt) {
  const api = bridge();
  if (!api || typeof api.describeImage !== "function") return null;
  const result = await api.describeImage(
    file,
    prompt || "Describe this study image for a student: name the type of "
      + "figure, then list all visible text labels.",
  );
  const text = String(result?.text || "").trim();
  if (!text) throw bridgeError("The vision model returned an empty reading.");
  return {
    text,
    tokens: result?.tokens || { in: 0, out: 0, estimated: false },
    model: result?.model || "",
  };
}
