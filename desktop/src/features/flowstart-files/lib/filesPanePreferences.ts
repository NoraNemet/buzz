import * as React from "react";

/**
 * Device-level display preferences for the channel files pane.
 *
 * Intentionally NOT community-scoped and not cleared on community switch, the
 * same way `threadViewModePreference.ts` treats thread layout: how you like
 * the list rendered is a property of you, not of the community you're in.
 */
export type FilesPaneView = "tree" | "flat";
export type FilesPaneSort = "name" | "size" | "modified";

export type FilesPanePreferences = {
  showHidden: boolean;
  sort: FilesPaneSort;
  view: FilesPaneView;
};

const STORAGE_KEY = "buzz.flowstart.filesPanePrefs";

const DEFAULT_PREFERENCES: FilesPanePreferences = {
  showHidden: false,
  sort: "name",
  view: "tree",
};

const listeners = new Set<() => void>();

function parsePreferences(json: unknown): FilesPanePreferences {
  if (typeof json !== "object" || json === null) return DEFAULT_PREFERENCES;
  const payload = json as Record<string, unknown>;

  return {
    showHidden:
      typeof payload.showHidden === "boolean"
        ? payload.showHidden
        : DEFAULT_PREFERENCES.showHidden,
    sort:
      payload.sort === "name" ||
      payload.sort === "size" ||
      payload.sort === "modified"
        ? payload.sort
        : DEFAULT_PREFERENCES.sort,
    view:
      payload.view === "tree" || payload.view === "flat"
        ? payload.view
        : DEFAULT_PREFERENCES.view,
  };
}

/** Exported for tests: unrecognized fields fall back per-field, not wholesale. */
export function parseFilesPanePreferences(
  raw: string | null | undefined,
): FilesPanePreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    return parsePreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function readStored(): FilesPanePreferences {
  try {
    return parseFilesPanePreferences(
      globalThis.localStorage?.getItem(STORAGE_KEY),
    );
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

let preferences: FilesPanePreferences = readStored();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): FilesPanePreferences {
  return preferences;
}

function getServerSnapshot(): FilesPanePreferences {
  return DEFAULT_PREFERENCES;
}

/** Read the current display preferences outside of React. */
export function getFilesPanePreferences(): FilesPanePreferences {
  return preferences;
}

/** Merge `patch` into the stored preferences and notify subscribers. */
export function setFilesPanePreferences(
  patch: Partial<FilesPanePreferences>,
): void {
  preferences = { ...preferences, ...patch };

  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Persistence is best-effort; the in-memory value still applies.
  }

  for (const listener of listeners) {
    listener();
  }
}

/** Display preferences for the files pane list. */
export function useFilesPanePreferences(): FilesPanePreferences {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export { DEFAULT_PREFERENCES as DEFAULT_FILES_PANE_PREFERENCES };
