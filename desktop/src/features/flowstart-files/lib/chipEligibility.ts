/**
 * Whether an inline-code span's resolved path should render as a clickable
 * file chip, given everything `FilePathChip` reads from hooks and stores.
 *
 * Pure and React-free so the gating decision is unit-testable without a DOM.
 * `FilePathChip` computes each field via `useParams`, `useChannelRootPath`,
 * `resolveChipPath`, and `useFileExists`, then hands the results here rather
 * than inlining the boolean expression next to the hook calls.
 */
export type ChipEligibilityInput = {
  /** Channel the code span was rendered in, or `undefined` off-channel. */
  channelId: string | null | undefined;
  /** Whether `relPath` was confirmed to exist under `root`. */
  exists: boolean | undefined;
  /** Path relative to `root`, or `null` when the span's text is not path-shaped. */
  relPath: string | null;
  /** Bound local root for `channelId`, or `null` when nothing is bound. */
  root: string | null;
};

/**
 * A discriminated result rather than a bare boolean: the eligible branch
 * carries `channelId` and `relPath` narrowed to non-nullable strings, so the
 * caller can pass them straight to `openFileInPane` without re-deriving the
 * same null checks this function already made.
 */
export type ChipEligibility =
  | { eligible: false }
  | { channelId: string; eligible: true; relPath: string };

/**
 * A chip needs a channel to open the pane in, a bound root to resolve
 * against, a path shape-checked against that root, and a confirmed-positive
 * existence probe. `exists` must be exactly `true` — `undefined` (not yet
 * probed) and `false` (probed and absent) both stay inert.
 */
export function resolveChipEligibility({
  channelId,
  exists,
  relPath,
  root,
}: ChipEligibilityInput): ChipEligibility {
  if (!channelId || root === null || relPath === null || exists !== true) {
    return { eligible: false };
  }
  return { channelId, eligible: true, relPath };
}
