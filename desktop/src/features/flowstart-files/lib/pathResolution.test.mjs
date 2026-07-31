import assert from "node:assert/strict";
import test from "node:test";

import {
  baseNameOf,
  collapseToRelative,
  isHiddenPath,
  looksLikeFilePath,
  parentDirOf,
  resolveChipPath,
} from "./pathResolution.ts";

test("looksLikeFilePath accepts plain relative paths", () => {
  assert.equal(looksLikeFilePath("src/app.ts"), true);
  assert.equal(looksLikeFilePath("a/b/c/d.tsx"), true);
  assert.equal(looksLikeFilePath("docs/Design Notes.md"), true);
});

test("looksLikeFilePath rejects non-paths seen in chat", () => {
  // No slash at all — the overwhelming majority of inline code spans.
  assert.equal(looksLikeFilePath("useState"), false);
  assert.equal(looksLikeFilePath(""), false);
  // Whitespace before the first slash marks a command, not a path.
  assert.equal(looksLikeFilePath("git diff src/app"), false);
  assert.equal(looksLikeFilePath("npm run build"), false);
});

test("looksLikeFilePath rejects absolute paths, URLs and fragments", () => {
  // Absolute paths are collapseToRelative's job, not this gate's.
  assert.equal(looksLikeFilePath("/etc/passwd"), false);
  assert.equal(looksLikeFilePath("https://example.com/a"), false);
  assert.equal(looksLikeFilePath("src/app.ts?raw"), false);
  assert.equal(looksLikeFilePath("src/app.ts#L12"), false);
});

test("looksLikeFilePath rejects traversal and empty segments", () => {
  assert.equal(looksLikeFilePath("../secrets.txt"), false);
  assert.equal(looksLikeFilePath("src/../etc/hosts"), false);
  assert.equal(looksLikeFilePath("src//app.ts"), false);
  assert.equal(looksLikeFilePath("src/"), false);
  assert.equal(looksLikeFilePath("./app.ts"), false);
});

test("collapseToRelative returns relative paths unchanged", () => {
  assert.equal(collapseToRelative("src/app.ts", "/root/proj"), "src/app.ts");
  // No root needed for an already-relative path.
  assert.equal(collapseToRelative("src/app.ts", null), "src/app.ts");
});

test("collapseToRelative strips a matching root", () => {
  assert.equal(
    collapseToRelative("/root/proj/src/app.ts", "/root/proj"),
    "src/app.ts",
  );
  // A trailing slash on the root must not produce a leading slash.
  assert.equal(
    collapseToRelative("/root/proj/src/app.ts", "/root/proj/"),
    "src/app.ts",
  );
});

test("collapseToRelative rejects paths outside the root", () => {
  assert.equal(collapseToRelative("/etc/passwd", "/root/proj"), null);
  // A sibling sharing a name prefix must not be treated as inside the root.
  assert.equal(
    collapseToRelative("/root/proj-secrets/keys.txt", "/root/proj"),
    null,
  );
  // The root itself is a directory, not an openable file.
  assert.equal(collapseToRelative("/root/proj", "/root/proj"), null);
  // Absolute with no root to compare against.
  assert.equal(collapseToRelative("/root/proj/a.ts", null), null);
});

test("collapseToRelative rejects traversal surviving the strip", () => {
  // Strips to "../etc/hosts", which must never reach the filesystem layer.
  assert.equal(
    collapseToRelative("/root/proj/../etc/hosts", "/root/proj"),
    null,
  );
});

test("collapseToRelative rejects home-relative paths", () => {
  // `~` expansion is out of scope; it must not fall through as relative.
  assert.equal(collapseToRelative("~/proj/app.ts", "/root/proj"), null);
});

test("resolveChipPath combines both gates in order", () => {
  // Absolute-under-root is collapsed first, then shape-checked.
  assert.equal(
    resolveChipPath("/root/proj/src/app.ts", "/root/proj"),
    "src/app.ts",
  );
  assert.equal(resolveChipPath("src/app.ts", "/root/proj"), "src/app.ts");
  assert.equal(resolveChipPath("  src/app.ts  ", "/root/proj"), "src/app.ts");

  assert.equal(resolveChipPath("/etc/passwd", "/root/proj"), null);
  assert.equal(resolveChipPath("git status", "/root/proj"), null);
  assert.equal(resolveChipPath("useState", "/root/proj"), null);
  // A bare filename has no parent segment, so it stays inert.
  assert.equal(resolveChipPath("README.md", "/root/proj"), null);
  assert.equal(resolveChipPath("", "/root/proj"), null);
});

test("parentDirOf and baseNameOf split relative paths", () => {
  assert.equal(parentDirOf("src/ui/App.tsx"), "src/ui");
  assert.equal(parentDirOf("README.md"), "");
  assert.equal(baseNameOf("src/ui/App.tsx"), "App.tsx");
  assert.equal(baseNameOf("README.md"), "README.md");
});

test("isHiddenPath detects a dot on any segment", () => {
  assert.equal(isHiddenPath(".env"), true);
  assert.equal(isHiddenPath("src/.hidden/app.ts"), true);
  assert.equal(isHiddenPath("src/app.ts"), false);
});
