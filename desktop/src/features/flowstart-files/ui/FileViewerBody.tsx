import type { ThemedToken } from "shiki";
import * as React from "react";

import {
  highlightFile,
  languageForPath,
} from "@/features/flowstart-files/lib/highlight";
import type { FileContent } from "@/features/flowstart-files/lib/fileSourceTypes";
import { cn } from "@/shared/lib/cn";
import { resolveShikiThemeName } from "@/shared/theme/theme-loader";
import { useTheme } from "@/shared/theme/ThemeProvider";

export type FileViewerBodyProps = {
  content: FileContent;
  wrap: boolean;
};

function renderLine(
  line: string,
  tokens: ThemedToken[] | undefined,
): React.ReactNode {
  if (!tokens) return line;
  return tokens.map((token, tokenIdx) => (
    <span
      // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positional and never reordered
      key={tokenIdx}
      style={token.color ? { color: token.color } : undefined}
    >
      {token.content}
    </span>
  ));
}

/**
 * Text body of the file viewer: a line-number gutter plus the file's
 * content, syntax-highlighted where {@link highlightFile} succeeds.
 *
 * The gutter and code sit in a two-column CSS grid rather than a `<table>`
 * so each pair of cells auto-places into its own implicit row — one grid,
 * one line count, no per-row wrapper needed.
 */
export function FileViewerBody({
  content,
  wrap,
}: FileViewerBodyProps): React.ReactElement {
  const { themeName } = useTheme();
  const shikiTheme = resolveShikiThemeName(themeName);
  const language = React.useMemo(
    () => languageForPath(content.relPath),
    [content.relPath],
  );
  const [tokens, setTokens] = React.useState<ThemedToken[][] | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setTokens(null);
    highlightFile({ code: content.content, language, theme: shikiTheme }).then(
      (result) => {
        if (!cancelled) setTokens(result);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [content.content, language, shikiTheme]);

  const lines = React.useMemo(
    () => content.content.split("\n"),
    [content.content],
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      {content.truncated && (
        <div className="sticky top-0 z-10 border-b border-border bg-background/95 px-3 py-1 text-2xs text-muted-foreground">
          Showing the first 2 MB of this file.
        </div>
      )}
      <div className="grid grid-cols-[auto_1fr] gap-x-3 px-3 py-2">
        {lines.map((line, lineIdx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and never reordered
          <React.Fragment key={lineIdx}>
            <span className="select-none text-right text-2xs tabular-nums text-muted-foreground">
              {lineIdx + 1}
            </span>
            <span
              className={cn(
                "font-mono text-sm",
                wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
              )}
            >
              {renderLine(line, tokens?.[lineIdx])}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
