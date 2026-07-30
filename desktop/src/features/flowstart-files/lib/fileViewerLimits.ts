import { MAX_HIGHLIGHT_LINES } from "@/features/flowstart-files/lib/highlight";

/**
 * Rows the text viewer will render for one file.
 *
 * Shares {@link MAX_HIGHLIGHT_LINES} rather than picking its own number: a
 * file past the highlighter's ceiling is exactly the file whose row count is
 * worth bounding, and two separate limits would produce a stretch of
 * unhighlighted rows that looks like a rendering bug rather than a cap.
 */
export const MAX_VIEWER_LINES = MAX_HIGHLIGHT_LINES;

export type ViewerLimits = {
  /** More lines than {@link MAX_VIEWER_LINES}, so the tail is not rendered. */
  capped: boolean;
  /** The Rust layer already cut the payload at its byte ceiling. */
  truncated: boolean;
};

/**
 * One sentence describing whatever the viewer is *not* showing, or `null`
 * when it is showing the whole file.
 *
 * The two limits stack — a 2 MB `.log` is both byte-truncated upstream and
 * line-capped here — so they compose into a single banner instead of two
 * stacked ones saying overlapping things.
 */
export function describeViewerLimits({
  capped,
  truncated,
}: ViewerLimits): string | null {
  const lines = MAX_VIEWER_LINES.toLocaleString("en-US");
  if (capped && truncated) {
    return `Showing the first ${lines} lines of the first 2 MB of this file.`;
  }
  if (capped) return `Showing the first ${lines} lines of this file.`;
  if (truncated) return "Showing the first 2 MB of this file.";
  return null;
}
