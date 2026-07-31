import { useQuery } from "@tanstack/react-query";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  FolderOpen,
  Search,
  WrapText,
  X,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { getFileSource } from "@/features/flowstart-files/lib/fileSource";
import { rootKeyOf } from "@/features/flowstart-files/lib/fileSourceTypes";
import {
  resolveAbsolutePath,
  siblingNavigation,
} from "@/features/flowstart-files/lib/fileViewerNav";
import {
  findMatchingLines,
  nextMatchIndex,
  previousMatchIndex,
} from "@/features/flowstart-files/lib/fileViewerSearch";
import {
  baseNameOf,
  parentDirOf,
} from "@/features/flowstart-files/lib/pathResolution";
import { FileViewerBody } from "@/features/flowstart-files/ui/FileViewerBody";
import { FileViewerMedia } from "@/features/flowstart-files/ui/FileViewerMedia";
import { openFileInPane } from "@/features/flowstart-files/useChannelFilesPane";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Shimmer } from "@/shared/ui/Shimmer";

export type FileViewerPanelProps = {
  binding: FolderBinding;
  channelId: string;
  onBack: () => void;
  relPath: string;
  /** Ordered file paths in the current listing, for prev/next. */
  siblings: string[];
};

/**
 * Header and body chrome for a single open file: navigation, find-in-file,
 * a wrap toggle, copy-path, reveal-in-Finder, and the body dispatch between
 * {@link FileViewerBody} and {@link FileViewerMedia}.
 *
 * The breadcrumb's `title` carries the resolved root path rather than just
 * looking decorative — a file chip in a cross-channel search result resolves
 * against whichever channel is currently active, so it can silently open a
 * same-named file from the wrong project. Showing the root on hover is the
 * only signal that happened.
 *
 * Find-in-file matches at line granularity and scrolls the current match
 * into view, rather than overlaying `<mark>`s inside `FileViewerBody`'s
 * syntax-highlighted spans — see {@link findMatchingLines}.
 */
export function FileViewerPanel({
  binding,
  channelId,
  onBack,
  relPath,
  siblings,
}: FileViewerPanelProps): React.ReactElement {
  const [wrap, setWrap] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeMatchIndex, setActiveMatchIndex] = React.useState(-1);
  const rootKey = rootKeyOf(binding);
  const absolutePath = resolveAbsolutePath(binding, relPath);
  const nav = React.useMemo(
    () => siblingNavigation(siblings, relPath),
    [siblings, relPath],
  );

  const readQuery = useQuery({
    queryFn: () => getFileSource().readFile(binding, relPath),
    queryKey: ["flowstart-files", "read", rootKey, relPath] as const,
  });

  const isTextFile = readQuery.data?.encoding === "utf-8";
  const lines = React.useMemo(() => {
    if (readQuery.data?.encoding !== "utf-8") return [];
    return readQuery.data.content.split("\n");
  }, [readQuery.data]);

  const matches = React.useMemo(
    () => (searchOpen ? findMatchingLines(lines, searchQuery) : []),
    [searchOpen, lines, searchQuery],
  );

  // Reset to the first match whenever the match set itself changes (new
  // query, reopened search, or a different file loaded via prev/next) —
  // never when only the current position changes via next/previous.
  React.useEffect(() => {
    setActiveMatchIndex(matches.length > 0 ? 0 : -1);
  }, [matches]);

  const activeMatchLine =
    activeMatchIndex >= 0 && activeMatchIndex < matches.length
      ? matches[activeMatchIndex]
      : null;

  const goToSibling = React.useCallback(
    (path: string | null) => {
      if (path === null) return;
      openFileInPane(channelId, path);
    },
    [channelId],
  );

  const closeSearch = React.useCallback(() => {
    setSearchOpen(false);
    setSearchQuery("");
  }, []);

  const toggleSearch = React.useCallback(() => {
    setSearchOpen((open) => {
      if (open) setSearchQuery("");
      return !open;
    });
  }, []);

  const goToNextMatch = React.useCallback(() => {
    setActiveMatchIndex((current) => nextMatchIndex(matches.length, current));
  }, [matches.length]);

  const goToPreviousMatch = React.useCallback(() => {
    setActiveMatchIndex((current) =>
      previousMatchIndex(matches.length, current),
    );
  }, [matches.length]);

  const handleSearchKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSearch();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (event.shiftKey) goToPreviousMatch();
        else goToNextMatch();
      }
    },
    [closeSearch, goToNextMatch, goToPreviousMatch],
  );

  const handleCopyPath = React.useCallback(() => {
    if (!absolutePath) return;
    navigator.clipboard
      .writeText(absolutePath)
      .then(() => toast.success("Path copied"))
      .catch(() => toast.error("Couldn't copy path"));
  }, [absolutePath]);

  const handleReveal = React.useCallback(() => {
    if (!absolutePath) return;
    revealItemInDir(absolutePath).catch(() => {
      toast.error("Couldn't reveal this file in Finder");
    });
  }, [absolutePath]);

  const basename = baseNameOf(relPath);
  const parentPath = parentDirOf(relPath);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-testid="flowstart-file-viewer"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            aria-label="Back to file list"
            onClick={onBack}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          </Button>
          <div className="min-w-0" title={rootKey}>
            {parentPath && (
              <p className="truncate text-2xs text-muted-foreground">
                {parentPath}
              </p>
            )}
            <p className="truncate text-sm font-medium">{basename}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label="Previous file"
            disabled={nav.prevPath === null}
            onClick={() => goToSibling(nav.prevPath)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Next file"
            disabled={nav.nextPath === null}
            onClick={() => goToSibling(nav.nextPath)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label={searchOpen ? "Close find in file" : "Find in file"}
            aria-pressed={searchOpen}
            disabled={!isTextFile}
            onClick={toggleSearch}
            size="icon"
            type="button"
            variant={searchOpen ? "secondary" : "ghost"}
          >
            <Search aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label={wrap ? "Disable line wrap" : "Enable line wrap"}
            aria-pressed={wrap}
            onClick={() => setWrap((prev) => !prev)}
            size="icon"
            type="button"
            variant={wrap ? "secondary" : "ghost"}
          >
            <WrapText aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Copy path"
            disabled={absolutePath === null}
            onClick={handleCopyPath}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Copy aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Reveal in Finder"
            disabled={absolutePath === null}
            onClick={handleReveal}
            size="icon"
            type="button"
            variant="ghost"
          >
            <FolderOpen aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {searchOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <Input
            aria-label="Find in file"
            autoFocus
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Find in file…"
            value={searchQuery}
          />
          <span className="w-16 shrink-0 text-2xs text-muted-foreground">
            {matches.length === 0
              ? searchQuery && "No matches"
              : `${activeMatchIndex + 1} of ${matches.length}`}
          </span>
          <Button
            aria-label="Previous match"
            disabled={matches.length === 0}
            onClick={goToPreviousMatch}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronUp aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Next match"
            disabled={matches.length === 0}
            onClick={goToNextMatch}
            size="icon"
            type="button"
            variant="ghost"
          >
            <ChevronDown aria-hidden="true" className="h-4 w-4" />
          </Button>
          <Button
            aria-label="Close find in file"
            onClick={closeSearch}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {readQuery.isLoading && (
          <div className="flex h-full items-center justify-center p-6">
            <Shimmer className="text-sm text-muted-foreground">
              Loading file…
            </Shimmer>
          </div>
        )}
        {readQuery.isError && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-destructive">
              {readQuery.error instanceof Error
                ? readQuery.error.message
                : "Couldn't read this file."}
            </p>
            <Button
              onClick={() => readQuery.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Retry
            </Button>
          </div>
        )}
        {readQuery.data &&
          (readQuery.data.encoding === "utf-8" ? (
            <FileViewerBody
              activeMatchLine={activeMatchLine}
              content={readQuery.data}
              wrap={wrap}
            />
          ) : absolutePath !== null ? (
            <FileViewerMedia
              absolutePath={absolutePath}
              content={readQuery.data}
            />
          ) : (
            // Every `FileSource.readFile` implementation calls
            // `requireLocalRoot` internally, so a successful read implies a
            // local binding and this branch is unreached in practice. It
            // exists so a non-local root never reaches `FileViewerMedia`
            // disguised as one — that prop is a real filesystem path, not a
            // root-relative one, and a caught reveal-in-Finder error would be
            // the only symptom.
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-destructive">
              Couldn't resolve this file's location.
            </div>
          ))}
      </div>
    </div>
  );
}
