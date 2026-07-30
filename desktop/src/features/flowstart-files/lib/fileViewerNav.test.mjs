import assert from "node:assert/strict";
import test from "node:test";

import {
  absolutePathFor,
  resolveAbsolutePath,
  resolveLocalRoot,
  siblingNavigation,
} from "./fileViewerNav.ts";

test("siblingNavigation finds neighbors in the middle of the list", () => {
  const siblings = ["a.ts", "b.ts", "c.ts"];
  assert.deepEqual(siblingNavigation(siblings, "b.ts"), {
    nextPath: "c.ts",
    prevPath: "a.ts",
  });
});

test("siblingNavigation disables prev at the first entry", () => {
  const siblings = ["a.ts", "b.ts"];
  assert.deepEqual(siblingNavigation(siblings, "a.ts"), {
    nextPath: "b.ts",
    prevPath: null,
  });
});

test("siblingNavigation disables next at the last entry", () => {
  const siblings = ["a.ts", "b.ts"];
  assert.deepEqual(siblingNavigation(siblings, "b.ts"), {
    nextPath: null,
    prevPath: "a.ts",
  });
});

test("siblingNavigation disables both directions for a single-entry list", () => {
  assert.deepEqual(siblingNavigation(["a.ts"], "a.ts"), {
    nextPath: null,
    prevPath: null,
  });
});

test("siblingNavigation disables both directions when the path is absent", () => {
  // A chip resolved against a different channel's listing lands here rather
  // than at a guessed position.
  const siblings = ["a.ts", "b.ts"];
  assert.deepEqual(siblingNavigation(siblings, "elsewhere.ts"), {
    nextPath: null,
    prevPath: null,
  });
});

test("absolutePathFor joins a root without a trailing slash", () => {
  assert.equal(
    absolutePathFor("/Users/me/project", "src/app.ts"),
    "/Users/me/project/src/app.ts",
  );
});

test("absolutePathFor strips a trailing slash before joining", () => {
  assert.equal(
    absolutePathFor("/Users/me/project/", "src/app.ts"),
    "/Users/me/project/src/app.ts",
  );
});

test("absolutePathFor returns the bare root when relPath is empty", () => {
  assert.equal(absolutePathFor("/Users/me/project/", ""), "/Users/me/project");
});

test("resolveLocalRoot returns the path for a local binding", () => {
  assert.equal(
    resolveLocalRoot({ kind: "local", path: "/Users/me/project" }),
    "/Users/me/project",
  );
});

test("resolveLocalRoot returns null for a binding with no local root", () => {
  assert.equal(
    resolveLocalRoot({ host: "box", kind: "tailscale", path: "/srv" }),
    null,
  );
});

test("resolveAbsolutePath composes root resolution and joining for a local binding", () => {
  assert.equal(
    resolveAbsolutePath(
      { kind: "local", path: "/Users/me/project" },
      "src/app.ts",
    ),
    "/Users/me/project/src/app.ts",
  );
});

test("resolveAbsolutePath returns null for a binding with no local root", () => {
  assert.equal(
    resolveAbsolutePath(
      { host: "box", kind: "tailscale", path: "/srv" },
      "src/app.ts",
    ),
    null,
  );
});
