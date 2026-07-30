import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFlatFileRows,
  filterDirEntries,
  sortDirEntries,
} from "./fileSorting.ts";

function dir(name, opts = {}) {
  return {
    kind: "dir",
    modifiedMs: opts.modifiedMs ?? null,
    name,
    relPath: opts.relPath ?? name,
    sizeBytes: null,
  };
}

function file(name, opts = {}) {
  return {
    kind: "file",
    modifiedMs: opts.modifiedMs ?? null,
    name,
    relPath: opts.relPath ?? name,
    sizeBytes: opts.sizeBytes ?? null,
  };
}

test("sortDirEntries puts directories before files under every sort mode", () => {
  const entries = [file("b.txt"), dir("a-dir"), file("a.txt"), dir("z-dir")];

  for (const sort of ["name", "size", "modified"]) {
    const sorted = sortDirEntries(entries, sort);
    assert.deepEqual(
      sorted.map((e) => e.kind),
      ["dir", "dir", "file", "file"],
      `expected dirs first under sort=${sort}`,
    );
  }
});

test("sortDirEntries name sort is case-insensitive ascending", () => {
  const entries = [file("Banana"), file("apple"), file("Cherry")];
  const sorted = sortDirEntries(entries, "name");
  assert.deepEqual(
    sorted.map((e) => e.name),
    ["apple", "Banana", "Cherry"],
  );
});

test("sortDirEntries size sort is descending with null sizes last", () => {
  const entries = [
    file("small", { sizeBytes: 10 }),
    file("no-size", { sizeBytes: null }),
    file("large", { sizeBytes: 1000 }),
    file("medium", { sizeBytes: 100 }),
  ];
  const sorted = sortDirEntries(entries, "size");
  assert.deepEqual(
    sorted.map((e) => e.name),
    ["large", "medium", "small", "no-size"],
  );
});

test("sortDirEntries modified sort is newest-first with null timestamps last", () => {
  const entries = [
    file("old", { modifiedMs: 100 }),
    file("unknown", { modifiedMs: null }),
    file("new", { modifiedMs: 300 }),
    file("mid", { modifiedMs: 200 }),
  ];
  const sorted = sortDirEntries(entries, "modified");
  assert.deepEqual(
    sorted.map((e) => e.name),
    ["new", "mid", "old", "unknown"],
  );
});

test("sortDirEntries ties fall back to case-insensitive name", () => {
  const sizeTied = [
    file("Zebra", { sizeBytes: 50 }),
    file("apple", { sizeBytes: 50 }),
  ];
  assert.deepEqual(
    sortDirEntries(sizeTied, "size").map((e) => e.name),
    ["apple", "Zebra"],
  );

  const modifiedTied = [
    file("Zebra", { modifiedMs: 500 }),
    file("apple", { modifiedMs: 500 }),
  ];
  assert.deepEqual(
    sortDirEntries(modifiedTied, "modified").map((e) => e.name),
    ["apple", "Zebra"],
  );

  // Both null: still resolves via name, not arbitrary input order.
  const bothNullSize = [file("Zebra"), file("apple")];
  assert.deepEqual(
    sortDirEntries(bothNullSize, "size").map((e) => e.name),
    ["apple", "Zebra"],
  );
});

test("sortDirEntries directories also order by name/size/modified among themselves", () => {
  const dirs = [
    dir("zeta", { modifiedMs: 100 }),
    dir("alpha", { modifiedMs: 300 }),
  ];
  assert.deepEqual(
    sortDirEntries(dirs, "modified").map((e) => e.name),
    ["alpha", "zeta"],
  );
  // Directories have no size, so a size sort falls back to name for them.
  assert.deepEqual(
    sortDirEntries(dirs, "size").map((e) => e.name),
    ["alpha", "zeta"],
  );
});

test("buildFlatFileRows orders by the full relPath it renders, not the raw basename", () => {
  // Regression for FlatFileList: it renders entry.relPath as the label, so
  // the rows it gets back must be ordered by that same string. These two
  // entries are deliberately basename-ascending but relPath-descending —
  // sorting the raw entries by name (basename) and relabeling to relPath
  // *afterward* would return them in the wrong order ("zzz/apple.txt" before
  // "aaa/banana.txt"); only relabeling *before* sorting gets this right.
  // Confirmed this fails against that sort-then-relabel implementation
  // before accepting it (see the fix report).
  const entries = [
    file("apple.txt", { relPath: "zzz/apple.txt" }),
    file("banana.txt", { relPath: "aaa/banana.txt" }),
  ];
  const rows = buildFlatFileRows(entries, "name");
  assert.deepEqual(
    rows.map((e) => e.name),
    ["aaa/banana.txt", "zzz/apple.txt"],
  );
  // The row's name *is* its relPath — this is what FlatFileList renders.
  assert.deepEqual(
    rows.map((e) => e.relPath),
    ["aaa/banana.txt", "zzz/apple.txt"],
  );
});

test("buildFlatFileRows still respects size and modified sort modes", () => {
  const entries = [
    file("a", { relPath: "dir/a", sizeBytes: 10 }),
    file("b", { relPath: "dir/b", sizeBytes: 1000 }),
  ];
  assert.deepEqual(
    buildFlatFileRows(entries, "size").map((e) => e.relPath),
    ["dir/b", "dir/a"],
  );
});

test("sortDirEntries does not mutate its input", () => {
  const entries = [file("b"), file("a")];
  const original = [...entries];
  sortDirEntries(entries, "name");
  assert.deepEqual(entries, original);
});

test("filterDirEntries drops dot-prefixed entries unless showHidden", () => {
  const entries = [file("visible.txt"), file(".hidden"), dir(".git")];

  assert.deepEqual(
    filterDirEntries(entries, { query: "", showHidden: false }).map(
      (e) => e.name,
    ),
    ["visible.txt"],
  );
  assert.deepEqual(
    filterDirEntries(entries, { query: "", showHidden: true }).map(
      (e) => e.name,
    ),
    ["visible.txt", ".hidden", ".git"],
  );
});

test("filterDirEntries treats a nested hidden segment as hidden", () => {
  const entries = [
    file("secret", { relPath: ".config/secret" }),
    file("normal", { relPath: "src/normal" }),
  ];
  assert.deepEqual(
    filterDirEntries(entries, { query: "", showHidden: false }).map(
      (e) => e.name,
    ),
    ["normal"],
  );
});

test("filterDirEntries empty query is a passthrough", () => {
  const entries = [file("a.txt"), file("b.txt")];
  assert.deepEqual(
    filterDirEntries(entries, { query: "", showHidden: false }),
    entries,
  );
});

test("filterDirEntries query substring-matches name case-insensitively", () => {
  const entries = [file("Report.md"), file("report-final.md"), file("other")];
  assert.deepEqual(
    filterDirEntries(entries, { query: "REPORT", showHidden: false }).map(
      (e) => e.name,
    ),
    ["Report.md", "report-final.md"],
  );
});

test("filterDirEntries query and hidden filter combine", () => {
  const entries = [
    file(".report-secret"),
    file("report.md"),
    file("readme.md"),
  ];
  assert.deepEqual(
    filterDirEntries(entries, { query: "report", showHidden: false }).map(
      (e) => e.name,
    ),
    ["report.md"],
  );
});
