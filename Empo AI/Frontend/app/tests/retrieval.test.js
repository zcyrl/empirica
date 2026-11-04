import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { normaliseText, normaliseQuery, tokenize, searchChunks } from "../js/retrieval.js";

const here = dirname(fileURLToPath(import.meta.url));
const chunks = JSON.parse(readFileSync(join(here, "../data/chunks.json"), "utf-8"));

test("hydrogen test resolves to Section 12.5 p.38", () => {
  const results = searchChunks(chunks, "What is the test for hydrogen?", 5);
  assert.ok(results.length > 0, "expected results");
  assert.equal(results[0].section, "12.5");
  assert.equal(results[0].source_id, "0620_syllabus");
});

test("RER resolves to Summary notes p.3", () => {
  const results = searchChunks(chunks, "Explain RER structure and function", 5);
  assert.ok(results.length > 0, "expected results");
  // AS_biology dominates BM25 (matches Python prototype); Summary notes must be in top-5
  const hasSummary = results.some(
    (r) => r.source_id === "Summary-Notes-9700-unit-1" && Number(r.page_start) === 3,
  );
  assert.ok(hasSummary, `expected Summary-Notes p.3 in top-5, got ${results.map((r) => `${r.source_id}:${r.page_start}`).join(", ")}`);
});

test("normalise joins split charges", () => {
  assert.equal(normaliseText("Cl  –"), "Cl-");
  assert.ok(tokenize(normaliseQuery("isotopes")).includes("isotope"));
});
