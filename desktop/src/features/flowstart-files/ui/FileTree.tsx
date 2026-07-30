import { useQueries } from "@tanstack/react-query";
import * as React from "react";

import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { getFileSource } from "@/features/flowstart-files/lib/fileSource";
import {
  filterDirEntries,
  sortDirEntries,
} from "@/features/flowstart-files/lib/fileSorting";
import {
  type DirEntry,
  rootKeyOf,
} from "@/features/flowstart-files/lib/fileSourceTypes";
import type { FilesPaneSort } from "@/features/flowstart-files/lib/filesPanePreferences";
import { parentDirOf } from "@/features/flowstart-files/lib/pathResolution";
import {
  FILE_ROW_BASE_PAD_PX,
  FILE_ROW_INDENT_STEP_PX,
  FileRow,
} from "@/features/flowstart-files/ui/FileRow";
import { cn } from "@/shared/lib/cn";

export type FileTreeProps = {
  binding: FolderBinding;
  onSelect: (relPath: string) => void;
  /** Case-insensitive substring match against each entry's name. */
  query: string;
  selectedPath: string | null;
  showHidden: boolean;
  sort: FilesPaneSort;
};

type DirQueryState = {
  data: DirEntry[] | undefined;
  error: Error | null;
  isError: boolean;
  isLoading: boolean;
};

type EntryRow = {
  depth: number;
  entry: DirEntry;
  expanded: boolean;
  kind: "entry";
  relPath: string;
};

type StatusRow = {
  depth: number;
  kind: "status";
  message?: string;
  relPath: string;
  status: "loading" | "error";
};

type VisibleRow = EntryRow | StatusRow;

function listQueryKey(binding: FolderBinding, relPath: string) {
  return ["flowstart-files", "list", rootKeyOf(binding), relPath] as const;
}

/**
 * Flatten the currently-expanded subtree into the rows the container renders.
 *
 * A directory's own row is pushed by its *parent's* iteration; this function
 * only ever recurses into a path once that path is already known-expanded,
 * so `depth` always matches the indentation of whatever asked for it — the
 * root's own loading/error state (depth 0, no parent row) included.
 */
function collectVisibleRows(
  dirStates: Map<string, DirQueryState>,
  expandedPaths: Set<string>,
  sort: FilesPaneSort,
  showHidden: boolean,
  query: string,
  relPath: string,
  depth: number,
): VisibleRow[] {
  const state = dirStates.get(relPath);
  if (!state) return [];
  if (state.isLoading)
    return [{ depth, kind: "status", relPath, status: "loading" }];
  if (state.isError) {
    return [
      {
        depth,
        kind: "status",
        message: state.error?.message,
        relPath,
        status: "error",
      },
    ];
  }

  const visible = sortDirEntries(
    filterDirEntries(state.data ?? [], { query, showHidden }),
    sort,
  );

  const rows: VisibleRow[] = [];
  for (const entry of visible) {
    const expanded = entry.kind === "dir" && expandedPaths.has(entry.relPath);
    rows.push({
      depth,
      entry,
      expanded,
      kind: "entry",
      relPath: entry.relPath,
    });
    if (expanded) {
      rows.push(
        ...collectVisibleRows(
          dirStates,
          expandedPaths,
          sort,
          showHidden,
          query,
          entry.relPath,
          depth + 1,
        ),
      );
    }
  }
  return rows;
}

/**
 * Lazy-expanding directory tree.
 *
 * The root listing and every currently-expanded directory are each their own
 * React Query entry, keyed off `rootKeyOf(binding)` so a rebind to a
 * different folder never serves stale data from the last one. Which
 * directories are open is local component state, not a persisted
 * preference — that's a property of this browsing session, unlike `sort`,
 * `showHidden`, and `query`, which the caller owns and passes down so this
 * component never needs its own read of the preferences store.
 */
export function FileTree({
  binding,
  onSelect,
  query,
  selectedPath,
  showHidden,
  sort,
}: FileTreeProps): React.ReactElement {
  const [expandedPaths, setExpandedPaths] = React.useState<Set<string>>(
    () => new Set(),
  );
  const containerRef = React.useRef<HTMLDivElement>(null);

  const rootKey = rootKeyOf(binding);
  const prevRootKeyRef = React.useRef(rootKey);
  React.useEffect(() => {
    if (prevRootKeyRef.current === rootKey) return;
    prevRootKeyRef.current = rootKey;
    // Expansion state is meaningless for a different folder; carrying it over
    // would just fire queries for paths that may not exist under the new root.
    setExpandedPaths(new Set());
  }, [rootKey]);

  const dirPaths = React.useMemo(
    () => ["", ...[...expandedPaths].sort()],
    [expandedPaths],
  );

  const queries = useQueries({
    queries: dirPaths.map((relPath) => ({
      queryFn: () => getFileSource().listDir(binding, relPath),
      queryKey: listQueryKey(binding, relPath),
    })),
  });

  const dirStates = React.useMemo(() => {
    const map = new Map<string, DirQueryState>();
    dirPaths.forEach((relPath, index) => {
      const dirQuery = queries[index];
      map.set(relPath, {
        data: dirQuery?.data,
        error: dirQuery?.error instanceof Error ? dirQuery.error : null,
        isError: dirQuery?.isError ?? false,
        isLoading: dirQuery?.isLoading ?? false,
      });
    });
    return map;
  }, [dirPaths, queries]);

  const visibleRows = React.useMemo(
    () =>
      collectVisibleRows(
        dirStates,
        expandedPaths,
        sort,
        showHidden,
        query,
        "",
        0,
      ),
    [dirStates, expandedPaths, sort, showHidden, query],
  );

  const navigableRows = React.useMemo(
    () => visibleRows.filter((row): row is EntryRow => row.kind === "entry"),
    [visibleRows],
  );

  const focusRow = React.useCallback((relPath: string) => {
    containerRef.current
      ?.querySelector<HTMLButtonElement>(
        `[data-testid="flowstart-file-row"][data-relpath="${CSS.escape(relPath)}"]`,
      )
      ?.focus();
  }, []);

  const toggleExpanded = React.useCallback((relPath: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) next.delete(relPath);
      else next.add(relPath);
      return next;
    });
  }, []);

  const handleActivate = React.useCallback(
    (row: EntryRow) => {
      if (row.entry.kind === "dir") {
        toggleExpanded(row.relPath);
      } else {
        onSelect(row.relPath);
      }
    },
    [onSelect, toggleExpanded],
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const rowEl = (event.target as HTMLElement).closest<HTMLElement>(
        '[data-testid="flowstart-file-row"]',
      );
      const currentPath = rowEl?.getAttribute("data-relpath");
      if (currentPath === null || currentPath === undefined) return;

      const index = navigableRows.findIndex(
        (row) => row.relPath === currentPath,
      );
      if (index === -1) return;
      const row = navigableRows[index];

      switch (event.key) {
        case "ArrowDown": {
          event.preventDefault();
          const next = navigableRows[index + 1];
          if (next) focusRow(next.relPath);
          break;
        }
        case "ArrowUp": {
          event.preventDefault();
          const prev = navigableRows[index - 1];
          if (prev) focusRow(prev.relPath);
          break;
        }
        case "ArrowRight": {
          event.preventDefault();
          if (row.entry.kind !== "dir") break;
          if (!row.expanded) {
            toggleExpanded(row.relPath);
            break;
          }
          const next = navigableRows[index + 1];
          if (next && next.depth > row.depth) focusRow(next.relPath);
          break;
        }
        case "ArrowLeft": {
          event.preventDefault();
          if (row.entry.kind === "dir" && row.expanded) {
            toggleExpanded(row.relPath);
            break;
          }
          const parentPath = parentDirOf(row.relPath);
          const parentRow = navigableRows.find(
            (candidate) => candidate.relPath === parentPath,
          );
          if (parentRow) focusRow(parentRow.relPath);
          break;
        }
        default:
          break;
      }
    },
    [focusRow, navigableRows, toggleExpanded],
  );

  return (
    <div
      data-testid="flowstart-files-list"
      onKeyDown={handleKeyDown}
      ref={containerRef}
      role="tree"
    >
      {/* An empty *unfiltered* root is `ChannelFilesPanel`'s "empty" body */}
      {/* state, so this only ever speaks for the filter box — which would */}
      {/* otherwise blank the pane with no hint of why. */}
      {query !== "" && visibleRows.length === 0 && (
        <p className="px-2 py-1 text-2xs text-muted-foreground">
          No files match “{query}”
        </p>
      )}
      {visibleRows.map((row) =>
        row.kind === "status" ? (
          <div
            className={cn(
              "py-1 text-2xs",
              row.status === "error"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
            key={`${row.relPath}:status`}
            style={{
              paddingLeft: `${row.depth * FILE_ROW_INDENT_STEP_PX + FILE_ROW_BASE_PAD_PX}px`,
            }}
          >
            {row.status === "error"
              ? `Failed to load: ${row.message ?? "Unknown error"}`
              : "Loading…"}
          </div>
        ) : (
          <div
            aria-expanded={row.entry.kind === "dir" ? row.expanded : undefined}
            aria-level={row.depth + 1}
            key={row.relPath}
            role="treeitem"
            // The nested FileRow <button> is the actual focus target (arrow-key
            // navigation calls .focus() on it directly); this wrapper only
            // carries the treeitem semantics, so it's excluded from Tab order.
            tabIndex={-1}
          >
            <FileRow
              depth={row.depth}
              entry={row.entry}
              expanded={row.expanded}
              onActivate={() => handleActivate(row)}
              selected={row.relPath === selectedPath}
            />
          </div>
        ),
      )}
    </div>
  );
}
