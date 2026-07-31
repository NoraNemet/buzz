import { invoke } from "@tauri-apps/api/core";

import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import { setFileExistenceProbe } from "@/features/flowstart-files/lib/fileExistenceCache";
import {
  type DirEntry,
  type FileContent,
  type FileSource,
  type FileStat,
  requireLocalRoot,
} from "@/features/flowstart-files/lib/fileSourceTypes";
import {
  MockFileSource,
  parseMockFileSeed,
} from "@/features/flowstart-files/lib/mockFileSource";

/**
 * Resolves the active `FileSource` and installs the chip existence probe.
 *
 * The mock branch mirrors the gate in `main.tsx` that installs the e2e Tauri
 * bridge: a dev-or-e2e build *and* an explicit global. Neither alone is
 * enough, so a production bundle can never serve mock files.
 */

declare global {
  interface Window {
    __FLOWSTART_FILES_MOCK__?: unknown;
  }
}

/** The real source: every call crosses IPC into `commands/flowstart_files.rs`. */
class LocalTauriFileSource implements FileSource {
  async forgetRoot(root: string): Promise<void> {
    await invoke<void>("flowstart_forget_root", { root });
  }

  async listDir(binding: FolderBinding, relPath: string): Promise<DirEntry[]> {
    return invoke<DirEntry[]>("flowstart_list_dir", {
      relPath,
      root: requireLocalRoot(binding),
    });
  }

  async pickFolder(): Promise<FolderBinding | null> {
    const path = await invoke<string | null>("flowstart_pick_folder");
    return path ? { kind: "local", path } : null;
  }

  async readFile(
    binding: FolderBinding,
    relPath: string,
  ): Promise<FileContent> {
    return invoke<FileContent>("flowstart_read_file", {
      relPath,
      root: requireLocalRoot(binding),
    });
  }

  async stat(binding: FolderBinding, relPath: string): Promise<FileStat> {
    return invoke<FileStat>("flowstart_stat", {
      relPath,
      root: requireLocalRoot(binding),
    });
  }
}

function resolveFileSource(): FileSource {
  const mockAllowed = import.meta.env.DEV || import.meta.env.MODE === "e2e";
  if (mockAllowed && typeof window !== "undefined") {
    const seed = parseMockFileSeed(window.__FLOWSTART_FILES_MOCK__);
    if (seed) return new MockFileSource(seed);
  }
  return new LocalTauriFileSource();
}

const fileSource: FileSource = resolveFileSource();

/** The active file source for this session. */
export function getFileSource(): FileSource {
  return fileSource;
}

/**
 * Wire the chip existence cache to the active source.
 *
 * Kept here rather than in the cache so that module stays free of the
 * `FileSource` layer and unit-testable without Tauri. Runs once at module
 * load; the cache holds the reference from then on.
 *
 * Nothing has to import this module for chips to work: if no probe is
 * installed by the time one asks, `fileExistenceCache` dynamically imports
 * this module itself, which runs this statement. The dependency is the
 * cache's, not a load-order coincidence of whoever happened to pull the files
 * pane into the same eager graph.
 */
setFileExistenceProbe(async (root, relPath) => {
  const result = await fileSource.stat({ kind: "local", path: root }, relPath);
  // Directories are not openable in the viewer, so a directory hit must not
  // turn an inline-code span into a file link.
  return result.exists && result.kind === "file";
});
