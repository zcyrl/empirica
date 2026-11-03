import {
  LIMITS,
  activeConversation,
  addSource,
  appendMessage,
  clearState,
  conversationById,
  createConversation,
  loadState,
  removeConversation,
  removeSource,
  saveState,
  seedState,
  sortedConversations,
  totalSourceBytes,
} from "./store.js";
import {
  evaluateAnswer,
  formatCitation,
  previewAnswer,
  previewQuestions,
} from "./ai.js";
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
  modeSelect: $("#modeSelect"),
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
  statusMessages: $("#statusMessages"),
  sourceCountLabel: $("#sourceCountLabel"),
  sourceList: $("#sourceList"),
  sourceUsage: $("#sourceUsage"),
  sourceAlert: $("#sourceAlert"),
  dropzone: $("#dropzone"),
  pdfInput: $("#pdfInput"),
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
};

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
  const parts = String(text).split(/(\[Source [^\]]+\])/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("[Source ")) {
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
  } else {
    body.textContent = message.text;
  }
  article.append(who, body);

  if (message.role === "assistant") {
    const meta = h("div", "msg-meta");
    if (message.preview) meta.append(h("span", "preview-pill", "Preview"));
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
  body.append(document.createTextNode("Reading your sources"));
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
  els.sendBtn.disabled = Boolean(ui.pending) || !hasText;
  els.sendBtn.setAttribute("aria-busy", ui.pending ? "true" : "false");
}

function autoResize() {
  const input = els.composerInput;
  input.style.height = "auto";
  input.style.height = `${Math.min(190, input.scrollHeight)}px`;
}

function setMode(mode, { focus = true } = {}) {
  const next = Object.prototype.hasOwnProperty.call(MODE_PLACEHOLDER, mode)
    ? mode
    : "Explain";
  ui.mode = next;
  els.modeSelect.value = next;
  els.modeReady.textContent = `${next}-ready`;
  els.composerInput.placeholder = MODE_PLACEHOLDER[next];
  $$(".actions [data-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.mode === next ? "true" : "false");
  });
  if (focus) els.composerInput.focus();
}

function sendMessage(forcedText) {
  if (ui.pending) {
    showToast("Wait for the preview reply to finish.");
    return;
  }
  const conversation = activeConversation(state);
  if (!conversation) return;
  const text = String(forcedText ?? els.composerInput.value).trim();
  if (!text) {
    els.composerInput.focus();
    return;
  }

  const runId = ++ui.sendRun;
  const userMessage = {
    id: uniqueId("m"),
    role: "user",
    text,
    createdAt: new Date().toISOString(),
  };
  appendMessage(state, conversation, userMessage);
  ui.pending = { conversationId: conversation.id, mode: ui.mode };
  persist();
  els.composerInput.value = "";
  autoResize();
  updateSendState();
  renderAll();
  scrollToBottom();

  const delay = 500 + Math.min(900, text.length * 7);
  window.setTimeout(() => {
    if (runId !== ui.sendRun) return;
    const target = conversationById(state, conversation.id);
    if (target) {
      const result = previewAnswer(text, ui.mode, state.sources);
      appendMessage(state, target, {
        id: uniqueId("m"),
        role: "assistant",
        text: result.text,
        createdAt: new Date().toISOString(),
        citations: result.citations || [],
        tokens: result.tokens || null,
        preview: true,
      });
      persist();
      if (state.activeConversationId === target.id) {
        renderChat({ scroll: true });
      }
      renderSidebar();
      renderHome();
      renderStatus();
    }
    ui.pending = null;
    updateSendState();
    if (state.activeConversationId === conversation.id) {
      renderChat({ scroll: true });
    }
  }, delay);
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
    els.homeSources.append(h("p", "empty-note", "No sources yet. Add a PDF to give Empo something to cite."));
    return;
  }
  for (const source of state.sources.slice(0, 3)) {
    const button = h("button", "mini-source");
    button.type = "button";
    button.append(
      h("span", "pdf-icon", "PDF"),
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

function renderSources() {
  const count = state.sources.length;
  const total = totalSourceBytes(state.sources);
  const countLabel = formatCount(count, "PDF");
  els.sourcesLabel.textContent = `Sources: ${countLabel}`;
  els.mobileSourcesLabel.textContent = countLabel;
  if (els.sourceCountLabel) els.sourceCountLabel.textContent = countLabel;
  if (els.sourceUsage) {
    els.sourceUsage.textContent = `${formatSize(total)} of ${formatSize(LIMITS.maxTotalBytes)} used`;
  }
  if (!els.sourceList) return;
  els.sourceList.replaceChildren();
  if (!count) {
    els.sourceList.append(h("p", "empty-note", "No PDFs loaded yet. Add the first one below."));
    return;
  }
  for (const source of state.sources) {
    const row = h("div", "source-item");
    row.append(h("span", "source-icon", "PDF"));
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

function handleFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  let added = 0;
  const errors = [];
  for (const file of files) {
    const result = addSource(state, file);
    if (result.ok) {
      added += 1;
    } else {
      errors.push(result.message);
    }
  }
  if (added) {
    persist();
    renderAll();
    showToast(`${formatCount(added, "source")} added · indexing pending`);
  }
  els.sourceAlert.hidden = !errors.length;
  els.sourceAlert.textContent = errors.join(" ");
  renderSources();
  if (added) {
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
}

function renderStatus() {
  els.statusLevel.textContent = state.settings.level;
  els.statusFallback.textContent = state.settings.fallback ? "on" : "off";
  els.statusOffline.textContent = state.settings.offline ? "on" : "off";
  els.statusTheme.textContent = state.settings.theme;
  els.statusMessages.textContent = `${state.usage.messagesToday}/50`;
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
      h("span", "q-tag", question.verified ? "Grounded demo" : "Unverified preview"),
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
    if (result.citation) {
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

function applyTheme(theme = state.settings.theme, { animateLens = false } = {}) {
  const next = theme === "material" ? "material" : "glass";
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = next === "glass" ? "#f6efe8" : "#faf9f5";
  requestAnimationFrame(() => positionNavLens(animateLens));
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

  els.modeSelect.addEventListener("change", () => setMode(els.modeSelect.value, { focus: false }));
  $$(".actions [data-mode]").forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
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

  $("#generateForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const topic = els.genTopic.value.trim();
    if (!topic) {
      showToast("Add a topic first.");
      els.genTopic.focus();
      return;
    }
    ui.generated = previewQuestions(
      topic,
      Number(els.genCount.value),
      els.genStyle.value,
      state.sources,
    );
    renderGenerated();
    if (!ui.generated.verified) {
      showToast("Local template questions — not source-verified yet.");
    }
    requestAnimationFrame(() => {
      els.genResults.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  els.genResults.addEventListener("click", handleGeneratedClick);

  $("#evalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const question = els.evalQuestion.value.trim();
    if (!question) {
      showToast("Add the question you are answering.");
      els.evalQuestion.focus();
      return;
    }
    ui.evalResult = evaluateAnswer(question, els.evalAnswer.value);
    renderEvalResult();
    requestAnimationFrame(() => {
      els.evalResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  $("#choosePdfBtn").addEventListener("click", () => els.pdfInput.click());
  els.pdfInput.addEventListener("change", (event) => {
    handleFiles(event.target.files);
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
    handleFiles(event.dataTransfer?.files);
  });

  els.themeGroup.addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme]");
    if (!button) return;
    state.settings.theme = button.dataset.theme === "material" ? "material" : "glass";
    persist();
    applyTheme(state.settings.theme);
    renderSettings();
    renderStatus();
    showToast(`Appearance: ${state.settings.theme === "glass" ? "Glass" : "Material"}`);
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
    applyTheme(state.settings.theme, { animateLens: false });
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

  window.addEventListener("resize", () => positionNavLens(false));

  document.addEventListener("keydown", (event) => {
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
  applyTheme(state.settings.theme, { animateLens: false });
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
