#!/usr/bin/env bash
# Build and install the local Flowstart Buzz Desktop app.
# The app bundle carries the Flowstart-only onboarding customization; this
# script keeps the installed GUI synchronized with the checked-out
# flowstart-* branch, so feature branches can be installed and tried out
# before they are folded back into flowstart-local.
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"

branch="$(git branch --show-current)"
# Any flowstart-* branch is buildable; upstream branches and detached HEAD
# (empty string) are not, so a stray build can never install upstream main.
if [[ "$branch" != flowstart-* ]]; then
  echo "Refusing to build from '${branch:-detached HEAD}'. Switch to flowstart-local or a flowstart-* feature branch." >&2
  exit 2
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean. Commit or stash changes first." >&2
  exit 3
fi

export PATH="$repo_root/bin:$PATH"
target="$(rustc -vV | sed -n 's|host: ||p')"

cargo build --release \
  -p buzz-acp \
  -p buzz-agent \
  -p buzz-dev-mcp \
  -p buzz-cli \
  -p git-credential-nostr

mkdir -p desktop/src-tauri/binaries
for bin in buzz-acp buzz-agent buzz-dev-mcp git-credential-nostr buzz; do
  cp "target/release/${bin}" "desktop/src-tauri/binaries/${bin}-${target}"
  chmod +x "desktop/src-tauri/binaries/${bin}-${target}"
done

(
  cd desktop
  pnpm build
  pnpm tauri build --target "$target"
)

app="desktop/src-tauri/target/${target}/release/bundle/macos/Buzz.app"
if [[ ! -d "$app" ]]; then
  echo "Expected bundle was not produced: $app" >&2
  exit 4
fi

osascript -e 'tell application "Buzz" to quit' || true
for _ in $(seq 1 20); do
  pgrep -f '^/Applications/Buzz.app/Contents/MacOS/buzz-desktop$' >/dev/null || break
  sleep 1
done

ditto "$app" /Applications/Buzz.app
# Local builds are not release-notarized. Ad-hoc signing keeps macOS bundle
# validation coherent without introducing a separate signing identity.
codesign --force --deep --sign - /Applications/Buzz.app
codesign --verify --deep --strict /Applications/Buzz.app
open -a /Applications/Buzz.app

echo "Installed local Flowstart Buzz Desktop from $branch."
