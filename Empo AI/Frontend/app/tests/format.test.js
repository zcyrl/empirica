import test from "node:test";
import assert from "node:assert/strict";

import {
  estimateTokens,
  formatCount,
  formatRelative,
  formatSize,
  greetingFor,
  stripPdf,
  titleFromText,
} from "../js/format.js";

test("greeting follows the time of day", () => {
  assert.equal(greetingFor(8), "Good morning.");
  assert.equal(greetingFor(12), "Good afternoon.");
  assert.equal(greetingFor(17), "Good afternoon.");
  assert.equal(greetingFor(18), "Good evening.");
});

test("titles are cleaned and truncated", () => {
  assert.equal(titleFromText("  Give   me practice questions  "), "Give me practice questions");
  const long = titleFromText("a".repeat(80), 30);
  assert.equal(long.length, 30);
  assert.ok(long.endsWith("…"));
  assert.equal(titleFromText(""), "New conversation");
});

test("sizes and counts read naturally", () => {
  assert.equal(formatSize(1024), "1 KB");
  assert.equal(formatSize(1708709), "1.6 MB");
  assert.equal(formatCount(1, "PDF"), "1 PDF");
  assert.equal(formatCount(2, "PDF"), "2 PDFs");
  assert.equal(stripPdf("Summary-Notes-9700-unit-1.pdf"), "Summary-Notes-9700-unit-1");
  assert.ok(estimateTokens("one two three four") >= 1);
});

test("relative times distinguish today and yesterday", () => {
  const now = new Date("2026-11-03T12:00:00");
  const sixMinutesAgo = new Date(now.getTime() - 6 * 60 * 1000).toISOString();
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const yesterday = new Date(now.getTime() - 30 * 60 * 60 * 1000).toISOString();
  assert.equal(formatRelative(sixMinutesAgo, now), "6 min ago");
  assert.equal(formatRelative(twoHoursAgo, now), "2 hours ago");
  assert.equal(formatRelative(yesterday, now), "Yesterday");
});
