import test from "node:test";
import assert from "node:assert/strict";
import {
  redactKey,
  askDirect,
  __setFetchForTests,
} from "../js/direct-ai.js";

const chunks = [
  {
    id: "0620_syllabus:12.5",
    source_id: "0620_syllabus",
    source_file: "0620_syllabus.pdf",
    section: "12.5",
    section_title: "Identification of ions and gases",
    page_start: 38,
    page_end: 39,
    text: "Hydrogen is tested with a lighted splint. It burns with a squeaky pop.",
    raw_text: "Hydrogen is tested with a lighted splint.",
    levels: ["core"],
    level_text: {},
    level_tagging: "reliable",
  },
  {
    id: "0620_syllabus:4.1",
    source_id: "0620_syllabus",
    source_file: "0620_syllabus.pdf",
    section: "4.1",
    section_title: "Electrolysis",
    page_start: 16,
    page_end: 16,
    text: "Electrolysis is the decomposition of an ionic compound by electricity.",
    raw_text: "Electrolysis is the decomposition of an ionic compound by electricity.",
    levels: ["core"],
    level_text: {},
    level_tagging: "reliable",
  },
  {
    id: "0620_syllabus:2.3",
    source_id: "0620_syllabus",
    source_file: "0620_syllabus.pdf",
    section: "2.3",
    section_title: "Isotopes",
    page_start: 13,
    page_end: 13,
    text: "Isotopes are atoms of the same element with different numbers of neutrons.",
    raw_text: "Isotopes are atoms of the same element with different numbers of neutrons.",
    levels: ["core"],
    level_text: {},
    level_tagging: "reliable",
  },
];

const settings = {
  baseUrl: "https://example.test/v1",
  model: "test-model",
  apiKey: "test-key-abc123",
};

function mockFetchOnce(responses) {
  let calls = 0;
  const fn = async () => {
    const r = responses[Math.min(calls, responses.length - 1)];
    calls += 1;
    return r;
  };
  fn.calls = () => calls;
  return fn;
}

function jsonResp(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => obj,
    text: async () => JSON.stringify(obj),
  };
}

test("redactKey removes key", () => {
  assert.equal(redactKey("oops test-key-abc123 here", "test-key-abc123"), "oops [REDACTED] here");
});

test("askDirect needs a key", async () => {
  const r = await askDirect("What is the test for hydrogen?", {
    chunks,
    settings: { ...settings, apiKey: "" },
    fetchFn: mockFetchOnce([]),
  });
  assert.match(r.error, /Settings/i);
});

test("401 maps to bad key without leaking key", async () => {
  const fetchFn = mockFetchOnce([{ ok: false, status: 401, text: async () => "bad test-key-abc123" }]);
  const r = await askDirect("What is the test for hydrogen?", { chunks, settings, fetchFn });
  assert.match(r.error, /rejected|bad key/i);
  assert.doesNotMatch(r.error, /test-key-abc123/);
});

test("429 maps to rate limit", async () => {
  const fetchFn = mockFetchOnce([{ ok: false, status: 429, text: async () => "slow down" }]);
  const r = await askDirect("What is the test for hydrogen?", { chunks, settings, fetchFn });
  assert.match(r.error, /Rate limit/i);
});

test("empty content retries once", async () => {
  const empty = jsonResp({ choices: [{ message: { content: "" } }] });
  const good = jsonResp({
    choices: [{ message: { content: "Hydrogen burns with a squeaky pop. [Section 12.5, p. 38]" } }],
    usage: { prompt_tokens: 10, completion_tokens: 12 },
  });
  const fetchFn = mockFetchOnce([empty, good]);
  const r = await askDirect("What is the test for hydrogen?", { chunks, settings, fetchFn });
  assert.equal(fetchFn.calls(), 2);
  assert.ok(r.text.includes("squeaky pop"));
});
