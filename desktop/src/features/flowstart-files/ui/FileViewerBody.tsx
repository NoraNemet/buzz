import type { ThemedToken } from "shiki";
import * as React from "react";

import {
  describeViewerLimits,
  MAX_VIEWER_LINES,
} from "@/features/flowstart-files/lib/fileViewerLimits";
import {
  highlightFile,
  languageForPath,
} from "@/features/flowstart-files/lib/highlight";
import type { FileContent } from "@/features/flowstart-files/lib/fileSourceTypes";
import { cn } from "@/shared/lib/cn";
import { resolveShikiThemeName } from "@/shared/theme/theme-loader";
import { useTheme } from "@/shared/theme/ThemeProvider";

export type FileViewerBodyProps = {
  /**
   * Line index (0-based) to highlight and scroll into view.
   *
   * Drives the viewer's find-in-file bar. Matching happens at line
   * granularity in the caller rather than by character offset here, so this
   * component never has to split a token's `<span>` mid-match.
   */
  activeMatchLine?: number | null;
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
  activeMatchLine,
  content,
  wrap,
}: FileViewerBodyProps): React.ReactElement {
  const activeLineRef = React.useRef<HTMLSpanElement | null>(null);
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

  // Two `<span>`s are emitted per line with no windowing, so the row count is
  // the viewer's real memory and layout cost. The Rust layer's 2 MB text
  // ceiling is no help here — 2 MB of JSON or log output is tens of thousands
  // of lines, which is over a hundred thousand DOM nodes in one synchronous
  // render — so the row budget is capped independently of the byte budget.
  const allLines = React.useMemo(
    () => content.content.split("\n"),
    [content.content],
  );
  const capped = allLines.length > MAX_VIEWER_LINES;
  const lines = React.useMemo(
    () => (capped ? allLines.slice(0, MAX_VIEWER_LINES) : allLines),
    [allLines, capped],
  );
  const limitNotice = describeViewerLimits({
    capped,
    truncated: content.truncated,
  });

  // A find-in-file match beyond the row cap has no rendered row to scroll to.
  // The optional call makes that a no-op rather than a throw; the match
  // counter still reports it, which is honest — the line is in the file, it
  // just isn't on screen, and the banner above says why.
  React.useEffect(() => {
    if (activeMatchLine == null) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeMatchLine]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      {limitNotice && (
        <div className="sticky top-0 z-10 border-b border-border bg-background/95 px-3 py-1 text-2xs text-muted-foreground">
          {limitNotice}
        </div>
      )}
      <div className="grid grid-cols-[auto_1fr] gap-x-3 px-3 py-2">
        {lines.map((line, lineIdx) => {
          const isActiveMatch = activeMatchLine === lineIdx;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional and never reordered
            <React.Fragment key={lineIdx}>
              <span className="select-none text-right text-2xs tabular-nums text-muted-foreground">
                {lineIdx + 1}
              </span>
              <span
                className={cn(
                  "font-mono text-sm",
                  wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
                  isActiveMatch && "rounded-sm bg-accent/60",
                )}
                ref={isActiveMatch ? activeLineRef : undefined}
              >
                {renderLine(line, tokens?.[lineIdx])}
              </span>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
