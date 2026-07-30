import { FolderTree } from "lucide-react";
import type * as React from "react";

import { toggleFilesPane } from "@/features/flowstart-files/useChannelFilesPane";
import type { Channel } from "@/shared/api/types";
import { Button } from "@/shared/ui/button";

export type FlowstartFilesHeaderActionsProps = {
  channel: Channel | null;
  children: React.ReactNode;
  /**
   * Whether a thread, agent session, profile, or channel-management panel
   * already owns the auxiliary column.
   */
  hasAuxiliaryPanel: boolean;
};

/**
 * Lays the files-pane toggle out beside a channel's own header actions.
 *
 * The row wrapper lives here rather than inline in `ChannelScreenHeader` so the
 * upstream `<ChannelMembersBar>` element stays byte-identical to upstream.
 * That component's prop list changes often; re-indenting it inside a wrapper
 * would turn every one of those upstream changes into a merge conflict against
 * lines differing only in whitespace. Wrapping at the single `actions={...}`
 * call site costs one upstream expression instead, and lets this markup evolve
 * fork-locally.
 *
 * A wrapper element is genuinely needed — `ChatHeader` renders `actions` inside
 * a `shrink-0` div, not a flex row, so a fragment would not lay the two out
 * side by side.
 *
 * Renders nothing extra when the pane it toggles cannot appear: no channel at
 * all, a forum channel, or another auxiliary panel already holding the right
 * column.
 *
 * `ChannelScreenHeader` is shared by `ForumChannelContent` and `ChannelPane`,
 * but only `ChannelPane` renders `FlowstartFilesAuxPane`, so in a forum this
 * button would be inert. `ChannelPane` in turn renders that pane as the
 * *terminal* branch of its auxiliary ternary, so an open thread, agent
 * session, profile panel, or channel-management panel suppresses it just as
 * completely — which is the far more common case of the two.
 *
 * Inert is the lesser problem: pane `open` is global rather than per channel
 * (deliberately, so the pane survives channel switches), so a click here with
 * no pane to show would appear to do nothing and then silently latch the pane
 * open the next time one could render.
 */
export function FlowstartFilesHeaderActions({
  channel,
  children,
  hasAuxiliaryPanel,
}: FlowstartFilesHeaderActionsProps): React.ReactNode {
  if (!channel || channel.channelType === "forum" || hasAuxiliaryPanel) {
    return children;
  }

  return (
    <div className="flex items-center gap-[6px]">
      <Button
        aria-label="Toggle files"
        data-testid="flowstart-files-toggle"
        onClick={toggleFilesPane}
        size="icon"
        type="button"
        variant="outline"
      >
        <FolderTree />
      </Button>
      {children}
    </div>
  );
}
