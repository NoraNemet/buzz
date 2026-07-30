import assert from "node:assert/strict";
import test from "node:test";

import { resolveChipEligibility } from "./chipEligibility.ts";

const BASE = {
  channelId: "ch1",
  exists: true,
  relPath: "src/app.ts",
  root: "/root/proj",
};

test("resolveChipEligibility accepts a fully resolved candidate", () => {
  assert.deepEqual(resolveChipEligibility(BASE), {
    channelId: "ch1",
    eligible: true,
    relPath: "src/app.ts",
  });
});

test("resolveChipEligibility rejects a missing channel id", () => {
  assert.deepEqual(resolveChipEligibility({ ...BASE, channelId: undefined }), {
    eligible: false,
  });
  assert.deepEqual(resolveChipEligibility({ ...BASE, channelId: null }), {
    eligible: false,
  });
});

test("resolveChipEligibility rejects an unbound root", () => {
  assert.deepEqual(resolveChipEligibility({ ...BASE, root: null }), {
    eligible: false,
  });
});

test("resolveChipEligibility rejects a path that did not resolve", () => {
  assert.deepEqual(resolveChipEligibility({ ...BASE, relPath: null }), {
    eligible: false,
  });
});

test("resolveChipEligibility rejects an unsettled or negative existence probe", () => {
  // Not yet probed — must stay inert rather than assume a positive result.
  assert.deepEqual(resolveChipEligibility({ ...BASE, exists: undefined }), {
    eligible: false,
  });
  // Probed and confirmed absent.
  assert.deepEqual(resolveChipEligibility({ ...BASE, exists: false }), {
    eligible: false,
  });
});
