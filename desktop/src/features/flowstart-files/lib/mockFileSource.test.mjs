import assert from "node:assert/strict";
import test from "node:test";

import { MockFileSource, parseMockFileSeed } from "./mockFileSource.ts";

const BINDING = { kind: "local", path: "/root/proj" };

const SEED = {
  emptyDirs: ["docs/empty"],
  files: {
    "README.md": "# Title",
    "src/app.ts": "export const a = 1;",
    "src/ui/Panel.tsx": "export function Panel() {}",
  },
  root: "/root/proj",
};

test("intermediate directories are inferred from file paths", async () => {
  const source = new MockFileSource(SEED);

  // Neither "src" nor "src/ui" appears as a seed key.
  const root = await source.listDir(BINDING, "");
  assert.deepEqual(
    root.map((entry) => entry.name),
    ["docs", "src", "README.md"],
  );
  assert.deepEqual(
    root.map((entry) => entry.kind),
    ["dir", "dir", "file"],
  );
});

test("listings are scoped to immediate children", async () => {
  const source = new MockFileSource(SEED);

  const src = await source.listDir(BINDING, "src");
  assert.deepEqual(
    src.map((entry) => entry.relPath),
    ["src/ui", "src/app.ts"],
  );

  const ui = await source.listDir(BINDING, "src/ui");
  assert.deepEqual(
    ui.map((entry) => entry.relPath),
    ["src/ui/Panel.tsx"],
  );
});

test("an explicitly empty directory lists as empty, not missing", async () => {
  const source = new MockFileSource(SEED);
  assert.deepEqual(await source.listDir(BINDING, "docs/empty"), []);
});

test("listing a path that is not a directory fails", async () => {
  const source = new MockFileSource(SEED);
  await assert.rejects(() => source.listDir(BINDING, "nope"));
  await assert.rejects(() => source.listDir(BINDING, "README.md"));
});

test("directories sort before files, case-insensitively", async () => {
  const source = new MockFileSource({
    files: { "Beta.ts": "", "alpha.ts": "", "zed/x.ts": "" },
    root: "/root/proj",
  });

  // Mirrors the Rust source's ordering so specs see one stable order.
  assert.deepEqual(
    (await source.listDir(BINDING, "")).map((entry) => entry.name),
    ["zed", "alpha.ts", "Beta.ts"],
  );
});

test("reading a file returns its contents and inferred type", async () => {
  const source = new MockFileSource(SEED);

  const file = await source.readFile(BINDING, "src/app.ts");
  assert.equal(file.content, "export const a = 1;");
  assert.equal(file.encoding, "utf-8");
  assert.equal(file.truncated, false);
  assert.equal(file.bytes, "export const a = 1;".length);
  assert.equal(file.contentType, "text/plain");

  assert.equal(
    (await source.readFile(BINDING, "README.md")).contentType,
    "text/markdown",
  );
});

test("reading a missing file fails", async () => {
  const source = new MockFileSource(SEED);
  await assert.rejects(() => source.readFile(BINDING, "gone.ts"));
});

test("stat distinguishes files, directories and absences", async () => {
  const source = new MockFileSource(SEED);

  assert.deepEqual(await source.stat(BINDING, "src/app.ts"), {
    exists: true,
    kind: "file",
    modifiedMs: null,
    sizeBytes: "export const a = 1;".length,
  });
  assert.equal((await source.stat(BINDING, "src")).kind, "dir");
  assert.deepEqual(await source.stat(BINDING, "gone.ts"), {
    exists: false,
    kind: null,
    modifiedMs: null,
    sizeBytes: null,
  });
});

test("a non-local binding is refused", async () => {
  const source = new MockFileSource(SEED);
  const remote = { host: "workstation", kind: "tailscale", path: "/root/proj" };

  // Every v1 source is local; the union must fail loudly rather than silently
  // treating a remote path as a local one.
  await assert.rejects(() => source.listDir(remote, ""), /not supported yet/);
  await assert.rejects(() => source.stat(remote, "a.ts"), /not supported yet/);
});

test("pickFolder returns the seeded root", async () => {
  const source = new MockFileSource(SEED);
  assert.deepEqual(await source.pickFolder(), {
    kind: "local",
    path: "/root/proj",
  });
});

test("parseMockFileSeed rejects unusable seeds", () => {
  assert.equal(parseMockFileSeed(null), null);
  assert.equal(parseMockFileSeed("nope"), null);
  assert.equal(parseMockFileSeed({ files: {} }), null);
  assert.equal(parseMockFileSeed({ root: "/a" }), null);
  assert.equal(parseMockFileSeed({ files: {}, root: "" }), null);
});

test("parseMockFileSeed drops non-string entries", () => {
  const seed = parseMockFileSeed({
    emptyDirs: ["docs", 7],
    files: { "a.ts": "x", "b.ts": 42 },
    root: "/root/proj",
  });

  assert.deepEqual(seed.files, { "a.ts": "x" });
  assert.deepEqual(seed.emptyDirs, ["docs"]);
});
