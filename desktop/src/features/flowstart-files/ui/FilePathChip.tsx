import { useParams } from "@tanstack/react-router";
import type * as React from "react";

import { useChannelRootPath } from "@/features/flowstart-files/lib/channelFolderBindings";
import { resolveChipEligibility } from "@/features/flowstart-files/lib/chipEligibility";
import { useFileExists } from "@/features/flowstart-files/lib/fileExistenceCache";
import { resolveChipPath } from "@/features/flowstart-files/lib/pathResolution";
import type { InlineCodeSpanProps } from "@/features/flowstart-files/ui/InlineCodeOrFileChip";
import { PlainInlineCode } from "@/features/flowstart-files/ui/InlineCodeOrFileChip";
import { openFileInPane } from "@/features/flowstart-files/useChannelFilesPane";
import { cn } from "@/shared/lib/cn";
import { getReactNodeText } from "@/shared/ui/markdown/utils";

/**
 * An inline-code span that opens the channel files pane when its text names
 * a file that exists under the channel's bound root, and otherwise renders
 * as today's plain code span.
 *
 * `useParams({ strict: false })` reads the channel id off the route rather
 * than requiring a prop, since this renders deep inside message markdown
 * where threading a channel id down would touch every intermediate
 * component. Off-channel (previews, the persona catalog) it resolves to
 * `undefined`, which `resolveChipEligibility` treats as inert.
 */
export function FilePathChip({
  children,
  className,
  props,
}: InlineCodeSpanProps): React.ReactElement {
  const { channelId } = useParams({ strict: false });
  const root = useChannelRootPath(channelId);
  const text = getReactNodeText(children);
  const relPath = resolveChipPath(text, root);
  const exists = useFileExists(root, relPath);

  const decision = resolveChipEligibility({ channelId, exists, relPath, root });

  if (!decision.eligible) {
    return (
      <PlainInlineCode className={className} props={props}>
        {children}
      </PlainInlineCode>
    );
  }

  return (
    <button
      aria-label={`Open ${decision.relPath}`}
      data-testid="flowstart-file-chip"
      onClick={() => openFileInPane(decision.channelId, decision.relPath)}
      title={decision.relPath}
      type="button"
    >
      {/* The affordance classes go on the `<code>`, not this button: */}
      {/* `.inline-code-chip` is `display: inline-flex`, an atomic inline */}
      {/* box that does not pick up decoration drawn by an ancestor. */}
      <PlainInlineCode
        className={cn(
          className,
          "underline decoration-dotted underline-offset-2 hover:decoration-solid",
        )}
        props={props}
      >
        {children}
      </PlainInlineCode>
    </button>
  );
}
