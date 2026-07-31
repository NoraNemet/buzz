import * as React from "react";

import {
  loadActiveCommunityId,
  loadCommunities,
  normalizeRelayUrl,
} from "@/features/communities/communityStorage";

/**
 * Which folder a channel's file viewer browses.
 *
 * A tagged union rather than a bare path string so a future Tailscale-backed
 * source is an additive variant: stored bindings need no migration, and the
 * panel and viewer never learn about the transport — only a second
 * `FileSource` implementation does.
 */
export type FolderBinding =
  | { kind: "local"; path: string }
  | { kind: "tailscale"; host: string; path: string };

type BindingsPayload = {
  version: 1;
  bindings: Record<string, FolderBinding>;
};

const STORAGE_KEY_PREFIX = "buzz.flowstart.channelFolders";

const listeners = new Set<() => void>();

/**
 * Relay URL the loaded bindings belong to, or `null` before the first read.
 *
 * Bindings are community-scoped: the same channel id in two communities is two
 * different channels. Resolved lazily and cleared by
 * {@link resetChannelFolderBindings}, which runs on every community switch.
 */
let scopedRelayUrl: string | null = null;
let bindings: Map<string, FolderBinding> | null = null;

function activeRelayUrl(): string | null {
  try {
    const activeId = loadActiveCommunityId();
    if (!activeId) return null;
    const community = loadCommunities().find((entry) => entry.id === activeId);
    return community ? normalizeRelayUrl(community.relayUrl) : null;
  } catch {
    return null;
  }
}

function storageKey(relayUrl: string): string {
  return `${STORAGE_KEY_PREFIX}.${relayUrl}`;
}

function isFolderBinding(value: unknown): value is FolderBinding {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.path !== "string" || candidate.path === "") return false;
  if (candidate.kind === "local") return true;
  return (
    candidate.kind === "tailscale" &&
    typeof candidate.host === "string" &&
    candidate.host !== ""
  );
}

/**
 * Parse a stored payload, dropping any entry that is not a valid binding.
 *
 * Exported for tests: a malformed or partially-corrupt payload must degrade to
 * the entries that are still readable rather than throwing away the whole map.
 */
export function parseBindingsPayload(
  json: unknown,
): Record<string, FolderBinding> {
  if (typeof json !== "object" || json === null) return {};
  const payload = json as Record<string, unknown>;
  if (payload.version !== 1) return {};
  if (typeof payload.bindings !== "object" || payload.bindings === null) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(payload.bindings as Record<string, unknown>).filter(
      (entry): entry is [string, FolderBinding] => isFolderBinding(entry[1]),
    ),
  );
}

function ensureLoaded(): Map<string, FolderBinding> {
  const relayUrl = activeRelayUrl();
  if (bindings && scopedRelayUrl === relayUrl) return bindings;

  scopedRelayUrl = relayUrl;
  if (!relayUrl) {
    bindings = new Map();
    return bindings;
  }

  try {
    const raw = globalThis.localStorage?.getItem(storageKey(relayUrl));
    bindings = new Map(
      Object.entries(raw ? parseBindingsPayload(JSON.parse(raw)) : {}),
    );
  } catch {
    bindings = new Map();
  }
  return bindings;
}

function persist(): void {
  if (!scopedRelayUrl || !bindings) return;
  const payload: BindingsPayload = {
    bindings: Object.fromEntries(bindings),
    version: 1,
  };
  try {
    globalThis.localStorage?.setItem(
      storageKey(scopedRelayUrl),
      JSON.stringify(payload),
    );
  } catch {
    // Persistence is best-effort; the in-memory map still applies this session.
  }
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

/** The folder bound to `channelId` in the active community, if any. */
export function getChannelBinding(
  channelId: string | null | undefined,
): FolderBinding | null {
  if (!channelId) return null;
  return ensureLoaded().get(channelId) ?? null;
}

/**
 * Absolute path of the folder bound to `channelId`, for local bindings.
 *
 * Returns `null` for a remote binding, since callers that want a plain root
 * path (path collapsing, viewer header) have nothing meaningful to show for
 * one until a remote `FileSource` exists.
 */
export function getChannelRootPath(
  channelId: string | null | undefined,
): string | null {
  const binding = getChannelBinding(channelId);
  return binding?.kind === "local" ? binding.path : null;
}

/** Bind `channelId` to a folder, replacing any existing binding. */
export function setChannelBinding(
  channelId: string,
  binding: FolderBinding,
): void {
  ensureLoaded().set(channelId, binding);
  persist();
  notify();
}

/** Remove the binding for `channelId`, if one exists. */
export function removeChannelBinding(channelId: string): void {
  if (!ensureLoaded().delete(channelId)) return;
  persist();
  notify();
}

/**
 * Every distinct local root still referenced by a binding.
 *
 * Used to decide whether a root may be dropped from the Rust-side allowlist
 * after a binding is removed — a root shared by two channels must stay.
 */
export function listBoundLocalRoots(): string[] {
  const roots = new Set<string>();
  for (const binding of ensureLoaded().values()) {
    if (binding.kind === "local") roots.add(binding.path);
  }
  return [...roots];
}

/**
 * Drop the loaded bindings so the next read re-scopes to the active community.
 *
 * Part of `resetFlowstartFilesState()`, which `resetCommunityState()` calls on
 * every community switch. Persisted bindings are untouched — this clears the
 * in-memory scope, not the user's folders.
 */
export function resetChannelFolderBindings(): void {
  bindings = null;
  scopedRelayUrl = null;
  notify();
}

/** Subscribe to binding changes for `channelId`. */
export function useChannelBinding(
  channelId: string | null | undefined,
): FolderBinding | null {
  const getSnapshot = React.useCallback(
    () => getChannelBinding(channelId),
    [channelId],
  );
  const getServerSnapshot = React.useCallback(() => null, []);
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Subscribe to the bound local root path for `channelId`. */
export function useChannelRootPath(
  channelId: string | null | undefined,
): string | null {
  const getSnapshot = React.useCallback(
    () => getChannelRootPath(channelId),
    [channelId],
  );
  const getServerSnapshot = React.useCallback(() => null, []);
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
