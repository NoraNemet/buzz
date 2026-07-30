import assert from "node:assert/strict";
import test from "node:test";

import {
  clearFilesPaneSelection,
  closeFilesPane,
  openFileInPane,
  openFilesPane,
  resetChannelFilesPane,
  selectChannelFilesPane,
  toggleFilesPane,
} from "./useChannelFilesPane.ts";

const CHANNEL = "chan-1";
const OTHER = "chan-2";

test("the pane starts closed with no selection", () => {
  resetChannelFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: null,
    open: false,
  });
});

test("toggle opens and closes", () => {
  resetChannelFilesPane();

  toggleFilesPane();
  assert.equal(selectChannelFilesPane(CHANNEL).open, true);

  toggleFilesPane();
  assert.equal(selectChannelFilesPane(CHANNEL).open, false);
});

test("a chip click opens the pane on its file", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: "src/app.ts",
    open: true,
  });
});

test("a selection does not leak into another channel", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  // A relative path is meaningless under a different root, so the other
  // channel sees an open pane on its own listing.
  assert.deepEqual(selectChannelFilesPane(OTHER), {
    activeFile: null,
    open: true,
  });
  // And the original channel still has its file when switched back to.
  assert.equal(selectChannelFilesPane(CHANNEL).activeFile, "src/app.ts");
});

test("reopening the pane keeps the current selection", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");
  openFilesPane();

  assert.equal(selectChannelFilesPane(CHANNEL).activeFile, "src/app.ts");
});

test("closing clears the selection so the pane reopens on the listing", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  closeFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: null,
    open: false,
  });

  openFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: null,
    open: true,
  });
});

test("clearing the selection keeps the pane open", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  clearFilesPaneSelection();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: null,
    open: true,
  });
});

test("selecting a second file replaces the first", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");
  openFileInPane(CHANNEL, "src/ui/Panel.tsx");

  assert.equal(selectChannelFilesPane(CHANNEL).activeFile, "src/ui/Panel.tsx");
});

test("a chip in another channel retargets the pane", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");
  openFileInPane(OTHER, "README.md");

  assert.equal(selectChannelFilesPane(OTHER).activeFile, "README.md");
  assert.equal(selectChannelFilesPane(CHANNEL).activeFile, null);
});

test("reset returns the store to closed", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  resetChannelFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), {
    activeFile: null,
    open: false,
  });
});

test("no-op transitions leave state untouched", () => {
  resetChannelFilesPane();
  const closed = selectChannelFilesPane(CHANNEL);

  // Each of these guards against a redundant notify, which would re-render
  // every subscriber for nothing.
  closeFilesPane();
  clearFilesPaneSelection();
  resetChannelFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), closed);

  openFilesPane();
  const opened = selectChannelFilesPane(CHANNEL);
  openFilesPane();
  assert.deepEqual(selectChannelFilesPane(CHANNEL), opened);
});

test("a null channel id never shows a selection", () => {
  resetChannelFilesPane();
  openFileInPane(CHANNEL, "src/app.ts");

  assert.deepEqual(selectChannelFilesPane(null), {
    activeFile: null,
    open: true,
  });
  assert.deepEqual(selectChannelFilesPane(undefined), {
    activeFile: null,
    open: true,
  });
});
