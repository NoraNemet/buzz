import { ChevronRight, File } from "lucide-react";
import type * as React from "react";

import { formatBytes } from "@/features/flowstart-files/lib/formatBytes";
import type { DirEntry } from "@/features/flowstart-files/lib/fileSourceTypes";
import { cn } from "@/shared/lib/cn";

export type FileRowProps = {
  /** Indent steps; tree only. `FlatFileList` renders everything at depth 0. */
  depth?: number;
  entry: DirEntry;
  /** Directories only — drives the chevron rotation. */
  expanded?: boolean;
  onActivate: () => void;
  selected: boolean;
};

/** Indent per depth step, and the row's own left padding at depth 0. */
export const FILE_ROW_INDENT_STEP_PX = 16;
export const FILE_ROW_BASE_PAD_PX = 8;

/**
 * A single presentational row shared by `FileTree` and `FlatFileList`.
 *
 * Deliberately dumb: it renders whatever `entry.name` says, so a caller that
 * wants the full relative path instead (`FlatFileList`) passes a shallow copy
 * of the entry with `name` overridden to `relPath` rather than this component
 * growing a second label field. Indentation is inline `paddingLeft`, not a
 * Tailwind class, since depth is unbounded and Tailwind has no arbitrary-value
 * step scale for that.
 */
export function FileRow({
  depth = 0,
  entry,
  expanded = false,
  onActivate,
  selected,
}: FileRowProps): React.ReactElement {
  const isDir = entry.kind === "dir";

  return (
    <button
      aria-expanded={isDir ? expanded : undefined}
      className={cn(
        "flex w-full min-w-0 items-center gap-1.5 rounded-md py-1 pr-2 text-left",
        selected ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
      data-relpath={entry.relPath}
      data-testid="flowstart-file-row"
      onClick={onActivate}
      style={{
        paddingLeft: `${depth * FILE_ROW_INDENT_STEP_PX + FILE_ROW_BASE_PAD_PX}px`,
      }}
      type="button"
    >
      {isDir ? (
        <ChevronRight
          aria-hidden="true"
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
      ) : (
        <File
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
        />
      )}
      <span className="min-w-0 flex-1 truncate text-sm">{entry.name}</span>
      {!isDir && (
        <span className="shrink-0 text-2xs text-muted-foreground">
          {formatBytes(entry.sizeBytes)}
        </span>
      )}
    </button>
  );
}
