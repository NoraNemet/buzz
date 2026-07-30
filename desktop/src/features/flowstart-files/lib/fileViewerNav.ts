import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { requireLocalRoot } from "@/features/flowstart-files/lib/fileSourceTypes";

/**
 * Pure navigation and path-resolution helpers for the file viewer header.
 *
 * Kept free of `fileSource.ts` so it stays importable from a plain-node test;
 * everything here is a string computation over a `FolderBinding` the caller
 * already has, never a filesystem call.
 */

export type SiblingNav = {
  nextPath: string | null;
  prevPath: string | null;
};

/**
 * Where the viewer header's prev/next controls would go, given the ordered
 * listing the panel was opened from.
 *
 * A `relPath` absent from `siblings` — a chip resolved from a different
 * channel's listing, for instance — disables both directions rather than
 * guessing a position.
 */
export function siblingNavigation(
  siblings: string[],
  relPath: string,
): SiblingNav {
  const index = siblings.indexOf(relPath);
  if (index === -1) return { nextPath: null, prevPath: null };
  return {
    nextPath: index < siblings.length - 1 ? siblings[index + 1] : null,
    prevPath: index > 0 ? siblings[index - 1] : null,
  };
}

/** Join a root path and a `/`-separated relative path into an absolute one. */
export function absolutePathFor(root: string, relPath: string): string {
  const normalizedRoot = root.replace(/\/+$/, "");
  return relPath ? `${normalizedRoot}/${relPath}` : normalizedRoot;
}

/** The binding's local root, or `null` for a transport with none yet. */
export function resolveLocalRoot(binding: FolderBinding): string | null {
  try {
    return requireLocalRoot(binding);
  } catch {
    return null;
  }
}

/**
 * Absolute on-disk path for `relPath` under `binding`, or `null` when the
 * binding has no local root to resolve against.
 *
 * `FileViewerMedia` needs this rather than `content.relPath` for both
 * "Reveal in Finder" and its alt text — `relPath` alone stays root-relative
 * per the `FileSource` contract and is not a path the OS can open.
 */
export function resolveAbsolutePath(
  binding: FolderBinding,
  relPath: string,
): string | null {
  const root = resolveLocalRoot(binding);
  return root === null ? null : absolutePathFor(root, relPath);
}
