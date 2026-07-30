import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { File, FolderOpen } from "lucide-react";
import type * as React from "react";
import { toast } from "sonner";

import { formatBytes } from "@/features/flowstart-files/lib/formatBytes";
import type { FileContent } from "@/features/flowstart-files/lib/fileSourceTypes";
import { baseNameOf } from "@/features/flowstart-files/lib/pathResolution";
import { Button } from "@/shared/ui/button";

export type FileViewerMediaProps = {
  content: FileContent;
  /**
   * Absolute on-disk path for this file — not `content.relPath`, which stays
   * root-relative per the `FileSource` contract. Used for the alt text's
   * basename and handed directly to `revealItemInDir`, which needs a real
   * filesystem path; the caller resolves it against the bound root before
   * passing it down, since this component never sees the `FolderBinding`.
   */
  absolutePath: string;
};

async function reveal(absolutePath: string) {
  try {
    await revealItemInDir(absolutePath);
  } catch {
    toast.error("Couldn't reveal this file in Finder");
  }
}

/** Shared layout for the two states that have no preview to render at all. */
function NonPreviewState({
  absolutePath,
  bytes,
  label,
}: {
  absolutePath: string;
  bytes: number;
  label: string;
}): React.ReactElement {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
      <File aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xs text-muted-foreground">{formatBytes(bytes)}</p>
      <Button
        onClick={() => {
          reveal(absolutePath);
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        <FolderOpen aria-hidden="true" />
        Reveal in Finder
      </Button>
    </div>
  );
}

/**
 * Non-text states for the file viewer: images, opaque binary files, and
 * files too large to have shipped any bytes at all.
 *
 * `content.encoding === "none"` is metadata-only, not an error: the file was
 * too large to read over IPC, so there is no partial payload to show and
 * nothing was corrupted in transit. A truncated base64 payload would decode
 * to a broken image, which is why oversized files stop at `"none"` instead
 * of a truncated `"base64"` read.
 */
export function FileViewerMedia({
  absolutePath,
  content,
}: FileViewerMediaProps): React.ReactElement {
  const basename = baseNameOf(absolutePath);

  if (content.encoding === "base64") {
    if (content.contentType?.startsWith("image/")) {
      return (
        <div className="flex h-full min-h-0 items-center justify-center overflow-auto p-4">
          <img
            alt={basename}
            className="max-w-full object-contain"
            src={`data:${content.contentType};base64,${content.content}`}
          />
        </div>
      );
    }

    return (
      <NonPreviewState
        absolutePath={absolutePath}
        bytes={content.bytes}
        label="Binary file"
      />
    );
  }

  return (
    <NonPreviewState
      absolutePath={absolutePath}
      bytes={content.bytes}
      label="Too large to preview"
    />
  );
}
