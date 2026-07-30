/**
 * What the channel files pane shows below its header, given the current
 * binding and the root listing's query state.
 *
 * Pure and React-free so it can be pinned by a plain-node test without
 * touching `fileSource.ts` (which reads `import.meta.env` at module load).
 */
export type FilesPaneBodyState = "unbound" | "missing" | "empty" | "listing";

/**
 * Resolve the body state in the order the pane must check it: no binding at
 * all short-circuits before either query outcome; a failed listing (folder
 * moved or deleted) takes priority over a merely-empty one, since a stalled
 * fetch and a genuinely empty folder both leave `isEmpty` and `isError`
 * false/false until the request settles one way or the other.
 */
export function resolveFilesPaneBodyState(params: {
  hasBinding: boolean;
  isError: boolean;
  isEmpty: boolean;
}): FilesPaneBodyState {
  if (!params.hasBinding) return "unbound";
  if (params.isError) return "missing";
  if (params.isEmpty) return "empty";
  return "listing";
}
