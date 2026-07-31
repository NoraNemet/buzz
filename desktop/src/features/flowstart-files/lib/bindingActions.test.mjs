import assert from "node:assert/strict";
import test from "node:test";

// bindingActions.ts imports the bindings store, which scopes itself to the
// active community via the same localStorage keys the app uses. Install the
// stub before importing so module-load never sees a missing global.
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

const { setChannelBinding, resetChannelFolderBindings, getChannelBinding } =
  await import("./channelFolderBindings.ts");
const { bindChannelFolder, unbindChannelFolder } = await import(
  "./bindingActions.ts"
);

const RELAY = "wss://relay.example";

function useCommunity() {
  storage.clear();
  storage.setItem(
    "buzz-communities",
    JSON.stringify([{ id: "c1", name: "Test", relayUrl: RELAY }]),
  );
  storage.setItem("buzz-active-community-id", "c1");
  resetChannelFolderBindings();
}

/** A `FileSource` fake recording calls, matching the interface's four methods. */
function fakeSource({ pickResult = null } = {}) {
  return {
    forgetRootCalls: [],
    async forgetRoot(root) {
      this.forgetRootCalls.push(root);
    },
    async listDir() {
      throw new Error("not used in these tests");
    },
    async pickFolder() {
      return pickResult;
    },
    async readFile() {
      throw new Error("not used in these tests");
    },
    async stat() {
      throw new Error("not used in these tests");
    },
  };
}

test("bindChannelFolder does nothing when the picker is cancelled", async () => {
  useCommunity();
  const source = fakeSource({ pickResult: null });

  const result = await bindChannelFolder("chan-1", source);

  assert.equal(result, null);
  assert.equal(getChannelBinding("chan-1"), null);
});

test("bindChannelFolder writes the binding on a successful pick", async () => {
  useCommunity();
  const binding = { kind: "local", path: "/root/proj" };
  const source = fakeSource({ pickResult: binding });

  const result = await bindChannelFolder("chan-1", source);

  assert.deepEqual(result, binding);
  assert.deepEqual(getChannelBinding("chan-1"), binding);
});

test("bindChannelFolder forgets the root it replaced", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/old" });
  const source = fakeSource({
    pickResult: { kind: "local", path: "/root/new" },
  });

  await bindChannelFolder("chan-1", source);

  assert.deepEqual(getChannelBinding("chan-1"), {
    kind: "local",
    path: "/root/new",
  });
  assert.deepEqual(source.forgetRootCalls, ["/root/old"]);
});

test("bindChannelFolder keeps a replaced root another channel still uses", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/shared" });
  setChannelBinding("chan-2", { kind: "local", path: "/root/shared" });
  const source = fakeSource({
    pickResult: { kind: "local", path: "/root/new" },
  });

  await bindChannelFolder("chan-1", source);

  assert.deepEqual(getChannelBinding("chan-2"), {
    kind: "local",
    path: "/root/shared",
  });
  assert.deepEqual(source.forgetRootCalls, []);
});

test("bindChannelFolder rebinding the same folder keeps its root", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/proj" });
  const source = fakeSource({
    pickResult: { kind: "local", path: "/root/proj" },
  });

  await bindChannelFolder("chan-1", source);

  assert.deepEqual(source.forgetRootCalls, []);
});

test("bindChannelFolder forgets nothing when the channel was unbound", async () => {
  useCommunity();
  const source = fakeSource({
    pickResult: { kind: "local", path: "/root/first" },
  });

  await bindChannelFolder("chan-1", source);

  assert.deepEqual(source.forgetRootCalls, []);
});

test("a cancelled picker leaves the existing binding and its root alone", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/keep" });
  const source = fakeSource({ pickResult: null });

  assert.equal(await bindChannelFolder("chan-1", source), null);
  assert.deepEqual(getChannelBinding("chan-1"), {
    kind: "local",
    path: "/root/keep",
  });
  assert.deepEqual(source.forgetRootCalls, []);
});

test("unbindChannelFolder does not forget a root still used by another channel", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/shared" });
  setChannelBinding("chan-2", { kind: "local", path: "/root/shared" });
  const source = fakeSource();

  await unbindChannelFolder("chan-1", source);

  assert.equal(getChannelBinding("chan-1"), null);
  assert.deepEqual(getChannelBinding("chan-2"), {
    kind: "local",
    path: "/root/shared",
  });
  assert.deepEqual(source.forgetRootCalls, []);
});

test("unbindChannelFolder forgets the root when the last channel using it is unbound", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/solo" });
  const source = fakeSource();

  await unbindChannelFolder("chan-1", source);

  assert.equal(getChannelBinding("chan-1"), null);
  assert.deepEqual(source.forgetRootCalls, ["/root/solo"]);
});

test("unbindChannelFolder does not propagate a forgetRoot rejection", async () => {
  useCommunity();
  setChannelBinding("chan-1", { kind: "local", path: "/root/solo" });
  const source = fakeSource();
  source.forgetRoot = async () => {
    throw new Error("filesystem gone");
  };

  await assert.doesNotReject(() => unbindChannelFolder("chan-1", source));
  assert.equal(getChannelBinding("chan-1"), null);
});

test("unbindChannelFolder on a channel with no binding is a no-op", async () => {
  useCommunity();
  const source = fakeSource();

  await unbindChannelFolder("chan-missing", source);

  assert.deepEqual(source.forgetRootCalls, []);
});
