import type { FolderBinding } from "@/features/flowstart-files/lib/channelFolderBindings";

/**
 * The filesystem contract the panel and viewer are written against.
 *
 * Everything above this interface deals in a `FolderBinding` plus a path
 * relative to it; nothing above it knows whether the bytes come from local
 * disk, a mock, or some future remote transport. That is the whole point of
 * the seam — a Tailscale-backed source is a second implementation here and no
 * change at all in `ui/`.
 *
 * Field names are camelCase and the Rust DTOs carry
 * `#[serde(rename_all = "camelCase")]` to match. The e2e suite runs against
 * `MockFileSource` and never crosses `invoke`, so nothing in the browser tests
 * would catch a casing drift — the Rust-side JSON-key tests stand in its place.
 */

/** One entry in a directory listing. */
export type DirEntry = {
  kind: "file" | "dir";
  /** Last-modified time in ms since the Unix epoch, when the OS reports one. */
  modifiedMs: number | null;
  /** Name without any parent path. */
  name: string;
  /** Path relative to the bound root, `/`-separated. */
  relPath: string;
  /** Size in bytes; `null` for directories. */
  sizeBytes: number | null;
};

/**
 * How a file's bytes were returned.
 *
 * `none` means the file was too large to ship over IPC at all, so only
 * metadata is present — distinct from a truncated text read, which still has
 * a useful prefix to display.
 */
export type FileEncoding = "utf-8" | "base64" | "none";

/** Contents of a single file. */
export type FileContent = {
  /** Full size on disk, regardless of how much was returned. */
  bytes: number;
  /** The payload; empty when `encoding` is `"none"`. */
  content: string;
  /** MIME type inferred from the extension, when recognized. */
  contentType: string | null;
  encoding: FileEncoding;
  relPath: string;
  /** Whether `content` is a prefix. Never true for `"base64"`. */
  truncated: boolean;
};

/** Existence and metadata probe. */
export type FileStat = {
  exists: boolean;
  kind: "file" | "dir" | null;
  modifiedMs: number | null;
  sizeBytes: number | null;
};

export interface FileSource {
  /**
   * Drop a root from the backing allowlist once no binding references it.
   *
   * A no-op for sources with no allowlist.
   */
  forgetRoot(root: string): Promise<void>;
  /** Immediate children of `relPath`; `""` lists the root itself. */
  listDir(binding: FolderBinding, relPath: string): Promise<DirEntry[]>;
  /**
   * Prompt for a folder and return a binding for it, or `null` if cancelled.
   *
   * This is also what grants read access: a source that sandboxes reads adds
   * the picked folder to its allowlist here and nowhere else.
   */
  pickFolder(): Promise<FolderBinding | null>;
  readFile(binding: FolderBinding, relPath: string): Promise<FileContent>;
  stat(binding: FolderBinding, relPath: string): Promise<FileStat>;
}

/** Thrown for a binding whose transport has no implementation yet. */
export class UnsupportedBindingError extends Error {
  constructor(kind: string) {
    super(`Folders on "${kind}" are not supported yet.`);
    this.name = "UnsupportedBindingError";
  }
}

/**
 * Narrow a binding to a local root path.
 *
 * Every v1 source is local, so this is the one place the union is unpacked;
 * adding a transport means adding a branch to its own source, not here.
 */
export function requireLocalRoot(binding: FolderBinding): string {
  if (binding.kind !== "local") throw new UnsupportedBindingError(binding.kind);
  return binding.path;
}

/**
 * Stable, unique key for a binding's root.
 *
 * Used as the shared prefix of every React Query key for listings and file
 * reads, so two different bound folders never collide in the cache and a
 * rebind to a new folder never serves stale data from the old one.
 */
export function rootKeyOf(binding: FolderBinding): string {
  return binding.kind === "local"
    ? binding.path
    : `${binding.host}:${binding.path}`;
}
