import {
  activeConversation,
  addSource,
  appendMessage,
  clearState,
  conversationById,
  createConversation,
  limitsForPlan,
  loadState,
  removeConversation,
  removeSource,
  saveState,
  seedState,
  sortedConversations,
  sourceIdFromName,
  sourceKind,
  totalSourceBytes,
  validatePdfFile,
  validateSourceFile,
} from "./store.js";
import {
  addSourceAI,
  aiBridgeAvailable,
  askAI,
  describeImageAI,
  evaluateAI,
  evaluateAnswer,
  fetchAIStatus,
  figureAI,
  formatCitation,
  markAnswersAI,
  generateAI,
  previewAnswer,
  previewQuestions,
} from "./ai.js";
import {
  askDirect,
  evaluateDirect,
  generateDirect,
  getDirectSettings,
  hasDirectKey,
  setDirectSettings,
  clearDirectKey,
} from "./direct-ai.js";
import {
  conversationHistory,
  conversationPageContext,
  isMarkingRequest,
  resolveMarkingPage,
} from "./context.js";
import {
  formatCount,
  formatRelative,
  formatSize,
  greetingFor,
  uniqueId,
} from "./format.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const IDEAS = [
  "What is the test for hydrogen?",
  "Explain RER vs SER",
  "State the order of the reactivity series",
  "What is an isotope?",
  "How does sampling change a spectrum?",
];

const MODE_PLACEHOLDER = {
  Explain: "Ask Empo to explain a concept…",
  Solve: "Paste a problem or question to solve…",
  Practice: "Ask for practice questions on…",
  Plan: "What do you want to plan?",
  Research: "Ask Empo to compare or dig into…",
};

const MODE_ICONS = {
  Explain: "bulb",
  Solve: "arrow-right",
  Practice: "target",
  Plan: "book",
  Research: "search",
};

const els = {
  convoCount: $("#convoCount"),
  convoList: $("#convoList"),
  sourcesLabel: $("#sourcesLabel"),
  mobileSourcesLabel: $("#mobileSourcesLabel"),
  crumbView: $("#crumbView"),
  crumbTitle: $("#crumbTitle"),
  homeGreeting: $("#homeGreeting"),
  chatGreeting: $("#chatGreeting"),
  recentList: $("#recentList"),
  homeSources: $("#homeSources"),
  greet: $("#greet"),
  chatScroll: $("#chatScroll"),
  thread: $("#thread"),
  composerInput: $("#composerInput"),
  sendBtn: $("#sendBtn"),
  modeMenu: $("#modeMenu"),
  modeTrigger: $("#modeTrigger"),
  modeTriggerLabel: $("#modeTriggerLabel"),
  modeTriggerUse: $("#modeTriggerUse"),
  modePopover: $("#modePopover"),
  modeReady: $("#modeReady"),
  ideaBtn: $("#ideaBtn"),
  genTopic: $("#genTopic"),
  genCount: $("#genCount"),
  genStyle: $("#genStyle"),
  genResults: $("#genResults"),
  evalQuestion: $("#evalQuestion"),
  evalAnswer: $("#evalAnswer"),
  evalResult: $("#evalResult"),
  statusLevel: $("#statusLevel"),
  statusFallback: $("#statusFallback"),
  statusOffline: $("#statusOffline"),
  statusTheme: $("#statusTheme"),
  statusMode: $("#statusMode"),
  statusMessages: $("#statusMessages"),
  statusModel: $("#statusModel"),
  statusContext: $("#statusContext"),
  statusAI: $("#statusAI"),
  aiPill: $("#aiPill"),
  aiNote: $("#aiNote"),
  modelStatus: $("#modelStatus"),
  planStatus: $("#planStatus"),
  sourceLimitNote: $("#sourceLimitNote"),
  figurePanel: $("#figurePanel"),
  figurePanelMedia: $("#figurePanelMedia"),
  figurePanelTitle: $("#figurePanelTitle"),
  figurePanelKind: $("#figurePanelKind"),
  figurePanelMeta: $("#figurePanelMeta"),
  figurePanelCaption: $("#figurePanelCaption"),
  figurePanelClose: $("#figurePanelClose"),
  sourceCountLabel: $("#sourceCountLabel"),
  sourceList: $("#sourceList"),
  sourceUsage: $("#sourceUsage"),
  sourceAlert: $("#sourceAlert"),
  dropzone: $("#dropzone"),
  pdfInput: $("#pdfInput"),
  imgInput: $("#imgInput"),
  attachChip: $("#attachChip"),
  levelGroup: $("#levelGroup"),
  themeGroup: $("#themeGroup"),
  fallbackSwitch: $("#fallbackSwitch"),
  offlineSwitch: $("#offlineSwitch"),
  sidebarLens: $("#sidebarLens"),
  tabLens: $("#tabLens"),
  searchInput: $("#searchInput"),
  searchResults: $("#searchResults"),
  historyList: $("#historyList"),
  toast: $("#toast"),
};

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let state = loadState();
let storageWarned = false;

const ui = {
  view: "chat",
  mode: "Explain",
  ideaIndex: 0,
  pending: null,
  generated: null,
  evalResult: null,
  sendRun: 0,
  toastTimer: null,
  generating: false,
  evaluating: false,
  uploading: false,
  attachments: [],
  ai: {
    available: false,
    checked: false,
    model: "deepseek-v4.1-flash",
    error: "",
    contextTokens: 1_000_000,
    sourceCount: 0,
    promise: null,
    warned: false,
  },
};

const THEME_LABELS = { material: "Material", glass: "Glass" };
const MODE_LABELS = { light: "Light", dark: "Dark" };

function isBridgeUnavailable(message) {
  const text = String(message || "");
  return /bridge (?:is |did not|returned|offline|unavailable)|bridge offline|did not respond|timed out|fetch failed|ECONNREFUSED|health check failed/i.test(
    text,
  );
}

let figureReturnFocus = null;
let figurePanelRequest = 0;

function openFigurePanel({ image, svg, title, kind, meta, caption, figureId }) {
  if (!els.figurePanel) return;
  const requestId = ++figurePanelRequest;
  figureReturnFocus = document.activeElement;
  els.figurePanelMedia.replaceChildren();
  if (svg) {
    const holder = document.createElement("div");
    holder.className = "figure-panel-svg";
    holder.innerHTML = svg;
    els.figurePanelMedia.append(holder);
  } else if (image) {
    const img = document.createElement("img");
    img.src = image;
    img.alt = title || "Figure";
    img.decoding = "async";
    els.figurePanelMedia.append(img);
  }
  if (els.figurePanelKind) els.figurePanelKind.textContent = kind || "Figure";
  if (els.figurePanelTitle) els.figurePanelTitle.textContent = title || "Figure";
  if (els.figurePanelMeta) els.figurePanelMeta.textContent = meta || "";
  if (els.figurePanelCaption) els.figurePanelCaption.textContent = caption || "";
  els.figurePanel.classList.add("open");
  els.figurePanel.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => els.figurePanelClose?.focus());
  if (image && figureId && aiBridgeAvailable()) {
    figureAI(figureId)
      .then((full) => {
        if (
          !full?.image ||
          requestId !== figurePanelRequest ||
          !els.figurePanel?.classList.contains("open")
        ) {
          return;
        }
        const img = els.figurePanelMedia.querySelector("img");
        if (img) img.src = full.image;
      })
      .catch(() => {
        // The 480 px card image is already visible; keep it if the full copy
        // cannot be fetched (bridge offline, figure removed, etc.).
      });
  }
}

function closeFigurePanel() {
  if (!els.figurePanel?.classList.contains("open")) return;
  figurePanelRequest += 1;
  els.figurePanel.classList.remove("open");
  els.figurePanel.setAttribute("aria-hidden", "true");
  const target = figureReturnFocus;
  figureReturnFocus = null;
  if (target && typeof target.focus === "function") target.focus();
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name, className = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  if (className) svg.setAttribute("class", className);
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function persist() {
  if (!saveState(state) && !storageWarned) {
    storageWarned = true;
    showToast("Local storage is unavailable. Changes will not survive a restart.");
  }
}

function focusComposer() {
  if (window.matchMedia("(min-width: 901px)").matches) {
    els.composerInput.focus();
  }
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  });
}

function showToast(message) {
  if (!els.toast) return;
  window.clearTimeout(ui.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("show");
  ui.toastTimer = window.setTimeout(() => {
    els.toast.classList.remove("show");
  }, 2600);
}

function updateGreeting() {
  const greeting = greetingFor();
  if (els.homeGreeting) els.homeGreeting.textContent = greeting;
  if (els.chatGreeting) els.chatGreeting.textContent = greeting;
}

/* ---------- rich text ---------- */

function appendInline(parent, text) {
  const boldParts = String(text).split(/(\*\*[^*]+\*\*)/g);
  for (const part of boldParts) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**")) {
      const strong = document.createElement("strong");
      appendCitations(strong, part.slice(2, -2));
      parent.append(strong);
    } else {
      appendCitations(parent, part);
    }
  }
}

function appendCitations(parent, text) {
  const parts = String(text).split(/(\[(?:Source|Section) [^\]]+\])/g);
  for (const part of parts) {
    if (!part) continue;
    if (/^\[(?:Source|Section) /.test(part)) {
      const cite = h("span", "cite", part);
      parent.append(cite);
      continue;
    }
    const italicParts = part.split(/(_[^_\n]+_)/g);
    for (const italicPart of italicParts) {
      if (!italicPart) continue;
      if (italicPart.startsWith("_") && italicPart.endsWith("_") && italicPart.length > 2) {
        const em = document.createElement("em");
        em.textContent = italicPart.slice(1, -1);
        parent.append(em);
      } else {
        parent.append(document.createTextNode(italicPart));
      }
    }
  }
}

function appendRichText(container, text) {
  let list = null;
  for (const line of String(text || "").split("\n")) {
    if (!line.trim()) {
      list = null;
      container.append(h("div", "spacer"));
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      if (!list) {
        list = document.createElement("ul");
        container.append(list);
      }
      const item = document.createElement("li");
      appendInline(item, line.replace(/^\s*[-*]\s+/, ""));
      list.append(item);
      continue;
    }
    list = null;
    const paragraph = document.createElement("p");
    appendInline(paragraph, line);
    container.append(paragraph);
  }
}

/* ---------- chat ---------- */

function messageNode(message) {
  const kind = message.role === "assistant" ? "empo" : "you";
  const article = h("article", `msg ${kind}`);
  const who = h("span", "who", message.role === "assistant" ? "Empo" : "You");
  const body = h("div", "body");
  if (message.role === "assistant") {
    appendRichText(body, message.text);
    const refusal = /^The answer is not in the syllabus material\.?/i.test(
      String(message.text || "").trim(),
    );
    if (!refusal && message.diagram?.svg) {
      const figure = document.createElement("figure");
      figure.className = "diagram-card";
      figure.tabIndex = 0;
      figure.setAttribute("role", "button");
      figure.setAttribute(
        "aria-label",
        `Open diagram ${message.diagram.title || ""}`,
      );
      figure.innerHTML = message.diagram.svg;
      const caption = document.createElement("figcaption");
      const captionText = document.createElement("span");
      captionText.className = "figure-card-source";
      captionText.textContent =
        `${message.diagram.title || "Diagram"} · grounded ${message.diagram.citationText || ""}`.trim();
      const view = h("span", "figure-view");
      view.append(icon("expand"), document.createTextNode("View"));
      caption.append(captionText, view);
      figure.append(caption);
      const open = () =>
        openFigurePanel({
          svg: message.diagram.svg,
          title: message.diagram.title || "Diagram",
          kind: "Diagram",
          meta: message.diagram.citationText || "Grounded diagram",
          caption: "Generated from the cited source material.",
        });
      figure.addEventListener("click", open);
      figure.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      });
      body.append(figure);
    }
    if (!refusal && Array.isArray(message.figures) && message.figures.length) {
      const wrap = h("div", "figure-cards");
      for (const fig of message.figures.slice(0, 2)) {
        if (!fig?.image) continue;
        const card = document.createElement("figure");
        card.className = "figure-card";
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        const src = fig.source || "source";
        const where = Number(fig.page) ? `page ${fig.page}` : "source";
        card.setAttribute("aria-label", `Open figure from ${src}, ${where}`);
        const media = h("div", "figure-card-media");
        const img = document.createElement("img");
        img.src = fig.image;
        img.alt = `Figure from ${src}, ${where}`;
        img.loading = "lazy";
        img.decoding = "async";
        media.append(img);
        const caption = document.createElement("figcaption");
        const captionText = h("span", "figure-card-source");
        captionText.textContent = Number(fig.page)
          ? `${src} · p. ${fig.page}`
          : src;
        const view = h("span", "figure-view");
        view.append(icon("expand"), document.createTextNode("View"));
        caption.append(captionText, view);
        card.append(media, caption);
        const open = () =>
          openFigurePanel({
            image: fig.image,
            title: "Figure",
            kind: "Figure",
            meta: Number(fig.page) ? `${src} · p. ${fig.page}` : src,
            caption: "Extracted from the indexed source. Click the close button or press Esc to return.",
            figureId: fig.figureId,
          });
        card.addEventListener("click", open);
        card.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
          }
        });
        wrap.append(card);
      }
      if (wrap.children.length) body.append(wrap);
    }
    if (
      (Array.isArray(message.detectedAnswers) && message.detectedAnswers.length) ||
      (Array.isArray(message.markingUnreadable) && message.markingUnreadable.length)
    ) {
      const scan = h("div", "answer-scan");
      const head = h("div", "answer-scan-head");
      const detected = Array.isArray(message.detectedAnswers)
        ? message.detectedAnswers
        : [];
      const total = detected.length;
      const markedPages = Array.isArray(message.markedPages)
        ? message.markedPages.filter((page) => Number(page) > 0)
        : [];
      const pageLabel = markedPages.length > 5
        ? `pages ${markedPages[0]}–${markedPages[markedPages.length - 1]}`
        : markedPages.length
          ? `page ${markedPages.join(", ")}`
          : "";
      const countLabel = pageLabel
        ? `${formatCount(total, "answer")} · ${pageLabel}`
        : formatCount(total, "answer");
      const hasVerdicts = detected.some((item) => item.verdict);
      head.append(
        h("strong", "", hasVerdicts ? "Marked answers" : "Circled answers detected"),
        h("span", "", countLabel),
      );
      scan.append(head);
      if (hasVerdicts && total) {
        const summary = h("div", "answer-scan-summary");
        const count = (verdict) =>
          detected.filter((item) => item.verdict === verdict).length;
        summary.append(
          h("span", "correct", `${count("correct")} correct`),
          h("span", "wrong", `${count("incorrect")} incorrect`),
          h("span", "review", `${count("review")} needs review`),
        );
        scan.append(summary);
      }
      if (total) {
        const grid = h("div", "answer-scan-grid");
        const verdictRank = { incorrect: 0, review: 1, "": 2, correct: 3 };
        const ordered = [...detected].sort((a, b) => {
          const rank = (verdictRank[a.verdict] ?? 2) - (verdictRank[b.verdict] ?? 2);
          return rank || (Number(a.question) || 0) - (Number(b.question) || 0);
        });
        for (const item of ordered) {
          const cell = h("span", "answer-scan-item");
          const verdict = String(item.verdict || "");
          if (verdict === "correct") cell.classList.add("correct");
          else if (verdict === "incorrect") cell.classList.add("wrong");
          else if (verdict === "review") cell.classList.add("review");
          else if (Number(item.confidence) < 0.7) cell.classList.add("low");
          const titleBits = [];
          if (verdict) titleBits.push(verdict);
          if (item.correctAnswer) titleBits.push(`correct answer ${item.correctAnswer}`);
          if (item.optionText) titleBits.push(item.optionText);
          if (item.reason) titleBits.push(item.reason);
          cell.title = titleBits.join(" · ");
          cell.append(
            h("span", "", `Q${item.question ?? "?"}`),
            h("b", "", String(item.choice || "?")),
          );
          if (verdict === "incorrect" && item.correctAnswer) {
            cell.append(h("i", "answer-scan-fix", `→${item.correctAnswer}`));
          }
          grid.append(cell);
        }
        scan.append(grid);
        if (hasVerdicts) {
          const legend = h("div", "answer-scan-legend");
          legend.append(
            h("span", "correct", "Correct"),
            h("span", "wrong", "Incorrect"),
            h("span", "review", "Needs review"),
            h("span", "answer-scan-legend-note", "→ correct answer"),
          );
          scan.append(legend);
        }
      }
      const unreadable = Array.isArray(message.markingUnreadable)
        ? message.markingUnreadable
        : [];
      if (unreadable.length) {
        const byQuestion = new Map();
        const detectedByQuestion = new Map(
          detected
            .filter((item) => Number(item?.question) > 0)
            .map((item) => [Number(item.question), item]),
        );
        for (const item of unreadable) {
          const question = Number(item?.question) || 0;
          if (question <= 0 || byQuestion.has(question)) continue;
          const existing = detectedByQuestion.get(question);
          if (existing && existing.verdict !== "review") continue;
          byQuestion.set(question, item);
        }
        scan.append(
          h(
            "p",
            "answer-scan-warn",
            byQuestion.size
              ? `${formatCount(unreadable.length, "mark")} could not be read or matched cleanly. Enter ${formatCount(byQuestion.size, "missing answer")} below and I'll mark ${byQuestion.size === 1 ? "it" : "them"}.`
              : `${formatCount(unreadable.length, "extra mark")} could not be read, but the detected answers above are usable. Open the list for details.`,
          ),
        );
        if (byQuestion.size) {
          const form = h("div", "answer-corrections");
          form.append(
            h(
              "p",
              "answer-corrections-hint",
              "I couldn't read these marks. Enter the answer you circled:",
            ),
          );
          let rows = 0;
          for (const [question, item] of byQuestion) {
            if (rows >= 10) break;
            const row = h("div", "answer-correction-row");
            row.append(h("span", "answer-correction-q", `Q${question}`));
            if (Number(item.page)) {
              row.append(h("span", "answer-correction-page", `p. ${item.page}`));
            }
            row.append(
              h(
                "span",
                "answer-correction-reason",
                item.explanation || item.reason || "unreadable",
              ),
            );
            const select = document.createElement("select");
            select.className = "answer-correction-select";
            select.setAttribute("aria-label", `Answer for question ${question}`);
            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "?";
            select.append(placeholder);
            for (const letter of ["A", "B", "C", "D"]) {
              const option = document.createElement("option");
              option.value = letter;
              option.textContent = letter;
              select.append(option);
            }
            const save = h("button", "answer-correction-save", "Mark");
            save.type = "button";
            save.disabled = true;
            select.addEventListener("change", () => {
              save.disabled = !select.value;
            });
            save.addEventListener("click", () => {
              const choice = select.value;
              if (!choice) return;
              const page = Number(item.page) || 0;
              save.disabled = true;
              select.disabled = true;
              sendMessage(
                `Mark my entered answer for Q${question}: ${choice}`,
                { manualAnswers: [{ question, choice, page }] },
              ).finally(() => {
                save.disabled = false;
                select.disabled = false;
              });
            });
            row.append(select, save);
            form.append(row);
            rows += 1;
          }
          if (byQuestion.size > rows) {
            form.append(
              h(
                "p",
                "answer-corrections-more",
                `${byQuestion.size - rows} more could not be read. The full reasons are below.`,
              ),
            );
          }
          scan.append(form);
        } else {
          scan.append(
            h(
              "p",
              "answer-corrections-hint",
              "Tell Empo which question this mark belongs to and which option you circled.",
            ),
          );
        }
        const details = document.createElement("details");
        details.className = "answer-scan-details";
        details.append(h("summary", "", "Why these marks could not be read"));
        const list = document.createElement("ul");
        for (const item of unreadable.slice(0, 30)) {
          const bits = [];
          if (item.question) bits.push(`Q${item.question}`);
          if (item.page) bits.push(`p. ${item.page}`);
          bits.push(item.explanation || item.reason || "unreadable");
          if (item.action) bits.push(item.action);
          list.append(h("li", "", bits.join(" · ")));
        }
        details.append(list);
        scan.append(details);
      }
      if (message.askExplain) {
        const explain = h(
          "button",
          "answer-explain-btn",
          "Explain why the wrong answers are wrong",
        );
        explain.type = "button";
        explain.addEventListener("click", () => {
          const wrong = detected.filter(
            (item) => item.verdict === "incorrect" && item.correctAnswer,
          );
          const detail = wrong.length
            ? wrong
                .slice(0, 20)
                .map(
                  (item) =>
                    `Q${item.question} (circled ${item.choice}, correct ${item.correctAnswer})`,
                )
                .join("; ")
            : "the incorrect answers";
          sendMessage(`Explain why these answers are wrong: ${detail}.`);
        });
        scan.append(explain);
      }
      body.append(scan);
    }
  } else {
    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    const names = attachments.length
      ? attachments.map((item) => item.name)
      : (message.imageName ? [message.imageName] : []);
    if (names.length) {
      const tray = h("div", "attached-files");
      names.forEach((name) => {
        tray.append(h("span", "attached-photo", `${attachmentGlyph(name)} ${name}`));
      });
      body.append(tray);
    }
    const para = document.createElement("p");
    para.textContent = message.text;
    body.append(para);
  }
  article.append(who, body);

  if (message.role === "assistant") {
    const meta = h("div", "msg-meta");
    if (message.preview) meta.append(h("span", "preview-pill", "Preview"));
    if (message.fallbackUsed) meta.append(h("span", "preview-pill", "Fallback"));
    if (message.tokens) {
      const label = message.tokens.estimated ? "Tokens (est.)" : "Tokens";
      meta.append(
        h(
          "span",
          "",
          `${label}: ${message.tokens.in} in / ${message.tokens.out} out`,
        ),
      );
      meta.append(h("span", "dot"));
    }
    meta.append(h("span", "", formatRelative(message.createdAt)));
    article.append(meta);
  }

  return article;
}

function thinkingNode() {
  const article = h("article", "msg empo thinking");
  const who = h("span", "who", "Empo");
  const body = h("div", "body");
  body.append(
    document.createTextNode(ui.pending?.note || "Reading your sources"),
  );
  const elapsed = h("span", "thinking-elapsed", "");
  if (ui.pending?.startedAt) {
    elapsed.textContent = ` ${Math.round((Date.now() - ui.pending.startedAt) / 1000)}s`;
  }
  body.append(elapsed);
  const dots = h("span", "thinking-dots");
  for (let index = 0; index < 3; index += 1) dots.append(document.createElement("i"));
  body.append(dots);
  article.append(who, body);
  return article;
}

function renderChat({ scroll = false } = {}) {
  const conversation = activeConversation(state);
  if (!conversation) return;
  els.greet.hidden = conversation.messages.length > 0;
  els.thread.replaceChildren();
  for (const message of conversation.messages) {
    els.thread.append(messageNode(message));
  }
  if (ui.pending && ui.pending.conversationId === conversation.id) {
    els.thread.append(thinkingNode());
  }
  updateSendState();
  if (scroll) scrollToBottom();
}

function updateSendState() {
  const hasText = Boolean(els.composerInput?.value.trim());
  els.sendBtn.disabled = Boolean(ui.pending) || (!hasText && !ui.attachments.length);
  els.sendBtn.setAttribute("aria-busy", ui.pending ? "true" : "false");
}

function attachmentGlyph(name) {
  const kind = sourceKind(name);
  if (kind === "image") return "\u{1F4F7}";
  if (kind === "note") return "\u{1F4DD}";
  return "\u{1F4C4}";
}

function renderAttachChip() {
  if (!els.attachChip) return;
  els.attachChip.replaceChildren();
  const items = ui.attachments || [];
  els.attachChip.hidden = !items.length;
  items.forEach((item, index) => {
    const chip = h("span", "attach-item");
    chip.append(h("span", "attach-name", `${attachmentGlyph(item.name)} ${item.name}`));
    const remove = h("button", "");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${item.name}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      ui.attachments.splice(index, 1);
      renderAttachChip();
      updateSendState();
    });
    chip.append(remove);
    els.attachChip.append(chip);
  });
}

function attachIncomingFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  const limits = limitsForPlan(state.settings.plan);
  const errors = [];
  let added = 0;
  for (const file of files) {
    const name = String(file?.name || "").trim();
    if (!name) continue;
    const kind = sourceKind(name);
    if (kind === "other") {
      errors.push(`${name}: unsupported file type.`);
      continue;
    }
    if (Number(file.size) > limits.maxBytes) {
      errors.push(`${name}: over the 80 MB Pro limit.`);
      continue;
    }
    if (ui.attachments.some((item) => item.name === name && item.size === file.size)) {
      continue;
    }
    if (kind === "image") {
      ui.attachments.push({ file, name, size: Number(file.size) || 0, kind: "image" });
      added += 1;
      continue;
    }
    const already = state.sources.some(
      (source) => sourceIdFromName(source.name) === sourceIdFromName(name),
    );
    if (!already) {
      const checked = validateSourceFile(file, state.sources, limits);
      if (!checked.ok) {
        errors.push(checked.message);
        continue;
      }
    }
    ui.attachments.push({
      file,
      name,
      size: Number(file.size) || 0,
      kind: "source",
      alreadyIndexed: already,
    });
    added += 1;
  }
  renderAttachChip();
  updateSendState();
  if (added) {
    showToast(`${formatCount(added, "file")} attached. Drop or paste more, then send.`);
    els.composerInput.focus();
  }
  if (errors.length) showToast(errors.slice(0, 2).join(" "));
}

function autoResize() {
  const input = els.composerInput;
  input.style.height = "auto";
  input.style.height = `${Math.min(190, input.scrollHeight)}px`;
}

function closeModeMenu() {
  if (!els.modePopover || els.modePopover.hidden) return;
  els.modePopover.hidden = true;
  els.modeTrigger.setAttribute("aria-expanded", "false");
  els.modeMenu.classList.remove("open");
}

function openModeMenu() {
  if (!els.modePopover || !els.modePopover.hidden) return;
  els.modePopover.hidden = false;
  els.modeTrigger.setAttribute("aria-expanded", "true");
  els.modeMenu.classList.add("open");
  const active = els.modePopover.querySelector('[aria-selected="true"]');
  requestAnimationFrame(() => active?.focus());
}

function toggleModeMenu() {
  if (els.modePopover.hidden) {
    openModeMenu();
  } else {
    closeModeMenu();
    els.modeTrigger.focus();
  }
}

function setMode(mode, { focus = true } = {}) {
  const next = Object.prototype.hasOwnProperty.call(MODE_PLACEHOLDER, mode)
    ? mode
    : "Explain";
  ui.mode = next;
  els.modeTriggerLabel.textContent = next;
  els.modeTriggerUse.setAttribute("href", `#i-${MODE_ICONS[next]}`);
  els.modeReady.textContent = `${next}-ready`;
  els.composerInput.placeholder = MODE_PLACEHOLDER[next];
  $$("#modePopover [data-mode]").forEach((button) => {
    button.setAttribute(
      "aria-selected",
      button.dataset.mode === next ? "true" : "false",
    );
  });
  closeModeMenu();
  if (focus) els.composerInput.focus();
}

async function sendMessage(forcedText, options = {}) {
  if (ui.pending) {
    showToast("Wait for the current reply to finish.");
    return;
  }
  const conversation = activeConversation(state);
  if (!conversation) return;
  const attachments = [...(ui.attachments || [])];
  const images = attachments.filter((item) => item.kind === "image");
  const sources = attachments.filter((item) => item.kind === "source");
  const text = String(forcedText ?? els.composerInput.value).trim();
  if (!text && !attachments.length) {
    els.composerInput.focus();
    return;
  }
  if (attachments.length && (!aiBridgeAvailable() || state.settings.offline)) {
    showToast("Attachments need the desktop AI bridge. Go online, or send text without files.");
    return;
  }

  const defaultText = images.length && !sources.length
    ? "What does this image show?"
    : sources.length && !images.length
      ? "Use the attached file to answer my question."
      : "Use the attached files to answer my question.";
  const messageText = text || defaultText;
  const runId = ++ui.sendRun;
  // Snapshot context before the new user message is appended. This is what
  // makes follow-ups like "mark page number 1" resolve to the paper/page that
  // was already on screen instead of asking the student to repeat it.
  const history = conversationHistory(conversation.messages);
  const pageContext = conversationPageContext(conversation.messages);
  const markingIntent = isMarkingRequest(messageText);
  const markingPage = markingIntent
    ? resolveMarkingPage(messageText, pageContext)
    : 0;
  const manualAnswers = Array.isArray(options.manualAnswers)
    ? options.manualAnswers
    : [];
  const userMessage = {
    id: uniqueId("m"),
    role: "user",
    text: messageText,
    createdAt: new Date().toISOString(),
    attachments: attachments.map((item) => ({ name: item.name, kind: item.kind })),
  };
  appendMessage(state, conversation, userMessage);
  ui.pending = {
    conversationId: conversation.id,
    mode: ui.mode,
    startedAt: Date.now(),
    note: images.length
      ? "Reading the attached image…"
      : sources.length
        ? "Indexing the attached file…"
        : "Reading your sources",
  };
  persist();
  els.composerInput.value = "";
  ui.attachments = [];
  if (els.imgInput) els.imgInput.value = "";
  renderAttachChip();
  autoResize();
  updateSendState();
  renderAll();
  scrollToBottom();

  const pendingTimer = window.setInterval(() => {
    const node = document.querySelector(".thinking .thinking-elapsed");
    if (!node || !ui.pending?.startedAt) return;
    node.textContent = ` ${Math.round((Date.now() - ui.pending.startedAt) / 1000)}s`;
  }, 1000);

  try {
    let result = null;
    let question = messageText;
    if (aiBridgeAvailable() && !state.settings.offline) {
      if (!ui.ai.checked && ui.ai.promise) await ui.ai.promise;
      if (!ui.ai.available && isBridgeUnavailable(ui.ai.error)) {
        // A transient startup/health failure should not leave the app stuck in
        // preview until a full reload. Re-check once before falling back.
        await refreshAIStatus();
      }
      if (ui.ai.available) {
        try {
          const readings = [];
          for (const image of images) {
            ui.pending.note = `Reading ${image.name}…`;
            renderChat({ scroll: true });
            const reading = await describeImageAI(
              image.file,
              `A student attached this image and asked: "${messageText}". ` +
                "Use the image to answer. If it shows marked answers, a solved " +
                "paper, or a handwritten answer sheet, mark the visible answers, " +
                "give each a mark, and explain. Be explicit about anything you " +
                "cannot read. Do not ask for a file that is already in the image.",
            );
            readings.push({
              name: image.name,
              text: reading.text,
              tokens: reading.tokens,
              model: reading.model,
            });
          }

          for (const source of sources) {
            if (source.alreadyIndexed) continue;
            ui.pending.note = `Indexing ${source.name}…`;
            renderChat({ scroll: true });
            const indexResult = await addSourceAI(source.file);
            if (!indexResult?.ok) {
              throw new Error(`could not index ${source.name}`);
            }
            const indexedName = indexResult.name || source.name;
            const already = state.sources.some(
              (item) => sourceIdFromName(item.name) === sourceIdFromName(indexedName),
            );
            if (!already) {
              const added = addSource(state, { name: indexedName, size: source.size });
              if (!added.ok) throw new Error(added.message);
            }
            persist();
            renderSources();
            renderHome();
          }

          if (readings.length) {
            question = `${messageText}\n\n${readings
              .map(
                (reading) =>
                  `[Attached image ${reading.name}, read by the vision model — ` +
                  `not a cited source:]\n${reading.text}`,
              )
              .join("\n\n")}`;
          }
          if (!readings.length && markingIntent) {
            ui.pending.note = markingPage
              ? `Reading circled answers from page ${markingPage}…`
              : "Reading circled answers from your question paper…";
            renderChat({ scroll: true });
            const marked = await markAnswersAI(state.sources, {
              page: markingPage,
              contextPages: pageContext.pages,
              history,
              manualAnswers,
            });
            if (marked) result = marked;
          }
          if (readings.length && !sources.length) {
            const tokenIn = readings.reduce((sum, r) => sum + (r.tokens?.in || 0), 0);
            const tokenOut = readings.reduce((sum, r) => sum + (r.tokens?.out || 0), 0);
            result = {
              text: readings.map((reading) => reading.text).join("\n\n"),
              citations: [],
              figures: [],
              diagram: null,
              tokens: { in: tokenIn, out: tokenOut, estimated: false },
              preview: false,
              refused: false,
              reason: "vision",
              model: readings[0]?.model || ui.ai.model,
            };
          }
          if (!result) {
            ui.pending.note = sources.length ? "Reading the attached sources…" : "Reading your sources";
            renderChat({ scroll: true });
            result = await askAI(question, ui.mode, state.sources, {
              level: state.settings.level,
              fallback: state.settings.fallback,
              history,
            });
          }
        } catch (error) {
          showToast(`Attachment failed: ${error.message}`);
          if (isBridgeUnavailable(error.message)) {
            ui.ai.available = false;
            renderAIStatus();
          }
          result = {
            text: `I couldn't use the attachment: ${error.message}`,
            citations: [],
            figures: [],
            diagram: null,
            preview: false,
            refused: false,
            reason: "attachment_error",
            model: "",
          };
        }
      } else if (!ui.ai.warned) {
        ui.ai.warned = true;
        showToast("AI bridge offline. Using the labelled preview.");
      }
    }

    // Throwaway direct path: on-device retrieval + user key, no bridge needed.
    if (
      !result &&
      !attachments.length &&
      !state.settings.offline &&
      hasDirectKey()
    ) {
      try {
        const direct = await askDirect(question, {
          mode: ui.mode,
          level: state.settings.level,
          fallback: state.settings.fallback,
          sources: state.sources,
          history,
        });
        if (direct && !direct.error) result = direct;
        else if (direct?.error) showToast(direct.error);
      } catch (error) {
        showToast(error?.message || "Direct AI failed. Using preview.");
      }
    }

    if (runId !== ui.sendRun) return;
    if (!result) result = previewAnswer(messageText, ui.mode, state.sources);

    const target = conversationById(state, conversation.id);
    if (target) {
      appendMessage(state, target, {
        id: uniqueId("m"),
        role: "assistant",
        text: result.text,
        createdAt: new Date().toISOString(),
        citations: result.citations || [],
        figures: result.figures || [],
        diagram: result.diagram || null,
        detectedAnswers: result.detectedAnswers || [],
        markingUnreadable: result.markingUnreadable || [],
        markedPages: result.markedPages || [],
        pageMessage: result.pageMessage || "",
        askExplain: Boolean(result.askExplain),
        tokens: result.tokens || null,
        preview: result.preview !== false,
        fallbackUsed: Boolean(result.fallbackUsed),
        reason: result.reason || "",
        model: result.model || "",
      });
      persist();
      if (state.activeConversationId === target.id) {
        renderChat({ scroll: true });
      }
      renderSidebar();
      renderHome();
      renderStatus();
    }
  } finally {
    window.clearInterval(pendingTimer);
    if (runId === ui.sendRun) {
      ui.pending = null;
      updateSendState();
      if (state.activeConversationId === conversation.id) {
        renderChat({ scroll: true });
      }
    }
  }
}

/* ---------- conversations ---------- */

function ensureActiveConversation() {
  if (!state.conversations.length) {
    createConversation(state);
  }
  if (!state.activeConversationId) {
    state.activeConversationId = state.conversations[0]?.id || null;
  }
}

function switchConversation(id) {
  const conversation = conversationById(state, id);
  if (!conversation) return;
  state.activeConversationId = id;
  persist();
  setView("chat");
  renderAll();
  scrollToBottom();
  focusComposer();
}

function newChat() {
  if (ui.pending) {
    showToast("Wait for the preview reply to finish.");
    return;
  }
  createConversation(state);
  persist();
  setView("chat");
  els.composerInput.value = "";
  autoResize();
  renderAll();
  scrollToBottom();
  focusComposer();
}

function deleteConversation(id) {
  const conversation = conversationById(state, id);
  if (!conversation) return;
  if (!window.confirm(`Delete “${conversation.title}”? This only affects this laptop.`)) {
    return;
  }
  removeConversation(state, id);
  if (ui.pending?.conversationId === id) {
    ui.pending = null;
    ui.sendRun += 1;
  }
  ensureActiveConversation();
  persist();
  renderAll();
  setView(ui.view);
  showToast("Conversation deleted.");
}

function renderSidebar() {
  const conversations = sortedConversations(state.conversations);
  els.convoCount.textContent = String(conversations.length);
  els.convoList.replaceChildren();
  if (!conversations.length) {
    els.convoList.append(h("p", "convo-empty", "No conversations yet. Start one from the composer."));
    return;
  }
  for (const conversation of conversations) {
    const active = conversation.id === state.activeConversationId;
    const row = h("div", `convo${active ? " active" : ""}`);
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-current", active ? "true" : "false");
    row.setAttribute("aria-label", `Open conversation ${conversation.title}`);
    row.append(
      h("span", "convo-title", conversation.title),
      h("span", "convo-time", formatRelative(conversation.updatedAt)),
    );
    const remove = h("button", "convo-delete");
    remove.type = "button";
    remove.setAttribute("aria-label", `Delete ${conversation.title}`);
    remove.append(icon("trash"));
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteConversation(conversation.id);
    });
    row.append(remove);
    row.addEventListener("click", (event) => {
      if (event.target.closest(".convo-delete")) return;
      switchConversation(conversation.id);
    });
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        switchConversation(conversation.id);
      }
    });
    els.convoList.append(row);
  }
}

function conversationSnippet(conversation) {
  const last = conversation.messages[conversation.messages.length - 1];
  if (!last) return "Empty conversation";
  return last.text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().slice(0, 110);
}

function renderHistory() {
  els.historyList.replaceChildren();
  const conversations = sortedConversations(state.conversations);
  if (!conversations.length) {
    els.historyList.append(h("p", "empty-note", "No conversations yet."));
    return;
  }
  for (const conversation of conversations) {
    const button = h("button", "search-item");
    button.type = "button";
    button.append(
      h("strong", "", conversation.title),
      h(
        "small",
        "",
        `${formatCount(conversation.messages.length, "message")} · ${formatRelative(conversation.updatedAt)}`,
      ),
    );
    button.addEventListener("click", () => {
      $("#historyDialog").close();
      switchConversation(conversation.id);
    });
    els.historyList.append(button);
  }
}

/* ---------- home ---------- */

function renderHome() {
  updateGreeting();
  const recent = sortedConversations(state.conversations).slice(0, 3);
  els.recentList.replaceChildren();
  if (!recent.length) {
    els.recentList.append(h("p", "empty-note", "No conversations yet. Ask something to get started."));
  } else {
    for (const conversation of recent) {
      const button = h("button", "recent-item");
      button.type = "button";
      const bubble = h("span", "recent-icon");
      bubble.append(icon("chat"));
      const copy = h("span", "recent-copy");
      copy.append(h("strong", "", conversation.title), h("small", "", formatRelative(conversation.updatedAt)));
      button.append(bubble, copy);
      button.addEventListener("click", () => switchConversation(conversation.id));
      els.recentList.append(button);
    }
  }

  els.homeSources.replaceChildren();
  if (!state.sources.length) {
    els.homeSources.append(h("p", "empty-note", "No sources yet. Add a PDF, photo, or note to give Empo something to cite."));
    return;
  }
  for (const source of state.sources.slice(0, 3)) {
    const button = h("button", "mini-source");
    button.type = "button";
    button.append(
      h("span", "pdf-icon", kindBadge(source.name)),
      (() => {
        const copy = h("span", "mini-copy");
        copy.append(h("strong", "", source.name), h("small", "", formatSize(source.size)));
        return copy;
      })(),
    );
    button.addEventListener("click", () => openSources());
    els.homeSources.append(button);
  }
  if (state.sources.length > 3) {
    els.homeSources.append(
      h("p", "empty-note", `+ ${state.sources.length - 3} more in Sources.`),
    );
  }
}

/* ---------- sources ---------- */

function kindBadge(name) {
  const kind = sourceKind(name);
  if (kind === "image") return "IMG";
  if (kind === "note") return "MD";
  return "PDF";
}

function renderSources() {
  const count = state.sources.length;
  const total = totalSourceBytes(state.sources);
  const limits = limitsForPlan(state.settings.plan);
  const countLabel = formatCount(count, "source", "sources");
  els.sourcesLabel.textContent = `Sources: ${countLabel}`;
  els.mobileSourcesLabel.textContent = countLabel;
  if (els.sourceCountLabel) els.sourceCountLabel.textContent = countLabel;
  if (els.sourceUsage) {
    els.sourceUsage.textContent = `${formatSize(total)} of ${formatSize(limits.maxTotalBytes)} used`;
  }
  if (els.sourceLimitNote) {
    const plan = state.settings.plan === "free" ? "Free" : "Pro";
    els.sourceLimitNote.textContent =
      `${plan} limits: ${formatSize(limits.maxBytes)} per file · ` +
      `${limits.maxSources} sources · ${formatSize(limits.maxTotalBytes)} total. `;
    els.sourceLimitNote.append(els.sourceUsage || document.createTextNode(""));
  }
  if (!els.sourceList) return;
  els.sourceList.replaceChildren();
  if (!count) {
    els.sourceList.append(h("p", "empty-note", "No sources loaded yet. Add the first one below."));
    return;
  }
  for (const source of state.sources) {
    const row = h("div", "source-item");
    row.append(h("span", "source-icon", kindBadge(source.name)));
    const copy = h("div", "source-copy");
    copy.append(
      h("strong", "", source.name),
      h("small", "", `${formatSize(source.size)} · added ${formatRelative(source.addedAt)}`),
    );
    const remove = h("button", "source-remove");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${source.name}`);
    remove.append(icon("trash"));
    remove.addEventListener("click", () => {
      if (!window.confirm(`Remove ${source.name} from Sources?`)) return;
      removeSource(state, source.id);
      persist();
      renderAll();
      showToast("Source removed.");
    });
    row.append(copy, remove);
    els.sourceList.append(row);
  }
}

async function handleFiles(fileList) {
  if (ui.uploading) return;
  const files = [...(fileList || [])];
  if (!files.length) return;
  ui.uploading = true;
  let added = 0;
  let indexed = 0;
  let chunkCount = 0;
  let ocrPages = 0;
  let ocrPending = 0;
  let figureCount = 0;
  const errors = [];
  const canIndex = aiBridgeAvailable() && !state.settings.offline;
  const limits = limitsForPlan(state.settings.plan);

  try {
    let progressTimer = null;
    if (canIndex) {
      if (!ui.ai.checked && ui.ai.promise) await ui.ai.promise;
      els.sourceAlert.hidden = false;
      const started = Date.now();
      const tick = () => {
        const secs = Math.round((Date.now() - started) / 1000);
        els.sourceAlert.textContent =
          `Indexing the source into the local AI corpus… ${secs}s` +
          (secs >= 10 ? " — scanned papers OCR each page, this can take a few minutes" : "");
      };
      tick();
      progressTimer = window.setInterval(tick, 1000);
    }

    for (const file of files) {
      const checked = validateSourceFile(file, state.sources, limits);
      if (!checked.ok) {
        errors.push(checked.message);
        continue;
      }
      let storedFile = file;
      let indexResult = null;
      if (canIndex && ui.ai.available) {
        try {
          indexResult = await addSourceAI(file);
          if (indexResult?.ok) {
            indexed += 1;
            chunkCount += Number(indexResult.chunks) || 0;
            ocrPages += Number(indexResult.ocrPages) || 0;
            ocrPending += Number(indexResult.ocrPending) || 0;
            figureCount += Number(indexResult.figures) || 0;
            storedFile = { name: indexResult.name || file.name, size: file.size };
          }
        } catch (error) {
          errors.push(`${file.name}: ${error.message}`);
          continue;
        }
      }
      const result = addSource(state, storedFile);
      if (result.ok) {
        added += 1;
      } else {
        errors.push(result.message);
      }
    }

    if (added) {
      persist();
      renderAll();
      const bits = [];
      if (indexed) {
        bits.push(`indexed · ${formatCount(chunkCount, "chunk")}`);
        if (ocrPages > 0) bits.push(`${ocrPages} OCR page${ocrPages === 1 ? "" : "s"}`);
        if (figureCount > 0) bits.push(`${figureCount} figure${figureCount === 1 ? "" : "s"}`);
        if (ocrPending > 0) bits.push(`${ocrPending} pages pending`);
      } else {
        bits.push("added · indexing pending");
      }
      showToast(`${formatCount(added, "source")} ${bits.join(" · ")}`);
    }
    els.sourceAlert.hidden = !errors.length;
    els.sourceAlert.textContent = errors.join(" ");
    renderSources();
  } finally {
    if (progressTimer) window.clearInterval(progressTimer);
    ui.uploading = false;
    els.pdfInput.value = "";
  }
}

function openSources({ pick = false } = {}) {
  els.sourceAlert.hidden = true;
  els.sourceAlert.textContent = "";
  renderSources();
  const dialog = $("#sourcesDialog");
  if (!dialog.open) dialog.showModal();
  if (pick) els.pdfInput.click();
}

/* ---------- settings / status ---------- */

function renderSettings() {
  $$("#themeGroup [data-theme]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      button.dataset.theme === state.settings.theme ? "true" : "false",
    );
  });
  $$("#levelGroup [data-level]").forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      button.dataset.level === state.settings.level ? "true" : "false",
    );
  });
  els.fallbackSwitch.setAttribute("aria-checked", state.settings.fallback ? "true" : "false");
  els.offlineSwitch.setAttribute("aria-checked", state.settings.offline ? "true" : "false");
  if (els.planStatus) {
    const limits = limitsForPlan(state.settings.plan);
    setTwoLine(
      els.planStatus,
      state.settings.plan === "free" ? "Free" : "Pro",
      `${formatSize(limits.maxBytes)} / file · ${formatSize(limits.maxTotalBytes)}`,
    );
  }
}

function setTwoLine(element, first, second) {
  if (!element) return;
  element.replaceChildren(
    document.createTextNode(first),
    document.createElement("br"),
    document.createTextNode(second),
  );
}

function renderAIStatus() {
  const direct = getDirectSettings();
  const model = ui.ai.model || direct.model || "deepseek-v4.1-flash";
  const bridgeLive = aiBridgeAvailable() && ui.ai.available;
  const directLive = !bridgeLive && hasDirectKey() && !state.settings.offline;
  const connected = bridgeLive || directLive;
  const label = bridgeLive ? "local bridge" : directLive ? "phone key" : "preview mode";
  if (els.statusModel) els.statusModel.textContent = directLive ? direct.model : model;
  if (els.statusContext) {
    const tokens = Number(ui.ai.contextTokens) || 1_000_000;
    els.statusContext.textContent = tokens >= 1_000_000
      ? `${Math.round(tokens / 1_000_000)}M`
      : tokens >= 1_000
        ? `${Math.round(tokens / 1_000)}k`
        : String(tokens);
  }
  if (els.statusAI) {
    els.statusAI.textContent = connected ? (directLive ? "AI: phone key" : "AI: connected") : "AI: preview";
    els.statusAI.title = bridgeLive
      ? `Connected to ${model} through the local bridge`
      : directLive
        ? `Grounded via phone key (${direct.model})`
        : ui.ai.error || "Add a key in Settings for grounded answers, or use preview.";
    els.statusAI.classList.toggle("is-live", connected);
  }
  if (els.aiPill) {
    els.aiPill.textContent = connected ? "Grounded" : "Preview";
    els.aiPill.classList.toggle("is-live", connected);
  }
  if (els.aiNote) {
    els.aiNote.textContent = bridgeLive
      ? `Grounded AI · ${formatCount(ui.ai.sourceCount, "indexed source")}`
      : directLive
        ? `Grounded AI · phone key · bundled sources`
        : "Local preview · no key";
  }
  if (els.modelStatus) {
    setTwoLine(els.modelStatus, directLive ? direct.model : model, connected ? `connected · ${label}` : label);
  }
  const ds = $("#directStatus");
  if (ds) ds.textContent = hasDirectKey() ? `Key saved · ${direct.model}` : "No key saved.";
  const db = $("#directBaseUrl");
  if (db && document.activeElement !== db) db.value = direct.baseUrl || "";
  const dm = $("#directModel");
  if (dm && document.activeElement !== dm) dm.value = direct.model || "";
}

function syncIndexedSources(details) {
  if (!Array.isArray(details) || !details.length) return false;
  const known = new Set(state.sources.map((source) => sourceIdFromName(source.name)));
  const removed = new Set(state.removedSources || []);
  let changed = false;
  for (const detail of details) {
    const sourceId = String(detail.source_id || sourceIdFromName(detail.source_file || ""));
    if (!sourceId || known.has(sourceId) || removed.has(sourceId)) continue;
    state.sources.push({
      id: uniqueId("src"),
      name: String(detail.source_file || `${sourceId}.pdf`),
      size: Number(detail.size) || 0,
      addedAt: new Date().toISOString(),
      indexed: true,
    });
    known.add(sourceId);
    changed = true;
  }
  if (changed) {
    persist();
    renderSources();
    renderHome();
    renderStatus();
  }
  return changed;
}

async function refreshAIStatus() {
  const status = await fetchAIStatus();
  ui.ai.available = Boolean(status.available);
  ui.ai.checked = true;
  ui.ai.model = status.model || ui.ai.model;
  ui.ai.error = status.error || "";
  ui.ai.contextTokens = Number(status.contextTokens) || ui.ai.contextTokens || 1_000_000;
  ui.ai.sourceCount = Number(status.sourceCount) || 0;
  syncIndexedSources(status.sourceDetails);
  renderAIStatus();
  return ui.ai;
}

function renderStatus() {
  els.statusLevel.textContent = state.settings.level;
  els.statusFallback.textContent = state.settings.fallback ? "on" : "off";
  els.statusOffline.textContent = state.settings.offline ? "on" : "off";
  els.statusTheme.textContent = state.settings.theme;
  if (els.statusMode) els.statusMode.textContent = state.settings.mode;
  els.statusMessages.textContent = `${state.usage.messagesToday}/50`;
  renderAIStatus();
}

/* ---------- search ---------- */

function renderSearch(query) {
  const clean = String(query || "").trim().toLowerCase();
  els.searchResults.replaceChildren();
  const conversations = sortedConversations(state.conversations);
  const matches = [];
  for (const conversation of conversations) {
    const titleHit = conversation.title.toLowerCase().includes(clean);
    const messageHit = conversation.messages.find((message) =>
      message.text.toLowerCase().includes(clean),
    );
    if (!clean || titleHit || messageHit) {
      matches.push({ conversation, messageHit });
    }
  }
  if (!matches.length) {
    els.searchResults.append(h("p", "empty-note", "No conversations match that search."));
    return;
  }
  for (const { conversation, messageHit } of matches.slice(0, 12)) {
    const button = h("button", "search-item");
    button.type = "button";
    const snippet = messageHit
      ? messageHit.text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim().slice(0, 120)
      : conversationSnippet(conversation);
    button.append(h("strong", "", conversation.title), h("small", "", snippet));
    button.addEventListener("click", () => {
      $("#searchDialog").close();
      switchConversation(conversation.id);
    });
    els.searchResults.append(button);
  }
}

/* ---------- generate ---------- */

function renderGenerated() {
  els.genResults.replaceChildren();
  if (!ui.generated) return;
  const result = ui.generated;
  const head = h("div", "results-head");
  head.append(
    h("h2", "", "Questions"),
    h("span", "", `${formatCount(result.questions.length, "question")} · ${result.style}`),
  );
  els.genResults.append(head);
  if (result.note) els.genResults.append(h("p", "form-hint", result.note));

  result.questions.forEach((question, index) => {
    const card = h("article", "q-card");
    card.dataset.index = String(index);
    const top = h("div", "q-top");
    top.append(
      h("span", "q-num", `Q${index + 1}`),
      h("span", "q-tag", question.verified ? "Grounded" : "Unverified preview"),
    );
    const text = h("p", "q-text", question.question);
    const answer = h("div", "q-answer");
    answer.hidden = true;
    if (question.answer) {
      const answerCopy = h("p");
      appendInline(answerCopy, question.answer);
      if (question.citation) {
        answerCopy.append(document.createTextNode(" "));
        answerCopy.append(h("span", "cite", formatCitation(question.citation)));
      }
      answer.append(answerCopy);
    } else {
      answer.append(
        h(
          "p",
          "",
          "This is a local template question. A source-grounded answer arrives with the AI service.",
        ),
      );
    }

    const actions = h("div", "q-actions");
    if (question.answer) {
      const reveal = h("button", "", "Show answer");
      reveal.type = "button";
      reveal.dataset.qAction = "reveal";
      reveal.setAttribute("aria-expanded", "false");
      actions.append(reveal);
    }
    const ask = h("button", "", "Ask in chat");
    ask.type = "button";
    ask.dataset.qAction = "ask";
    const check = h("button", "", "Check in Eval");
    check.type = "button";
    check.dataset.qAction = "eval";
    actions.append(ask, check);

    card.append(top, text, answer, actions);
    els.genResults.append(card);
  });
}

function handleGeneratedClick(event) {
  const button = event.target.closest("[data-q-action]");
  if (!button) return;
  const card = button.closest(".q-card");
  const index = Number(card?.dataset.index);
  const question = ui.generated?.questions[index];
  if (!question) return;
  const action = button.dataset.qAction;
  if (action === "reveal") {
    const answer = $(".q-answer", card);
    answer.hidden = !answer.hidden;
    button.textContent = answer.hidden ? "Show answer" : "Hide answer";
    button.setAttribute("aria-expanded", answer.hidden ? "false" : "true");
    return;
  }
  if (action === "ask") {
    setView("chat");
    setMode("Explain", { focus: false });
    els.composerInput.value = question.question;
    autoResize();
    sendMessage();
    return;
  }
  if (action === "eval") {
    els.evalQuestion.value = question.question;
    els.evalAnswer.value = "";
    setView("eval");
    els.evalAnswer.focus();
  }
}

/* ---------- eval ---------- */

function renderEvalResult() {
  els.evalResult.replaceChildren();
  if (!ui.evalResult) return;
  const result = ui.evalResult;
  const card = h("div", "eval-result");
  const scoreRow = h("div", "score-row");
  const ring = h("div", "score-ring");
  ring.style.setProperty("--score", String(result.score));
  ring.append(h("span", "", `${result.score}%`));
  ring.setAttribute("role", "img");
  ring.setAttribute("aria-label", `Score ${result.score} percent`);
  const copy = h("div", "score-copy");
  copy.append(h("h2", "", result.grade), h("p", "", result.note));
  scoreRow.append(ring, copy);
  card.append(scoreRow);

  if (result.points.length) {
    const covered = h("div", "chip-row");
    covered.append(h("span", "chip-label", "Covered"));
    if (result.matched.length) {
      for (const label of result.matched) covered.append(h("span", "k-chip hit", label));
    } else {
      covered.append(h("span", "form-hint", "Nothing yet"));
    }
    const missing = h("div", "chip-row");
    missing.append(h("span", "chip-label", "Missing"));
    if (result.missing.length) {
      for (const label of result.missing) missing.append(h("span", "k-chip miss", label));
    } else {
      missing.append(h("span", "form-hint", "Nothing — all points covered."));
    }
    card.append(covered, missing);
  }

  if (result.modelAnswer) {
    const model = h("div", "model-answer");
    model.append(h("strong", "", "Model answer"));
    const paragraph = h("p");
    appendRichText(paragraph, result.modelAnswer);
    if (
      result.citation &&
      !/\[(?:Section|Source) /.test(String(result.modelAnswer || ""))
    ) {
      paragraph.append(document.createTextNode(" "));
      paragraph.append(h("span", "cite", formatCitation(result.citation)));
    }
    model.append(paragraph);
    card.append(model);
  }

  els.evalResult.append(card);
}

/* ---------- appearance ---------- */

function placeLens(lens, container, active, animate) {
  if (!lens || !container || !active || !active.getClientRects().length) return;
  const containerRect = container.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  if (!activeRect.width || !activeRect.height) return;

  const toLeft = activeRect.left - containerRect.left - container.clientLeft;
  const toTop = activeRect.top - containerRect.top - container.clientTop;
  const fromLeft = Number(lens.dataset.left ?? toLeft);
  const fromTop = Number(lens.dataset.top ?? toTop);

  lens.style.left = `${toLeft}px`;
  lens.style.top = `${toTop}px`;
  lens.style.width = `${activeRect.width}px`;
  lens.style.height = `${activeRect.height}px`;
  lens.dataset.left = String(toLeft);
  lens.dataset.top = String(toTop);

  if (!animate || reduceMotion.matches) return;
  const dx = fromLeft - toLeft;
  const dy = fromTop - toTop;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

  const frames =
    Math.abs(dx) >= Math.abs(dy)
      ? [
          { transform: `translateX(${dx}px) scaleX(1)` },
          { transform: `translateX(${dx / 2}px) scaleX(1.35)`, offset: 0.45 },
          { transform: "translateX(0) scaleX(1)" },
        ]
      : [
          { transform: `translateY(${dy}px) scaleY(1)` },
          { transform: `translateY(${dy / 2}px) scaleY(1.22)`, offset: 0.45 },
          { transform: "translateY(0) scaleY(1)" },
        ];

  lens.animate(frames, {
    duration: 430,
    easing: "cubic-bezier(.3,1.25,.5,1)",
  });
}

function positionNavLens(animate = false) {
  const sidebar = $(".snav");
  placeLens(
    els.sidebarLens,
    sidebar,
    sidebar?.querySelector('[data-view][aria-current="page"]'),
    animate,
  );
  const tabbar = $(".tabbar");
  placeLens(
    els.tabLens,
    tabbar,
    tabbar?.querySelector('[data-view][aria-current="page"]'),
    animate,
  );
}

function renderModeToggle() {
  const isDark = state.settings.mode === "dark";
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";
  $$("[data-mode-toggle]").forEach((button) => {
    button.setAttribute("aria-label", label);
    button.title = isDark ? "Light mode" : "Dark mode";
    button.setAttribute("aria-pressed", isDark ? "true" : "false");
    const use = button.querySelector("use");
    if (use) use.setAttribute("href", isDark ? "#i-sun" : "#i-moon");
  });
}

function applyTheme({ animateLens = false } = {}) {
  const theme = Object.prototype.hasOwnProperty.call(THEME_LABELS, state.settings.theme)
    ? state.settings.theme
    : "glass";
  const mode = Object.prototype.hasOwnProperty.call(MODE_LABELS, state.settings.mode)
    ? state.settings.mode
    : "light";
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.mode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.content =
      mode === "dark" ? "#12100e" : theme === "material" ? "#faf9f5" : "#f6efe8";
  }
  window.empoAI?.setTheme?.(mode);
  renderModeToggle();
  requestAnimationFrame(() => positionNavLens(animateLens));
}

function toggleColorMode() {
  state.settings.mode = state.settings.mode === "dark" ? "light" : "dark";
  persist();
  applyTheme();
  renderStatus();
  showToast(`${MODE_LABELS[state.settings.mode]} mode`);
}

/* ---------- chrome ---------- */

function updateChrome() {
  const labels = {
    home: "Home",
    chat: "Chat",
    generate: "Generate",
    eval: "Eval",
  };
  const conversation = activeConversation(state);
  let title = "General workspace";
  if (ui.view === "chat") title = conversation?.title || "New conversation";
  if (ui.view === "generate") title = "Practice questions";
  if (ui.view === "eval") title = "Answer check";
  els.crumbView.textContent = labels[ui.view] || "Chat";
  els.crumbTitle.textContent = title;
  document.title = `Empo — ${labels[ui.view] || "Chat"}`;
  $$(".snav [data-view], .tabbar [data-view]").forEach((button) => {
    if (button.dataset.view === ui.view) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  });
}

function setView(view, { focus = false, animateLens = true } = {}) {
  if (!["home", "chat", "generate", "eval"].includes(view)) return;
  ui.view = view;
  $$(".screen").forEach((screen) => {
    const active = screen.dataset.screen === view;
    screen.classList.toggle("active", active);
    if (active && view !== "chat") screen.scrollTop = 0;
  });
  updateChrome();
  requestAnimationFrame(() => positionNavLens(animateLens));
  if (view === "chat" && focus) focusComposer();
}

function renderAll() {
  renderSidebar();
  renderHome();
  renderSources();
  renderSettings();
  renderChat();
  renderGenerated();
  renderEvalResult();
  renderStatus();
  updateChrome();
}

/* ---------- dialogs ---------- */

function openSettings() {
  renderSettings();
  const dialog = $("#settingsDialog");
  if (!dialog.open) dialog.showModal();
}

function openSearch() {
  const dialog = $("#searchDialog");
  if (!dialog.open) dialog.showModal();
  renderSearch(els.searchInput.value);
  requestAnimationFrame(() => {
    els.searchInput.focus();
    els.searchInput.select();
  });
}

function openHistory() {
  renderHistory();
  const dialog = $("#historyDialog");
  if (!dialog.open) dialog.showModal();
}

/* ---------- wiring ---------- */

function bindEvents() {
  $$(".snav [data-view], .tabbar [data-view]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.view));
  });

  $("#newChatBtn").addEventListener("click", newChat);
  $("#mobileNewChatBtn").addEventListener("click", newChat);
  $("#homeNewChatBtn").addEventListener("click", newChat);
  $("#addPdfBtn").addEventListener("click", () => openSources({ pick: true }));
  $("#sourcesBtn").addEventListener("click", () => openSources());
  $("#mobileSourcesBtn").addEventListener("click", () => openSources());
  $("#topSourcesBtn").addEventListener("click", () => openSources());
  $("#attachBtn").addEventListener("click", () => openSources());
  $("#homeSourcesBtn").addEventListener("click", () => openSources());
  $("#homeHistoryBtn").addEventListener("click", openHistory);

  $("#sidebarSearchBtn").addEventListener("click", openSearch);
  $("#topSearchBtn").addEventListener("click", openSearch);
  $("#workspaceBtn").addEventListener("click", openSettings);
  $("#topSettingsBtn").addEventListener("click", openSettings);
  $("#mobileSettingsBtn").addEventListener("click", openSettings);
  $("#homeSettingsBtn").addEventListener("click", openSettings);
  $("#composerSettingsBtn").addEventListener("click", openSettings);

  els.sendBtn.addEventListener("click", () => sendMessage());
  els.composerInput.addEventListener("input", () => {
    autoResize();
    updateSendState();
  });
  els.composerInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  });

  els.modeTrigger.addEventListener("click", toggleModeMenu);
  els.modeTrigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openModeMenu();
    }
  });
  els.modePopover.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (!button) return;
    setMode(button.dataset.mode);
  });
  els.modePopover.addEventListener("keydown", (event) => {
    const options = [...els.modePopover.querySelectorAll("[data-mode]")];
    const index = options.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      closeModeMenu();
      els.modeTrigger.focus();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = options[(index + step + options.length) % options.length];
      next?.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!els.modeMenu.contains(event.target)) closeModeMenu();
  });

  $("#ideaBtn").addEventListener("click", () => {
    els.composerInput.value = IDEAS[ui.ideaIndex];
    autoResize();
    updateSendState();
    els.composerInput.focus();
  });
  $("#ideaRefreshBtn").addEventListener("click", () => {
    ui.ideaIndex = (ui.ideaIndex + 1) % IDEAS.length;
    els.ideaBtn.textContent = IDEAS[ui.ideaIndex];
  });
  $("#quickBtn").addEventListener("click", () => {
    els.composerInput.value = IDEAS[ui.ideaIndex];
    autoResize();
    updateSendState();
    els.composerInput.focus();
  });
  $("#voiceBtn").addEventListener("click", () => {
    showToast("Voice input arrives with the AI integration.");
  });

  $$("[data-quick]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.quick;
      if (action === "explain") {
        setView("chat", { focus: true });
        setMode("Explain");
      } else if (action === "practice") {
        setView("generate");
        els.genTopic.value = "RER structure and function";
        els.genTopic.focus();
      } else if (action === "eval") {
        setView("eval");
        els.evalAnswer.focus();
      } else if (action === "sources") {
        openSources();
      }
    });
  });

  $("#generateForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (ui.generating) return;
    const form = event.currentTarget;
    const topic = els.genTopic.value.trim();
    if (!topic) {
      showToast("Add a topic first.");
      els.genTopic.focus();
      return;
    }
    const button = $('button[type="submit"]', form);
    const originalLabel = button?.textContent || "";
    ui.generating = true;
    if (button) {
      button.disabled = true;
      button.textContent = "Generating…";
    }
    try {
      let generated = null;
      if (aiBridgeAvailable() && !state.settings.offline) {
        if (!ui.ai.checked && ui.ai.promise) await ui.ai.promise;
        if (ui.ai.available) {
          try {
            generated = await generateAI(
              topic,
              Number(els.genCount.value),
              els.genStyle.value,
              state.sources,
              { level: state.settings.level },
            );
          } catch (error) {
            showToast(`AI generator unavailable: ${error.message} Using local templates.`);
            if (isBridgeUnavailable(error.message)) {
              ui.ai.available = false;
              renderAIStatus();
            }
          }
        }
      }
      if (!generated && !state.settings.offline && hasDirectKey()) {
        try {
          const direct = await generateDirect(
            topic,
            Number(els.genCount.value),
            els.genStyle.value,
            state.sources,
            { level: state.settings.level },
          );
          if (direct && !direct.error) generated = direct;
          else if (direct?.error) showToast(direct.error);
        } catch (error) {
          showToast(error?.message || "Direct generator failed.");
        }
      }
      ui.generated = generated || previewQuestions(
        topic,
        Number(els.genCount.value),
        els.genStyle.value,
        state.sources,
      );
      renderGenerated();
      if (generated) {
        showToast("Questions generated from your indexed sources.");
      } else if (!ui.generated.verified) {
        showToast("Local template questions — not source-verified yet.");
      }
      requestAnimationFrame(() => {
        els.genResults.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } finally {
      ui.generating = false;
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  });
  els.genResults.addEventListener("click", handleGeneratedClick);

  $("#evalForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (ui.evaluating) return;
    const form = event.currentTarget;
    const question = els.evalQuestion.value.trim();
    if (!question) {
      showToast("Add the question you are answering.");
      els.evalQuestion.focus();
      return;
    }
    const button = $('button[type="submit"]', form);
    const originalLabel = button?.textContent || "";
    ui.evaluating = true;
    if (button) {
      button.disabled = true;
      button.textContent = "Checking…";
    }
    try {
      let result = null;
      if (aiBridgeAvailable() && !state.settings.offline) {
        if (!ui.ai.checked && ui.ai.promise) await ui.ai.promise;
        if (ui.ai.available) {
          try {
            result = await evaluateAI(
              question,
              els.evalAnswer.value,
              state.sources,
              { level: state.settings.level },
            );
          } catch (error) {
            showToast(`AI evaluator unavailable: ${error.message} Using the local rubric.`);
            if (isBridgeUnavailable(error.message)) {
              ui.ai.available = false;
              renderAIStatus();
            }
          }
        }
      }
      if (!result && !state.settings.offline && hasDirectKey()) {
        try {
          const direct = await evaluateDirect(question, els.evalAnswer.value, state.sources, {
            level: state.settings.level,
          });
          if (direct && !direct.error) result = direct;
          else if (direct?.error) showToast(direct.error);
        } catch (error) {
          showToast(error?.message || "Direct evaluator failed.");
        }
      }
      ui.evalResult = result || evaluateAnswer(question, els.evalAnswer.value);
      renderEvalResult();
      requestAnimationFrame(() => {
        els.evalResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    } finally {
      ui.evaluating = false;
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  });

  $("#choosePdfBtn").addEventListener("click", () => els.pdfInput.click());
  els.pdfInput.addEventListener("change", (event) => {
    handleFiles(event.target.files);
  });
  $("#imgBtn")?.addEventListener("click", () => els.imgInput?.click());
  els.imgInput?.addEventListener("change", (event) => {
    attachIncomingFiles(event.target.files);
    els.imgInput.value = "";
  });
  els.dropzone.addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    els.pdfInput.click();
  });
  ["dragenter", "dragover"].forEach((type) => {
    els.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      els.dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    els.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      els.dropzone.classList.remove("dragover");
    });
  });
  els.dropzone.addEventListener("drop", (event) => {
    event.stopPropagation();
    handleFiles(event.dataTransfer?.files);
  });

  $$("[data-mode-toggle]").forEach((button) => {
    button.addEventListener("click", toggleColorMode);
  });

  els.themeGroup.addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme]");
    if (!button) return;
    state.settings.theme = Object.prototype.hasOwnProperty.call(
      THEME_LABELS,
      button.dataset.theme,
    )
      ? button.dataset.theme
      : "glass";
    persist();
    applyTheme();
    renderSettings();
    renderStatus();
    showToast(`Appearance: ${THEME_LABELS[state.settings.theme]}`);
  });

  els.levelGroup.addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");
    if (!button) return;
    state.settings.level = button.dataset.level;
    persist();
    renderSettings();
    renderStatus();
    showToast(`Level: ${state.settings.level}`);
  });

  els.fallbackSwitch.addEventListener("click", () => {
    state.settings.fallback = !state.settings.fallback;
    persist();
    renderSettings();
    renderStatus();
    showToast(`Fallback answers: ${state.settings.fallback ? "on" : "off"}`);
  });
  els.offlineSwitch.addEventListener("click", () => {
    state.settings.offline = !state.settings.offline;
    persist();
    renderSettings();
    renderStatus();
    showToast(`Offline mode: ${state.settings.offline ? "on" : "off"}`);
  });

  $("#directBaseUrl")?.addEventListener("change", (e) => {
    setDirectSettings({ baseUrl: e.target.value.trim() });
    renderAIStatus();
  });
  $("#directModel")?.addEventListener("change", (e) => {
    setDirectSettings({ model: e.target.value.trim() });
    renderAIStatus();
  });
  $("#directKey")?.addEventListener("change", (e) => {
    setDirectSettings({ apiKey: e.target.value.trim() });
    e.target.value = "";
    renderAIStatus();
    showToast(hasDirectKey() ? "Key saved on this device." : "Key cleared.");
  });
  $("#directClearBtn")?.addEventListener("click", () => {
    clearDirectKey();
    renderAIStatus();
    showToast("Key cleared.");
  });
  $("#directTestBtn")?.addEventListener("click", async () => {
    const s = getDirectSettings();
    if (!s.apiKey) {
      showToast("Paste a key first.");
      return;
    }
    showToast("Testing…");
    try {
      const url = `${s.baseUrl}/models`;
      let status = 0;
      if (window.EmpoNative?.post) {
        const raw = window.EmpoNative.post(url, JSON.stringify({ Authorization: `Bearer ${s.apiKey}` }), "");
        status = Number(JSON.parse(String(raw)).status) || 0;
      } else {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${s.apiKey}` } });
        status = res.status;
      }
      if (status === 200) showToast("Connection OK.");
      else if (status === 401 || status === 403) showToast("Key rejected (401/403).");
      else if (status === 429) showToast("Rate limited (429).");
      else showToast(`Test returned HTTP ${status}.`);
    } catch {
      showToast("No internet connection.");
    }
  });

  $("#resetDataBtn").addEventListener("click", () => {
    if (!window.confirm("Reset all preview conversations and sources on this laptop?")) return;
    clearState();
    state = seedState();
    ensureActiveConversation();
    persist();
    ui.pending = null;
    ui.sendRun += 1;
    ui.generated = null;
    ui.evalResult = null;
    ui.ideaIndex = 0;
    els.ideaBtn.textContent = IDEAS[0];
    els.composerInput.value = "";
    autoResize();
    setMode("Explain", { focus: false });
    applyTheme({ animateLens: false });
    renderAll();
    setView("chat", { animateLens: false });
    $("#settingsDialog").close();
    scrollToBottom();
    showToast("Preview data reset.");
  });

  els.searchInput.addEventListener("input", () => renderSearch(els.searchInput.value));
  els.searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      $(".search-item", els.searchResults)?.click();
    }
  });

  els.figurePanelClose?.addEventListener("click", closeFigurePanel);
  $$("[data-close-figure]").forEach((element) => {
    element.addEventListener("click", closeFigurePanel);
  });

  $$("[data-close]").forEach((button) => {
    button.addEventListener("click", () => {
      const dialog = document.getElementById(button.dataset.close);
      if (dialog?.open) dialog.close();
    });
  });
  $$("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  let dragDepth = 0;
  const hasFiles = (event) =>
    Boolean(event.dataTransfer?.files?.length) ||
    [...(event.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    document.body.classList.add("drop-active");
  });
  window.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove("drop-active");
  });
  window.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("drop-active");
    if (event.target instanceof Element && event.target.closest("#dropzone")) return;
    attachIncomingFiles(event.dataTransfer?.files);
  });
  document.addEventListener("paste", (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const files = [...(clipboard.files || [])];
    if (!files.length) {
      for (const item of clipboard.items || []) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (!files.length) return;
    event.preventDefault();
    attachIncomingFiles(files);
  });

  window.addEventListener("resize", () => positionNavLens(false));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && els.figurePanel?.classList.contains("open")) {
      event.preventDefault();
      closeFigurePanel();
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openSearch();
      return;
    }
    if (mod && event.key.toLowerCase() === "n") {
      event.preventDefault();
      newChat();
      return;
    }
    if (mod && event.key === ",") {
      event.preventDefault();
      openSettings();
      return;
    }
    if (mod && ["1", "2", "3", "4"].includes(event.key)) {
      event.preventDefault();
      setView(["home", "chat", "generate", "eval"][Number(event.key) - 1]);
    }
  });
}

function init() {
  ensureActiveConversation();
  bindEvents();
  applyTheme({ animateLens: false });
  ui.ai.promise = refreshAIStatus();
  els.ideaBtn.textContent = IDEAS[ui.ideaIndex];
  setMode("Explain", { focus: false });
  updateGreeting();
  renderAll();
  setView("chat", { animateLens: false });
  requestAnimationFrame(() => positionNavLens(false));
  els.composerInput.value = "";
  autoResize();
  updateSendState();
  scrollToBottom();
  window.setInterval(updateGreeting, 60000);
}

init();
