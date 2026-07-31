# Flowstart local Buzz operating model

This checkout deliberately separates upstream Buzz from Flowstart-only setup.

## Branch policy

- `main` is an untouched local mirror of `origin/main`.
- `flowstart-local` contains every local script, documentation file, or integration adjustment.
- Do not commit Flowstart changes on `main`.
- Do not push Flowstart local changes to the `origin` remote.

Use this update sequence only from a clean `flowstart-local` branch:

```bash
# Update the source and re-install the customized local Desktop app.
./scripts/flowstart-upgrade.sh --build-desktop
```

`--build-desktop` preserves Buzz data and identity, but rebuilds the native app so the installed GUI contains Flowstart-local changes (including the Hermes-first onboarding option). Use `./scripts/flowstart-upgrade.sh` without the flag only when you intentionally want to update the source checkout without replacing the running Desktop app.

The script fetches `origin/main` and rebases `flowstart-local` on it. If a conflict occurs, resolve it on `flowstart-local`, verify the change, then continue with `git rebase --continue`; `git rebase --abort` returns to the pre-upgrade local state.

## Hermes-in-Buzz topology

```text
Buzz Desktop <-> local Buzz Relay <-> buzz-acp (started in Flowstart-Operations)
                                          <-> hermes-acp
```

All Flowstart-managed Hermes sessions use this workspace:

```text
/Users/zsoltbaracsy/Documents/Flowstart-Operations
```

**Preferred operating path:** select **Hermes Agent** in Buzz Desktop. Buzz then manages its own `buzz-acp → hermes-acp` bridge; Hermes remains the sole reasoning/tool/memory runtime.

The local Buzz Desktop build reads `BUZZ_AGENT_WORKDIR`, which Flowstart sets through the user LaunchAgent `eu.flowstart.buzz-agent-workdir`. The same LaunchAgent must prepend `/Users/zsoltbaracsy/Coding/hermes-agent/.venv/bin` to the GUI-visible `PATH`; Finder/LaunchServices applications do not inherit the interactive shell's PATH. Buzz validates the workspace override as a real directory, resolves `hermes-acp` from that GUI PATH, and passes the workspace to ACP `session/new`. This prevents business sessions from landing in a Buzz source checkout, `~/.buzz`, or an Omnigent worktree.

`flowstart-start-hermes.sh` remains a direct harness smoke/recovery command. Do not run it concurrently with a Desktop-managed Hermes agent, or it will create a second Hermes/Buzz identity.

## Hermes ACP prerequisite

The Hermes virtual environment must include its declared ACP extra. Verify it before starting the harness:

```bash
/Users/zsoltbaracsy/Coding/hermes-agent/.venv/bin/hermes-acp --check
```

If the command reports `ModuleNotFoundError: No module named 'acp'`, install the version pinned by Hermes's `pyproject.toml` into the same environment:

```bash
/Users/zsoltbaracsy/Coding/hermes-agent/.venv/bin/pip3 install 'agent-client-protocol==0.9.0'
```

## Local secret boundary

The ACP harness identity and owner key gate belong in:

```text
~/.config/flowstart-buzz/hermes-agent.env
```

This file must be mode `0600`, must not be copied into the repository, and should contain only:

```bash
BUZZ_PRIVATE_KEY=<Buzz agent private key>
BUZZ_AGENT_OWNER=<your Buzz desktop public key>
# Optional for non-default relay:
# BUZZ_RELAY_URL=ws://localhost:3000
```

After the local relay and Buzz desktop identity exist, add Hermes's agent identity to the intended channels and run:

```bash
./scripts/flowstart-start-hermes.sh
```

The default is `owner-only` replies. Do not change this to `anyone` outside a narrowly scoped smoke test.
