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
 * Prompt for a folder and bind it to `channelId`.
 *
 * Returns `null` and changes nothing if the user cancels the picker.
 */
export async function bindChannelFolder(
  channelId: string,
  source?: FileSource,
): Promise<FolderBinding | null> {
  const activeSource = source ?? (await defaultFileSource());
  const binding = await activeSource.pickFolder();
  if (!binding) return null;

  setChannelBinding(channelId, binding);
  return binding;
}

/**
 * Remove `channelId`'s binding and drop its root from the allowlist, unless
 * another channel still references it.
 *
 * A root shared by two channels must stay allowlisted, so the check runs
 * *after* the removal, against the bindings left standing. A `forgetRoot`
 * rejection is swallowed: the binding is already gone from the user's point
 * of view, and a stale allowlist entry is harmless.
 */
export async function unbindChannelFolder(
  channelId: string,
  source?: FileSource,
): Promise<void> {
  const binding = getChannelBinding(channelId);
  removeChannelBinding(channelId);
  if (binding?.kind !== "local") return;
  if (listBoundLocalRoots().includes(binding.path)) return;

  const activeSource = source ?? (await defaultFileSource());
  try {
    await activeSource.forgetRoot(binding.path);
  } catch {
    // Best-effort: an unreachable allowlist is harmless once the binding is gone.
  }
}
