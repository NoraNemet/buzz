import type { ChannelType } from "@/shared/api/types";

/** Everything the layout decision needs, gathered by the caller. */
export type FilesPaneLayoutInput = {
  /** Same window-width signal `ChannelPane` derives `useSplitAuxiliaryPane` from. */
  isOverlay: boolean;
  channelType: ChannelType | null | undefined;
};

export type FilesPaneLayout = {
  isSinglePanelView: boolean;
  layout: "split" | "standalone";
  transparentChrome: boolean;
};

/**
 * How the files pane docks, given only the window-width overlay signal and
 * the channel type — the two inputs available without re-deriving
 * `hasAuxiliaryPanel`, which this pane is deliberately not a term of.
 *
 * `ChannelPane`'s real `useSplitAuxiliaryPane` is `!isSinglePanelView &&
 * !isOverlay`, where the upstream `isSinglePanelView` prop is itself gated on
 * `hasAuxiliaryPanel`. Since this pane renders only as the terminal branch of
 * that same ternary — i.e. only when every `hasAuxiliaryPanel` term is
 * already false — that upstream `isSinglePanelView` is always `false` while
 * this pane is on screen, so `useSplitAuxiliaryPane` collapses to `!isOverlay`
 * exactly, with no width measurement of this component's own (docked, fixed,
 * user-resizable) rendered subtree required or even meaningful.
 *
 * The `isSinglePanelView` this returns is *not* that same upstream value —
 * passing the always-`false` upstream value straight through, the way
 * `AgentSessionThreadPanel` does for its own prop, would leave
 * `ChannelFilesPanel`'s Escape-to-close permanently disarmed even while
 * overlaid on a narrow window. It stands in for "on screen as a full-width
 * overlay right now", which is exactly when Escape should close it.
 *
 * `channelType === "forum"` never actually reaches this pane (forum channels
 * route to `ForumChannelContent`, never `ChannelPane`), but the exclusion is
 * kept so this function doesn't quietly assume otherwise.
 */
export function resolveFilesPaneLayout({
  isOverlay,
  channelType,
}: FilesPaneLayoutInput): FilesPaneLayout {
  const isSplit = !isOverlay;
  return {
    isSinglePanelView: isOverlay && channelType !== "forum",
    layout: isSplit ? "split" : "standalone",
    transparentChrome: isSplit,
  };
}
