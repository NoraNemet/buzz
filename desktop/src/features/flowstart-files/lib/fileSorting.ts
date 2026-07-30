import type { DirEntry } from "@/features/flowstart-files/lib/fileSourceTypes";
import type { FilesPaneSort } from "@/features/flowstart-files/lib/filesPanePreferences";
import { isHiddenPath } from "@/features/flowstart-files/lib/pathResolution";

/**
 * Sorting and filtering for directory listings, shared by `FileTree` and
 * `FlatFileList` so the two views always agree on order.
 *
 * Pure and React-free by design: `fileSource.ts` reads `import.meta.env` at
 * module load, which crashes a plain-node test runner, so nothing in this
 * file may import it (directly or transitively) — see `bindingActions.ts`
 * for the dynamic-import pattern that problem otherwise requires.
 */

function compareNames(a: DirEntry, b: DirEntry): number {
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
}

/**
 * Order entries for display.
 *
 * Directories always sort ahead of files, regardless of `sort`. Within a
 * kind: `name` is case-insensitive ascending; `size` is descending with
 * `null` sizes last; `modified` is newest-first with `null` timestamps last.
 * Every branch falls back to case-insensitive name on a tie (including equal
 * sizes/timestamps), so the result is a total, stable order.
 */
export function sortDirEntries(
  entries: DirEntry[],
  sort: FilesPaneSort,
): DirEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;

    if (sort === "size") {
      if (a.sizeBytes === b.sizeBytes) return compareNames(a, b);
      if (a.sizeBytes === null) return 1;
      if (b.sizeBytes === null) return -1;
      return b.sizeBytes - a.sizeBytes;
    }

    if (sort === "modified") {
      if (a.modifiedMs === b.modifiedMs) return compareNames(a, b);
      if (a.modifiedMs === null) return 1;
      if (b.modifiedMs === null) return -1;
      return b.modifiedMs - a.modifiedMs;
    }

    return compareNames(a, b);
  });
}

/**
 * Drop hidden entries (unless `showHidden`) and substring-match `query`
 * case-insensitively against `name`.
 *
 * A blank `query` matches everything, so callers with no search box wired up
 * yet can pass `""` and get the hidden-file filter alone.
 */
export function filterDirEntries(
  entries: DirEntry[],
  opts: { showHidden: boolean; query: string },
): DirEntry[] {
  const query = opts.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (!opts.showHidden && isHiddenPath(entry.relPath)) return false;
    return query.length === 0 || entry.name.toLowerCase().includes(query);
  });
}

/**
 * Build the rows `FlatFileList` renders: display-shaped copies with `name`
 * overridden to the full `relPath`, sorted by that same displayed string.
 *
 * `sortDirEntries` always sorts on `name`, so it has to run *after* the
 * relabeling, not before — sorting the raw entries (name = bare basename)
 * and relabeling afterward orders by a string nobody sees, which reads as
 * random the moment a file's relPath diverges from its basename. Kept here
 * rather than inline in the component so the assembly step is something a
 * `.test.mjs` can pin without a DOM.
 */
export function buildFlatFileRows(
  entries: DirEntry[],
  sort: FilesPaneSort,
): DirEntry[] {
  const displayEntries = entries.map((entry) => ({
    ...entry,
    name: entry.relPath,
  }));
  return sortDirEntries(displayEntries, sort);
}
