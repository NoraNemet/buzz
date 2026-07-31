import assert from "node:assert/strict";
import test from "node:test";

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const storage = new MemoryStorage();
globalThis.localStorage = storage;
globalThis.window ??= globalThis;
globalThis.window.localStorage = storage;

const {
  DEFAULT_FILES_PANE_PREFERENCES,
  getFilesPanePreferences,
  parseFilesPanePreferences,
  setFilesPanePreferences,
} = await import("./filesPanePreferences.ts");

test("defaults apply with nothing stored", () => {
  assert.deepEqual(DEFAULT_FILES_PANE_PREFERENCES, {
    showHidden: false,
    sort: "name",
    view: "tree",
  });
  assert.deepEqual(getFilesPanePreferences(), DEFAULT_FILES_PANE_PREFERENCES);
});

test("a patch merges rather than replacing", () => {
  setFilesPanePreferences({ view: "flat" });
  assert.equal(getFilesPanePreferences().view, "flat");
  // Untouched fields keep their values.
  assert.equal(getFilesPanePreferences().sort, "name");
  assert.equal(getFilesPanePreferences().showHidden, false);

  setFilesPanePreferences({ showHidden: true, sort: "modified" });
  assert.deepEqual(getFilesPanePreferences(), {
    showHidden: true,
    sort: "modified",
    view: "flat",
  });

  setFilesPanePreferences(DEFAULT_FILES_PANE_PREFERENCES);
});

test("preferences persist as JSON", () => {
  setFilesPanePreferences({ sort: "size" });
  const stored = JSON.parse(storage.getItem("buzz.flowstart.filesPanePrefs"));
  assert.equal(stored.sort, "size");

  setFilesPanePreferences(DEFAULT_FILES_PANE_PREFERENCES);
});

test("unrecognized values fall back per field, not wholesale", () => {
  const parsed = parseFilesPanePreferences(
    JSON.stringify({ showHidden: "yes", sort: "bogus", view: "flat" }),
  );

  // A bad sort must not discard the valid view alongside it.
  assert.deepEqual(parsed, {
    showHidden: false,
    sort: "name",
    view: "flat",
  });
});

test("missing or unparseable storage yields defaults", () => {
  assert.deepEqual(
    parseFilesPanePreferences(null),
    DEFAULT_FILES_PANE_PREFERENCES,
  );
  assert.deepEqual(
    parseFilesPanePreferences(""),
    DEFAULT_FILES_PANE_PREFERENCES,
  );
  assert.deepEqual(
    parseFilesPanePreferences("{not json"),
    DEFAULT_FILES_PANE_PREFERENCES,
  );
  assert.deepEqual(
    parseFilesPanePreferences('"a string"'),
    DEFAULT_FILES_PANE_PREFERENCES,
  );
});
