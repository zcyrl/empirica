const HISTORY_MESSAGE_LIMIT = 200;
const HISTORY_MESSAGE_CHARS = 20_000;
const HISTORY_TOTAL_CHARS = 3_600_000;
const CONTEXT_PAGE_LIMIT = 6;

const MARKING_RE =
  /\b(?:check|mark|grade|evaluate|assess)\b[^.\n]{0,100}\b(?:answers?|work|paper|questions?|responses?|pages?|sheets?|it|this|these)\b|\b(?:already\s+)?solved\s+(?:paper|pages?|answers?|sheets?)\b/i;

function cleanText(value) {
  return String(value ?? "").trim();
}

/** True when the message asks Empo to mark/check a paper or its answers. */
export function isMarkingRequest(text) {
  return MARKING_RE.test(String(text || ""));
}

/** Bounded user/assistant history, oldest first, excluding the new message. */
export function conversationHistory(messages, limit = HISTORY_MESSAGE_LIMIT) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((message) => message && (message.role === "user" || message.role === "assistant"))
    .map((message) => ({
      role: message.role,
      content: cleanText(message.text).slice(0, HISTORY_MESSAGE_CHARS),
    }))
    .filter((message) => message.content);
  const selected = [];
  let used = 0;
  for (let index = clean.length - 1; index >= 0; index -= 1) {
    if (selected.length >= Math.max(1, limit)) break;
    const item = clean[index];
    if (selected.length && used + item.content.length > HISTORY_TOTAL_CHARS) break;
    selected.push(item);
    used += item.content.length;
  }
  return selected.reverse();
}

/** Page context from the most recent assistant figure cards or citations. */
export function conversationPageContext(messages) {
  const items = Array.isArray(messages) ? messages : [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const message = items[index];
    if (!message || message.role !== "assistant") continue;
    const figures = Array.isArray(message.figures) ? message.figures : [];
    const citations = Array.isArray(message.citations) ? message.citations : [];
    const markedPages = Array.isArray(message.markedPages) ? message.markedPages : [];
    const references = [...figures, ...citations];
    const pages = [];
    const sourceIds = [];
    for (const reference of references) {
      const page = Number(reference?.page) || 0;
      if (page > 0 && !pages.includes(page)) pages.push(page);
      const source = cleanText(reference?.source);
      if (source && !sourceIds.includes(source)) sourceIds.push(source);
    }
    for (const value of markedPages) {
      const page = Number(value) || 0;
      if (page > 0 && !pages.includes(page)) pages.push(page);
    }
    if (!pages.length) continue;
    const figurePage = Number(figures[0]?.page) || 0;
    return {
      page: figurePage > 0 ? figurePage : pages[0],
      pages: pages.slice(0, CONTEXT_PAGE_LIMIT),
      sourceIds,
    };
  }
  return { page: 0, pages: [], sourceIds: [] };
}

/** Read an explicit page number: "page 1", "page number 1", "p. 2", "p2". */
export function explicitPageFromText(text) {
  const match = /\b(?:page|pg|p)\.?\s*(?:number\s*|no\.?\s*)?(\d{1,3})\b/i.exec(
    String(text || ""),
  );
  if (!match) return 0;
  const page = Number(match[1]);
  return Number.isInteger(page) && page > 0 ? page : 0;
}

/**
 * Resolve which page a marking request means.
 *
 * An explicit "page 2" always wins. Otherwise deictic wording ("this page",
 * "mark it", "already solved") uses the page shown in the last assistant
 * turn, so a follow-up does not ask the student to repeat the page.
 */
export function resolveMarkingPage(text, context) {
  const value = String(text || "");
  const explicit = explicitPageFromText(value);
  if (explicit) return explicit;
  const page = Number(context?.page) || 0;
  if (!page) return 0;
  if (
    /\b(?:this|that|these|those|the|same|above|shown|current)\s+page\b/i.test(value) ||
    /\b(?:it|this|that|these|those|shown|above|already|solved|same|current)\b/i.test(value)
  ) {
    return page;
  }
  return 0;
}

export const CONTEXT_LIMITS = {
  historyMessages: HISTORY_MESSAGE_LIMIT,
  historyChars: HISTORY_MESSAGE_CHARS,
  historyTotalChars: HISTORY_TOTAL_CHARS,
  contextPages: CONTEXT_PAGE_LIMIT,
};
