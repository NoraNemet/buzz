import assert from "node:assert/strict";
import test from "node:test";

import {
  findMatchingLines,
  nextMatchIndex,
  previousMatchIndex,
} from "./fileViewerSearch.ts";

const LINES = [
  'import React from "react";',
  "",
  "export function App() {",
  "  return null;",
  "}",
];

test("findMatchingLines finds every matching line", () => {
  assert.deepEqual(findMatchingLines(LINES, "return"), [3]);
  assert.deepEqual(findMatchingLines(LINES, "e"), [0, 2, 3]);
});

test("findMatchingLines is case-insensitive", () => {
  assert.deepEqual(findMatchingLines(LINES, "REACT"), [0]);
  assert.deepEqual(findMatchingLines(LINES, "Export"), [2]);
});

test("findMatchingLines returns nothing for an empty or unmatched query", () => {
  assert.deepEqual(findMatchingLines(LINES, ""), []);
  assert.deepEqual(findMatchingLines(LINES, "   "), []);
  assert.deepEqual(findMatchingLines(LINES, "nonexistent"), []);
});

test("nextMatchIndex steps forward through matches", () => {
  assert.equal(nextMatchIndex(3, 0), 1);
  assert.equal(nextMatchIndex(3, 1), 2);
});

test("nextMatchIndex wraps from the last match back to the first", () => {
  assert.equal(nextMatchIndex(3, 2), 0);
});

test("previousMatchIndex steps backward through matches", () => {
  assert.equal(previousMatchIndex(3, 2), 1);
  assert.equal(previousMatchIndex(3, 1), 0);
});

test("previousMatchIndex wraps from the first match to the last", () => {
  assert.equal(previousMatchIndex(3, 0), 2);
});

test("both step functions return -1 when there are no matches", () => {
  assert.equal(nextMatchIndex(0, -1), -1);
  assert.equal(previousMatchIndex(0, -1), -1);
});
