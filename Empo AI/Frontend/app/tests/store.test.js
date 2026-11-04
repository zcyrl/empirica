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
  sourceKind,
  validatePdfFile,
  validateSourceFile,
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
  assert.equal(state.settings.mode, "light");
  assert.equal(state.settings.plan, "pro");
  assert.equal(LIMITS.maxBytes, 80 * 1024 * 1024);
  assert.equal(LIMITS.maxTotalBytes, 500 * 1024 * 1024);
});

test("appearance falls back to glass for old or invalid state", () => {
  const raw = seedState();
  delete raw.settings.theme;
  assert.equal(normaliseState(raw).settings.theme, "glass");
  raw.settings.theme = "neon";
  assert.equal(normaliseState(raw).settings.theme, "glass");
  raw.settings.theme = "material";
  assert.equal(normaliseState(raw).settings.theme, "material");
  raw.settings.theme = "dark";
  const migrated = normaliseState(raw);
  assert.equal(migrated.settings.theme, "glass");
  assert.equal(migrated.settings.mode, "dark");
  raw.settings = { theme: "glass", mode: "neon" };
  assert.equal(normaliseState(raw).settings.mode, "light");
});

test("source names become stable ids", () => {
  assert.equal(sourceIdFromName("Summary-Notes-9700-unit-1.pdf"), "Summary-Notes-9700-unit-1");
  assert.equal(sourceIdFromName("0620_syllabus.pdf"), "0620_syllabus");
  assert.equal(sourceIdFromName("cell-photo.PNG"), "cell-photo");
  assert.equal(sourceIdFromName("revision notes.md"), "revision-notes");
});

test("source validation accepts photos and notes, rejects executables", () => {
  assert.equal(sourceKind("cell-photo.jpg"), "image");
  assert.equal(sourceKind("revision.md"), "note");
  assert.equal(sourceKind("chapter.pdf"), "pdf");
  assert.equal(validateSourceFile({ name: "cell-photo.jpg", size: 2048 }, []).ok, true);
  assert.equal(validateSourceFile({ name: "revision.md", size: 512 }, []).ok, true);
  assert.match(
    validateSourceFile({ name: "setup.exe", size: 10 }, []).message,
    /Only PDF, image/,
  );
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
    /500 MB/,
  );
});

test("Pro limits accept 80 MB files and 500 MB total", () => {
  const eighty = 80 * 1024 * 1024;
  assert.equal(validatePdfFile({ name: "pro-large.pdf", size: eighty }, []).ok, true);
  assert.equal(
    validatePdfFile({ name: "pro-too-large.pdf", size: eighty + 1 }, []).ok,
    false,
  );
  const existing = [{ id: "a", name: "a.pdf", size: 420 * 1024 * 1024 }];
  assert.equal(
    validatePdfFile({ name: "b.pdf", size: 79 * 1024 * 1024 }, existing).ok,
    true,
  );
  assert.equal(
    validatePdfFile({ name: "c.pdf", size: 81 * 1024 * 1024 }, existing).ok,
    false,
  );
});

test("v2 migrates open-answer mode once, then respects the toggle", () => {
  const old = seedState();
  old.version = 1;
  old.settings.fallback = false;
  assert.equal(normaliseState(old).settings.fallback, true);

  const current = seedState();
  current.version = 2;
  current.settings.fallback = false;
  assert.equal(normaliseState(current).settings.fallback, false);
  assert.equal(seedState().settings.fallback, true);
});

test("marking verdicts, pages, and the explain prompt survive reloads", () => {
  const state = seedState();
  state.conversations[0].messages.push({
    id: "m-marking",
    role: "assistant",
    text: "Score: 1/2",
    createdAt: new Date().toISOString(),
    detectedAnswers: [
      { question: 1, choice: "B", verdict: "correct", correctAnswer: "B" },
      { question: 2, choice: "A", verdict: "incorrect", correctAnswer: "D" },
    ],
    markingUnreadable: [
      { question: 5, explanation: "the pen mark was unclear", action: "Enter the answer you circled for Q5." },
    ],
    markedPages: [2, 3],
    pageMessage: "Marked page 2.",
    askExplain: true,
  });
  const normalised = normaliseState(state);
  const message = normalised.conversations[0].messages.at(-1);
  assert.equal(message.detectedAnswers[0].verdict, "correct");
  assert.equal(message.detectedAnswers[1].correctAnswer, "D");
  assert.equal(message.markingUnreadable[0].question, 5);
  assert.deepEqual(message.markedPages, [2, 3]);
  assert.equal(message.pageMessage, "Marked page 2.");
  assert.equal(message.askExplain, true);
});

test("removing a source tombstones it, and re-adding clears the tombstone", () => {
  const state = seedState();
  state.removedSources = [];
  const added = addSource(state, { name: "notes.pdf", size: 2048 });
  removeSource(state, added.source.id);
  assert.ok(state.removedSources.includes("notes"));
  const again = addSource(state, { name: "notes.pdf", size: 2048 });
  assert.equal(again.ok, true);
  assert.ok(!state.removedSources.includes("notes"));
});

test("normaliseState preserves removed-source tombstones", () => {
  const raw = seedState();
  raw.removedSources = ["old-source", 42, null];
  assert.deepEqual(normaliseState(raw).removedSources, ["old-source"]);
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
