#!/usr/bin/env bash
# Source this in .zshrc/.bashrc:
#   source ~/.claude-power-user/shell-init.sh
#
# Provides per-session Claude account selection via CLAUDE_CONFIG_DIR.
# No global mutation — each terminal gets its own account.

CLAUDE_MULTI_DIR="${CLAUDE_MULTI_DIR:-$HOME/.claude-power-user}"
export CLAUDE_MULTI_DIR

# Sync a config dir's symlinks + credentials before launch
_claude_sync_config() {
  local acct="$1"
  local config_dir="$CLAUDE_MULTI_DIR/config/$acct"
  local claude_home="$HOME/.claude"

  mkdir -p "$config_dir"

  # Copy fresh credentials
  local creds="$CLAUDE_MULTI_DIR/credentials-$acct.json"
  if [[ -f "$creds" ]]; then
    cp "$creds" "$config_dir/.credentials.json"
    chmod 600 "$config_dir/.credentials.json"
  fi

  # Symlink ~/.claude.json if it exists
  if [[ -f "$HOME/.claude.json" && ! -e "$config_dir/.claude.json" && ! -L "$config_dir/.claude.json" ]]; then
    ln -sf "$HOME/.claude.json" "$config_dir/.claude.json"
  fi

  # Ensure symlinks to everything in ~/.claude/ (except credentials)
  local item_name
  if [[ -d "$claude_home" ]]; then
    for item in "$claude_home"/* "$claude_home"/.*; do
      item_name=$(basename "$item")
      [[ "$item_name" == "." || "$item_name" == ".." || "$item_name" == ".credentials.json" ]] && continue
      [[ -e "$config_dir/$item_name" || -L "$config_dir/$item_name" ]] && continue
      ln -sf "$item" "$config_dir/$item_name" 2>/dev/null
    done
  fi
}

# Core session launcher — per-session account, no global mutation
_claude_session() {
  local acct="$1"; shift
  _claude_sync_config "$acct"
  echo "Session: $acct (local only, no global switch)"
  # Track session start (background, non-blocking)
  bun run "$CLAUDE_MULTI_DIR/src/cli.ts" track "$acct" $$ 2>/dev/null &
  # Launch claude with isolated config dir
  CLAUDE_CONFIG_DIR="$CLAUDE_MULTI_DIR/config/$acct" claude "$@"
  local rc=$?
  # Track session end (background, non-blocking)
  bun run "$CLAUDE_MULTI_DIR/src/cli.ts" untrack $$ 2>/dev/null &
  return $rc
}

# Auto-balance: picks the least-loaded account
cl() {
  local acct
  acct=$(bun run "$CLAUDE_MULTI_DIR/src/cli.ts" balance --name-only 2>/dev/null)
  if [[ -z "$acct" ]]; then
    acct=$(cat "$CLAUDE_MULTI_DIR/.active-account" 2>/dev/null || echo "")
    if [[ -z "$acct" ]]; then
      echo "No accounts configured. Run: claude-multi add <name>"
      return 1
    fi
    echo "Balance unavailable, using: $acct"
  fi
  _claude_session "$acct" "$@"
}

# Generate per-account aliases from config
_claude_multi_generate_aliases() {
  local config_file="$CLAUDE_MULTI_DIR/config.json"
  [[ ! -f "$config_file" ]] && return

  local accounts
  accounts=$(python3 -c "import json; [print(k) for k in json.load(open('$config_file')).get('accounts',{})]" 2>/dev/null || true)

  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    # Per-session alias: cl-<name>
    eval "cl-${name}() { _claude_session '${name}' \"\$@\"; }"
    # Global switch alias: cl-<name>-switch
    eval "cl-${name}-switch() { bun run \"\$CLAUDE_MULTI_DIR/src/cli.ts\" switch '${name}' \"\$@\"; }"
  done <<< "$accounts"
}

# CLI pass-through
claude-multi() { bun run "$CLAUDE_MULTI_DIR/src/cli.ts" "$@"; }

# Generate aliases on source
_claude_multi_generate_aliases
