import {
  type BundledLanguage,
  type BundledTheme,
  getSingletonHighlighter,
  type HighlighterGeneric,
  type ThemedToken,
} from "shiki";

/**
 * Shiki tokenization for the file viewer body.
 *
 * Mirrors the singleton/lazy-load structure of
 * `shared/ui/markdown/CodeBlock.tsx` so both call sites share the one WASM
 * highlighter instance and its loaded-language/theme sets, but forks the
 * highlight-size policy: `CodeBlock`'s `MAX_HIGHLIGHT_LINES` (150) is tuned
 * for a chat-message code fence, and a file viewer routinely opens files far
 * past that. `highlightFile` is async and returns a promise rather than
 * running inside a React effect the way `CodeBlock` does, so it is not
 * unit-testable under plain Node — Shiki needs a browser WASM context. Only
 * `languageForPath` has a test file.
 */

/**
 * Lines past which a file is neither highlighted nor rendered.
 *
 * Doubles as the file viewer's row budget. The Rust layer truncates text at
 * 2 MB, which is still tens of thousands of lines — two DOM nodes each — so
 * something has to bound the row count as well as the tokenizer, and one
 * number keeps the two from disagreeing about what "too big" means.
 */
export const MAX_HIGHLIGHT_LINES = 5000;
const MAX_CACHE_ENTRIES = 50;

let highlighter: HighlighterGeneric<BundledLanguage, BundledTheme> | null =
  null;
let initPromise: Promise<
  HighlighterGeneric<BundledLanguage, BundledTheme>
> | null = null;
const loadedLangs = new Set<string>();
const loadedThemes = new Set<string>();
const tokenCache = new Map<string, ThemedToken[][]>();

function ensureHighlighter(): Promise<
  HighlighterGeneric<BundledLanguage, BundledTheme>
> {
  if (highlighter) return Promise.resolve(highlighter);
  if (!initPromise) {
    initPromise = getSingletonHighlighter({ langs: [], themes: [] }).then(
      (h) => {
        highlighter = h;
        return h;
      },
    );
  }
  return initPromise;
}

const EXTENSION_LANGUAGES: Readonly<Record<string, string>> = {
  css: "css",
  go: "go",
  html: "html",
  js: "javascript",
  json: "json",
  jsx: "jsx",
  md: "markdown",
  py: "python",
  rs: "rust",
  sh: "bash",
  sql: "sql",
  toml: "toml",
  ts: "typescript",
  tsx: "tsx",
  yaml: "yaml",
  yml: "yaml",
};

/** Shiki language id for a file's extension, or `"text"` if unrecognized. */
export function languageForPath(relPath: string): string {
  const match = relPath.match(/\.([^./]+)$/);
  if (!match) return "text";
  return EXTENSION_LANGUAGES[match[1].toLowerCase()] ?? "text";
}

/**
 * Cheap 32-bit FNV-1a hash of the whole string, folded to base36.
 *
 * Caching the full code text as a `Map` key would mean holding a second copy
 * of every opened file in memory for as long as its cache entry survives.
 * Hashing costs one pass over the text (already paid to count lines) instead.
 * Combined with the code length and language/theme, a collision would need
 * two different files of identical length to hash identically — rare, but
 * the failure mode is not just wrong colors: the cached `ThemedToken[]`
 * carries the other file's literal text in `.content`, so a collision would
 * render that file's text into the current file's row structure.
 */
function cheapHash(code: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < code.length; i += 1) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function cacheKeyFor(theme: string, language: string, code: string): string {
  return `${theme}|${language}|${code.length}|${cheapHash(code)}`;
}

/**
 * Tokenize `code` for the file viewer, or `null` when highlighting is
 * unavailable.
 *
 * Returns `null` — rather than throwing — for a file over
 * `MAX_HIGHLIGHT_LINES`, an unrecognized language, or any Shiki load/tokenize
 * failure, so the caller can fall back to plain text without a try/catch of
 * its own.
 */
export async function highlightFile(args: {
  code: string;
  language: string;
  theme: string;
}): Promise<ThemedToken[][] | null> {
  const { code, language, theme } = args;
  const lineCount = code.split("\n").length;
  if (lineCount > MAX_HIGHLIGHT_LINES) return null;

  const cacheKey = cacheKeyFor(theme, language, code);
  const cached = tokenCache.get(cacheKey);
  if (cached) return cached;

  try {
    const h = await ensureHighlighter();
    if (!loadedLangs.has(language)) {
      await h.loadLanguage(language as BundledLanguage);
      loadedLangs.add(language);
    }
    if (!loadedThemes.has(theme)) {
      await h.loadTheme(theme as BundledTheme);
      loadedThemes.add(theme);
    }

    const result = h.codeToTokens(code, {
      lang: language as BundledLanguage,
      theme: theme as BundledTheme,
    });

    if (tokenCache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = tokenCache.keys().next().value;
      if (firstKey !== undefined) tokenCache.delete(firstKey);
    }
    tokenCache.set(cacheKey, result.tokens);
    return result.tokens;
  } catch {
    return null;
  }
}
