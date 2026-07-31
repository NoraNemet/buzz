/**
 * Path heuristics for the fork-local channel file viewer (`flowstart-files`).
 *
 * Ported from omnigent's `looksLikeWorkspaceFilePath` and
 * `toWorkspaceRelativePath` (`web/src/hooks/useWorkspaceChangedFiles.ts`),
 * with the `~`-expansion branch dropped: it needs a home-directory lookup that
 * Buzz has no equivalent for, for marginal benefit.
 *
 * These run against every inline-code span in the message timeline, so they
 * must be cheap and must reject aggressively — a false positive costs a
 * filesystem probe, and a wrong `true` turns a code snippet into a dud link.
 */

/**
 * True when a relative path has any empty, `.`, or `..` segment.
 *
 * Such a path is non-canonical and could traverse outside its base once
 * resolved, so it is never handed to the filesystem layer. The Rust side
 * rejects these too; this is the first of the two gates.
 */
function hasUnsafeSegments(relPath: string): boolean {
  return relPath
    .split("/")
    .some((segment) => segment === "" || segment === "." || segment === "..");
}

/**
 * Heuristic gate: does this inline-code string look like a file path worth
 * probing against the bound folder?
 *
 * Keeps a directory probe from firing for every backtick span (`git status`,
 * `useState`, `npm test`, …). A candidate must have a parent segment before
 * its first slash, must not be absolute, must not be a URL or carry a
 * query/fragment, and must not have whitespace before its first slash — which
 * marks a command like `git diff src/app` rather than a path. Spaces *inside*
 * a segment are allowed, since `docs/Design Notes.md` is a real filename.
 *
 * Absolute paths return `false` here by design: they are handled by
 * {@link collapseToRelative}, which can strip a known root off them first.
 */
export function looksLikeFilePath(text: string): boolean {
  if (!text) return false;
  if (text.startsWith("/")) return false;
  if (text.includes("://")) return false;
  if (text.includes("?") || text.includes("#")) return false;

  const firstSlash = text.indexOf("/");
  if (firstSlash <= 0) return false;
  if (/\s/.test(text.slice(0, firstSlash))) return false;

  const segments = text.split("/");
  if (segments.length < 2) return false;
  return !hasUnsafeSegments(text);
}

/**
 * Resolve a path mentioned in a message to one relative to `root`, or `null`.
 *
 * The filesystem layer speaks paths relative to the bound folder, but agents
 * often write absolute ones. This collapses those onto `root`:
 *
 * - plain relative (`src/app.tsx`) → returned unchanged;
 * - absolute under `root` → returned with `root` stripped.
 *
 * Returns `null` when the path is absolute but outside `root`, is `root`
 * itself, or would still contain a traversal segment after stripping — an
 * absolute path with interior traversal (`/root/ws/../etc/hosts`) strips to
 * `../etc/hosts`, which must not reach the filesystem layer.
 *
 * @param text Raw path string from an inline-code span.
 * @param root Absolute path of the folder bound to the channel, or `null`.
 * @returns A path relative to `root` with no leading slash, or `null`.
 */
export function collapseToRelative(
  text: string,
  root: string | null,
): string | null {
  if (!text) return null;
  if (text.includes("://") || text.includes("?") || text.includes("#")) {
    return null;
  }

  if (!text.startsWith("/")) {
    // A leading "~" is home-relative with no home to expand against.
    if (text.startsWith("~")) return null;
    return hasUnsafeSegments(text) ? null : text;
  }

  if (!root) return null;
  const normalizedRoot = root.replace(/\/+$/, "");
  if (text === normalizedRoot) return null;

  const prefix = `${normalizedRoot}/`;
  if (!text.startsWith(prefix)) return null;

  const relPath = text.slice(prefix.length);
  return hasUnsafeSegments(relPath) ? null : relPath;
}

/**
 * Resolve an inline-code span to a probe-worthy relative path, or `null`.
 *
 * Combines both gates in the order the chip needs them: an absolute path is
 * collapsed against `root` first, then the result is shape-checked. This is
 * what lets `` `/Users/me/proj/src/app.ts` `` become a chip while
 * `` `git status` `` and `` `/etc/passwd` `` do not.
 */
export function resolveChipPath(
  text: string,
  root: string | null,
): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const relPath = collapseToRelative(trimmed, root);
  if (relPath === null) return null;

  return looksLikeFilePath(relPath) ? relPath : null;
}

/** The parent directory of a relative path, or `""` for a top-level entry. */
export function parentDirOf(relPath: string): string {
  const lastSlash = relPath.lastIndexOf("/");
  return lastSlash <= 0 ? "" : relPath.slice(0, lastSlash);
}

/** The final segment of a relative path. */
export function baseNameOf(relPath: string): string {
  const lastSlash = relPath.lastIndexOf("/");
  return lastSlash < 0 ? relPath : relPath.slice(lastSlash + 1);
}

/** True when any segment of `relPath` starts with a dot. */
export function isHiddenPath(relPath: string): boolean {
  return relPath.split("/").some((segment) => segment.startsWith("."));
}
