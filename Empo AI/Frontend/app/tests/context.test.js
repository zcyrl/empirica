import test from "node:test";
import assert from "node:assert/strict";

import {
  conversationHistory,
  conversationPageContext,
  explicitPageFromText,
  isMarkingRequest,
  resolveMarkingPage,
} from "../js/context.js";

test("conversation history keeps the most recent bounded window", () => {
  const messages = Array.from({ length: 20 }, (_, index) => ({
    role: index % 2 ? "assistant" : "user",
    text: `message ${index}`,
  }));
  const history = conversationHistory(messages, 4);
  assert.deepEqual(
    history.map((item) => item.content),
    ["message 16", "message 17", "message 18", "message 19"],
  );
  assert.equal(history[0].role, "user");
  assert.equal(history[1].role, "assistant");
});

test("conversation history caps very long turns and ignores empty text", () => {
  const history = conversationHistory([
    { role: "user", text: "x".repeat(25000) },
    { role: "assistant", text: "   " },
    { role: "assistant", text: "visible" },
  ]);
  assert.equal(history.length, 2);
  assert.equal(history[0].content.length, 20000);
  assert.equal(history[1].content, "visible");
});

test("page context comes from the latest assistant figures and citations", () => {
  const context = conversationPageContext([
    {
      role: "assistant",
      citations: [{ source: "0620_syllabus", page: 38 }],
      figures: [],
    },
    { role: "user", text: "What about this?" },
    {
      role: "assistant",
      citations: [{ source: "qp", page: 4 }],
      figures: [{ source: "qp", page: 2 }],
    },
  ]);
  assert.equal(context.page, 2);
  assert.deepEqual(context.pages, [2, 4]);
  assert.deepEqual(context.sourceIds, ["qp"]);
});

test("page context remembers pages that were just marked", () => {
  const context = conversationPageContext([
    {
      role: "assistant",
      citations: [],
      figures: [],
      markedPages: [2, 3],
      detectedAnswers: [{ question: 1, choice: "B", page: 2 }],
    },
  ]);
  assert.equal(context.page, 2);
  assert.deepEqual(context.pages, [2, 3]);
});

test("page context stays empty when nothing was cited or shown", () => {
  assert.deepEqual(conversationPageContext([{ role: "assistant", text: "Hi" }]), {
    page: 0,
    pages: [],
    sourceIds: [],
  });
});

test("marking intent recognises the exact follow-up phrasing", () => {
  assert.equal(isMarkingRequest("mark page number 1 its already solved"), true);
  assert.equal(isMarkingRequest("can you check my answers?"), true);
  assert.equal(isMarkingRequest("mark it"), true);
  assert.equal(isMarkingRequest("what is marking?"), false);
  assert.equal(isMarkingRequest("explain the cell cycle"), false);
});

test("explicit page forms are recognised", () => {
  assert.equal(explicitPageFromText("mark page number 1"), 1);
  assert.equal(explicitPageFromText("mark page 12"), 12);
  assert.equal(explicitPageFromText("check p. 3"), 3);
  assert.equal(explicitPageFromText("grade p1"), 1);
  assert.equal(explicitPageFromText("mark the paper"), 0);
});

test("a deictic marking request uses the page shown earlier", () => {
  const context = { page: 27, pages: [27], sourceIds: ["qp"] };
  assert.equal(resolveMarkingPage("mark it, it is already solved", context), 27);
  assert.equal(resolveMarkingPage("mark this page", context), 27);
  assert.equal(resolveMarkingPage("mark page number 1", context), 1);
  assert.equal(resolveMarkingPage("mark the whole paper", context), 0);
});
