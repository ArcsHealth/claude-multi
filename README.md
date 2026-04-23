# claude-power-user

Power-user toolkit for [Claude Code](https://docs.anthropic.com/en/docs/claude-code). Three features that should be built-in but aren't:

**See your limits without leaving the terminal.** A truecolor statusline shows your model, context window %, cumulative tokens, per-turn deltas, and rate limit percentages with countdown timers — all in one line, updated live.

![statusline](screenshots/statusline.png)

**Switch accounts without losing your session.** If you have multiple Claude subscriptions, launch each terminal with a different account. No global credential swap, no context loss, no race conditions between windows.

**Auto-balance across subscriptions.** Type `cl` and the load balancer picks the account with the most headroom — based on 5-hour burst usage, 7-day rolling usage, active sessions, and rate-limit events. Never manually rotate again.

## Install

```bash
git clone https://github.com/ArcsHealth/claude-power-user.git ~/.claude-power-user
```

Then open Claude Code and say:

> Read INSTALL.md in ~/.claude-power-user and set everything up for me. I have two accounts: personal and work.

Claude will run the installer, configure your shell, set up the statusline, and walk you through saving credentials for each account. You just need to `claude login` once per account when prompted.

### What Claude does for you

1. Installs files to `~/.claude-power-user/`
2. Adds shell integration to your `.zshrc` or `.bashrc`
3. Configures the statusline in `~/.claude/settings.json`
4. Creates per-account config directories with credential isolation
5. Generates shell aliases: `cl-personal`, `cl-work`, `cl` (auto-balance)

### Requirements

- [Bun](https://bun.sh/) runtime
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI
- `jq` and `python3`

## What you get

### Statusline

Everything you need to know, always visible:

| Section | Example | What it tells you |
|---------|---------|-------------------|
| Mode | `cl` | Claude Code session |
| Account | `arcs` | Which subscription is active |
| Model | `Opus 4.6(1M)` | Model + context window size |
| Context | `42%` | How full your context window is |
| Tokens in | `↑ 234K(+12K·180K)` | Cumulative input + last turn (fresh·cached) |
| Tokens out | `↓ 45K(+2K)` | Cumulative output + last turn delta |
| Rate limits | `23%(2h14m)/46%(3d4h)` | 5h burst / 7d rolling with time to reset |

Colors shift green → blue → yellow → red as values increase. Uses bold truecolor escapes that survive Claude Code's forced dimming.

The statusline works standalone — you don't need multiple accounts to benefit from it.

### Multi-account switching

Each terminal gets its own account via `CLAUDE_CONFIG_DIR`. Everything in `~/.claude/` (settings, skills, memory) is shared via symlinks — only `.credentials.json` differs:

```
~/.claude-power-user/config/personal/
├── .credentials.json              # This account's token (isolated)
├── settings.json → ~/.claude/settings.json   # Shared
├── skills → ~/.claude/skills                 # Shared
└── memory → ~/.claude/memory                 # Shared
```

```bash
cl-personal      # Launch with 'personal' — no global mutation
cl-work           # Launch with 'work'
cl                # Auto-balance: picks least-loaded account
```

### Load balancing

The balancer scores each account every time you type `cl`:

| Factor | Weight | Limit (Max plan) |
|--------|--------|-------------------|
| 5-hour burst remaining | 70% | ~4.5 hours |
| 7-day rolling remaining | 30% | ~30 hours |
| Active sessions | -2 per session | — |
| Rate-limited | -100 | instant deprioritize |

Session tracking is automatic — a SQLite database records start/end times in the background. No daemon needed.

```bash
claude-multi status     # All accounts + scores
claude-multi usage      # Detailed usage report
claude-multi balance    # Current recommendation
```

## How credentials work

You use standard `claude login` to authenticate — the same OAuth flow Claude Code already uses. Then `claude-multi save <name>` copies the token to a named slot. No special tokens, no setup scripts, no API keys.

```bash
# Log into account 1 in your browser, then:
claude login
claude-multi save personal

# Log into account 2, then:
claude login
claude-multi save work
```

Tokens are stored `chmod 600`. The `save` command refuses to overwrite if the live token belongs to a different account, and detects duplicates across slots.

## All commands

```
claude-multi status                Show accounts + balance scores
claude-multi add <name>            Add a new account
claude-multi remove <name>         Remove an account
claude-multi switch <name>         Global switch (mutates ~/.claude)
claude-multi save <name> [--force] Save current live token
claude-multi setup                 Rebuild per-account config dirs
claude-multi balance [--json]      Load balancer recommendation
claude-multi usage [--days N]      Usage report (default: 7 days)
claude-multi rate-limited [name]   Mark account as rate-limited
claude-multi refresh <name|all>    Refresh expired OAuth tokens
```

## License

MIT
