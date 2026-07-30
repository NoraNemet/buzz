#!/usr/bin/env bash
# Rebase Flowstart-only adjustments onto the latest upstream Buzz main.
# Pass --build-desktop to also rebuild/reinstall the local customized GUI.
# This script never writes to upstream's main branch.
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
cd "$repo_root"
build_desktop=0

for arg in "$@"; do
  case "$arg" in
    --build-desktop) build_desktop=1 ;;
    *)
      echo "Unknown argument: $arg. Supported: --build-desktop" >&2
      exit 64
      ;;
  esac
done

branch="$(git branch --show-current)"

if [[ "$branch" != "flowstart-local" ]]; then
  echo "Refusing to upgrade from '$branch'. Switch to flowstart-local first." >&2
  exit 2
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean. Commit or stash changes on flowstart-local first." >&2
  exit 3
fi

git fetch origin main --prune
git rebase origin/main

echo "Updated flowstart-local onto origin/main."
git status --short --branch

if [[ "$build_desktop" == "1" ]]; then
  exec "$repo_root/scripts/flowstart-build-desktop.sh"
fi
