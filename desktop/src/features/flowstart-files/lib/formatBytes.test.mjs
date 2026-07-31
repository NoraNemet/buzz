import assert from "node:assert/strict";
import test from "node:test";

import { formatBytes } from "./formatBytes.ts";

test("formatBytes renders sub-kilobyte sizes without a decimal", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1023), "1023 B");
});

test("formatBytes steps through units", () => {
  assert.equal(formatBytes(1024), "1 KB");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(1024 * 1024), "1 MB");
  assert.equal(formatBytes(1024 * 1024 * 1024), "1 GB");
});

test("formatBytes drops the decimal once three digits are shown", () => {
  // "512 KB" reads better than "512.0 KB" at the same precision.
  assert.equal(formatBytes(512 * 1024), "512 KB");
});

test("formatBytes renders missing or invalid sizes as an em dash", () => {
  assert.equal(formatBytes(null), "—");
  assert.equal(formatBytes(undefined), "—");
  assert.equal(formatBytes(Number.NaN), "—");
  assert.equal(formatBytes(-1), "—");
});
