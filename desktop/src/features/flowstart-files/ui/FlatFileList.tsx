import { useQuery } from "@tanstack/react-query";
import * as React from "react";

import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { getFileSource } from "@/features/flowstart-files/lib/fileSource";
import {
  buildFlatFileRows,
  filterDirEntries,
} from "@/features/flowstart-files/lib/fileSorting";
import {
  type DirEntry,
  type FileSource,
  rootKeyOf,
} from "@/features/flowstart-files/lib/fileSourceTypes";
import type { FilesPaneSort } from "@/features/flowstart-files/lib/filesPanePreferences";
import { FileRow } from "@/features/flowstart-files/ui/FileRow";

export type FlatFileListProps = {
  binding: FolderBinding;
  onSelect: (relPath: string) => void;
  /** Case-insensitive substring match against each entry's name. */
  query: string;
  selectedPath: string | null;
  showHidden: boolean;
  sort: FilesPaneSort;
};

const ENTRY_CAP = 2000;

type FlatListing = {
  entries: DirEntry[];
  truncated: boolean;
};

/**
 * Every file under `binding`, gathered by walking directories breadth-first.
 *
 * Only files count toward `cap` and land in the result — a directory carries
 * no content of its own in a flat view, and counting it would let a folder
 * full of empty subdirectories crowd out real files before the cap even sees
 * them. `showHidden` is applied *during* the walk, not just at render, so a
 * dotfile-heavy tree (`.git`, a cache dir, …) can't burn the whole budget on
 * entries nobody will see.
 */
async function collectFiles(
  source: FileSource,
  binding: FolderBinding,
  showHidden: boolean,
  cap: number,
): Promise<FlatListing> {
  const collected: DirEntry[] = [];
  const queue: string[] = [""];

  // `<=`, not `<`: landing on exactly `cap` files doesn't yet tell us whether
  // there's more beyond the boundary, and understating truncation is worse
  // than one extra directory read — see the module doc comment.
  while (queue.length > 0 && collected.length <= cap) {
    // Non-null: the loop guard just confirmed queue.length > 0.
    const relPath = queue.shift() as string;
    const children = await source.listDir(binding, relPath);
    const visible = filterDirEntries(children, { query: "", showHidden });

    for (const child of visible) {
      if (child.kind === "dir") {
        queue.push(child.relPath);
        continue;
      }
      collected.push(child);
      if (collected.length > cap) break;
    }
  }

  const truncated = collected.length > cap;
  return {
    entries: truncated ? collected.slice(0, cap) : collected,
    truncated,
  };
}

/**
 * Flat, recursively-collected file listing — the alternative view to
 * `FileTree` for a folder whose structure isn't worth a hierarchy.
 *
 * Same props as `FileTree` so the pane can swap between the two views without
 * a prop-shape change. Rows show the full `relPath` rather than the bare
 * name, since without indentation a filename alone gives no sense of where
 * the file lives.
 */
export function FlatFileList({
  binding,
  onSelect,
  query,
  selectedPath,
  showHidden,
  sort,
}: FlatFileListProps): React.ReactElement {
  const rootKey = rootKeyOf(binding);

  const flatQuery = useQuery({
    queryFn: () =>
      collectFiles(getFileSource(), binding, showHidden, ENTRY_CAP),
    queryKey: ["flowstart-files", "flat", rootKey, showHidden],
  });

  const rows = React.useMemo(() => {
    if (!flatQuery.data) return [];
    // Hidden-path filtering already happened during the walk (see
    // `collectFiles`); this pass only narrows by the search box, matched
    // against the same bare `name` field `FileTree` filters on, before
    // `buildFlatFileRows` relabels it to the full `relPath` for display.
    const matching = filterDirEntries(flatQuery.data.entries, {
      query,
      showHidden: true,
    });
    return buildFlatFileRows(matching, sort);
  }, [flatQuery.data, query, sort]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: role+data-testid stay on one element for the e2e suite; loading/error/footer rows aren't list items, so a real <ul> can't hold them.
    <div data-testid="flowstart-files-list" role="list">
      {flatQuery.isLoading && (
        <p className="px-2 py-1 text-2xs text-muted-foreground">Loading…</p>
      )}
      {flatQuery.isError && (
        <p className="px-2 py-1 text-2xs text-destructive">
          Failed to load:{" "}
          {flatQuery.error instanceof Error
            ? flatQuery.error.message
            : "Unknown error"}
        </p>
      )}
      {/* Without this the filter box looks broken rather than merely empty: */}
      {/* the body goes blank with no indication a filter caused it. */}
      {flatQuery.data && query !== "" && rows.length === 0 && (
        <p className="px-2 py-1 text-2xs text-muted-foreground">
          No files match “{query}”
        </p>
      )}
      {rows.map((entry) => (
        // biome-ignore lint/a11y/useSemanticElements: parent is a role="list" div, not a real <ul> — see comment above.
        <div key={entry.relPath} role="listitem">
          <FileRow
            entry={entry}
            onActivate={() => onSelect(entry.relPath)}
            selected={entry.relPath === selectedPath}
          />
        </div>
      ))}
      {/* The cap applies to the walk, which happens before the filter — so */}
      {/* while a filter is active this footer would sit under a handful of */}
      {/* rows claiming 2000 of them, which is worse than saying nothing. */}
      {flatQuery.data?.truncated && query === "" && (
        <p className="px-2 py-1 text-2xs text-muted-foreground">
          Showing first {ENTRY_CAP} files
        </p>
      )}
    </div>
  );
}
