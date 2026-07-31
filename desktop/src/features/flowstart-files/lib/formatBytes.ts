/**
 * Human-readable byte sizes for file rows and the viewer header.
 *
 * Ported from omnigent's `fileStatusUtils.ts`.
 */

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/**
 * Format a byte count for display, e.g. `1.2 MB`.
 *
 * Sub-kilobyte values render without a decimal, since `0.5 KB` reads worse
 * than `512 B`. Negative or non-finite input renders as an em dash rather
 * than `NaN`.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const rounded = value >= 100 ? Math.round(value) : Number(value.toFixed(1));
  return `${rounded} ${UNITS[unitIndex]}`;
}
