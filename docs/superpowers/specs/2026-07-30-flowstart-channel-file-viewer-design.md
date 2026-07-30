# Channel File Viewer (fork-local) — Design

**Date:** 2026-07-30
**Branch:** `flowstart-local`
**Status:** Approved for planning (revised after code-verified review)

## Summary

Add a right-hand file browser and read-only file viewer to the Buzz desktop app,
scoped to a folder the user binds to each channel. Ported in spirit from
omnigent's `web/src/shell/` files panel, with omnigent's HTTP data layer replaced
by Tauri filesystem commands.

The feature is a deliberate **fork-local addition** to `flowstart-local`. It is
designed so that `main` can be merged into this branch indefinitely with a
minimal conflict surface, and so the whole feature can be deleted in two commands
when upstream ships its own file viewer.

## Goals

1. Bind any local folder to any channel, chosen with a native folder picker.
2. Browse that folder as a tree (or flat list) in the channel's right pane.
3. Open text files with Shiki syntax highlighting; preview images.
4. Click a file path written in a message (inline code) to open it in the viewer.
5. Keep the upstream conflict surface at 7 files / net +16 lines, all additive,
   all greppable, and all within the line-count ratchet described below.
6. Leave one seam so a future Tailscale-backed remote file source drops in
   without touching the UI.

## Non-goals

- **No editing or writing.** Read-only. No Monaco, no save path, no
  write-conflict handling against agents editing the same files.
- **No new event kind, no relay change, no `crates/` change, no migration.** The
  entire feature lives in `desktop/`.
- **No sharing of bindings** across users or devices. Bindings are per-machine.
- **No comments/review sidebar.** Omnigent's viewer has one, wired to its own
  comment system; it is stripped in the port.
- **No rendered-markdown preview and no PDF preview.** Omnigent's `CodeViewer`
  provides both, but they depend on `remark-emoji`, `rehype-raw`,
  `rehype-sanitize`, `rehype-github-alerts` and a `PdfViewer` that Buzz does not
  have (see Dependency audit). Markdown files open as highlighted source.
- **No filesystem watcher** in v1 (see Refresh policy).
- **No auto-matching of channel names to folder names.** Explicit bindings only.
- **No diff view** in v1, though `react-diff-view` is present for a later pass.

## Context

### What omnigent has

`omnigent/web/src/shell/`, ~2,500 lines of React over a session-workspace HTTP API:

| Module | Lines | Role |
|---|---|---|
| `FilesPanel.tsx` | 567 | Panel chrome: tree/flat toggle, sort, search, hidden-file toggle |
| `FolderTree.tsx` | 727 | Lazy-expanding directory tree |
| `FlatFileList.tsx` | 271 | Flat list with `ChangedSort` ordering |
| `FileViewer.tsx` | 1,532 | Header, Shiki view, diff view, prev/next, download, lazy Monaco |
| `CodeViewer.tsx` | 1,025 | Shiki rendering, find bar, wrap toggle, truncation banner |
| `FileViewerContext.tsx` | 76 | `openFile(path)` without prop-drilling through the chat tree |
| `useFileContent.ts` | — | `GET /v1/sessions/{id}/resources/environments/default/filesystem/{path}` |
| `useWorkspaceChangedFiles.ts` | 679 | Directory listing, search, existence checks, path helpers |

Smaller supporting modules that also need porting or dropping: `fileStatusUtils.ts`
(37, contains `formatBytes`), `FileDownloadButton.tsx` (89, dropped),
`RunnerAsleepHint.tsx` (21, dropped), `lib/changedSort.ts` (7), and
`useCursorTooltip` (used by both `FolderTree.tsx:15` and `FlatFileList.tsx:8`).

Stack: React + Tailwind + shadcn/ui + lucide + **shiki 4**.

### What Buzz already has

- **Same UI stack.** Verified present: `shared/ui/tooltip.tsx`,
  `dropdown-menu.tsx`, `dialog.tsx`, `button.tsx`; `@tanstack/react-query
  ^5.90.21` (omnigent `^5.100.5`); `shiki ^4.0.2` (identical); `lucide-react`
  major-matched; `react-diff-view ^3.3.2`.
- `RightAuxiliaryPane` (`features/channels/ui/`) — resizable right pane, already
  used for the thread, members, agent-session and profile panels.
- `shared/ui/markdown/CodeBlock.tsx` — a Shiki singleton highlighter, capped at
  `MAX_HIGHLIGHT_LINES = 150` because it is tuned for chat snippets.
- `tauri-plugin-dialog` as a Rust dependency (`commands/media.rs`,
  `commands/export_util.rs`) — native folder picker is free. There is **no**
  `plugin-fs`, so filesystem access is written as our own commands, which is what
  lets us sandbox reads.
- localStorage preference convention: module-level store + listener set +
  `useSyncExternalStore`, keys namespaced `buzz.*`, sometimes scoped by pubkey
  and/or relay URL (`features/channels/lib/threadViewModePreference.ts`).
- An e2e mock convention we can imitate rather than extend: `main.tsx:97-115`
  installs the mock bridge only when `import.meta.env.DEV || import.meta.env.MODE
  === "e2e"` **and** `window.__BUZZ_E2E__` is set.

### The line-count ratchet — the hardest constraint in this design

`desktop/scripts/check-file-sizes.mjs` delegates to
`scripts/check-file-sizes-core.mjs`, whose rule is:

```js
allowedLineCount(baseLines, maxLines) =
  baseLines == null || baseLines <= maxLines ? maxLines : baseLines;   // :25-27
violates = candidateLines > limit;                                      // :29-32
```

`baseLines` comes from `merge-base origin/main HEAD` (`:49-53`). Its own error
text: *"files already over it may not grow."*

Consequences, both verified against current line counts:

- **`desktop/src/shared/ui/markdown.tsx` is 2,012 lines** against a 1,000 limit
  for `src/shared/ui`. Its allowed limit therefore *equals its base size*. **Any
  net line addition fails `just ci`.** Our edit must be net ≤ 0.
- **`desktop/src/features/channels/ui/ChannelPane.tsx` is 987 lines** — 13 lines
  of headroom before the 1,000 limit. A +6-line edit leaves 7. When upstream
  eventually pushes the base past 994, *our* lines become the violation and the
  fork is forced to refactor an upstream file — exactly the painful merge this
  design exists to avoid. So the ChannelPane edit is budgeted at **+3**.

Every touchpoint below states its current size and headroom. Any future
fork-local edit to these files must re-check the ratchet first.

### Other constraints from CLAUDE.md

- **1000-line ceiling** per file, so the ported omnigent modules must be
  decomposed (`FileViewer.tsx` alone is 1,532).
- **rem-based text sizes only.** No `text-[13px]`, no arbitrary rem literals;
  `pnpm check:px-text` fails otherwise. Ported markup must be re-tokenized onto
  the stock / `text-2xs` / `text-3xs` ramp.
- **Module-level community-scoped state must be reset** in `resetCommunityState()`
  (`features/communities/useCommunityInit.ts:45-66`).
- **No `unsafe`; no new `unwrap()`/`expect()`** in production Rust paths. New
  public API gets doc comments.
- `just ci` before any commit; commit with `git commit -s`.

## Fork isolation strategy

### All new code in one deletable location

```
desktop/src/features/flowstart-files/
  lib/channelFolderBindings.ts      channelId → FolderBinding, localStorage + listeners
  lib/fileSource.ts                 FileSource interface, local Tauri impl, e2e mock seam
  lib/pathResolution.ts             looksLikeFilePath, collapseToRelative
  lib/filesPanePreferences.ts       tree/flat, show-hidden, sort
  lib/highlight.ts                  viewer-scoped Shiki tokenizer (own line limits)
  lib/fileExistenceCache.ts         stat cache backing the clickable path chips
  lib/formatBytes.ts                ← omnigent fileStatusUtils.ts
  useChannelFilesPane.ts            pane-open + active file (module store, panel-only)
  useIsNarrowChannelContent.ts      reconstructs isSinglePanelView by self-measurement
  ui/FlowstartFilesAuxPane.tsx      the single component ChannelPane renders
  ui/ChannelFilesPanel.tsx          panel chrome            ← omnigent FilesPanel.tsx
  ui/FileTreeNode.tsx               tree row + lazy expand  ← omnigent FolderTree.tsx
  ui/FlatFileList.tsx               flat list               ← omnigent FlatFileList.tsx
  ui/FileViewerPanel.tsx            viewer shell + header   ← omnigent FileViewer.tsx
  ui/FileViewerBody.tsx             text body + find bar    ← omnigent CodeViewer.tsx
  ui/FileViewerMedia.tsx            image / binary / too-large states
  ui/InlineCodeOrFileChip.tsx       the markdown inline-code replacement (plain vs chip)
  ui/FilePathChip.tsx               the clickable chip itself
  ui/BindFolderEmptyState.tsx       "Choose folder…" / "folder missing" states
desktop/src-tauri/src/commands/flowstart_files.rs
docs/FLOWSTART_LOCAL_FILE_VIEWER.md
desktop/tests/e2e/flowstart-files.spec.ts
```

Naming follows the `flowstart-*` convention already on this branch
(`scripts/flowstart-*.sh`, `docs/FLOWSTART_LOCAL_OPERATIONS.md`).

### The complete upstream conflict surface

| File | Now | Limit / headroom | Change | Net lines |
|---|---|---|---|---|
| `shared/ui/markdown.tsx` | 2012 | 2012 / **0** | 1 import + 1 marker comment + collapse the 5-line inline-`<code>` return (L1533-1537) into a 1-line call to `InlineCodeOrFileChip` | **−2** |
| `features/channels/ui/ChannelPane.tsx` | 987 | 1000 / 13 | 1 import + replace `) : null}` (L983) with a 3-line `<FlowstartFilesAuxPane>` branch | **+3** |
| `features/channels/ui/ChannelScreenHeader.tsx` | 194 | 1000 / 806 | 1 import + toggle button | +5 |
| `features/communities/useCommunityInit.ts` | — | ample | 1 import + `resetFlowstartFilesState()` in `resetCommunityState()` | +2 |
| `src-tauri/src/commands/mod.rs` | — | ample | `mod flowstart_files;` + `pub use flowstart_files::*;` (the file's paired convention, L62/L113) | +2 |
| `src-tauri/src/lib.rs` | — | ample | 5 commands in `invoke_handler` | +5 |
| `desktop/playwright.config.ts` | — | ample | register the spec in the `smoke` project `testMatch` | +1 |

**7 files, net +16 lines, and net −2 in the one file that cannot grow.**

Three review findings shaped this table and are worth recording:

- **The `|| filesPaneOpen` edit to `hasSplitAuxiliaryPane` was dropped as dead
  code.** That value is defined at `ChannelPane.tsx:536` and read at exactly one
  site — `:836`, `transparentChrome=` on `ChannelManagementAuxiliaryPanel`, which
  is the *first* branch of the pane ternary (`:823`) and therefore strictly
  higher priority than files. When the files pane renders, the value is never
  read. The main column is `flex-1` and shrinks on its own.
- **`desktop/src/testing/e2eBridge.ts` is deliberately NOT touched.** Its
  `invoke` mock throws on unknown commands (`:11569`), so an e2e spec would
  normally require adding cases to a switch inside an 11,598-line
  constantly-edited file — a worse conflict site than `markdown.tsx`. Instead
  the mock seam lives in our own `fileSource.ts` (see Data layer). Confirmed that
  `__BUZZ_E2E_COMMANDS__` (`:994`) is only an invocation *log*, not an extension
  hook, so there is no upstream seam to reuse.
- **No Tauri capability edits are needed.** Commands registered via
  `generate_handler!` are not ACL-gated in Tauri 2 — no existing custom command
  appears in `src-tauri/capabilities/default.json` — and `opener:default` already
  expands to include `allow-reveal-item-in-dir`, so reveal-in-Finder is free.
  Likewise no barrel file, tsconfig path, or biome change: `@/*` → `./src/*` is
  the only alias needed, and `shared/ui/markdown.tsx` already imports from
  `@/features/…` (L16, L21, L22), so no import-boundary rule is violated.

### How the two constrained edits actually fit

**`markdown.tsx`, net −2.** The current inline-code branch is 5 lines:

```tsx
      return (
        <code {...props} className={cn(INLINE_CODE_CHIP_CLASS, className)}>
          {children}
        </code>
      );
```

It is replaced by a single call, with the entire body moved into the fork-local
module (which reproduces the plain `<code>` output byte-for-byte when the text is
not a bound file). **This text is frozen — copy it verbatim:**

```tsx
      // flowstart-files: inline code may render as a clickable file chip
      return InlineCodeOrFileChip({ children, className, interactive, props });
```

That is 2 lines in, 5 out, plus 1 import = **net −2** (2010 against a limit of
2012).

**The line is 79 characters against Biome's default width of 80** (neither
`desktop/biome.json` nor the root `biome.json` sets `lineWidth`). Verified
unchanged by `biome format` at this exact indentation. One more character —
renaming the helper to `InlineCodeOrFilePathChip`, or adding a fifth field such
as `mediaInset` — reflows it to 5 lines and the file instantly fails the ratchet.
Re-verify with `pnpm check:file-sizes` on the real diff; never assume.

Three things this edit must carry:

- **No second import is needed from `markdown.tsx`.** The fork-local module gets
  `INLINE_CODE_CHIP_CLASS` directly from `@/shared/ui/mentionChip.ts:11` and `cn`
  from `shared/lib/cn.ts:4`, both already `export const`. Do **not** re-export
  either from `markdown.tsx` — that would spend the −2.
  `MARKDOWN_COMPONENT_SCHEMA_VERSION` (`:1802`) does **not** need bumping; the
  node cache is in-memory only, so there is no cross-session staleness.

- **`interactive` must be forwarded and honoured.** `interactive` is in scope
  inside `createMarkdownComponents(interactive, mediaInset)` and is already used
  by sibling components (L1373, L1574, L1636, L1725). There are 7
  `interactive={false}` call sites — `ProjectReadmePanel`, `InboxListPane`,
  `DraftDetailPane`, `DraftsPanel`, `PersonaCatalogDialog`,
  `UserProfilePanelAgentDetails` (×2). Without the gate, clickable file chips
  would appear in README previews, inbox previews, draft previews and the persona
  catalog. Chips render only when `interactive` is true.
- **It is a plain function, so it must not call hooks — and therefore it cannot
  decide whether a chip is warranted.** Binding presence is store state, which
  needs a hook to read. So the function branches *only* on its `interactive`
  parameter: `false` → `<PlainInlineCode>`; `true` → **always**
  `<FilePathChip>`, which reads the stores itself and renders plain-or-clickable
  internally. Putting a `useSyncExternalStore` in the wrapper would cause a
  hook-order violation the first time `interactive` flips.

  (For the record, hooks *would* be legal here — `MarkdownImage` in the same map
  calls `useMarkdownRuntime()` at `markdown.tsx:1571`, proving these entries get
  their own fiber. The function-call form is purely a line-count device, not a
  correctness requirement.)

**`ChannelPane.tsx`, +3.** `) : null}` at L983 becomes:

```tsx
        ) : (
          <FlowstartFilesAuxPane channel={activeChannel} wrapAux={wrapAux} />
        )}
```

77 characters at its real indentation, verified unreflowed by `biome format`.
`FlowstartFilesAuxPane` returns `null` when the pane is closed and reads its own
state from the module store, which is what keeps the prop list at two and the
edit at +3 (990/1000, 10 lines of headroom).

`wrapAux` (`ChannelPane.tsx:543-561`) supplies `canResetWidth`, `onResetWidth`,
`onResizeStart`, `testId`, `widthPx` to `RightAuxiliaryPane` from state already in
ChannelPane's scope, so the panel gets resize behaviour and width persistence
with **no new props threaded from `ChannelScreen` or `AppShell`.** Verified: both
`ChannelPane` and `ChannelScreenHeader` already have `activeChannel` in scope.

**Why the prop list stays at two — `isSinglePanelView` is reconstructed, not
passed.** It is computed at `ChannelScreen.tsx:702-708` from three inputs:

```ts
isNarrowPanelViewport = channelContentWidthPx > 0 &&
                        channelContentWidthPx < AUXILIARY_PANEL_SINGLE_COLUMN_BREAKPOINT_PX
isSinglePanelView    = isNarrowPanelViewport &&
                        activeChannel?.channelType !== "forum" && hasAuxiliaryPanel
```

**Corrected during implementation.** An earlier revision of this section claimed
`hasAuxiliaryPanel` is "`true` by construction — we only render when open," and
concluded the pane should reconstruct `isSinglePanelView` by measuring its own
width. Both halves were wrong, and the record is kept here because the mistake is
instructive.

`hasAuxiliaryPanel` (`ChannelScreen.tsx:687-692`) is `Boolean(thread || agent
session || profile || channel management)`. **The files pane is not one of its
terms**, and the pane is spliced in as the *terminal* branch of `ChannelPane`'s
ternary — so it renders only when every one of those terms is falsy. The value is
therefore `false` by construction, exactly inverted from the claim. Upstream
always passes `isSinglePanelView === false` while this pane renders, and
`useSplitAuxiliaryPane` (`ChannelPane.tsx:509`) collapses to `!isOverlay` — a
**window** media query, not the element measurement the section assumed.

Measuring an element therefore disagreed with upstream for any window ≥ 600px
whose channel content measured under 600px (a 900px window with the sidebar
expanded is ~520px). In that band the pane rendered standalone chrome inside a
real `RightAuxiliaryPane`: a doubled 1px seam, header padding out of step with
every sibling panel, and Escape closing a pane docked side-by-side.

What the pane actually does is read `useIsThreadPanelOverlay()`
(`shared/hooks/use-mobile.tsx:89-95`) — the same hook feeding `ChannelPane`'s own
`isOverlay` — and derive `isSplit = !isOverlay` through a pure
`resolveFilesPaneLayout({ isOverlay, channelType })`. That is strictly more
accurate than any measurement, because it reads the variable `wrapAux` branches
on rather than re-deriving a proxy for it, and it needs no `ResizeObserver`.

The two-prop budget is unaffected: the correction *removes* a hook rather than
adding a prop. **Threading `isSinglePanelView` as a third prop was measured and
rejected:** the 3-prop element is 107 characters, Biome reflows it to 5 lines, and
the branch becomes +7 → 994/1000 with six lines of headroom — the same fragility
this section rejects the +6 version for.

### Three rules that keep it removable

1. **Every upstream edit carries a `// flowstart-files:` marker comment.**
   `grep -rn "flowstart-files" desktop/src desktop/src-tauri desktop/tests/e2e desktop/playwright.config.ts`
   (an earlier revision of this command omitted `desktop/tests/e2e`, where the
   Playwright spec lives — so it silently failed to enumerate one of the very
   paths this design lists as fork-local)
   enumerates the entire fork surface at any point in the future.
2. **All seven upstream edits land in exactly one commit**, titled
   `flowstart-files: wire into upstream surfaces`, applied *after* the fork-local
   files exist. Removal is `git revert <sha>` plus `git rm -r` of the fork paths.
3. **State lives in module-level stores, not React context.** The panel and the
   in-message chips read the same stores, so there is no `<Provider>` to thread
   through `AppShell → ChannelScreen → ChannelPane` and no props added to any
   upstream component signature. This is what keeps ChannelPane at +3 instead of
   ~40 lines of prop-drilling. Its cost is the `useCommunityInit.ts` reset.

### Merge posture

Rebase `flowstart-local` onto `main` as today. All edits are additive at stable
anchors — a new ternary branch, a new button, a new module registration. None
reorders upstream logic. Before each merge, re-run `pnpm check:file-sizes`: the
ratchet, not the conflict resolver, is the thing most likely to break.

### Exit plan

```bash
git revert <wire-into-upstream-surfaces sha>
git rm -r desktop/src/features/flowstart-files \
          desktop/src-tauri/src/commands/flowstart_files.rs \
          desktop/tests/e2e/flowstart-files.spec.ts \
          docs/FLOWSTART_LOCAL_FILE_VIEWER.md
```

Stale localStorage bindings are harmless. Keeping this version instead costs
nothing — the exit is opt-in.

## Architecture

```
  ChannelPane (+3)                    markdown.tsx (−2)
        │                                     │
        ▼                                     ▼
  FlowstartFilesAuxPane            InlineCodeOrFileChip
        │                                     │
        ├── ChannelFilesPanel                 └── FilePathChip
        └── FileViewerPanel                          │
              │                                      │
              ▼                                      ▼
      useChannelFilesPane          channelFolderBindings + fileExistenceCache
      (pane store: open, activeFile)     (binding store — chips subscribe HERE only)
                      │
                      ▼
                  FileSource                (interface)
                 ╱          ╲
   LocalTauriFileSource    MockFileSource   (e2e/dev only)
             │
             ▼
   flowstart_files.rs — pick_folder / list_dir / read_file / stat / forget_root
             │
             ▼
       root allowlist (security boundary)
```

**Two stores, not one — this split is required, not stylistic.** Every inline
`<code>` span in the timeline mounts a potential chip. If chips subscribed to a
single store that also held `activeFile`, then selecting a file in the viewer
would notify and re-render every chip on screen. That is precisely the class of
interaction lag CLAUDE.md gotcha #7 documents. Chips subscribe only to
`channelFolderBindings` (+ the existence cache); `activeFile` and pane-open live
in `useChannelFilesPane`, which only the panel reads. The click handler only
*writes* to the pane store, which needs no subscription.

**The active channel id comes from the router, not from either store.** The chip
needs it to look up a binding, and putting it in `useChannelFilesPane` would
re-create the re-render hazard the split exists to remove. There is no upstream
store to read it from either — `ChannelNavigationContext` exposes only `channels`
and `nonDmChannelNames` (`shared/context/ChannelNavigationContext.tsx:5-10`), and
`activeChannelId` exists only as local derived state in `ChannelPane.tsx:185`. So
`FilePathChip` reads it directly from the route:

```ts
const { channelId } = useParams({ strict: false });   // @tanstack/react-router
```

The route is `channels.$channelId.tsx`, and `@tanstack/react-router ^1.168.10` is
already a dependency (`useAppNavigation.ts:7`). This needs no store at all, and
`strict: false` makes it safely `undefined` on non-channel routes.

Boundary contract per unit:

- **`channelFolderBindings`** — owns `channelId → FolderBinding` and persistence.
  Knows nothing about React trees or the filesystem.
- **`useChannelFilesPane`** — owns transient panel state. Knows nothing about how
  files are read.
- **`FileSource`** — owns "how do I list/read bytes", given a root and a relative
  path. Knows nothing about channels or bindings.
- **UI components** — presentation only; read the stores, call `FileSource`.

## Data layer

### Binding model (Tailscale-ready)

```ts
export type FolderBinding =
  | { kind: "local"; path: string }                        // v1
  | { kind: "tailscale"; host: string; path: string };     // future, additive
```

A tagged union rather than a bare string, so the future variant needs no
migration and no UI change — only a second `FileSource` implementation.

Bindings stay local because an absolute path is meaningful only on the machine
holding it; publishing them as Nostr events would sync a string that is broken
for every other member. Even under Tailscale the binding is per-machine
(`{host: "workstation", …}` on the laptop, `{kind: "local", …}` on the
workstation). Syncing the string does not solve reading the bytes — that is a
transport problem, which the `FileSource` seam addresses.

### `FileSource` interface

```ts
export interface DirEntry {
  name: string;
  relPath: string;
  kind: "file" | "dir";
  sizeBytes: number | null;   // null for dirs
  modifiedMs: number | null;
}

export interface FileContent {
  relPath: string;
  encoding: "utf-8" | "base64";
  content: string;
  bytes: number;
  truncated: boolean;          // never true when encoding === "base64"
  contentType: string | null;
}

export interface FileSource {
  listDir(binding: FolderBinding, relPath: string): Promise<DirEntry[]>;
  readFile(binding: FolderBinding, relPath: string): Promise<FileContent>;
  exists(binding: FolderBinding, relPath: string): Promise<boolean>;
}
```

`LocalTauriFileSource` is the only production implementation; it rejects any
binding whose `kind !== "local"`.

### The e2e mock seam (replaces touching `e2eBridge.ts`)

`fileSource.ts` resolves its implementation once at module load:

```ts
const useMock =
  (import.meta.env.DEV || import.meta.env.MODE === "e2e") &&
  Boolean(window.__FLOWSTART_FILES_MOCK__);
```

When set, a `MockFileSource` serves an in-memory tree seeded by the spec via
`page.addInitScript`, and `invoke` is never called — so `e2eBridge.ts`'s
`Unsupported mocked Tauri command` throw (`:11569`) is never reached. The gate
mirrors `main.tsx:100-103` exactly (`build:e2e` runs `vite build --mode e2e`, so
`MODE === "e2e"` holds), and `__BUZZ_E2E__` and `__FLOWSTART_FILES_MOCK__` are
independent globals that do not interact. This keeps a ~40-line block out of the
repo's most merge-hostile file at the cost of one fork-local conditional.

**The cost this dodge carries, stated plainly: e2e never crosses `invoke`, so
nothing exercises the Rust↔TS serialization boundary.** That is not hypothetical.
Serde's default is snake_case, so `DirEntryDto`/`FileContentDto` would emit
`rel_path`, `size_bytes`, `modified_ms`, `content_type` while the TS interfaces
above use `relPath`, `sizeBytes`, `modifiedMs`, `contentType`. `MockFileSource`
returns TS-shaped objects, so **every test would pass green while the real app
returned `undefined` for every field.** Two mandatory guards:

1. `#[serde(rename_all = "camelCase")]` on every DTO. This is the established
   convention, not an invention — it appears 30 times across
   `desktop/src-tauri/src/commands/*.rs`.
2. A Rust unit test asserting the *serialized JSON keys* of each DTO, not just
   its Rust-side values. This is the only thing standing where the e2e test
   would otherwise have stood.

### Tauri commands (`commands/flowstart_files.rs`)

```rust
#[tauri::command] pub async fn flowstart_pick_folder(app: AppHandle) -> Result<Option<String>, String>;
#[tauri::command] pub async fn flowstart_list_dir(root: String, rel_path: String) -> Result<Vec<DirEntryDto>, String>;
#[tauri::command] pub async fn flowstart_read_file(root: String, rel_path: String) -> Result<FileContentDto, String>;
#[tauri::command] pub async fn flowstart_stat(root: String, rel_path: String) -> Result<StatDto, String>;
#[tauri::command] pub async fn flowstart_forget_root(root: String) -> Result<(), String>;
```

`flowstart_pick_folder` follows the actual pattern in `commands/media.rs:675-690`
— a `tokio::sync::oneshot` channel plus the dialog's async callback, **not**
`spawn_blocking`.

### Security boundary: the root allowlist

The frontend passes `root` on every call, so `root` itself must be validated.
This is not paranoia about our own code: the webview renders **relay-controlled
markdown**, so the frontend is not fully trusted.

- `flowstart_pick_folder` is the **only** way a root enters the allowlist. On a
  successful pick, the canonicalized directory is appended to
  `flowstart-file-roots.json` in the app data dir and to the in-memory set.
- `list_dir` / `read_file` / `stat` reject any `root` not in the allowlist.
- `flowstart_forget_root` drops a root when its last binding is removed.
- Path resolution: reject `rel_path` that is absolute or contains any `..`
  component; join to root; `canonicalize()`; then require the result to be under
  the root **using component-wise `Path::starts_with`, never `str::starts_with`**
  — a string prefix would let root `/Users/x/proj` admit
  `/Users/x/project-secrets`. Canonicalizing *after* the join is what closes
  symlink escapes.
- **Re-canonicalize the root on every call**, not only at pick time, so a
  component of a stored root that later becomes a symlink cannot bypass the check.

### Read limits

- **Text:** cap at 2 MiB, return `truncated: true` past that, mirroring
  omnigent's server-side truncation. This plus a viewer-local line cap is what
  makes virtualization unnecessary in v1.
- **Binary/base64: never truncated.** A truncated base64 payload is a corrupt
  byte stream, not a degraded preview — a >2 MiB PNG would render as a broken
  image rather than showing a banner. Files that fail UTF-8 decoding are returned
  in full up to an 8 MiB image cap; beyond that the command returns metadata only
  and the viewer shows a "too large to preview" state with reveal-in-Finder.
  `truncated` is therefore never `true` when `encoding === "base64"`.
- A later optimization is routing images through the existing
  `src-tauri/src/media_proxy.rs` instead of base64-over-IPC, which avoids ~2.7 MB
  IPC payloads per image open. Not in v1.

### Highlighting

`lib/highlight.ts` calls Shiki's `getSingletonHighlighter()` — the same global
singleton `shared/ui/markdown/CodeBlock.tsx` uses, so no second WASM instance
loads — but applies its own line limit and token cache sized for whole files.

**`CodeBlock.tsx` is deliberately not modified.** Its `MAX_HIGHLIGHT_LINES = 150`
is right for chat and wrong for a file viewer; forking the policy into our own
module keeps that upstream file off the conflict surface. Theme comes from the
existing `resolveShikiThemeName` in `shared/theme/theme-loader.ts`.

### Refresh policy

1. Manual refresh button in the panel header.
2. Auto-refresh when the window regains focus.
3. Re-list on pane open and on channel switch.

No filesystem watcher in v1. A watcher is additive behind `FileSource` and
changes no UI, but adds a Rust `notify` dependency and event plumbing for a
benefit focus-refresh largely covers.

## UI

### Placement and precedence

`FlowstartFilesAuxPane` is appended as the **lowest-priority** branch of
`ChannelPane`'s pane ternary, so precedence is:

```
channel management → thread → thread skeleton → agent session → profile → files
```

**Known consequence:** opening a thread hides the files pane until the thread is
closed. This matches how the agent-session and profile panes already behave;
files outranking threads would hide the more central surface.

**Known consequence:** all aux panes share the single `threadPanelWidthPx`, so
resizing the files pane also resizes the thread panel. This follows from reusing
upstream's width persistence rather than adding our own.

**AnimatePresence keying — do not "fix" it.** `wrapAux` sets a key *inside* the
element it returns, and `getChildKey = (child) => child.key || ""`
(`framer-motion/.../AnimatePresence/utils.mjs:3`) only reads the key off the
element AnimatePresence directly receives — so our child is keyed `""`. This is
harmless and is already how every existing aux pane behaves: framer-motion 12.40
emits no duplicate-key warning, and non-motion children exit immediately
(`PresenceChild.mjs:51-53`), while `RightAuxiliaryPane` is a plain `<aside>`.
Adding a real key is **not free** — it reflows the element to 5 lines and turns
the edit into +7. Returning `null` when closed is also safe: the thread's
`onExitComplete → markExitComplete` still fires because `THREAD_SURFACE_KEY` is
absent from `presentKeys` regardless.

### Narrow viewport / single-panel mode

This is real scope, not a footnote. `useSplitAuxiliaryPane = !isSinglePanelView
&& !isOverlay` (`ChannelPane.tsx:509`), and `wrapAux` (`:543-561`) returns a bare
`<Fragment>` — no width, no chrome — when that is false. Every existing panel
compensates with `isSinglePanelView` + `layout={"split"|"standalone"}` +
`transparentChrome` props (`:945-949`, `:964-968`). `ChannelFilesPanel` gets the
same treatment, reconstructing `isSinglePanelView` via
`useIsNarrowChannelContent()` as described above rather than taking it as a prop.

**The toggle button does not exist below the breakpoint.** `ChannelScreen.tsx:770`
passes `showHeaderContent={!isSinglePanelView}` and `ChannelScreenHeader.tsx:99-101`
returns `null`. So in single-panel mode the pane is reachable only by clicking a
file chip, and is dismissed with the panel's own close button. Accepted v1
limitation; adding a second entry point would mean touching more upstream surface
than the feature is worth. Omnigent solved this with a mobile drawer
(`FilesPanelDrawer.tsx`) that is not ported.

### Panel

Ported from omnigent's `FilesPanel`: tree/flat toggle, sort control, hidden-file
toggle, filter box, breadcrumb. Dropped: everything tied to omnigent's
session/runner model (runner-online badges, changed-file counts, session-scoped
sorts, `RunnerAsleepHint`). v1 sort is name/size/modified — there is no "changed
files" concept without a session, though git-status badges via the existing
`project_git_diff` command are a plausible later addition.

`useCursorTooltip` (omnigent `FolderTree.tsx:15`, `FlatFileList.tsx:8`) has no
Buzz equivalent; rows use the existing `shared/ui/tooltip.tsx` instead, accepting
a slightly different hover feel.

### Viewer

Ported from omnigent's `FileViewer` + `CodeViewer`: Shiki-highlighted text,
image preview, truncation banner, wrap toggle, find-in-file, copy path,
prev/next within the current listing. Dropped: Monaco edit mode, diff mode,
comments sidebar, rendered-markdown preview, PDF preview, and
download-to-browser (replaced by reveal-in-Finder via the already-permitted
`opener` capability).

`useSearchParams` (`FileViewer.tsx:47`) has no Buzz analogue; the module store
replaces it. That part is a rewrite, not a port.

### Accessibility and keyboard

Omnigent's tree has roving focus. The port keeps: `role="tree"` /
`role="treeitem"` with `aria-expanded`, arrow-key navigation, Enter to open, and
a visible focus ring. No global keyboard shortcut is registered in v1 — the
existing shortcut surface is upstream-owned and a new binding would add
touchpoints.

### Styling

Ported markup is re-tokenized onto Buzz's rem scale (stock tokens plus
`text-2xs` / `text-3xs`). `pnpm check:px-text` enforces this.

## Clickable file paths in messages

Only **inline code spans** become clickable — which is how agents write paths
(`` `src/app.ts` ``) — deliberately avoiding a prose-scanning regex and its false
positives.

`FilePathChip` renders output identical to today's plain `<code>` unless all four
hold:

1. `interactive` is true (see the 7 non-interactive call sites above).
2. A binding exists for the active channel.
3. `looksLikeFilePath(text)` passes — ported from omnigent's
   `looksLikeWorkspaceFilePath` (`useWorkspaceChangedFiles.ts:458`).
4. An async existence check resolves true.

Path normalization ports `toWorkspaceRelativePath` (`:505`): an absolute path
under the bound root collapses to relative; a relative path is used as-is. `~`
expansion is out of scope in v1.

Click → open the pane and select the file.

### Three hazards and their mitigations

- **Markdown node cache — verified sound.** `nodeCache.ts:115-158` returns a
  reused *element object*, and the component map must stay module-stable
  (`nodeCache.ts:29-33`, `runtimeContext.ts:5-14`). A `<FilePathChip>` inside a
  cached tree is still invoked per-fiber on mount, so its `useSyncExternalStore`
  subscription re-renders that instance independently of the `React.memo` on
  `Markdown` (`markdown.tsx:1990-2010`) and of the cached parent. A binding change
  therefore correctly re-evaluates existing chips. `clearMarkdownNodeCache()` is
  already reset on community switch.
- **Wrong-channel resolution — accepted limitation.** The parse cache key is
  `variant + mentionNames + channelNames + customEmoji + content`
  (`nodeCache.ts:132-141`) — deliberately **no channel id**. A chip therefore
  cannot receive its message's channel as a prop without breaking the cache, and
  the module store only knows the globally-active channel. So a chip in a
  cross-channel search result, or in a thread/agent panel opened from another
  channel, resolves against the active channel's binding and may open a
  same-named file from a different project. Unavoidable without prop-threading
  (which would cost ~40 upstream lines). Mitigation: the viewer header always
  shows the resolved root, so a wrong resolution is visible rather than silent.
- **Stat request storms.** A long timeline mounts many chips at once.
  `fileExistenceCache` keys on `root|relPath`, caches negatives as well as
  positives, coalesces concurrent identical requests, and bounds concurrency.
  Chips render plain until a check resolves, so nothing blocks paint. Note this
  is strictly more I/O than omnigent, which had a synchronous `isChangedPath`
  fast path from its session's changed-files list; Buzz has no equivalent list,
  so the cache is the substitute.

## State and persistence

| State | Storage | Scope |
|---|---|---|
| `channelId → FolderBinding` | `localStorage`, `buzz.flowstart.channelFolders.<relayUrl>` | per machine, per community |
| Pane open, active file | `useChannelFilesPane` module store, not persisted | session |
| Tree/flat, sort, show-hidden | `localStorage`, `buzz.flowstart.filesPanePrefs` | device-level |
| Pane width | reuses upstream right-pane width persistence | as upstream |
| Root allowlist | `flowstart-file-roots.json` in app data dir | per machine |

Both stores follow the existing convention: module-level value, listener `Set`,
`useSyncExternalStore`.

`resetFlowstartFilesState()` clears the bindings cache, pane state and existence
cache, and is registered in `resetCommunityState()`
(`useCommunityInit.ts:45-66`). Prefs are device-level and intentionally survive,
matching `threadViewModePreference.ts`.

## Error handling

| Condition | Behaviour |
|---|---|
| Bound folder deleted or unmounted | Missing-folder state with re-pick / remove; binding retained, not silently dropped |
| Root not in allowlist | Command errors; panel treats it as missing and offers re-pick (recovers a stale allowlist file) |
| Path traversal / symlink escape | Command rejects; UI reports "outside the bound folder" |
| Text file > 2 MiB | Renders with a truncation banner |
| Image > 8 MiB | "Too large to preview" + reveal-in-Finder; never a truncated base64 |
| Non-UTF-8, not an image | "Binary file" state with size and reveal-in-Finder |
| Permission denied | Row/viewer shows the OS error; panel does not crash |
| No binding for channel | `BindFolderEmptyState` with the picker |

## Testing

**Node unit tests** (`.test.mjs`, the desktop convention):

- `pathResolution.test.mjs` — `looksLikeFilePath` positives/negatives;
  `collapseToRelative` for absolute-under-root, absolute-outside-root, relative.
- `channelFolderBindings.test.mjs` — set/get/remove, relay scoping, malformed
  localStorage, reset.
- `filesPanePreferences.test.mjs` — defaults, unrecognized stored values.
- `fileExistenceCache.test.mjs` — negative caching, request coalescing, bounds.
- `inlineCodeOrFileChip.test.mjs` — renders plain `<code>` when `interactive` is
  false, when unbound, and when the path check fails.

**Rust unit tests** in `flowstart_files.rs`:

- `..` and absolute-`rel_path` rejection.
- Symlink escape rejection (canonicalize-after-join).
- Component-wise containment: root `/a/proj` must reject `/a/project-secrets`.
- Root-not-in-allowlist rejection; root re-canonicalization each call.
- Text truncation at 2 MiB; UTF-8 vs base64 selection; base64 never truncated.
- **Serialized JSON key names** for every DTO (`relPath`, `sizeBytes`,
  `modifiedMs`, `contentType`) — the guard that replaces the e2e coverage the
  mock seam gives up.

Run with `cargo test --manifest-path desktop/src-tauri/Cargo.toml` — the root
workspace excludes the Tauri crate.

**Playwright e2e** (`desktop/tests/e2e/flowstart-files.spec.ts`, registered in the
`smoke` project): unbound empty state, bound folder listing, opening a text file,
and a chip opening the viewer. Uses the fork-local `MockFileSource`, seeded via
`page.addInitScript`. Registration order relative to `installMockBridge(page)`
does **not** matter for our global: `installBridge` (`tests/helpers/bridge.ts`)
only registers init scripts and never navigates, so all of them run before the
app bundle either way. (CLAUDE.md's "addInitScript before installMockBridge" rule
concerns localStorage-vs-React-mount, a different problem.) `waitForAnimations(page)`
before any screenshot. Build with `pnpm test:e2e:smoke`, never a plain
`pnpm run build`.

**Untested-by-design paths:** DM and forum channels work mechanically (both route
through `ChannelPane`) but are not covered by the spec's e2e cases.

**Gates:** `just ci`, plus explicitly `pnpm check:file-sizes` on the real diff
before committing the touchpoint commit — the ratchet is the likeliest failure.

## Build sequence

Phases 1-4 add only fork-local files and are verifiable with the feature unwired.
Phase 5 is the single upstream-touching commit.

1. **Rust layer** — `flowstart_files.rs`: allowlist, path sandbox, `list_dir`,
   `read_file`, `stat`, `pick_folder`, `forget_root`, plus unit tests. Verified by
   `cargo test` alone, since registration happens in phase 5.
2. **Stores and helpers** — `channelFolderBindings`, `filesPanePreferences`,
   `pathResolution`, `fileExistenceCache`, `formatBytes`, `useChannelFilesPane`,
   with unit tests.
3. **`FileSource` + panel** — `fileSource.ts` (incl. `MockFileSource`),
   `ChannelFilesPanel`, `FileTreeNode`, `FlatFileList`, `BindFolderEmptyState`,
   `FlowstartFilesAuxPane`.
4. **Viewer + chip** — `highlight.ts`, `FileViewerPanel`, `FileViewerBody`,
   `FileViewerMedia`, `InlineCodeOrFileChip`, `FilePathChip`.
5. **`flowstart-files: wire into upstream surfaces`** — all seven upstream edits
   in one commit, each carrying a `// flowstart-files:` marker. Run
   `pnpm check:file-sizes` before committing.
6. **Docs and e2e** — `docs/FLOWSTART_LOCAL_FILE_VIEWER.md` recording the
   touchpoint inventory, the grep command, the ratchet constraint and the exit
   plan; the Playwright spec; screenshots via `just desktop-screenshot`, checked
   for hash distinctness (`shasum -a 256 …/*.png`) before posting.

## Deferred

Each is additive; none requires revisiting the above.

- Filesystem watcher for live updates (behind `FileSource`, no UI change).
- Tailscale `FileSource` implementation (second union variant, no UI change).
- Git-status "changed" badges via the existing `project_git_diff` command.
- Diff view with the already-present `react-diff-view`.
- Images through `media_proxy.rs` instead of base64-over-IPC.
- Narrow-viewport drawer and a keyboard shortcut for the toggle.
- Auto-matching channel names against a master root — would only *populate* the
  same `channelId → binding` map, so the storage model does not change.
