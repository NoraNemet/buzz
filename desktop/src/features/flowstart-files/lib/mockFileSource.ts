import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";
import {
  type DirEntry,
  type FileContent,
  type FileSource,
  type FileStat,
  requireLocalRoot,
} from "@/features/flowstart-files/lib/fileSourceTypes";
import {
  baseNameOf,
  parentDirOf,
} from "@/features/flowstart-files/lib/pathResolution";

/**
 * In-memory `FileSource` for e2e specs and dev work without a real folder.
 *
 * This exists so the Playwright suite never has to reach `invoke`, which would
 * otherwise mean adding cases to the mocked-command switch inside
 * `src/testing/e2eBridge.ts` — an 11,000-line upstream file that this fork
 * deliberately does not touch. The cost is that e2e no longer exercises the
 * Rust↔TS serialization boundary; the JSON-key tests in `flowstart_files.rs`
 * cover that instead.
 *
 * Kept free of `import.meta.env` so it stays importable from unit tests; the
 * environment gate lives in `fileSource.ts`.
 */

/** Seed shape a spec passes via `window.__FLOWSTART_FILES_MOCK__`. */
export type MockFileSeed = {
  /** Directories with no files in them, which paths alone cannot imply. */
  emptyDirs?: string[];
  /** Relative path → file contents. Parent directories are inferred. */
  files: Record<string, string>;
  /** Absolute path the mock pretends to be rooted at. */
  root: string;
};

const TEXT_EXTENSIONS = /\.(?:ts|tsx|js|jsx|json|md|css|html|txt|toml|ya?ml)$/i;

function contentTypeFor(relPath: string): string | null {
  if (/\.png$/i.test(relPath)) return "image/png";
  if (/\.jpe?g$/i.test(relPath)) return "image/jpeg";
  if (/\.md$/i.test(relPath)) return "text/markdown";
  if (/\.json$/i.test(relPath)) return "application/json";
  return TEXT_EXTENSIONS.test(relPath) ? "text/plain" : null;
}

/**
 * Every directory implied by a seed, including intermediate ones.
 *
 * `src/ui/App.tsx` implies both `src` and `src/ui`, neither of which appears
 * as a key in the seed.
 */
function directoriesIn(seed: MockFileSeed): Set<string> {
  const dirs = new Set<string>([""]);
  const record = (relPath: string) => {
    let parent = parentDirOf(relPath);
    while (parent !== "") {
      dirs.add(parent);
      parent = parentDirOf(parent);
    }
  };

  for (const relPath of Object.keys(seed.files)) record(relPath);
  for (const dir of seed.emptyDirs ?? []) {
    dirs.add(dir);
    record(dir);
  }
  return dirs;
}

export class MockFileSource implements FileSource {
  private readonly dirs: Set<string>;
  private readonly seed: MockFileSeed;

  constructor(seed: MockFileSeed) {
    this.seed = seed;
    this.dirs = directoriesIn(seed);
  }

  async forgetRoot(): Promise<void> {
    // No allowlist to maintain.
  }

  async listDir(binding: FolderBinding, relPath: string): Promise<DirEntry[]> {
    requireLocalRoot(binding);
    if (!this.dirs.has(relPath)) throw new Error("directory not found");

    const entries: DirEntry[] = [];
    for (const dir of this.dirs) {
      if (dir === "" || parentDirOf(dir) !== relPath) continue;
      entries.push({
        kind: "dir",
        modifiedMs: null,
        name: baseNameOf(dir),
        relPath: dir,
        sizeBytes: null,
      });
    }
    for (const [file, contents] of Object.entries(this.seed.files)) {
      if (parentDirOf(file) !== relPath) continue;
      entries.push({
        kind: "file",
        modifiedMs: null,
        name: baseNameOf(file),
        relPath: file,
        sizeBytes: contents.length,
      });
    }

    // Same ordering the Rust source applies: directories first, then
    // case-insensitive by name, so specs see one stable order.
    entries.sort((left, right) => {
      const byKind =
        Number(left.kind === "file") - Number(right.kind === "file");
      if (byKind !== 0) return byKind;
      return left.name.toLowerCase().localeCompare(right.name.toLowerCase());
    });
    return entries;
  }

  async pickFolder(): Promise<FolderBinding | null> {
    return { kind: "local", path: this.seed.root };
  }

  async readFile(
    binding: FolderBinding,
    relPath: string,
  ): Promise<FileContent> {
    requireLocalRoot(binding);
    const contents = this.seed.files[relPath];
    if (contents === undefined) throw new Error("file not found");

    return {
      bytes: contents.length,
      content: contents,
      contentType: contentTypeFor(relPath),
      encoding: "utf-8",
      relPath,
      truncated: false,
    };
  }

  async stat(binding: FolderBinding, relPath: string): Promise<FileStat> {
    requireLocalRoot(binding);
    const contents = this.seed.files[relPath];
    if (contents !== undefined) {
      return {
        exists: true,
        kind: "file",
        modifiedMs: null,
        sizeBytes: contents.length,
      };
    }
    if (this.dirs.has(relPath)) {
      return { exists: true, kind: "dir", modifiedMs: null, sizeBytes: null };
    }
    return { exists: false, kind: null, modifiedMs: null, sizeBytes: null };
  }
}

/** Validate an untrusted seed from `window`, returning `null` if unusable. */
export function parseMockFileSeed(value: unknown): MockFileSeed | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.root !== "string" || candidate.root === "") return null;
  if (typeof candidate.files !== "object" || candidate.files === null) {
    return null;
  }

  const files = Object.fromEntries(
    Object.entries(candidate.files as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  const emptyDirs = Array.isArray(candidate.emptyDirs)
    ? candidate.emptyDirs.filter(
        (entry): entry is string => typeof entry === "string",
      )
    : undefined;

  return { emptyDirs, files, root: candidate.root };
}
