#!/usr/bin/env bash
# claude-multi installer
# Usage: git clone <repo> && cd claude-multi && ./install.sh
set -euo pipefail

INSTALL_DIR="${CLAUDE_MULTI_DIR:-$HOME/.claude-power-user}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "claude-multi installer"
echo "======================"
echo ""

# ── Check dependencies ───────────────────────────────────────────────
check_dep() {
    if ! command -v "$1" &>/dev/null; then
        echo "ERROR: $1 is required but not installed."
        echo "  $2"
        exit 1
    fi
}

check_dep bun "Install: curl -fsSL https://bun.sh/install | bash"
check_dep jq "Install: sudo apt install jq / brew install jq"
check_dep python3 "Install: sudo apt install python3 / brew install python3"
check_dep claude "Install: https://docs.anthropic.com/en/docs/claude-code"

echo "Dependencies OK (bun, jq, python3, claude)"
echo ""

# ── Install files ────────────────────────────────────────────────────
echo "Installing to: $INSTALL_DIR"
mkdir -p "$INSTALL_DIR/src" "$INSTALL_DIR/data" "$INSTALL_DIR/config"

cp "$SCRIPT_DIR/src/"*.ts "$INSTALL_DIR/src/"
cp "$SCRIPT_DIR/package.json" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/tsconfig.json" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/shell-init.sh" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/statusline-command.sh" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/refresh-token.sh" "$INSTALL_DIR/"
chmod +x "$INSTALL_DIR/refresh-token.sh"
chmod +x "$INSTALL_DIR/statusline-command.sh"

# Initialize config if not exists
if [[ ! -f "$INSTALL_DIR/config.json" ]]; then
    echo '{"accounts":{}}' > "$INSTALL_DIR/config.json"
fi

echo "Files installed."
echo ""

# ── Shell integration ────────────────────────────────────────────────
SOURCE_LINE="source \"$INSTALL_DIR/shell-init.sh\""
SHELL_RC=""

if [[ -f "$HOME/.zshrc" ]]; then
    SHELL_RC="$HOME/.zshrc"
elif [[ -f "$HOME/.bashrc" ]]; then
    SHELL_RC="$HOME/.bashrc"
fi

if [[ -n "$SHELL_RC" ]]; then
    if grep -qF "claude-multi" "$SHELL_RC" 2>/dev/null; then
        echo "Shell integration already in $SHELL_RC"
    else
        echo "" >> "$SHELL_RC"
        echo "# Claude Multi-Account Manager" >> "$SHELL_RC"
        echo "$SOURCE_LINE" >> "$SHELL_RC"
        echo "Added to $SHELL_RC"
    fi
else
    echo "Could not find .zshrc or .bashrc. Add manually:"
    echo "  $SOURCE_LINE"
fi
echo ""

# ── Statusline setup ────────────────────────────────────────────────
SETTINGS_DIR="$HOME/.claude"
SETTINGS_FILE="$SETTINGS_DIR/settings.json"
mkdir -p "$SETTINGS_DIR"

if [[ -f "$SETTINGS_FILE" ]]; then
    if grep -q "statusline" "$SETTINGS_FILE" 2>/dev/null; then
        echo "Statusline already configured in settings.json"
    else
        # Add statusline to existing settings
        python3 -c "
import json
with open('$SETTINGS_FILE') as f:
    settings = json.load(f)
settings['statusline'] = {'command': 'bash $INSTALL_DIR/statusline-command.sh'}
with open('$SETTINGS_FILE', 'w') as f:
    json.dump(settings, f, indent=2)
print('Statusline added to settings.json')
" 2>/dev/null || echo "Could not auto-configure statusline. Add manually to ~/.claude/settings.json"
    fi
else
    echo '{"statusline":{"command":"bash '"$INSTALL_DIR"'/statusline-command.sh"}}' | python3 -m json.tool > "$SETTINGS_FILE"
    echo "Created settings.json with statusline"
fi
echo ""

# ── Guide ────────────────────────────────────────────────────────────
echo "============================================"
echo "  Installation complete!"
echo "============================================"
echo ""
echo "QUICK START:"
echo ""
echo "  1. Restart your shell (or: source $SHELL_RC)"
echo ""
echo "  2. Add your accounts:"
echo "     claude-multi add personal"
echo "     claude-multi add work"
echo ""
echo "  3. Save credentials for each account:"
echo "     # Log into account 1 in your browser, then:"
echo "     claude login"
echo "     claude-multi save personal"
echo ""
echo "     # Log into account 2 in your browser, then:"
echo "     claude login"
echo "     claude-multi save work"
echo ""
echo "  4. Run setup to create isolated config dirs:"
echo "     claude-multi setup"
echo ""
echo "  5. Launch Claude with a specific account:"
echo "     cl-personal      # per-session, no global switch"
echo "     cl-work           # per-session, no global switch"
echo "     cl                # auto-balance across accounts"
echo ""
echo "  6. Check status:"
echo "     claude-multi status"
echo ""
