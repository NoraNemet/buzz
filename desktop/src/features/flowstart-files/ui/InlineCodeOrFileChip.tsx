import type * as React from "react";

import { FilePathChip } from "@/features/flowstart-files/ui/FilePathChip";
import { cn } from "@/shared/lib/cn";
import { INLINE_CODE_CHIP_CLASS } from "@/shared/ui/mentionChip";

export type InlineCodeSpanProps = {
  children?: React.ReactNode;
  className?: string;
  props: React.ComponentProps<"code">;
};

/**
 * Today's plain inline-code markup, unowned by any chip logic.
 *
 * Written once so every caller — the non-interactive branch below, and
 * `FilePathChip`'s own inert case — renders identical markup rather than
 * three copies that could drift apart.
 */
export function PlainInlineCode({
  children,
  className,
  props,
}: InlineCodeSpanProps): React.ReactElement {
  return (
    <code {...props} className={cn(INLINE_CODE_CHIP_CLASS, className)}>
      {children}
    </code>
  );
}

/**
 * Markdown's `code` renderer for a non-block span, split out of a plain
 * component so `interactive` can flip without violating hook-order rules.
 *
 * `interactive` is `false` in surfaces that render message content outside
 * live chat — README previews, inbox and draft previews, the persona
 * catalog, agent details — where a folder binding would resolve to the wrong
 * channel or none at all. This function itself calls no hooks; only
 * `FilePathChip` does, and only once `interactive` is confirmed `true`.
 */
export function InlineCodeOrFileChip({
  children,
  className,
  interactive,
  props,
}: {
  children?: React.ReactNode;
  className?: string;
  interactive: boolean;
  props: React.ComponentProps<"code">;
}): React.ReactElement {
  if (!interactive) {
    return (
      <PlainInlineCode className={className} props={props}>
        {children}
      </PlainInlineCode>
    );
  }

  return (
    <FilePathChip className={className} props={props}>
      {children}
    </FilePathChip>
  );
}
