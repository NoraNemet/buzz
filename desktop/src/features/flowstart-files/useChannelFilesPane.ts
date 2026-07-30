import * as React from "react";

/**
 * Transient state for the channel files pane: is it open, and which file is
 * selected.
 *
 * Deliberately a *separate* store from `channelFolderBindings`. Every inline
 * `<code>` span in the timeline mounts a potential file chip, and chips
 * subscribe to the bindings store. If the selected file lived in that same
 * store, picking a file in the viewer would notify and re-render every chip on
 * screen — the interaction-lag pattern CLAUDE.md gotcha #7 documents. Nothing
 * outside the pane itself subscribes here; chips only ever *write* to it.
 *
 * Not persisted: an open pane is a within-session intent, not a preference.
 */
type FilesPaneState = {
  /** Relative path of the selected file, or `null` for the listing. */
  activeFile: string | null;
  /**
   * Channel the selection belongs to.
   *
   * A relative path is meaningless without its root, so a selection made in
   * one channel must not survive into another. Tracked here rather than read
   * from the router so the store stays free of routing concerns.
   */
  activeFileChannelId: string | null;
  open: boolean;
};

const CLOSED: FilesPaneState = {
  activeFile: null,
  activeFileChannelId: null,
  open: false,
};

const listeners = new Set<() => void>();

let state: FilesPaneState = CLOSED;

function setState(next: FilesPaneState): void {
  state = next;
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

function getSnapshot(): FilesPaneState {
  return state;
}

function getServerSnapshot(): FilesPaneState {
  return CLOSED;
}

/** Open the files pane without changing the current selection. */
export function openFilesPane(): void {
  if (state.open) return;
  setState({ ...state, open: true });
}

/** Close the files pane, clearing the selection so it reopens on the listing. */
export function closeFilesPane(): void {
  if (!state.open) return;
  setState(CLOSED);
}

/** Toggle the files pane, used by the channel header button. */
export function toggleFilesPane(): void {
  if (state.open) {
    closeFilesPane();
    return;
  }
  openFilesPane();
}

/**
 * Open the pane and select `relPath` within `channelId`.
 *
 * This is the write path used by in-message file chips, which is why it takes
 * the channel explicitly: the chip knows which channel it resolved against and
 * the store must not have to guess.
 */
export function openFileInPane(channelId: string, relPath: string): void {
  setState({
    activeFile: relPath,
    activeFileChannelId: channelId,
    open: true,
  });
}

/** Clear the selection, returning the pane to the folder listing. */
export function clearFilesPaneSelection(): void {
  if (state.activeFile === null) return;
  setState({ ...state, activeFile: null, activeFileChannelId: null });
}

/** Reset pane state, part of `resetFlowstartFilesState()`. */
export function resetChannelFilesPane(): void {
  if (state === CLOSED) return;
  setState(CLOSED);
}

/** What the pane shows for `channelId`, given a raw store snapshot. */
export type ChannelFilesPaneView = {
  activeFile: string | null;
  open: boolean;
};

/**
 * Project the store onto one channel.
 *
 * A selection made in a different channel reads back as `null`, so switching
 * channels with the pane open lands on that channel's listing rather than a
 * path that does not exist under its root.
 */
export function selectChannelFilesPane(
  channelId: string | null | undefined,
): ChannelFilesPaneView {
  return {
    activeFile:
      channelId && state.activeFileChannelId === channelId
        ? state.activeFile
        : null,
    open: state.open,
  };
}

/** Pane state for `channelId`. */
export function useChannelFilesPane(
  channelId: string | null | undefined,
): ChannelFilesPaneView {
  const paneState = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const activeFile =
    channelId && paneState.activeFileChannelId === channelId
      ? paneState.activeFile
      : null;

  return React.useMemo(
    () => ({ activeFile, open: paneState.open }),
    [activeFile, paneState.open],
  );
}
