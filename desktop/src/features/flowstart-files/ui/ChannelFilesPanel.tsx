import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Eye,
  EyeOff,
  FolderTree,
  List,
  RefreshCw,
  X,
} from "lucide-react";
import * as React from "react";

import { useChannelBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { getFileSource } from "@/features/flowstart-files/lib/fileSource";
import { rootKeyOf } from "@/features/flowstart-files/lib/fileSourceTypes";
import { resolveFilesPaneBodyState } from "@/features/flowstart-files/lib/filesPaneBodyState";
import {
  type FilesPaneSort,
  setFilesPanePreferences,
  useFilesPanePreferences,
} from "@/features/flowstart-files/lib/filesPanePreferences";
import { baseNameOf } from "@/features/flowstart-files/lib/pathResolution";
import { BindFolderEmptyState } from "@/features/flowstart-files/ui/BindFolderEmptyState";
import { FileTree } from "@/features/flowstart-files/ui/FileTree";
import { FlatFileList } from "@/features/flowstart-files/ui/FlatFileList";
import {
  openFileInPane,
  useChannelFilesPane,
} from "@/features/flowstart-files/useChannelFilesPane";
import { useEscapeKey } from "@/shared/hooks/useEscapeKey";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { Input } from "@/shared/ui/input";

export type ChannelFilesPanelProps = {
  channelId: string;
  isSinglePanelView: boolean;
  layout: "split" | "standalone";
  onClose: () => void;
  transparentChrome?: boolean;
};

const SORT_OPTIONS: ReadonlyArray<{ label: string; value: FilesPaneSort }> = [
  { label: "Name", value: "name" },
  { label: "Size", value: "size" },
  { label: "Modified", value: "modified" },
];

/**
 * Chrome around `FileTree`/`FlatFileList`/`BindFolderEmptyState`: the header
 * controls, the search box, and the logic deciding which body to render.
 *
 * The root listing is fetched here too, under the exact query key `FileTree`
 * uses for its own root-level query (`["flowstart-files", "list",
 * rootKeyOf(binding), ""]`). That is deliberate rather than an oversight:
 * React Query dedupes identical keys into one cache entry, so this is not a
 * second network request racing the tree's own root query, and it is what
 * lets the body-selection logic below see the error/empty states without
 * either renderer growing an "empty" or "errored" output of its own.
 */
export function ChannelFilesPanel({
  channelId,
  isSinglePanelView,
  layout,
  onClose,
  transparentChrome = false,
}: ChannelFilesPanelProps): React.ReactElement {
  const binding = useChannelBinding(channelId);
  const { showHidden, sort, view } = useFilesPanePreferences();
  const [query, setQuery] = React.useState("");
  const { activeFile: selectedPath } = useChannelFilesPane(channelId);
  const queryClient = useQueryClient();

  useEscapeKey(onClose, isSinglePanelView);

  const rootKey = binding ? rootKeyOf(binding) : null;
  const rootQuery = useQuery({
    enabled: binding !== null,
    queryFn: () => {
      if (!binding) return Promise.resolve([]);
      return getFileSource().listDir(binding, "");
    },
    queryKey: ["flowstart-files", "list", rootKey ?? "unbound", ""] as const,
  });

  const invalidateAll = React.useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["flowstart-files"] });
  }, [queryClient]);

  // Substitute for a filesystem watcher: catch changes made while the window
  // was unfocused (an agent editing files, a git checkout, …) the moment the
  // user comes back to look.
  React.useEffect(() => {
    window.addEventListener("focus", invalidateAll);
    return () => window.removeEventListener("focus", invalidateAll);
  }, [invalidateAll]);

  const handleSelect = React.useCallback(
    (relPath: string) => {
      openFileInPane(channelId, relPath);
    },
    [channelId],
  );

  const bodyState = resolveFilesPaneBodyState({
    hasBinding: binding !== null,
    isEmpty: rootQuery.data !== undefined && rootQuery.data.length === 0,
    isError: rootQuery.isError,
  });

  const rootBasename = rootKey ? baseNameOf(rootKey) : null;
  const horizontalPad = layout === "standalone" ? "px-4" : "px-3";

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col",
        !transparentChrome && "border-l border-border bg-background",
      )}
      data-testid="flowstart-files-pane"
    >
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 border-b border-border",
          horizontalPad,
          layout === "standalone" ? "py-3" : "py-2",
        )}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">Files</p>
          {rootBasename && (
            <p
              className="truncate text-2xs text-muted-foreground"
              title={rootKey ?? undefined}
            >
              {rootBasename}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label="Tree view"
            aria-pressed={view === "tree"}
            onClick={() => setFilesPanePreferences({ view: "tree" })}
            size="icon"
            type="button"
            variant={view === "tree" ? "secondary" : "ghost"}
          >
            <FolderTree aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Flat view"
            aria-pressed={view === "flat"}
            onClick={() => setFilesPanePreferences({ view: "flat" })}
            size="icon"
            type="button"
            variant={view === "flat" ? "secondary" : "ghost"}
          >
            <List aria-hidden="true" className="h-4 w-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label="Sort files"
                size="icon"
                type="button"
                variant="ghost"
              >
                <ArrowUpDown aria-hidden="true" className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                onValueChange={(value) =>
                  setFilesPanePreferences({ sort: value as FilesPaneSort })
                }
                value={sort}
              >
                {SORT_OPTIONS.map((option) => (
                  <DropdownMenuRadioItem
                    key={option.value}
                    value={option.value}
                  >
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            aria-label={showHidden ? "Hide hidden files" : "Show hidden files"}
            aria-pressed={showHidden}
            onClick={() => setFilesPanePreferences({ showHidden: !showHidden })}
            size="icon"
            type="button"
            variant="ghost"
          >
            {showHidden ? (
              <EyeOff aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Eye aria-hidden="true" className="h-4 w-4" />
            )}
          </Button>
          <Button
            aria-label="Refresh files"
            onClick={invalidateAll}
            size="icon"
            type="button"
            variant="ghost"
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Close files panel"
            onClick={onClose}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className={cn("shrink-0 py-2", horizontalPad)}>
        <Input
          aria-label="Filter files"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter files…"
          value={query}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1">
        {bodyState === "unbound" && (
          <BindFolderEmptyState channelId={channelId} reason="unbound" />
        )}
        {bodyState === "missing" && (
          <BindFolderEmptyState
            channelId={channelId}
            errorMessage={
              rootQuery.error instanceof Error
                ? rootQuery.error.message
                : undefined
            }
            reason="missing"
          />
        )}
        {bodyState === "empty" && (
          <BindFolderEmptyState channelId={channelId} reason="empty" />
        )}
        {bodyState === "listing" && binding ? (
          view === "tree" ? (
            <FileTree
              binding={binding}
              onSelect={handleSelect}
              query={query}
              selectedPath={selectedPath}
              showHidden={showHidden}
              sort={sort}
            />
          ) : (
            <FlatFileList
              binding={binding}
              onSelect={handleSelect}
              query={query}
              selectedPath={selectedPath}
              showHidden={showHidden}
              sort={sort}
            />
          )
        ) : null}
      </div>
    </div>
  );
}
