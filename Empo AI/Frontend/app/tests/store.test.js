import test from "node:test";
import assert from "node:assert/strict";

import {
  LIMITS,
  addSource,
  createConversation,
  normaliseState,
  removeConversation,
  removeSource,
  seedState,
  sourceIdFromName,
  validatePdfFile,
} from "../js/store.js";

const sources = () => [
  { id: "a", name: "Summary-Notes-9700-unit-1.pdf", size: 1000 },
  { id: "b", name: "0620_syllabus.pdf", size: 1000 },
];

test("seed state has the demo conversation and two sources", () => {
  const state = seedState();
  assert.equal(state.sources.length, 2);
  assert.equal(state.conversations.length, 2);
  assert.equal(state.activeConversationId, "c-demo-rer");
  assert.ok(state.conversations[0].messages.length >= 2);
  assert.equal(state.settings.theme, "glass");
});

test("appearance falls back to glass for old or invalid state", () => {
  const raw = seedState();
  delete raw.settings.theme;
  assert.equal(normaliseState(raw).settings.theme, "glass");
  raw.settings.theme = "neon";
  assert.equal(normaliseState(raw).settings.theme, "glass");
  raw.settings.theme = "material";
  assert.equal(normaliseState(raw).settings.theme, "material");
});

test("source names become stable ids", () => {
  assert.equal(sourceIdFromName("Summary-Notes-9700-unit-1.pdf"), "Summary-Notes-9700-unit-1");
  assert.equal(sourceIdFromName("0620_syllabus.pdf"), "0620_syllabus");
});

test("PDF validation rejects the wrong file, size, duplicate, and limits", () => {
  assert.match(validatePdfFile({ name: "notes.txt", size: 10 }, sources()).message, /Only PDF/);
  assert.match(
    validatePdfFile({ name: "big.pdf", size: LIMITS.maxBytes + 1 }, sources()).message,
    /too large/,
  );
  assert.match(
    validatePdfFile({ name: "Summary-Notes-9700-unit-1.pdf", size: 10 }, sources()).message,
    /already/,
  );

  const eight = Array.from({ length: LIMITS.maxSources }, (_, index) => ({
    id: `s${index}`,
    name: `source-${index}.pdf`,
    size: 1000,
  }));
  assert.match(validatePdfFile({ name: "ninth.pdf", size: 10 }, eight).message, /Limit reached/);

  const bigSources = [{ id: "big", name: "big.pdf", size: LIMITS.maxTotalBytes - 10 }];
  assert.match(
    validatePdfFile({ name: "extra.pdf", size: 20 }, bigSources).message,
    /120 MB/,
  );
});

test("addSource mutates state and removeSource removes it", () => {
  const state = seedState();
  const result = addSource(state, { name: "new-notes.pdf", size: 2048 });
  assert.equal(result.ok, true);
  assert.equal(state.sources.length, 3);
  assert.equal(state.sources[2].name, "new-notes.pdf");
  removeSource(state, result.source.id);
  assert.equal(state.sources.length, 2);
});

test("createConversation reuses an empty chat and creates a new one after a message", () => {
  const state = seedState();
  state.conversations = [
    { id: "empty", title: "New conversation", createdAt: "", updatedAt: "", messages: [] },
  ];
  state.activeConversationId = "empty";
  const reused = createConversation(state);
  assert.equal(reused.id, "empty");

  reused.messages.push({ id: "m", role: "user", text: "hello", createdAt: "" });
  const created = createConversation(state);
  assert.notEqual(created.id, "empty");
  assert.equal(state.activeConversationId, created.id);
});

test("normaliseState resets usage on a new day and keeps a valid active chat", () => {
  const raw = seedState();
  raw.usage = { day: "2000-01-01", messagesToday: 42 };
  raw.activeConversationId = "missing";
  const state = normaliseState(raw);
  assert.equal(state.usage.messagesToday, 0);
  assert.equal(state.activeConversationId, state.conversations[0].id);
});

test("removeConversation selects another conversation", () => {
  const state = seedState();
  removeConversation(state, "c-demo-rer");
  assert.equal(state.conversations.length, 1);
  assert.equal(state.activeConversationId, "c-demo-fourier");
});
