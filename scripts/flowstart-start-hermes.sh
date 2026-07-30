#!/usr/bin/env bash
# Run the Buzz ACP harness from the dedicated business workspace so every
# Hermes ACP session receives that workspace as its cwd.
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
workspace="${FLOWSTART_BUZZ_WORKSPACE:-/Users/zsoltbaracsy/Documents/Flowstart-Operations}"
config_file="${FLOWSTART_BUZZ_AGENT_ENV:-$HOME/.config/flowstart-buzz/hermes-agent.env}"
harness="$repo_root/target/release/buzz-acp"
hermes_acp="/Users/zsoltbaracsy/Coding/hermes-agent/.venv/bin/hermes-acp"

[[ -d "$workspace" ]] || { echo "Missing workspace: $workspace" >&2; exit 2; }
[[ -f "$config_file" ]] || { echo "Missing agent config: $config_file" >&2; exit 3; }
[[ -x "$harness" ]] || { echo "Missing Buzz ACP harness. Build it with: just build-release" >&2; exit 4; }
[[ -x "$hermes_acp" ]] || { echo "Missing Hermes ACP command: $hermes_acp" >&2; exit 5; }

# The config contains only the Buzz agent identity and owner gate; it is local,
# owner-readable, and never committed into the Buzz checkout.
# shellcheck disable=SC1090
source "$config_file"
: "${BUZZ_PRIVATE_KEY:?BUZZ_PRIVATE_KEY is required}"
: "${BUZZ_AGENT_OWNER:?BUZZ_AGENT_OWNER is required for owner-only replies}"

export BUZZ_RELAY_URL="${BUZZ_RELAY_URL:-ws://localhost:3000}"
export BUZZ_ACP_AGENT_COMMAND="$hermes_acp"
export BUZZ_ACP_RESPOND_TO="owner-only"
export BUZZ_ACP_AGENT_OWNER="$BUZZ_AGENT_OWNER"

cd "$workspace"
exec "$harness"
