import { AlertTriangle, FolderOpen, Loader2 } from "lucide-react";
import * as React from "react";

import {
  bindChannelFolder,
  unbindChannelFolder,
} from "@/features/flowstart-files/lib/bindingActions";
import {
  type FolderBinding,
  useChannelBinding,
} from "@/features/flowstart-files/lib/channelFolderBindings";
import { Button } from "@/shared/ui/button";

export type BindFolderEmptyStateProps = {
  channelId: string;
  errorMessage?: string;
  onBound?: (binding: FolderBinding) => void;
  reason: "unbound" | "missing" | "empty";
};

type PendingAction = "bind" | "unbind" | null;

/**
 * What the channel files pane shows before there is a listing to render: no
 * folder bound yet, a bound folder no longer reachable on disk, or a bound
 * folder with nothing in it.
 */
export function BindFolderEmptyState({
  channelId,
  errorMessage,
  onBound,
  reason,
}: BindFolderEmptyStateProps): React.ReactElement {
  const [pendingAction, setPendingAction] = React.useState<PendingAction>(null);
  const binding = useChannelBinding(channelId);
  const busy = pendingAction !== null;

  const handleBind = React.useCallback(async () => {
    setPendingAction("bind");
    try {
      const result = await bindChannelFolder(channelId);
      if (result) onBound?.(result);
    } finally {
      setPendingAction(null);
    }
  }, [channelId, onBound]);

  const handleUnbind = React.useCallback(async () => {
    setPendingAction("unbind");
    try {
      await unbindChannelFolder(channelId);
    } finally {
      setPendingAction(null);
    }
  }, [channelId]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center"
      data-testid="flowstart-files-empty"
    >
      {reason === "unbound" && (
        <>
          <FolderOpen
            aria-hidden="true"
            className="h-8 w-8 text-muted-foreground"
          />
          <p className="text-sm font-medium">No folder linked</p>
          <p className="text-sm text-muted-foreground">
            Link a folder on disk to browse its files from this channel.
          </p>
          <Button
            className="mt-2"
            disabled={busy}
            onClick={handleBind}
            size="sm"
            type="button"
          >
            {pendingAction === "bind" && (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            )}
            Choose folder…
          </Button>
        </>
      )}

      {reason === "missing" && (
        <>
          <AlertTriangle
            aria-hidden="true"
            className="h-8 w-8 text-muted-foreground"
          />
          <p className="text-sm font-medium">Folder unavailable</p>
          {binding?.kind === "local" && (
            <code className="max-w-full break-all text-2xs text-muted-foreground">
              {binding.path}
            </code>
          )}
          {errorMessage && (
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
          )}
          <div className="mt-2 flex gap-2">
            <Button
              disabled={busy}
              onClick={handleBind}
              size="sm"
              type="button"
            >
              {pendingAction === "bind" && (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              )}
              Choose another folder…
            </Button>
            <Button
              disabled={busy}
              onClick={handleUnbind}
              size="sm"
              type="button"
              variant="outline"
            >
              {pendingAction === "unbind" && (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              )}
              Unlink folder
            </Button>
          </div>
        </>
      )}

      {reason === "empty" && (
        <p className="text-sm text-muted-foreground">This folder is empty</p>
      )}
    </div>
  );
}
