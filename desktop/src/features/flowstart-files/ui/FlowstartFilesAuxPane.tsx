import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useChannelBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import {
  buildFlatFileRows,
  filterDirEntries,
  sortDirEntries,
} from "@/features/flowstart-files/lib/fileSorting";
import {
  type DirEntry,
  rootKeyOf,
} from "@/features/flowstart-files/lib/fileSourceTypes";
import { resolveFilesPaneLayout } from "@/features/flowstart-files/lib/filesPaneLayout";
import { useFilesPanePreferences } from "@/features/flowstart-files/lib/filesPanePreferences";
import { parentDirOf } from "@/features/flowstart-files/lib/pathResolution";
import { ChannelFilesPanel } from "@/features/flowstart-files/ui/ChannelFilesPanel";
import { FileViewerPanel } from "@/features/flowstart-files/ui/FileViewerPanel";
import {
  clearFilesPaneSelection,
  closeFilesPane,
  useChannelFilesPane,
} from "@/features/flowstart-files/useChannelFilesPane";
import type { Channel } from "@/shared/api/types";
import { useIsThreadPanelOverlay } from "@/shared/hooks/use-mobile";

export type FlowstartFilesAuxPaneProps = {
  channel: Channel | null;
  wrapAux: (
    panel: React.ReactNode,
    testId: string,
    options?: { key?: string },
  ) => React.ReactNode;
};

/** Mirrors the cache shape `FlatFileList` populates under the `"flat"` key. */
type FlatListingCache = {
  entries: DirEntry[];
  truncated: boolean;
};

/**
 * Single entry point `ChannelPane` renders for the fork-local file browser:
 * decides between the folder listing and an open file, and hands the result
 * to the channel's shared right-pane wrapper.
 *
 * Takes no width prop of its own. This pane is spliced in as the *terminal*
 * branch of `ChannelPane`'s auxiliary ternary, rendering only when every
 * `hasAuxiliaryPanel` term upstream is already false — so the `isSinglePanelView`
 * prop `ChannelPane` itself receives is always `false` while this pane is on
 * screen, and its real `useSplitAuxiliaryPane` (`!isSinglePanelView &&
 * !isOverlay`) collapses to `!isOverlay`: a window-width media query, not a
 * measurement of anything this component renders. `resolveFilesPaneLayout`
 * reconstructs the same split/standalone choice from that same `isOverlay`
 * signal rather than measuring this component's own rendered width — which,
 * when docked, is a fixed, user-resizable side-panel column unrelated to
 * whether the window itself is narrow.
 */
export function FlowstartFilesAuxPane({
  channel,
  wrapAux,
}: FlowstartFilesAuxPaneProps): React.ReactNode {
  const channelId = channel?.id ?? null;
  const { activeFile, open } = useChannelFilesPane(channelId);
  const binding = useChannelBinding(channelId);
  const { showHidden, sort, view } = useFilesPanePreferences();
  const queryClient = useQueryClient();
  const isOverlay = useIsThreadPanelOverlay();
  const { isSinglePanelView, layout, transparentChrome } =
    resolveFilesPaneLayout({ channelType: channel?.channelType, isOverlay });

  const rootKey = binding ? rootKeyOf(binding) : null;
  const prevRootKeyRef = React.useRef(rootKey);
  React.useEffect(() => {
    if (prevRootKeyRef.current === rootKey) return;
    prevRootKeyRef.current = rootKey;
    // A relative path only means something under the root it was chosen from.
    // Unlinking leaves `activeFile` set with no binding, which falls through
    // to the listing but keeps the stale selection; the next bind would then
    // land straight in the viewer on a path from the *previous* folder, which
    // reads as a file-read error rather than as the leftover it is.
    clearFilesPaneSelection();
  }, [rootKey]);

  const siblings = React.useMemo(() => {
    if (!binding || rootKey === null || activeFile === null) return [];

    if (view === "flat") {
      const flat = queryClient.getQueryData<FlatListingCache>([
        "flowstart-files",
        "flat",
        rootKey,
        showHidden,
      ]);
      if (!flat) return [];
      const visible = filterDirEntries(flat.entries, {
        query: "",
        showHidden: true,
      });
      return buildFlatFileRows(visible, sort).map((entry) => entry.relPath);
    }

    const dir = queryClient.getQueryData<DirEntry[]>([
      "flowstart-files",
      "list",
      rootKey,
      parentDirOf(activeFile),
    ]);
    if (!dir) return [];
    return sortDirEntries(
      filterDirEntries(dir, { query: "", showHidden }),
      sort,
    )
      .filter((entry) => entry.kind === "file")
      .map((entry) => entry.relPath);
  }, [activeFile, binding, queryClient, rootKey, showHidden, sort, view]);

  if (!channel || !open) return null;

  const panel =
    activeFile !== null && binding ? (
      <FileViewerPanel
        binding={binding}
        channelId={channel.id}
        onBack={clearFilesPaneSelection}
        relPath={activeFile}
        siblings={siblings}
      />
    ) : (
      <ChannelFilesPanel
        channelId={channel.id}
        isSinglePanelView={isSinglePanelView}
        layout={layout}
        onClose={closeFilesPane}
        transparentChrome={transparentChrome}
      />
    );

  return wrapAux(panel, "flowstart-files-auxiliary-pane");
}
