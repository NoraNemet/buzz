import assert from "node:assert/strict";
import test from "node:test";

import { describeViewerLimits, MAX_VIEWER_LINES } from "./fileViewerLimits.ts";

test("a fully-rendered file gets no banner", () => {
  assert.equal(describeViewerLimits({ capped: false, truncated: false }), null);
});

test("a byte-truncated file names only the byte ceiling", () => {
  assert.equal(
    describeViewerLimits({ capped: false, truncated: true }),
    "Showing the first 2 MB of this file.",
  );
});

test("a line-capped file names only the line ceiling", () => {
  assert.equal(
    describeViewerLimits({ capped: true, truncated: false }),
    "Showing the first 5,000 lines of this file.",
  );
});

test("both limits compose into one sentence", () => {
  assert.equal(
    describeViewerLimits({ capped: true, truncated: true }),
    "Showing the first 5,000 lines of the first 2 MB of this file.",
  );
});

test("the rendered-row budget matches the highlighter's ceiling", () => {
  assert.equal(MAX_VIEWER_LINES, 5000);
});
