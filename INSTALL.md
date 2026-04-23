# Installation Guide

This file is designed for Claude Code to read and execute. The user should say:
"Read INSTALL.md in ~/.claude-power-user and set everything up for me."

## What this project does

claude-power-user is a toolkit for Claude Code that provides:
1. A rich truecolor statusline showing model, context %, tokens, rate limits
2. Multi-account switching with per-session credential isolation
3. Usage-based load balancing across multiple Claude subscriptions

## Prerequisites

Check that these are installed. If any are missing, tell the user what to install and stop.

- `bun` — check with `bun --version`. Install: `curl -fsSL https://bun.sh/install | bash`
- `jq` — check with `jq --version`. Install: `sudo apt install jq` or `brew install jq`
- `python3` — check with `python3 --version`. Install: `sudo apt install python3` or `brew install python3`
- `claude` — check with `claude --version`. Install: https://docs.anthropic.com/en/docs/claude-code

## Installation Steps

### Step 1: Set the install directory

The repo should already be cloned to `~/.claude-power-user`. If it's somewhere else, that's fine — use whatever directory it's in as `INSTALL_DIR`.

```bash
INSTALL_DIR="$HOME/.claude-power-user"
```

### Step 2: Shell integration

Add this line to the user's `.zshrc` or `.bashrc` (whichever exists, prefer `.zshrc`):

```bash
source "$INSTALL_DIR/shell-init.sh"
```

Only add it if it's not already there. Check for "claude-power-user" or "claude-multi" in the file first.

### Step 3: Initialize config

Create the config file if it doesn't exist:

```bash
mkdir -p "$INSTALL_DIR/data"
[ -f "$INSTALL_DIR/config.json" ] || echo '{"accounts":{}}' > "$INSTALL_DIR/config.json"
```

### Step 4: Configure the statusline

The statusline needs to be registered in `~/.claude/settings.json`. Read the current file, then add/update the `statusline` key:

```json
{
  "statusline": {
    "command": "bash ~/.claude-power-user/statusline-command.sh"
  }
}
```

Merge this into the existing settings — don't overwrite other settings that may be there.

### Step 5: Add accounts

Ask the user how many Claude subscriptions they have and what they want to name them. Common examples: "personal", "work", "team".

For each account name, run:

```bash
bun run "$INSTALL_DIR/src/cli.ts" add <name>
```

### Step 6: Save credentials for each account

For each account, the user needs to:

1. Log into that Claude account in their browser
2. Run `claude login` in the terminal
3. Run `bun run "$INSTALL_DIR/src/cli.ts" save <name>`

Walk them through this one account at a time. After each `claude login`, wait for them to confirm before running `save`.

### Step 7: Create isolated config dirs

```bash
bun run "$INSTALL_DIR/src/cli.ts" setup
```

### Step 8: Verify

Run status to confirm everything is set up:

```bash
bun run "$INSTALL_DIR/src/cli.ts" status
```

Tell the user to restart their shell (or `source ~/.zshrc`) to activate the aliases. Then they can use:

- `cl` — auto-balance across accounts
- `cl-<name>` — use a specific account for this session
- `claude-multi status` — check account status and load balancer scores

## Notes for Claude

- The statusline works even with a single account. It's valuable on its own.
- Users do NOT need to run any special token setup. Standard `claude login` is all that's needed.
- If the user only has one account, still set it up — they get the statusline and can add more accounts later.
- The `shell-init.sh` script sets `CLAUDE_MULTI_DIR` to the install directory automatically.
- All credential files should be `chmod 600`.
