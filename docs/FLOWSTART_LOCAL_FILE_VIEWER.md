# Fork-local channel file viewer (`flowstart-files`)

This is the operating record for a fork-only feature: a read-only, per-channel
file browser and viewer in the desktop app. It lets a channel be bound to a
folder on disk (via a sandboxed Tauri filesystem bridge) and browses that
folder from a side panel, plus turns any inline-code span in a message that
names a file under the bound folder into a clickable chip that opens it.
Ported from omnigent's files panel design; there is no upstream Buzz
equivalent and no plan to upstream it.

Everything about this feature is designed to be **greppable and removable**.
Read this document before touching the feature, and update it if the
touchpoint inventory below drifts.

## What it is, in one paragraph

A channel can be bound to a local folder. Once bound, a header toggle button
opens a side pane showing that folder's contents (tree or flat view, with
sort/filter/hidden-file toggles); selecting a file opens a read-only viewer
with syntax highlighting, find-in-file, line wrap, copy-path, and
reveal-in-Finder. Separately, any inline-code span in a rendered message
(`` `src/app.ts` ``) that resolves to a real file under the active channel's
bound root renders as an underlined, clickable chip instead of plain code;
clicking it opens the same viewer. All reads go through a sandboxed Rust
command layer — the root must be on an allowlist only the folder picker can
add to, and every path is canonicalized and containment-checked before any
read.

## Where it lives

Nearly the entire feature is one directory:

```
desktop/src/features/flowstart-files/
```

Two things live outside it by necessity:

- `desktop/src-tauri/src/commands/flowstart_files.rs` — the Rust filesystem
  bridge. Tauri commands must live under `src-tauri/src/commands/`; there is
  no way to nest this under the feature's own TS directory. Deleting this
  file and its two registration lines (see the touchpoint table) removes the
  entire filesystem surface.
- `desktop/tests/e2e/flowstart-files.spec.ts` — Playwright specs live under
  `desktop/tests/e2e/` project-wide; there is no per-feature test directory
  convention to nest under instead.

### Enumerating the whole fork surface

Every *file* this feature has ever touched — inside the feature tree, the two
exceptions above, and every upstream wiring point — carries a
`flowstart-files` marker (either literally in a comment, or in an import path
containing the string `flowstart-files`). That means one command lists the
entire fork surface, forever, regardless of how many files get touched in the
future:

```bash
grep -rn "flowstart-files" desktop/src desktop/src-tauri desktop/tests/e2e desktop/playwright.config.ts
```

If a future change to this feature doesn't show up in that grep, something
was done wrong — either the marker comment was skipped, or the import used a
path alias that hides the string. (`desktop/tests/e2e` has to be listed
explicitly here — it's outside `desktop/src` and `desktop/src-tauri`, and
this is the only one of this feature's own paths that falls outside both.)

The guarantee is per *file*, not per hunk, and one hunk shows why the
distinction matters: `ChannelPane.tsx`'s JSX hunk renders
`<FlowstartFilesAuxPane channel={…} wrapAux={…} />` with no marker comment,
and the component name has no hyphen in it, so that hunk alone does not match
the grep. The file still does, via its import at `ChannelPane.tsx:61`. So the
grep always finds every file to inspect; locating each edit within a matched
file may take reading around the marker.

## The eight-file upstream touchpoint inventory

This fork otherwise never touches upstream files. Nearly all wiring into
upstream surfaces happened in exactly **one commit**, `cafb2565d`
("flowstart-files: wire into upstream surfaces"), which touched seven upstream
files plus one new fork-local file (`FlowstartFilesHeaderActions.tsx`, added
by that same commit but living inside the feature tree). One later commit,
"flowstart-files: gate the header toggle on auxiliary pane state", adds the
eighth upstream file (`ChannelScreen.tsx`) and four more lines to
`ChannelScreenHeader.tsx`; it is kept as its own commit for the same reason
`cafb2565d` is one commit — so the fork's upstream surface reverts cleanly.

Line counts below are measured against `git merge-base main flowstart-files`
(the point this fork diverged from upstream `main`):

| File | Merge-base lines | Current lines | Delta | What changed |
|---|---:|---:|---:|---|
| `desktop/src/shared/ui/markdown.tsx` | 2012 | 2011 | −1 | Import + one-line dispatch of the `code` renderer to `InlineCodeOrFileChip` for non-block inline spans |
| `desktop/src/features/channels/ui/ChannelPane.tsx` | 987 | 990 | +3 | Renders `<FlowstartFilesAuxPane>` as the terminal branch of the auxiliary-pane ternary |
| `desktop/src/features/channels/ui/ChannelScreen.tsx` | 978 | 981 | +3 | Passes `hasAuxiliaryPanel` (already computed there) to `ChannelScreenHeader`, plus its `useMemo` dep |
| `desktop/src/features/channels/ui/ChannelScreenHeader.tsx` | 194 | 206 | +12 | Wraps `actions` in `<FlowstartFilesHeaderActions>` and threads `hasAuxiliaryPanel` into it |
| `desktop/src-tauri/src/lib.rs` | 935 | 941 | +6 | Registers the four `flowstart_*` Tauri commands |
| `desktop/src-tauri/src/commands/mod.rs` | 113 | 117 | +4 | `mod flowstart_files;` + re-export |
| `desktop/src/features/communities/useCommunityInit.ts` | 287 | 290 | +3 | Calls `resetFlowstartFilesState()` from `resetCommunityState()` |
| `desktop/playwright.config.ts` | 169 | 171 | +2 | Registers `flowstart-files.spec.ts` in the `smoke` project's `testMatch` |

Plus, added by `cafb2565d` but inside the feature tree:
`desktop/src/features/flowstart-files/ui/FlowstartFilesHeaderActions.tsx`
(new file, not a touchpoint on an upstream file).

Verify these numbers stay current with:

```bash
MB=$(git merge-base main flowstart-files)
for f in desktop/src/shared/ui/markdown.tsx \
         desktop/src/features/channels/ui/ChannelPane.tsx \
         desktop/src/features/channels/ui/ChannelScreen.tsx \
         desktop/src/features/channels/ui/ChannelScreenHeader.tsx \
         desktop/src-tauri/src/lib.rs \
         desktop/src-tauri/src/commands/mod.rs \
         desktop/src/features/communities/useCommunityInit.ts \
         desktop/playwright.config.ts; do
  echo "$f: $(git show "$MB:$f" | wc -l) -> $(wc -l < "$f")"
done
```

## The line-count ratchet — why `markdown.tsx` has almost no headroom

`desktop/scripts/check-file-sizes.mjs` caps every `.ts`/`.tsx` file under
`src/shared/ui` (and several other directories) at 1000 lines, enforced by
`pnpm check:file-sizes`. But the actual limit applied to any given file comes
from `scripts/check-file-sizes-core.mjs:25-31`:

```js
export function allowedLineCount(baseLines, maxLines) {
  return baseLines == null || baseLines <= maxLines ? maxLines : baseLines;
}
```

`baseLines` is the file's line count at the merge-base with `main`. If a file
was already over the stock cap *before this fork touched it*, its allowed
limit becomes its own merge-base size — grandfathered, not reset to the stock
cap. `markdown.tsx` was already 2012 lines at the fork point (upstream `main`
carries a 2012-line `markdown.tsx` independent of this fork), so its ceiling
is pinned at 2012 for as long as this branch's merge-base stays where it is.
Current line count is 2011 — **exactly one line of headroom**. Any future
edit to `markdown.tsx`, upstream-originated or fork-local, that adds a net
line without removing one elsewhere fails `pnpm check:file-sizes` in CI. (A
future `git merge main` or rebase that advances the merge-base could move
this ceiling — for better or worse — since `baseLines` is re-measured against
the new merge-base each time the check runs.)

There is a second, subtler constraint on top of the line count: the dispatch
call itself, at `markdown.tsx:1533-1536`, sits at 79 of Biome's 80 columns —
see the comment right there in the source. An edit that keeps the line
*count* identical (renaming the helper, renaming a destructured field to
something longer, adding an argument) can still push that one line past 80
columns; Biome then reflows it onto multiple lines, silently consuming the
one line of headroom above. Watch both constraints, not just the line count.

(The reproduction command above approximates but does not exactly match what
`pnpm check:file-sizes` computes: `scripts/check-file-sizes-core.mjs:48-53`
actually diffs against `git merge-base origin/main HEAD` locally, and against
`HEAD^1` — not a merge-base at all — when `GITHUB_ACTIONS === "true"`. Using
`git merge-base main flowstart-files` is close enough for a quick check but
is not a guaranteed match to what CI runs.)

`ChannelPane.tsx`'s merge-base size (987) was still under the stock cap
(1000), so its ceiling is the ordinary 1000, not a ratcheted one — it has 10
lines of headroom, not zero. `ChannelScreen.tsx` (981) has 19, and
`ChannelScreenHeader.tsx` (206) has hundreds. Only `markdown.tsx` is at the
edge.

## Entry points and `data-testid`s

- **Header toggle**: `data-testid="flowstart-files-toggle"` (also reachable
  via `getByLabel("Toggle files")`), rendered by
  `ui/FlowstartFilesHeaderActions.tsx`, wired into
  `ChannelScreenHeader.tsx`'s `actions` slot.
- `flowstart-files-pane` — the panel/viewer container
  (`ui/ChannelFilesPanel.tsx` / `ui/FlowstartFilesAuxPane.tsx`).
- `flowstart-files-empty` — the no-binding / missing-folder / empty-folder
  state (`ui/BindFolderEmptyState.tsx`).
- `flowstart-files-list` — the tree or flat listing container
  (`ui/FileTree.tsx`, `ui/FlatFileList.tsx`).
- `flowstart-file-row` (plus `data-relpath="<path>"`) — one row in either
  listing (`ui/FileRow.tsx`).
- `flowstart-file-viewer` — the open-file viewer
  (`ui/FileViewerPanel.tsx`).
- `flowstart-file-chip` — an in-message clickable file reference
  (`ui/FilePathChip.tsx`).

## Known limitations

### 1. An in-message chip resolves against the *active* channel, not the message's channel

`FilePathChip` reads the channel id via `useParams({ strict: false })` — i.e.
whichever channel route is currently mounted — not a channel id threaded down
from the message that owns the span. In a cross-channel search result, or a
panel showing messages from a different channel than the one on screen, a
chip resolves its path against the *viewed* channel's binding, not the
message's own channel. If two channels happen to share a relative path
(`src/app.ts` in both), the chip can silently open the wrong project's file.

This is a deliberate tradeoff, not an oversight. Threading the owning
channel id down to `FilePathChip` would mean adding a prop through every
intermediate layer of `shared/ui/markdown.tsx`'s component tree, and that
file has essentially zero size headroom (see the ratchet above) — roughly 40
lines of prop-drilling is not a change that fits in one spare line. The
markdown parse cache (`clearMarkdownNodeCache()`) also deliberately keys on
content alone, not content-plus-channel, so introducing a channel-scoped prop
here would need to either bypass that cache or key it by channel too,
compounding the cost.

The mitigation: `FileViewerPanel`'s breadcrumb always carries the *resolved*
root as a `title` attribute (hover tooltip) on the file's parent-path label,
so a wrong resolution is visible on inspection rather than silently
indistinguishable from a correct one. See the doc comment on
`FileViewerPanel` in `ui/FileViewerPanel.tsx` for the same rationale in code.

### 2. No header toggle below the narrow-viewport breakpoint

`ChannelScreenHeader` returns `null` entirely when `showHeaderContent` is
`false`, which happens below the auxiliary-panel single-column breakpoint
(`AUXILIARY_PANEL_SINGLE_COLUMN_BREAKPOINT_PX`, currently 600px — see
`desktop/src/shared/layout/auxiliaryPanelLayout.ts`). Below that width there
is no header row to put the toggle button in at all, by design (not specific
to this feature). The files pane is still reachable there — only via an
in-message file chip (`openFileInPane`), not the header button. This is
accepted, not a bug: chip-only entry is a reasonable narrow-viewport
fallback, and the pane itself (`ui/FlowstartFilesAuxPane.tsx`) already
renders full-width/standalone at that width via
`lib/filesPaneLayout.ts`'s `resolveFilesPaneLayout`.

### 3. No header toggle while another auxiliary panel is open

`ChannelPane` renders `FlowstartFilesAuxPane` as the *terminal* branch of its
auxiliary-pane ternary, so an open thread, agent session, profile panel, or
channel-management panel suppresses the files pane entirely. The toggle is
therefore hidden in those states too: `FlowstartFilesHeaderActions` takes a
`hasAuxiliaryPanel` prop, threaded down from the value `ChannelScreen` already
computes for its own layout decisions, and renders its children with no button
when it is true.

The same gate hides the toggle for forum channels, because
`ChannelScreenHeader` is shared by `ForumChannelContent` and `ChannelPane` but
only `ChannelPane` renders the aux pane. In both cases the button would
otherwise be worse than inert: pane `open` is global rather than per channel
(deliberately, so the pane survives channel switches), so a click with no pane
to show would appear to do nothing and then silently latch the pane open the
next time one could render. See the doc comment on
`ui/FlowstartFilesHeaderActions.tsx`.

The files pane stays reachable in these states through an in-message file chip
(`openFileInPane`) once the blocking panel is closed.

## Removing this feature entirely

Upstream wiring is confined to two commits — `cafb2565d` and the later header
toggle gate — so removal is **two reverts plus three deletions**. It is not a
plain revert alone, because none of the three deleted paths were part of
either commit's diff (`flowstart_files.rs` was added by an earlier, separate
commit; the e2e spec by yet another). Skipping a `git rm` leaves an orphaned
file that the grep above would still surface, defeating the point of this
record:

```bash
git log --oneline --grep "flowstart-files: gate the header toggle"   # find the SHA
git revert --no-edit <that SHA> cafb2565d
git rm -r desktop/src/features/flowstart-files
git rm desktop/src-tauri/src/commands/flowstart_files.rs
git rm desktop/tests/e2e/flowstart-files.spec.ts
git commit -s
```

After running this, `grep -rn "flowstart-files" desktop/src desktop/src-tauri
desktop/tests/e2e desktop/playwright.config.ts` (the enumeration command
above) must return nothing. If it returns anything, the removal is
incomplete.

Four things are **intentionally left behind**, and the grep above is scoped so
it does not flag them:

- **This document.** It is the record of what the feature was and why it was
  built the way it was; that is worth keeping after the code goes, and it also
  documents the removal that was just performed.
- **`docs/superpowers/specs/2026-07-30-flowstart-channel-file-viewer-design.md`
  and
  `docs/superpowers/plans/2026-07-30-flowstart-channel-file-viewer-plan.md`.**
  Historical design and plan records, kept for the same reason.
- **`scripts/flowstart-build-desktop.sh`.** Its change here only allows
  desktop builds from `flowstart-*` feature branches; that is fork build
  policy, not part of this feature, and other fork branches rely on it.
- **`flowstart-file-roots.json` in the app data directory.** A user-local
  file, not a repo file — nothing in a `git rm` reaches it. It holds only
  folders the user picked themselves, so leaving it is harmless; delete it by
  hand if the allowlist itself matters.

## Testing

Unit tests (`.test.mjs`, pure logic only) live alongside their source under
`desktop/src/features/flowstart-files/`. Run them with:

```bash
node --import ./test-loader.mjs --experimental-strip-types --test "src/features/flowstart-files/**/*.test.mjs"
```

The end-to-end spec is `desktop/tests/e2e/flowstart-files.spec.ts`, registered
in the `smoke` Playwright project. It seeds the fork's own mock file source
(`window.__FLOWSTART_FILES_MOCK__`, consumed by
`lib/mockFileSource.ts`/`lib/fileSource.ts`) instead of extending
`src/testing/e2eBridge.ts`, which this fork deliberately never touches. Run
it with:

```bash
pnpm test:e2e:smoke
```

**Always build with `pnpm build:e2e`** (which `pnpm test:e2e:smoke` does for
you) — a plain `pnpm run build` strips the mock Tauri bridge, and every
`flowstart-files` spec (indeed every mock-mode spec) fails with `Cannot read
properties of undefined (reading 'invoke')` instead of a useful error.

## Verification checklist for changes under the feature tree

From `desktop/`:

```bash
pnpm exec biome check --write src/features/flowstart-files
pnpm exec tsc --noEmit
node --import ./test-loader.mjs --experimental-strip-types --test "src/features/flowstart-files/**/*.test.mjs"
pnpm check:file-sizes
pnpm check:px-text
```

Rust-side changes additionally need, from the repo root after
`. ./bin/activate-hermit`:

```bash
cargo fmt --manifest-path desktop/src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path desktop/src-tauri/Cargo.toml flowstart_files
```

For any change that also touches one of the eight upstream files (which should
only ever happen again in a deliberate, reviewed wiring commit like
`cafb2565d`, kept separate from feature-tree work), re-run the line-count
table above, update it in this document, and add those files to the `biome
check` and Playwright commands above.
