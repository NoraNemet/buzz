import assert from "node:assert/strict";
import test from "node:test";

// The bindings store scopes itself to the active community, which it reads
// from the same localStorage keys the app uses. Install the stub before
// importing so module-load never sees a missing global.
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
  key(index) {
    return [...this.map.keys()][index] ?? null;
  }
  get length() {
    return this.map.size;
  }
}

const storage = new MemoryStorage();
globalThis.localStorage = storage;
globalThis.window ??= globalThis;
globalThis.window.localStorage = storage;

const {
  getChannelBinding,
  getChannelRootPath,
  listBoundLocalRoots,
  parseBindingsPayload,
  removeChannelBinding,
  resetChannelFolderBindings,
  setChannelBinding,
} = await import("./channelFolderBindings.ts");

const RELAY = "wss://relay.example";
const KEY = `buzz.flowstart.channelFolders.${RELAY}`;

function useCommunity(id, relayUrl) {
  storage.clear();
  storage.setItem(
    "buzz-communities",
    JSON.stringify([{ id, name: "Test", relayUrl }]),
  );
  storage.setItem("buzz-active-community-id", id);
  resetChannelFolderBindings();
}

test("set and read a binding", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });

  assert.deepEqual(getChannelBinding("chan-1"), {
    kind: "local",
    path: "/root/proj",
  });
  assert.equal(getChannelRootPath("chan-1"), "/root/proj");
  assert.equal(getChannelBinding("chan-2"), null);
  assert.equal(getChannelBinding(null), null);
});

test("bindings persist under a relay-scoped key", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });

  const stored = JSON.parse(storage.getItem(KEY));
  assert.equal(stored.version, 1);
  assert.deepEqual(stored.bindings["chan-1"], {
    kind: "local",
    path: "/root/proj",
  });
});

test("a different community does not see the first one's bindings", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });
  const firstPayload = storage.getItem(KEY);

  // Same channel id, different relay: a distinct channel, so a distinct map.
  useCommunity("c2", "wss://other.example");
  storage.setItem(KEY, firstPayload);
  assert.equal(getChannelBinding("chan-1"), null);
});

test("removing a binding clears it from storage", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });
  removeChannelBinding("chan-1");

  assert.equal(getChannelBinding("chan-1"), null);
  assert.deepEqual(JSON.parse(storage.getItem(KEY)).bindings, {});
});

test("reset re-reads persisted bindings rather than dropping them", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });

  resetChannelFolderBindings();

  // Reset clears the in-memory scope, not the user's folders.
  assert.equal(getChannelRootPath("chan-1"), "/root/proj");
});

test("listBoundLocalRoots dedupes shared roots", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });
  setChannelBinding("chan-2", { kind: "local", path: "/root/proj" });
  setChannelBinding("chan-3", { kind: "local", path: "/root/other" });

  assert.deepEqual(listBoundLocalRoots().sort(), ["/root/other", "/root/proj"]);
});

test("a remote binding has no local root path", () => {
  useCommunity("c1", RELAY);
  setChannelBinding("chan-1", {
    host: "workstation",
    kind: "tailscale",
    path: "/root/proj",
  });

  // The union round-trips, but callers wanting a plain path get null until a
  // remote FileSource exists.
  assert.equal(getChannelBinding("chan-1")?.kind, "tailscale");
  assert.equal(getChannelRootPath("chan-1"), null);
  assert.deepEqual(listBoundLocalRoots(), []);
});

test("malformed storage degrades to the entries still readable", () => {
  useCommunity("c1", RELAY);
  storage.setItem(
    KEY,
    JSON.stringify({
      bindings: {
        bad_kind: { kind: "smb", path: "/x" },
        bad_shape: "not-an-object",
        empty_path: { kind: "local", path: "" },
        good: { kind: "local", path: "/root/proj" },
        no_host: { kind: "tailscale", path: "/x" },
      },
      version: 1,
    }),
  );
  resetChannelFolderBindings();

  assert.equal(getChannelRootPath("good"), "/root/proj");
  assert.equal(getChannelBinding("bad_kind"), null);
  assert.equal(getChannelBinding("bad_shape"), null);
  assert.equal(getChannelBinding("empty_path"), null);
  assert.equal(getChannelBinding("no_host"), null);
});

test("parseBindingsPayload rejects unknown envelopes", () => {
  assert.deepEqual(parseBindingsPayload(null), {});
  assert.deepEqual(parseBindingsPayload("nope"), {});
  assert.deepEqual(parseBindingsPayload({ bindings: {} }), {});
  assert.deepEqual(parseBindingsPayload({ bindings: {}, version: 2 }), {});
});

test("unparseable JSON yields an empty map rather than throwing", () => {
  useCommunity("c1", RELAY);
  storage.setItem(KEY, "{not json");
  resetChannelFolderBindings();

  assert.equal(getChannelBinding("chan-1"), null);
});

test("no active community yields no bindings", () => {
  storage.clear();
  resetChannelFolderBindings();

  assert.equal(getChannelBinding("chan-1"), null);
  // Writing without a scope must not throw, and stays in memory this session.
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });
  assert.deepEqual(listBoundLocalRoots(), ["/root/proj"]);
});
