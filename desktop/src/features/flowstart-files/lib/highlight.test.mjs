import assert from "node:assert/strict";
import test from "node:test";

import { languageForPath } from "./highlight.ts";

// `highlightFile` drives a real Shiki WASM highlighter via
// `getSingletonHighlighter` and is not exercised here — this suite has no
// browser WASM context to run it in. Only the pure extension-mapping logic
// is covered.

test("languageForPath maps known extensions", () => {
  assert.equal(languageForPath("src/app.ts"), "typescript");
  assert.equal(languageForPath("src/App.tsx"), "tsx");
  assert.equal(languageForPath("scripts/build.js"), "javascript");
  assert.equal(languageForPath("src/Widget.jsx"), "jsx");
  assert.equal(languageForPath("src/main.rs"), "rust");
  assert.equal(languageForPath("tool.py"), "python");
  assert.equal(languageForPath("cmd/main.go"), "go");
  assert.equal(languageForPath("package.json"), "json");
  assert.equal(languageForPath("README.md"), "markdown");
  assert.equal(languageForPath("styles/app.css"), "css");
  assert.equal(languageForPath("index.html"), "html");
  assert.equal(languageForPath("run.sh"), "bash");
  assert.equal(languageForPath("Cargo.toml"), "toml");
  assert.equal(languageForPath("ci.yaml"), "yaml");
  assert.equal(languageForPath("ci.yml"), "yaml");
  assert.equal(languageForPath("query.sql"), "sql");
});

test("languageForPath is case-insensitive on the extension", () => {
  assert.equal(languageForPath("README.MD"), "markdown");
  assert.equal(languageForPath("main.RS"), "rust");
});

test("languageForPath falls back to text for unknown or missing extensions", () => {
  assert.equal(languageForPath("Makefile"), "text");
  assert.equal(languageForPath("LICENSE"), "text");
  assert.equal(languageForPath("notes.xyz"), "text");
  assert.equal(languageForPath(".gitignore"), "text");
});

test("languageForPath uses the final extension of a multi-dot name", () => {
  assert.equal(languageForPath("src/app.test.ts"), "typescript");
  assert.equal(languageForPath("archive.tar.gz"), "text");
});

test("languageForPath resolves the extension from a nested relative path", () => {
  assert.equal(languageForPath("a/b/c/d.py"), "python");
});
