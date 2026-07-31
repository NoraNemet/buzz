import {
  type FolderBinding,
  getChannelBinding,
  listBoundLocalRoots,
  removeChannelBinding,
  setChannelBinding,
} from "@/features/flowstart-files/lib/channelFolderBindings";
import type { FileSource } from "@/features/flowstart-files/lib/fileSourceTypes";

/**
 * Imperative glue between the folder picker, the bindings store, and the
 * Rust root allowlist. No React.
 *
 * `source` is resolved through a dynamic import rather than a static one:
 * `lib/fileSource.ts` reads `import.meta.env` at module load to choose
 * between the real Tauri source and the e2e mock, which throws under the
 * plain node test runner this feature's `.test.mjs` files run on. A dynamic
 * import defers that module load to call time, so it only ever happens in the
 * browser; tests always pass a fake `source` and never trigger it.
 */
async function defaultFileSource(): Promise<FileSource> {
  const { getFileSource } = await import(
    "@/features/flowstart-files/lib/fileSource"
  );
  return getFileSource();
}

/**
 * Drop `replaced`'s root from the allowlist if no binding references it any
 * more, swallowing any failure.
 *
 * The check runs against the bindings left standing, so a root two channels
 * share stays allowlisted. A `forgetRoot` rejection is swallowed: the binding
 * is already gone from the user's point of view, and a stale allowlist entry
 * is harmless — the user just keeps a folder they picked themselves reachable.
 */
async function forgetOrphanedRoot(
  replaced: FolderBinding | null,
  source?: FileSource,
): Promise<void> {
  if (replaced?.kind !== "local") return;
  if (listBoundLocalRoots().includes(replaced.path)) return;

  const activeSource = source ?? (await defaultFileSource());
  try {
    await activeSource.forgetRoot(replaced.path);
  } catch {
    // Best-effort: an unreachable allowlist is harmless once the binding is gone.
  }
}

/**
 * Prompt for a folder and bind it to `channelId`.
 *
 * Returns `null` and changes nothing if the user cancels the picker.
 *
 * Rebinding retires the old root exactly as unbinding does. "Choose another
 * folder…" replaces a binding in place rather than routing through
 * {@link unbindChannelFolder}, so without this the previous root's last
 * reference would vanish while it stayed on the Rust allowlist forever —
 * the one way the code could contradict its own documented invariant that a
 * root leaves the allowlist when its last binding goes.
 */
export async function bindChannelFolder(
  channelId: string,
  source?: FileSource,
): Promise<FolderBinding | null> {
  const activeSource = source ?? (await defaultFileSource());
  const binding = await activeSource.pickFolder();
  if (!binding) return null;

  const replaced = getChannelBinding(channelId);
  setChannelBinding(channelId, binding);
  await forgetOrphanedRoot(replaced, activeSource);
  return binding;
}

/**
 * Remove `channelId`'s binding and drop its root from the allowlist, unless
 * another channel still references it.
 */
export async function unbindChannelFolder(
  channelId: string,
  source?: FileSource,
): Promise<void> {
  const binding = getChannelBinding(channelId);
  removeChannelBinding(channelId);
  await forgetOrphanedRoot(binding, source);
}
