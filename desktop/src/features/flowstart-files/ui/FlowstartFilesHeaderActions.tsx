import { FolderTree } from "lucide-react";
import type * as React from "react";

import { toggleFilesPane } from "@/features/flowstart-files/useChannelFilesPane";
import type { Channel } from "@/shared/api/types";
import { Button } from "@/shared/ui/button";

export type FlowstartFilesHeaderActionsProps = {
  channel: Channel | null;
  children: React.ReactNode;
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
 * Renders nothing extra for forums, or when there is no channel at all.
 * `ChannelScreenHeader` is shared by `ForumChannelContent` and `ChannelPane`,
 * but only `ChannelPane` renders `FlowstartFilesAuxPane`, so in a forum this
 * button would be inert. Worse than inert: pane `open` is global rather than
 * per channel (deliberately, so the pane survives channel switches), so a
 * forum click would appear to do nothing and then silently latch the pane open
 * in the next non-forum channel visited.
 */
export function FlowstartFilesHeaderActions({
  channel,
  children,
}: FlowstartFilesHeaderActionsProps): React.ReactNode {
  if (!channel || channel.channelType === "forum") return children;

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
