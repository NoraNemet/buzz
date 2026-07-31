# Channel File Viewer — Implementation Plan (phases 3b onward)

**Design spec:** `docs/superpowers/specs/2026-07-30-flowstart-channel-file-viewer-design.md`
**Branch:** `flowstart-files` (cut from `flowstart-local`)
**Date:** 2026-07-30

## Context

A fork-local, read-only file browser and viewer for the Buzz desktop app,
scoped to a folder the user binds to each channel. Ported in spirit from
omnigent's `web/src/shell/` files panel (readable at
`/Users/zsoltbaracsy/Coding/omnigent/web/src/shell/`), with omnigent's HTTP
data layer replaced by Tauri filesystem commands.

The whole feature must stay deletable in two commands when upstream ships its
own viewer. That is why all but one task writes exclusively inside
`desktop/src/features/flowstart-files/`.

### Already built and committed (do not redo)

- **`desktop/src-tauri/src/commands/flowstart_files.rs`** — `flowstart_list_dir`,
  `flowstart_read_file`, `flowstart_stat`, `flowstart_pick_folder`,
  `flowstart_forget_root`. Root allowlist + path sandbox. 18 tests.
  Deliberately NOT yet declared in `commands/mod.rs` — that happens in Task 8.
- **`lib/channelFolderBindings.ts`** — `FolderBinding` union, `getChannelBinding`,
  `getChannelRootPath`, `setChannelBinding`, `removeChannelBinding`,
  `listBoundLocalRoots`, `resetChannelFolderBindings`, `useChannelBinding`,
  `useChannelRootPath`.
- **`lib/filesPanePreferences.ts`** — `FilesPaneView` (`"tree" | "flat"`),
  `FilesPaneSort` (`"name" | "size" | "modified"`), `useFilesPanePreferences`,
  `setFilesPanePreferences`, `getFilesPanePreferences`.
- **`lib/pathResolution.ts`** — `looksLikeFilePath`, `collapseToRelative`,
  `resolveChipPath`, `parentDirOf`, `baseNameOf`, `isHiddenPath`.
- **`lib/fileExistenceCache.ts`** — `useFileExists`, `requestFileExistence`,
  `getCachedFileExistence`, `setFileExistenceProbe`, `resetFileExistenceCache`.
- **`lib/formatBytes.ts`** — `formatBytes`.
- **`lib/fileSourceTypes.ts`** — `DirEntry`, `FileContent`, `FileEncoding`,
  `FileStat`, `FileSource`, `requireLocalRoot`, `UnsupportedBindingError`.
- **`lib/fileSource.ts`** — `getFileSource()`; picks `MockFileSource` when
  `(import.meta.env.DEV || import.meta.env.MODE === "e2e")` **and**
  `window.__FLOWSTART_FILES_MOCK__` parses; installs the chip existence probe.
- **`lib/mockFileSource.ts`** — `MockFileSource`, `MockFileSeed`,
  `parseMockFileSeed`.
- **`useChannelFilesPane.ts`** — `useChannelFilesPane(channelId)` →
  `{ activeFile, open }`; `selectChannelFilesPane`, `openFilesPane`,
  `closeFilesPane`, `toggleFilesPane`, `openFileInPane(channelId, relPath)`,
  `clearFilesPaneSelection`, `resetChannelFilesPane`.
- **`lib/resetFlowstartFilesState.ts`** — `resetFlowstartFilesState()`.

Read the exact signatures from the files themselves; they are short.

## Global Constraints

These bind every task. A violation is a review defect regardless of what an
individual task says.

1. **Write only inside `desktop/src/features/flowstart-files/`.** The single
   exception is Task 8, which is the one commit allowed to touch upstream
   files. If any other task believes it needs an upstream edit, it must report
   `BLOCKED` rather than make the edit.
2. **No new npm or cargo dependency.** Everything needed is already installed
   (`shiki ^4.0.2`, `lucide-react`, `@tanstack/react-query ^5.90.21`,
   `@tanstack/react-router`, Radix primitives under `@/shared/ui/`).
3. **Text sizes must use rem-based Tailwind tokens** — `text-base`, `text-sm`,
   `text-xs`, `text-2xs`, `text-3xs`. Never `text-[13px]`, never
   `text-[0.8rem]`, never a CSS `font-size` in px. `pnpm check:px-text` fails
   the build on violations. Panel and viewer body text is `text-sm`; metadata
   (sizes, timestamps) is `text-2xs`.
4. **Every file stays under 1000 lines** (`pnpm check:file-sizes`).
5. **TypeScript strict.** No `any`, no non-null `!` assertions on values that
   can genuinely be null. `pnpm exec tsc --noEmit` must pass.
6. **React conventions of this codebase:** `import * as React from "react";`,
   named function-declaration exports, `React.useCallback`/`useMemo` where a
   value crosses a memo boundary. Use `cn` from `@/shared/lib/cn`.
7. **Absolute imports** in the form `@/features/flowstart-files/lib/x`.
8. **Never call `invoke` directly.** All filesystem access goes through
   `getFileSource()` from `lib/fileSource.ts`. This is what keeps the e2e mock
   seam working and the transport swappable.
9. **No `console.log`.** No `alert`.
10. **Verification before reporting DONE**, from `desktop/`:
    `pnpm exec biome check --write src/features/flowstart-files` then
    `pnpm exec tsc --noEmit` then
    `node --import ./test-loader.mjs --experimental-strip-types --test "src/features/flowstart-files/**/*.test.mjs"`
    then `pnpm check:file-sizes` and `pnpm check:px-text`.
    Paste the real command output into the report. Never claim a command passed
    without running it.
11. **Commit with `git commit -s`** (DCO is enforced). One commit per task,
    message prefix `feat(flowstart-files):`, subject in imperative mood, body
    explaining *why* rather than restating the diff.
12. **Tests are `.test.mjs`** using `node:test` + `node:assert/strict`,
    importing the `.ts` source directly (the loader strips types and resolves
    `@/`). Test pure logic — helpers, sorting, state transitions, parsers.
    Do NOT attempt to render React components in these tests; there is no DOM
    or testing-library in this suite. A test that asserts nothing (`assert.ok(true)`)
    is a defect.
13. **`data-testid` naming:** `flowstart-files-pane`, `flowstart-files-empty`,
    `flowstart-files-list`, `flowstart-file-row` (plus `data-relpath`),
    `flowstart-file-viewer`, `flowstart-file-chip`. Task 9's e2e spec depends
    on these exact strings.
14. **Accessibility:** interactive rows are `<button type="button">` or carry
    a `role` plus keyboard handling. The tree uses `role="tree"` /
    `role="treeitem"` with `aria-expanded`. Every icon-only control has an
    `aria-label`.
15. **Comment density matches the surrounding codebase** — explain non-obvious
    *why*, never narrate *what* the next line does. No comment should reference
    "the plan", "the task", or the review process.

## Task 1: Folder binding actions and the empty state

Create `lib/bindingActions.ts` and `ui/BindFolderEmptyState.tsx`.

### `lib/bindingActions.ts`

Pure-ish glue between the folder picker, the bindings store, and the Rust root
allowlist. No React.

```ts
export async function bindChannelFolder(channelId: string): Promise<FolderBinding | null>
export async function unbindChannelFolder(channelId: string): Promise<void>
```

- `bindChannelFolder` calls `getFileSource().pickFolder()`. On `null` (user
  cancelled) it returns `null` and changes nothing. Otherwise it calls
  `setChannelBinding(channelId, binding)` and returns the binding.
- `unbindChannelFolder` reads the current binding first, calls
  `removeChannelBinding(channelId)`, then — **only if the removed binding was
  `kind: "local"` and its path no longer appears in `listBoundLocalRoots()`** —
  calls `getFileSource().forgetRoot(path)`. A root shared by two channels must
  stay on the allowlist. Swallow a `forgetRoot` rejection: the binding is
  already gone from the user's point of view and a stale allowlist entry is
  harmless.

Add `lib/bindingActions.test.mjs` covering, with a fake file source injected
via a `__setFileSourceForTests`-style seam **only if one already exists** —
otherwise structure `bindingActions.ts` so the source is a parameter with a
default (`source = getFileSource()`), and test through that parameter. Cases:
cancelled pick changes nothing; successful pick writes the binding; unbinding a
root still used by another channel does NOT call `forgetRoot`; unbinding the
last user of a root DOES; a `forgetRoot` rejection does not propagate.

### `ui/BindFolderEmptyState.tsx`

```tsx
export type BindFolderEmptyStateProps = {
  channelId: string;
  reason: "unbound" | "missing" | "empty";
  errorMessage?: string;
  onBound?: (binding: FolderBinding) => void;
};
export function BindFolderEmptyState(props: BindFolderEmptyStateProps): React.ReactElement
```

Centred column, `data-testid="flowstart-files-empty"`, `text-sm` body copy and
`text-2xs` for the path line. Three variants:

- `unbound` — a folder icon, "No folder linked", one line of explanation, and a
  primary `Button` "Choose folder…" calling `bindChannelFolder(channelId)`.
- `missing` — a warning icon, "Folder unavailable", the bound path rendered in
  a `<code>` on `text-2xs` with `break-all`, `errorMessage` beneath it when
  present, then two buttons: "Choose another folder…" (rebind) and "Unlink
  folder" (calls `unbindChannelFolder`). Never silently drop the binding.
- `empty` — "This folder is empty", no buttons.

While a pick is in flight, disable the buttons and show a `Loader2` spinner
with `animate-spin`. Use `Button` from `@/shared/ui/button` and icons from
`lucide-react`.

## Task 2: The two list renderers

Create `ui/FileRow.tsx`, `ui/FileTree.tsx`, and `ui/FlatFileList.tsx`.
Reference: omnigent `FolderTree.tsx` (727 lines) and `FlatFileList.tsx` (271),
with everything session/runner-related dropped (no changed-file badges, no
runner-online state, no `useCursorTooltip` — Buzz has no equivalent).

### `lib/fileSorting.ts` (also this task)

```ts
export function sortDirEntries(entries: DirEntry[], sort: FilesPaneSort): DirEntry[]
export function filterDirEntries(entries: DirEntry[], opts: { showHidden: boolean; query: string }): DirEntry[]
```

Directories always sort before files regardless of `sort`. Within a kind:
`name` is case-insensitive ascending; `size` is descending with `null` last;
`modified` is newest first with `null` last. Ties fall back to case-insensitive
name so ordering is total and stable. `filterDirEntries` drops dot-prefixed
names unless `showHidden`, and case-insensitively substring-matches `query`
against `name` when `query` is non-empty. Pure functions, no React.

Add `lib/fileSorting.test.mjs`: directories-before-files under every sort mode,
`null` sizes last, tie-breaking, hidden filtering, empty query passthrough.

### `ui/FileRow.tsx`

A single presentational row shared by both renderers.

```tsx
export type FileRowProps = {
  depth?: number;          // indent steps, tree only
  entry: DirEntry;
  expanded?: boolean;      // directories only
  onActivate: () => void;
  selected: boolean;
};
```

Renders a full-width `<button type="button">` with
`data-testid="flowstart-file-row"` and `data-relpath={entry.relPath}`. Left:
a chevron (directories, rotated when `expanded`) or a file icon; then the name
on `text-sm truncate`. Right: `formatBytes(entry.sizeBytes)` on
`text-2xs text-muted-foreground` for files only. Selected rows get
`bg-accent text-accent-foreground`; hover gets `hover:bg-accent/50`. Indent via
inline `paddingLeft` computed from `depth`, not a Tailwind class.

### `ui/FileTree.tsx`

```tsx
export type FileTreeProps = {
  binding: FolderBinding;
  onSelect: (relPath: string) => void;
  selectedPath: string | null;
};
```

Lazy-expanding tree. Root listing via React Query, key
`["flowstart-files", "list", rootKeyOf(binding), relPath]`; each expanded
directory is its own query, enabled only while expanded. Expansion state is
local `React.useState<Set<string>>`. Container is `role="tree"` with
`data-testid="flowstart-files-list"`; rows are `role="treeitem"` with
`aria-expanded` on directories. Keyboard: ArrowRight expands (or moves into),
ArrowLeft collapses (or moves to parent), ArrowUp/ArrowDown move between
visible rows, Enter/Space activates. Apply `sortDirEntries` +
`filterDirEntries` per directory. Errors on a directory render an inline
`text-2xs text-destructive` message on that row rather than replacing the tree.

Add `rootKeyOf(binding: FolderBinding): string` to **`lib/fileSourceTypes.ts`**
(local binding → its path; tailscale → `${host}:${path}`) so query keys are
stable and unique, and so Tasks 3, 5 and 7 all import the identical helper.

### `ui/FlatFileList.tsx`

Same props as `FileTree`. One flat, recursively-collected listing of the whole
bound folder, capped at **2000 entries** with a
`text-2xs text-muted-foreground` "Showing first 2000 files" footer when the cap
trips — a silent truncation is a defect. Rows show `entry.relPath` rather than
`entry.name`. `role="list"` / `role="listitem"`.

## Task 3: The panel chrome

Create `ui/ChannelFilesPanel.tsx`, composing Tasks 1 and 2.

```tsx
export type ChannelFilesPanelProps = {
  channelId: string;
  isSinglePanelView: boolean;
  layout: "split" | "standalone";
  onClose: () => void;
  transparentChrome?: boolean;
};
```

Header row (`text-sm` title, `text-2xs` subtitle showing the bound root's
basename with the full path as `title`):

- tree/flat toggle — two icon buttons or a segmented control, writing
  `setFilesPanePreferences({ view })`;
- sort control — `DropdownMenu` from `@/shared/ui/dropdown-menu` with a
  `DropdownMenuRadioGroup` over name/size/modified;
- hidden-files toggle — `Eye` / `EyeOff`, writing `{ showHidden }`;
- refresh — invalidates every `["flowstart-files"]` query via
  `queryClient.invalidateQueries`;
- close — calls `onClose`.

Below it a filter `Input` (`@/shared/ui/input`) bound to local state, passed
down as `query`.

Body selection logic, in order:

1. no binding → `<BindFolderEmptyState reason="unbound" />`
2. root listing query errored → `<BindFolderEmptyState reason="missing" errorMessage={…} />`
3. root listing resolved empty → `<BindFolderEmptyState reason="empty" />`
4. otherwise `<FileTree>` or `<FlatFileList>` per the `view` preference

Selecting a file calls `openFileInPane(channelId, relPath)`.

Chrome: when `transparentChrome` is true drop the panel's own background and
border (the pane supplies them); match how `AgentSessionThreadPanel` is
invoked at `ChannelPane.tsx:945-949`. Outer element carries
`data-testid="flowstart-files-pane"` and `flex h-full min-h-0 flex-col`.

**Auto-refresh on window focus:** a `React.useEffect` adding a `focus` listener
on `window` that invalidates the `["flowstart-files"]` queries, removed on
unmount. This is the substitute for a filesystem watcher in v1.

## Task 4: Syntax highlighting and the viewer body

Create `lib/highlight.ts`, `ui/FileViewerBody.tsx`, `ui/FileViewerMedia.tsx`.

### `lib/highlight.ts`

Read `desktop/src/shared/ui/markdown/CodeBlock.tsx` first and follow its
structure — but **do not modify it**. Its `MAX_HIGHLIGHT_LINES = 150` is right
for chat and wrong for a file viewer, which is exactly why this policy is
forked rather than shared.

```ts
export async function highlightFile(args: { code: string; language: string; theme: string }): Promise<ThemedToken[][] | null>
export function languageForPath(relPath: string): string
```

Use `getSingletonHighlighter` from `shiki` — the same global singleton
`CodeBlock.tsx` uses, so no second WASM instance loads. Lazily
`loadLanguage`/`loadTheme`, tracking loaded sets. Cap at
**`MAX_HIGHLIGHT_LINES = 5000`**; beyond that return `null` and let the caller
render plain text. Bound the token cache at 50 entries keyed by
`theme|language|code-length|code-hash-ish` (a cheap key is fine; document the
tradeoff). Return `null` rather than throwing on an unknown language.
`languageForPath` maps common extensions (ts, tsx, js, jsx, rs, py, go, json,
md, css, html, sh, toml, yaml, sql) and returns `"text"` otherwise.

Add `lib/highlight.test.mjs` for `languageForPath` only — Shiki needs a browser
WASM context, so `highlightFile` is not unit-testable here. Say so in a comment.

### `ui/FileViewerBody.tsx`

```tsx
export type FileViewerBodyProps = { content: FileContent; wrap: boolean };
```

Renders text content with line numbers in a left gutter
(`text-2xs text-muted-foreground tabular-nums select-none`) and the code on
`text-sm font-mono`. Highlight via `highlightFile`, falling back to plain text
while the promise is pending or when it resolves `null`. `wrap` toggles
`whitespace-pre` vs `whitespace-pre-wrap break-words`. When
`content.truncated`, render a sticky `text-2xs` banner at the top reading
"Showing the first 2 MB of this file." The scroll container gets
`overflow-auto`.

### `ui/FileViewerMedia.tsx`

```tsx
export type FileViewerMediaProps = { content: FileContent; relPath: string };
```

Handles the non-text encodings:

- `encoding === "base64"` and `contentType?.startsWith("image/")` → an `<img>`
  with `src={`data:${contentType};base64,${content}`}`, `max-w-full`,
  `object-contain`, and an `alt` of the file's basename.
- `encoding === "base64"` otherwise → a "Binary file" state with
  `formatBytes(content.bytes)`.
- `encoding === "none"` → a "Too large to preview" state with the size.

Both non-image states offer a "Reveal in Finder" button using
`revealItemInDir` from `@tauri-apps/plugin-opener` (already a dependency;
`opener:default` already permits it). Guard the call in a `try`/`catch` and
surface failure with a `toast.error` from `sonner`.

## Task 5: The viewer shell

Create `ui/FileViewerPanel.tsx`, composing Task 4.

```tsx
export type FileViewerPanelProps = {
  binding: FolderBinding;
  channelId: string;
  onBack: () => void;
  relPath: string;
  siblings: string[];   // ordered file paths in the current listing, for prev/next
};
```

Header: a back arrow calling `onBack`; a breadcrumb of the path segments on
`text-2xs` with the basename emphasised on `text-sm`; **the resolved root path
shown as `title` on the breadcrumb** — the design spec makes this the
mitigation for a chip resolving against the wrong channel, so it is required,
not decorative. Right-aligned controls: prev/next file (disabled at the ends),
a wrap toggle, a copy-path button (`navigator.clipboard.writeText`, confirmed
with a `toast.success`), and reveal-in-Finder.

Body: React Query on
`["flowstart-files", "read", rootKeyOf(binding), relPath]` calling
`getFileSource().readFile`. Pending → a `Shimmer` or simple skeleton. Error →
an inline `text-sm text-destructive` message plus a Retry button. Success →
`FileViewerBody` when `encoding === "utf-8"`, otherwise `FileViewerMedia`.

Find-in-file: a toggleable input that highlights matches within the rendered
text using a `<mark>` overlay or by scrolling to matches. **If a robust
implementation does not fit the file-size budget, omit it and say so in the
report** — it is the lowest-value feature in this task and must not be
half-implemented.

Outer element carries `data-testid="flowstart-file-viewer"`.

## Task 6: The in-message file chips

Create `ui/FilePathChip.tsx` and `ui/InlineCodeOrFileChip.tsx`.

This is the task whose output Task 8 wires into `markdown.tsx`, the one
upstream file with **zero** line-count headroom. The exported call signature
below is frozen — Task 8 depends on it character-for-character.

### `ui/InlineCodeOrFileChip.tsx`

```tsx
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
}): React.ReactElement
```

**A plain function, not a component — it must not call hooks.** It branches
only on `interactive`:

- `false` → `<PlainInlineCode …/>`
- `true` → `<FilePathChip …/>`

`interactive` is `false` in seven non-chat surfaces (README previews, inbox
and draft previews, the persona catalog, agent details), and chips must not
appear there.

Both branches must render **byte-identical markup to today's plain code span**
when no chip applies:

```tsx
<code {...props} className={cn(INLINE_CODE_CHIP_CLASS, className)}>
  {children}
</code>
```

Write that markup **once**, in an exported `PlainInlineCode` component, and
have `FilePathChip` render `<PlainInlineCode/>` for its own inert case rather
than repeating the JSX. Two copies of this markup would drift, and the whole
point is that the non-chip path stays indistinguishable from upstream's.

Import `INLINE_CODE_CHIP_CLASS` from `@/shared/ui/mentionChip` and `cn` from
`@/shared/lib/cn` — both are already exported there. **Do not import anything
from `markdown.tsx` and do not add an export to it.**

### `ui/FilePathChip.tsx`

A real component. Reads:

- the active channel id from the router:
  `const { channelId } = useParams({ strict: false })` — `@tanstack/react-router`,
  route `channels.$channelId.tsx`. `strict: false` makes it safely `undefined`
  off-channel;
- the bound root via `useChannelRootPath(channelId)`;
- `resolveChipPath(text, root)` where `text` is the code span's text content
  (use the existing `getReactNodeText` from `@/shared/ui/markdown/utils` if it
  fits, otherwise `String(children)`);
- `useFileExists(root, relPath)`.

Renders the plain `<code>` unless root, relPath and `exists === true` all hold.
When they do, render the same `<code>` wrapped in a `<button type="button">`
(or with `role="link"` + `tabIndex={0}` + Enter/Space handling), carrying
`data-testid="flowstart-file-chip"`, a subtle `underline decoration-dotted
underline-offset-2 hover:decoration-solid`, a `title` of the relative path, and
an `onClick` calling `openFileInPane(channelId, relPath)`. Do not change the
text size — it inherits from the surrounding chat text.

Add `lib/chipEligibility.ts` + test if extracting the "should this be a chip"
decision into a pure function makes it testable; the React component itself is
not unit-testable in this suite.

## Task 7: Narrow-viewport detection and the aux pane wrapper

Create `useIsNarrowChannelContent.ts` and `ui/FlowstartFilesAuxPane.tsx`.

### `useIsNarrowChannelContent.ts`

`ChannelScreen.tsx:702-708` computes `isSinglePanelView` from a **measured**
element width, not a media query, so it cannot be re-derived from a media hook.
Threading it as a third prop was measured at +7 lines in `ChannelPane.tsx`,
which breaks that file's line budget — so the pane reconstructs it by measuring
itself.

```ts
export function useIsNarrowChannelContent(ref: React.RefObject<HTMLElement | null>): boolean
```

A `ResizeObserver` on the referenced element (or its `offsetParent` if that is
what actually carries the channel content width — verify against the DOM
structure in `ChannelPane.tsx`), comparing against
`AUXILIARY_PANEL_SINGLE_COLUMN_BREAKPOINT_PX` from
`@/shared/layout/auxiliaryPanelLayout`. Returns `false` until the first
measurement so the wide layout is the default. Disconnect on unmount.

### `ui/FlowstartFilesAuxPane.tsx`

**This component's signature is frozen** — Task 8 renders exactly:

```tsx
<FlowstartFilesAuxPane channel={activeChannel} wrapAux={wrapAux} />
```

```tsx
export type FlowstartFilesAuxPaneProps = {
  channel: Channel | null;
  wrapAux: (panel: React.ReactNode, testId: string, options?: { key?: string }) => React.ReactNode;
};
```

Behaviour:

- Reads `useChannelFilesPane(channel?.id ?? null)`. **Returns `null` when the
  pane is closed or `channel` is null.** This is what makes the upstream
  ternary branch safe.
- Reads `useChannelBinding(channel?.id ?? null)`.
- Reconstructs `isSinglePanelView` as
  `isNarrow && channel?.channelType !== "forum"` using
  `useIsNarrowChannelContent`, mirroring `ChannelScreen.tsx:702-708`
  (`hasAuxiliaryPanel` is true by construction here — we only render when open).
- Renders `<FileViewerPanel>` when `activeFile` is set **and** a binding
  exists, otherwise `<ChannelFilesPanel>`; `onBack` calls
  `clearFilesPaneSelection()`, `onClose` calls `closeFilesPane()`.
- Wraps the result in `wrapAux(panel, "flowstart-files-auxiliary-pane")`.
- Passes `layout` and `transparentChrome` the way `AgentSessionThreadPanel`
  does at `ChannelPane.tsx:945-949`.

For `siblings` (prev/next in the viewer), reuse the same React Query cache the
panel populates rather than issuing a second listing.

## Task 8: Wire into upstream surfaces

**The only task permitted to modify files outside
`desktop/src/features/flowstart-files/`.** Everything here lands in ONE commit
titled `flowstart-files: wire into upstream surfaces`.

Every edit carries a `// flowstart-files:` marker comment so
`grep -rn "flowstart-files" desktop/src desktop/src-tauri desktop/tests/e2e desktop/playwright.config.ts`
enumerates the whole fork surface forever.

### The line-count ratchet — read before editing

`scripts/check-file-sizes-core.mjs:25-31` sets a file's limit to
`max(itsOwnSizeAtMergeBase, ruleLimit)`, and its message is explicit: *"files
already over it may not grow."* Consequences:

- `desktop/src/shared/ui/markdown.tsx` is **2012 lines against a limit of
  2012**. It may not gain a single net line.
- `desktop/src/features/channels/ui/ChannelPane.tsx` is **987 against 1000**.

Run `pnpm check:file-sizes` on the real diff before committing.

### The seven edits

1. **`desktop/src/shared/ui/markdown.tsx` — net −2.** Replace the five-line
   inline-code return at ~L1533-1537 with **exactly** these two lines,
   character-for-character:

   ```tsx
         // flowstart-files: inline code may render as a clickable file chip
         return InlineCodeOrFileChip({ children, className, interactive, props });
   ```

   plus one import line. The call is **79 characters against Biome's default
   width of 80** — verified unreflowed at that indentation. One more character
   reflows it to five lines and breaks the ratchet. Do not rename the helper,
   do not add a fifth field, do not re-export anything from this file.

2. **`desktop/src/features/channels/ui/ChannelPane.tsx` — +3.** Replace
   `) : null}` at ~L983 with:

   ```tsx
           ) : (
             <FlowstartFilesAuxPane channel={activeChannel} wrapAux={wrapAux} />
           )}
   ```

   plus one import. Do **not** touch `hasSplitAuxiliaryPane` — it is read at
   exactly one site (`:836`), on a higher-priority ternary branch, so an edit
   there would be dead code.

3. **`desktop/src/features/channels/ui/ChannelScreenHeader.tsx` — +5.** A
   folder icon `Button` calling `toggleFilesPane()`, `aria-label="Toggle files"`,
   placed with the existing header actions. Note this component returns `null`
   when `showHeaderContent` is false (`:99-101`), so below the narrow
   breakpoint there is deliberately no button — entry is chip-only there.

4. **`desktop/src/features/communities/useCommunityInit.ts` — +2.** Import
   `resetFlowstartFilesState` and call it inside `resetCommunityState()`
   (body at `:45-66`).

5. **`desktop/src-tauri/src/commands/mod.rs` — +2.** `mod flowstart_files;`
   with the other `mod` declarations and `pub use flowstart_files::*;` with the
   other `pub use` lines — the file's paired convention.

6. **`desktop/src-tauri/src/lib.rs` — +5.** The five commands in
   `invoke_handler`.

7. **`desktop/playwright.config.ts` — +1.** Register
   `tests/e2e/flowstart-files.spec.ts` in the `smoke` project's `testMatch`.

### Verification for this task

Beyond the global gates: `cargo fmt --manifest-path desktop/src-tauri/Cargo.toml -- --check`,
`cargo clippy --manifest-path desktop/src-tauri/Cargo.toml --all-targets -- -D warnings`
(the module is dead code until this task registers it, so clippy is meaningful
only now), and `cargo test --manifest-path desktop/src-tauri/Cargo.toml flowstart_files`.

## Task 9: Documentation and the e2e spec

### `docs/FLOWSTART_LOCAL_FILE_VIEWER.md`

The fork's operating record. Must contain: what the feature is; the exact
seven-file touchpoint inventory with current line deltas; the
`grep -rn "flowstart-files" …` command; the ratchet constraint and why
`markdown.tsx` has zero headroom; the two known limitations (a chip in a
cross-channel search result resolves against the *active* channel, mitigated by
the viewer header showing the resolved root; no header toggle below the narrow
breakpoint); and the two-command exit plan.

### `desktop/tests/e2e/flowstart-files.spec.ts`

Follow CLAUDE.md's e2e rules: `installMockBridge(page)` in every test,
`page.addInitScript` for seeding, `waitForAnimations(page)` before any
screenshot, build via `pnpm test:e2e:smoke` (never a plain `pnpm run build`).

Seed the fork's own mock — **do not touch `src/testing/e2eBridge.ts`**:

```ts
await page.addInitScript(() => {
  (window as unknown as { __FLOWSTART_FILES_MOCK__?: unknown }).__FLOWSTART_FILES_MOCK__ = {
    files: { "README.md": "# Demo", "src/app.ts": "export const a = 1;" },
    root: "/tmp/flowstart-demo",
  };
});
```

Cases: (a) opening the pane on an unbound channel shows
`flowstart-files-empty`; (b) with a binding seeded into localStorage under
`buzz.flowstart.channelFolders.<relayUrl>`, the listing renders both entries;
(c) clicking a file row opens `flowstart-file-viewer` showing the contents;
(d) a message containing `` `src/app.ts` `` renders a `flowstart-file-chip`
whose click opens the viewer.

Then capture screenshots via `just desktop-screenshot`, verify hash
distinctness with `shasum -a 256 test-results/screenshots/*.png` before
reporting, and note the paths in the report. Do **not** post them to any PR.
