// Persisted app state. The preview runs entirely on this laptop; nothing here
// calls a network or reads PDF bytes. The AI phase will replace the seed data
// with real threads and source metadata.

import { titleFromText, uniqueId } from "./format.js";

export const STORAGE_KEY = "empo.preview.v1";
export const STATE_VERSION = 1;

export const LIMITS = Object.freeze({
  maxBytes: 25 * 1024 * 1024,
  maxSources: 8,
  maxTotalBytes: 120 * 1024 * 1024,
});

export const DEFAULT_SETTINGS = Object.freeze({
  theme: "glass",
  level: "any",
  fallback: false,
  offline: false,
});

function isoMinutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

export function seedState() {
  const now = new Date().toISOString();
  const notes = "Summary-Notes-9700-unit-1";
  const demoAnswer = [
    "Here are a few practice questions on the RER, all answerable from your notes:",
    "",
    "**Q1. Describe the structure of the rough endoplasmic reticulum.**",
    "A: A series of flattened sacs enclosed by a membrane, with ribosomes on the surface [Source Summary-Notes-9700-unit-1, p. 3].",
    "",
    "**Q2. State the function of the RER.**",
    "A: It folds and processes proteins made on the ribosomes [Source Summary-Notes-9700-unit-1, p. 3].",
    "",
    "**Q3. What is the role of the ribosomes on the RER?**",
    "A: They are the site of protein synthesis [Source Summary-Notes-9700-unit-1, p. 3].",
    "",
    "Note: your material only covers RER structure and function at this level, so these questions stay within that.",
  ].join("\n");

  return {
    version: STATE_VERSION,
    activeConversationId: "c-demo-rer",
    conversations: [
      {
        id: "c-demo-rer",
        title: "Practice questions on RER",
        createdAt: isoMinutesAgo(7),
        updatedAt: isoMinutesAgo(6),
        messages: [
          {
            id: "m-demo-user",
            role: "user",
            text: "Give me practice questions on RER",
            createdAt: isoMinutesAgo(7),
          },
          {
            id: "m-demo-assistant",
            role: "assistant",
            text: demoAnswer,
            createdAt: isoMinutesAgo(6),
            citations: [
              { source: notes, section: null, page: 3, pageEnd: 3 },
            ],
            tokens: { in: 1160, out: 877, estimated: true },
            preview: true,
          },
        ],
      },
      {
        id: "c-demo-fourier",
        title: "Fourier transform — derivations",
        createdAt: isoMinutesAgo(150),
        updatedAt: isoMinutesAgo(125),
        messages: [],
      },
    ],
    sources: [
      {
        id: "src-notes-9700",
        name: "Summary-Notes-9700-unit-1.pdf",
        size: 1708709,
        addedAt: isoMinutesAgo(45),
      },
      {
        id: "src-0620",
        name: "0620_syllabus.pdf",
        size: 1121078,
        addedAt: isoMinutesAgo(46),
      },
    ],
    settings: { ...DEFAULT_SETTINGS },
    usage: {
      day: new Date().toISOString().slice(0, 10),
      messagesToday: 2,
    },
    createdAt: now,
  };
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normaliseConversation(raw) {
  if (!isObject(raw) || typeof raw.id !== "string") return null;
  const messages = Array.isArray(raw.messages)
    ? raw.messages
        .filter((message) => isObject(message) && typeof message.text === "string")
        .map((message) => ({
          id: typeof message.id === "string" ? message.id : uniqueId("m"),
          role: message.role === "assistant" ? "assistant" : "user",
          text: message.text,
          createdAt: message.createdAt || new Date().toISOString(),
          citations: Array.isArray(message.citations) ? message.citations : [],
          tokens: isObject(message.tokens) ? message.tokens : null,
          preview: Boolean(message.preview),
        }))
    : [];
  return {
    id: raw.id,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title : "New conversation",
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
    messages,
  };
}

function normaliseSource(raw) {
  if (!isObject(raw) || typeof raw.name !== "string" || !raw.name.trim()) return null;
  return {
    id: typeof raw.id === "string" ? raw.id : uniqueId("src"),
    name: raw.name.trim(),
    size: Number(raw.size) || 0,
    addedAt: raw.addedAt || new Date().toISOString(),
  };
}

export function normaliseState(raw) {
  if (!isObject(raw)) return seedState();
  const defaults = seedState();
  const conversations = Array.isArray(raw.conversations)
    ? raw.conversations.map(normaliseConversation).filter(Boolean)
    : defaults.conversations;
  const sources = Array.isArray(raw.sources)
    ? raw.sources.map(normaliseSource).filter(Boolean)
    : defaults.sources;
  const settings = { ...DEFAULT_SETTINGS, ...(isObject(raw.settings) ? raw.settings : {}) };
  if (!["material", "glass"].includes(settings.theme)) settings.theme = "glass";
  if (!["any", "core", "supplement"].includes(settings.level)) settings.level = "any";
  settings.fallback = Boolean(settings.fallback);
  settings.offline = Boolean(settings.offline);

  let activeConversationId = raw.activeConversationId;
  if (!conversations.some((conversation) => conversation.id === activeConversationId)) {
    activeConversationId = conversations[0]?.id || null;
  }

  const today = new Date().toISOString().slice(0, 10);
  const usage = {
    day: today,
    messagesToday:
      isObject(raw.usage) && raw.usage.day === today
        ? Math.max(0, Number(raw.usage.messagesToday) || 0)
        : 0,
  };

  return {
    version: STATE_VERSION,
    activeConversationId,
    conversations,
    sources,
    settings,
    usage,
    createdAt: raw.createdAt || defaults.createdAt,
  };
}

export function loadState(storage = globalThis.localStorage) {
  try {
    const stored = storage?.getItem(STORAGE_KEY);
    if (!stored) return seedState();
    return normaliseState(JSON.parse(stored));
  } catch {
    return seedState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function conversationById(state, id) {
  return state.conversations.find((conversation) => conversation.id === id) || null;
}

export function activeConversation(state) {
  return conversationById(state, state.activeConversationId) || state.conversations[0] || null;
}

export function sortedConversations(conversations) {
  return [...conversations].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export function createConversation(state) {
  const current = activeConversation(state);
  if (current && current.messages.length === 0) {
    return current;
  }
  const now = new Date().toISOString();
  const conversation = {
    id: uniqueId("c"),
    title: "New conversation",
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  state.conversations.unshift(conversation);
  state.activeConversationId = conversation.id;
  return conversation;
}

export function appendMessage(state, conversation, message) {
  const now = new Date().toISOString();
  conversation.messages.push(message);
  conversation.updatedAt = now;
  if (message.role === "user" && conversation.title === "New conversation") {
    conversation.title = titleFromText(message.text);
  }
  if (message.role === "user") {
    state.usage.messagesToday += 1;
  }
  return message;
}

export function removeConversation(state, id) {
  const index = state.conversations.findIndex((conversation) => conversation.id === id);
  if (index === -1) return false;
  state.conversations.splice(index, 1);
  if (state.activeConversationId === id) {
    state.activeConversationId = state.conversations[0]?.id || null;
  }
  return true;
}

export function totalSourceBytes(sources) {
  return sources.reduce((sum, source) => sum + (Number(source.size) || 0), 0);
}

export function sourceIdFromName(name) {
  return String(name || "")
    .replace(/\.pdf$/i, "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validatePdfFile(file, sources = []) {
  const name = String(file?.name || "").trim();
  const size = Number(file?.size) || 0;
  if (!name.toLowerCase().endsWith(".pdf")) {
    return { ok: false, message: "Only PDF files can be added." };
  }
  if (size <= 0) {
    return { ok: false, message: `${name} is empty or could not be read.` };
  }
  if (size > LIMITS.maxBytes) {
    return { ok: false, message: `${name} is too large. The limit is 25 MB per file.` };
  }
  if (sources.some((source) => source.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, message: `${name} is already in Sources.` };
  }
  if (sources.length >= LIMITS.maxSources) {
    return { ok: false, message: `Limit reached. You can add up to ${LIMITS.maxSources} PDFs.` };
  }
  if (totalSourceBytes(sources) + size > LIMITS.maxTotalBytes) {
    return { ok: false, message: "Total source size would exceed 120 MB. Remove a PDF first." };
  }
  return { ok: true, message: "" };
}

export function addSource(state, file) {
  const result = validatePdfFile(file, state.sources);
  if (!result.ok) return result;
  state.sources.push({
    id: uniqueId("src"),
    name: file.name.trim(),
    size: Number(file.size) || 0,
    addedAt: new Date().toISOString(),
  });
  return { ok: true, source: state.sources[state.sources.length - 1] };
}

export function removeSource(state, id) {
  const index = state.sources.findIndex((source) => source.id === id);
  if (index === -1) return false;
  state.sources.splice(index, 1);
  return true;
}
