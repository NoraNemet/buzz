import * as React from "react";

/**
 * Existence cache backing the in-message file chips.
 *
 * A long timeline can mount hundreds of inline-code spans at once, each a
 * candidate file path. Without a cache that would be hundreds of filesystem
 * probes per render pass. Omnigent avoided this with a synchronous
 * `isChangedPath` fast path drawn from its session's changed-files list; Buzz
 * has no equivalent list, so this cache is the substitute.
 *
 * Three properties matter:
 *
 * - **Negatives are cached.** Most candidates are not files (`git status`,
 *   `foo/bar` in prose). Caching only hits would re-probe those forever.
 * - **Concurrent identical requests coalesce**, so ten chips naming the same
 *   path issue one probe.
 * - **Concurrency is bounded**, so mounting a long timeline cannot flood the
 *   Tauri IPC channel.
 *
 * The probe is injected rather than imported so this module stays free of the
 * `FileSource` layer and testable without Tauri. When nothing has injected one
 * by the time a chip asks, this module reaches for `lib/fileSource` itself
 * through a dynamic `import()` — see {@link resolveProbe}.
 */
export type ExistenceProbe = (
  root: string,
  relPath: string,
) => Promise<boolean>;

/** Concurrent probes allowed in flight. */
const MAX_CONCURRENT_PROBES = 4;

/**
 * Entries retained before the cache is cleared wholesale.
 *
 * A blunt cap rather than an LRU: entries are one boolean each, the ceiling
 * exists only to stop unbounded growth across a long session, and a rare full
 * clear costs a re-probe of what is still on screen.
 */
const MAX_CACHE_ENTRIES = 4096;

const listeners = new Set<() => void>();
const results = new Map<string, boolean>();
const inFlight = new Map<string, Promise<boolean>>();
const waiting: Array<() => void> = [];

let probe: ExistenceProbe | null = null;
let probeInstalled = false;
let probeLoad: Promise<void> | null = null;
let activeProbes = 0;

function cacheKey(root: string, relPath: string): string {
  return `${root}|${relPath}`;
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function acquireSlot(): Promise<void> {
  if (activeProbes < MAX_CONCURRENT_PROBES) {
    activeProbes += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waiting.push(() => {
      activeProbes += 1;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeProbes -= 1;
  waiting.shift()?.();
}

/**
 * Install the function used to probe the filesystem.
 *
 * Called by the `FileSource` layer when it loads, and by tests with a fake.
 * Passing `null` disables probing: every request resolves `false` without
 * caching, so a later real probe still gets a chance. Either way the choice is
 * now explicit, so {@link resolveProbe} stops reaching for `lib/fileSource`.
 */
export function setFileExistenceProbe(next: ExistenceProbe | null): void {
  probe = next;
  probeInstalled = true;
}

/**
 * The active probe, loading `lib/fileSource` on first use if nothing has
 * installed one yet.
 *
 * Chips reach this module through `FilePathChip`, which imports the path
 * resolution, eligibility, and cache modules — never `lib/fileSource`. Before
 * this, chips worked only because `ChannelPane` happened to pull the files
 * pane, and through it `lib/fileSource`, into the same eager module graph. Put
 * either behind `React.lazy` and every chip would silently render as plain
 * code: with no probe, `requestFileExistence` answers `false` and caches
 * nothing, so `useFileExists` never settles and no error is ever raised.
 *
 * The import is dynamic for the reason `lib/bindingActions.ts` gives: reading
 * `import.meta.env` at module load throws under the plain node test runner
 * this feature's `.test.mjs` files use. Deferring it to call time keeps that
 * load in the browser only — and every test installs a fake first, so this
 * path never runs there.
 */
function resolveProbe(): Promise<ExistenceProbe | null> {
  if (probeInstalled) return Promise.resolve(probe);
  probeLoad ??= import("@/features/flowstart-files/lib/fileSource").then(
    () => undefined,
    () => undefined,
  );
  return probeLoad.then(() => probe);
}

/** Cached answer for a path, or `undefined` when it has not been probed. */
export function getCachedFileExistence(
  root: string | null,
  relPath: string | null,
): boolean | undefined {
  if (!root || !relPath) return undefined;
  return results.get(cacheKey(root, relPath));
}

/** Run one probe under the concurrency cap. */
function runProbe(
  activeProbe: ExistenceProbe,
  root: string,
  relPath: string,
): Promise<boolean> {
  return acquireSlot()
    .then(() => activeProbe(root, relPath))
    .catch(() => false)
    .then((exists) => {
      releaseSlot();
      return exists;
    });
}

/**
 * Probe whether `relPath` exists under `root`, using the cache when possible.
 *
 * A probe that throws is recorded as "does not exist": the chip's job is to
 * decide whether to render a link, and an unreadable path is not linkable.
 */
export function requestFileExistence(
  root: string,
  relPath: string,
): Promise<boolean> {
  const key = cacheKey(root, relPath);

  const cached = results.get(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = inFlight.get(key);
  if (pending) return pending;

  const request = resolveProbe()
    .then((activeProbe) =>
      activeProbe === null ? null : runProbe(activeProbe, root, relPath),
    )
    .then((exists) => {
      inFlight.delete(key);
      // `null` means there is no probe at all. Answer `false` so the chip
      // stays inert, but cache nothing — a probe installed later still gets
      // its chance at this path.
      if (exists === null) return false;
      if (results.size >= MAX_CACHE_ENTRIES) results.clear();
      results.set(key, exists);
      notify();
      return exists;
    });

  inFlight.set(key, request);
  return request;
}

/**
 * Clear cached answers, part of `resetFlowstartFilesState()`.
 *
 * In-flight probes are left to settle and repopulate: an answer is keyed by
 * absolute root and is not community-specific, so a late arrival is still
 * correct data.
 */
export function resetFileExistenceCache(): void {
  if (results.size === 0) return;
  results.clear();
  notify();
}

/**
 * Whether `relPath` exists under `root`, probing on first use.
 *
 * Returns `undefined` until an answer is known, so callers render their
 * inert form rather than blocking paint on a filesystem round-trip.
 */
export function useFileExists(
  root: string | null,
  relPath: string | null,
): boolean | undefined {
  const getSnapshot = React.useCallback(
    () => getCachedFileExistence(root, relPath),
    [root, relPath],
  );
  const getServerSnapshot = React.useCallback(() => undefined, []);
  const exists = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  React.useEffect(() => {
    if (!root || !relPath || exists !== undefined) return;
    void requestFileExistence(root, relPath);
  }, [exists, relPath, root]);

  return exists;
}
