/**
 * Pure matching logic for the file viewer's find-in-file bar.
 *
 * Matches at line granularity — a line either contains the query or it
 * doesn't — rather than per character-offset occurrence. That is what lets
 * the viewer satisfy find-in-file by scrolling a matched line into view
 * instead of splitting `FileViewerBody`'s syntax-highlighted spans by
 * character position.
 */

/** Every line index (0-based) whose text contains `query`, case-insensitively. */
export function findMatchingLines(lines: string[], query: string): number[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const needle = trimmed.toLowerCase();
  const matches: number[] = [];
  lines.forEach((line, index) => {
    if (line.toLowerCase().includes(needle)) matches.push(index);
  });
  return matches;
}

/**
 * Index into a match list to move to next, wrapping from the last match back
 * to the first.
 *
 * Assumes `currentIndex` is already a valid index when `matchCount > 0` — the
 * caller resets it to `0` whenever the match list itself changes, so this
 * only ever steps between positions that exist.
 */
export function nextMatchIndex(
  matchCount: number,
  currentIndex: number,
): number {
  if (matchCount === 0) return -1;
  return (currentIndex + 1) % matchCount;
}

/**
 * Index into a match list to move to previous, wrapping from the first match
 * to the last.
 */
export function previousMatchIndex(
  matchCount: number,
  currentIndex: number,
): number {
  if (matchCount === 0) return -1;
  return (currentIndex - 1 + matchCount) % matchCount;
}
