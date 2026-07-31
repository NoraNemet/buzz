import assert from "node:assert/strict";
import test from "node:test";

import {
  getCachedFileExistence,
  requestFileExistence,
  resetFileExistenceCache,
  setFileExistenceProbe,
} from "./fileExistenceCache.ts";

const ROOT = "/root/proj";

test("a resolved probe is cached, including a negative", async () => {
  resetFileExistenceCache();
  let calls = 0;
  setFileExistenceProbe(async (_root, relPath) => {
    calls += 1;
    return relPath === "src/app.ts";
  });

  assert.equal(await requestFileExistence(ROOT, "src/app.ts"), true);
  assert.equal(await requestFileExistence(ROOT, "src/gone.ts"), false);
  assert.equal(calls, 2);

  // Both answers are cached — negatives especially, since most inline-code
  // spans are not files and would otherwise re-probe forever.
  assert.equal(await requestFileExistence(ROOT, "src/app.ts"), true);
  assert.equal(await requestFileExistence(ROOT, "src/gone.ts"), false);
  assert.equal(calls, 2);

  assert.equal(getCachedFileExistence(ROOT, "src/app.ts"), true);
  assert.equal(getCachedFileExistence(ROOT, "src/gone.ts"), false);
});

test("concurrent identical requests coalesce into one probe", async () => {
  resetFileExistenceCache();
  let calls = 0;
  setFileExistenceProbe(async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return true;
  });

  const results = await Promise.all([
    requestFileExistence(ROOT, "src/app.ts"),
    requestFileExistence(ROOT, "src/app.ts"),
    requestFileExistence(ROOT, "src/app.ts"),
  ]);

  assert.deepEqual(results, [true, true, true]);
  assert.equal(calls, 1);
});

test("the same path under a different root is a distinct entry", async () => {
  resetFileExistenceCache();
  setFileExistenceProbe(async (root) => root === ROOT);

  assert.equal(await requestFileExistence(ROOT, "a.ts"), true);
  assert.equal(await requestFileExistence("/root/other", "a.ts"), false);
});

test("concurrency is bounded", async () => {
  resetFileExistenceCache();
  let started = 0;
  let peak = 0;
  let active = 0;
  const releases = [];

  setFileExistenceProbe(async () => {
    started += 1;
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => releases.push(resolve));
    active -= 1;
    return true;
  });

  const pending = Array.from({ length: 10 }, (_, index) =>
    requestFileExistence(ROOT, `file-${index}.ts`),
  );

  // Let the scheduler run the probes that acquired a slot.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(started, 4, "only MAX_CONCURRENT_PROBES may start at once");

  while (releases.length > 0) {
    releases.pop()();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await Promise.all(pending);

  assert.equal(started, 10, "every queued probe eventually runs");
  assert.ok(peak <= 4, `peak concurrency ${peak} exceeded the cap`);
});

test("a throwing probe records the path as absent", async () => {
  resetFileExistenceCache();
  setFileExistenceProbe(async () => {
    throw new Error("permission denied");
  });

  // An unreadable path is not linkable, so the chip must stay inert rather
  // than the rejection escaping into render.
  assert.equal(await requestFileExistence(ROOT, "secret.txt"), false);
  assert.equal(getCachedFileExistence(ROOT, "secret.txt"), false);
});

test("with no probe installed nothing is cached", async () => {
  resetFileExistenceCache();
  setFileExistenceProbe(null);

  assert.equal(await requestFileExistence(ROOT, "src/app.ts"), false);
  // Not cached, so a later real probe still gets its chance.
  assert.equal(getCachedFileExistence(ROOT, "src/app.ts"), undefined);
});

test("reset clears cached answers", async () => {
  resetFileExistenceCache();
  let calls = 0;
  setFileExistenceProbe(async () => {
    calls += 1;
    return true;
  });

  await requestFileExistence(ROOT, "src/app.ts");
  resetFileExistenceCache();
  assert.equal(getCachedFileExistence(ROOT, "src/app.ts"), undefined);

  await requestFileExistence(ROOT, "src/app.ts");
  assert.equal(calls, 2);
});

test("a missing root or path is never probed", async () => {
  resetFileExistenceCache();
  setFileExistenceProbe(async () => true);

  assert.equal(getCachedFileExistence(null, "src/app.ts"), undefined);
  assert.equal(getCachedFileExistence(ROOT, null), undefined);
});
