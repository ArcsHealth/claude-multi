# claude-multi

Multi-account manager for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) with load balancing and a rich statusline.

If you have multiple Claude subscriptions (personal, work, etc.), this tool lets you:

- **Switch between accounts** per-session without mutating global state
- **Auto-balance** across accounts based on usage (burst + rolling windows)
- **Track usage** with a SQLite database
- **See everything at a glance** with a truecolor statusline showing model, context %, tokens, and rate limits

![statusline](https://raw.githubusercontent.com/ArcsHealth/claude-multi/main/screenshots/statusline.png)

## Requirements

- [Bun](https://bun.sh/) (runtime + package manager)
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI
- `jq` and `python3` (for statusline and token refresh)
- 2+ Claude subscriptions (Max plan recommended for load balancing)

## Install

```bash
git clone https://github.com/ArcsHealth/claude-multi.git
cd claude-multi
./install.sh
```

The installer:
1. Copies files to `~/.claude-multi/`
2. Adds `source ~/.claude-multi/shell-init.sh` to your `.zshrc`/`.bashrc`
3. Configures the statusline in `~/.claude/settings.json`

## Setup

### 1. Add your accounts

```bash
claude-multi add personal
claude-multi add work
```

### 2. Save credentials for each account

For each account, log in and save:

```bash
# Log into account 1 in your browser
claude login
claude-multi save personal

# Log into account 2 in your browser
claude login
claude-multi save work
```

### 3. Create isolated config dirs

```bash
claude-multi setup
```

This creates per-account config directories with credential isolation. Everything in `~/.claude/` (settings, skills, memory) is symlinked — only `.credentials.json` differs per account.

## Usage

### Per-session account selection (recommended)

```bash
cl-personal      # Launch with 'personal' account — no global mutation
cl-work           # Launch with 'work' account
cl                # Auto-balance: picks the least-loaded account
```

Each terminal gets its own account. No race conditions between concurrent sessions.

### Global switch (when you mean it)

```bash
cl-personal-switch   # Mutates ~/.claude/.credentials.json
cl-work-switch
```

### Check status

```bash
claude-multi status     # All accounts + load balancer scores
claude-multi usage      # Detailed usage report
claude-multi balance    # Load balancer recommendation
```

## Load Balancing

The load balancer tracks:

- **5-hour burst usage** — weighted 70% (Claude's burst rate limit window)
- **7-day rolling usage** — weighted 30%
- **Active sessions** — penalty of 2 points per concurrent session
- **Rate limit events** — account drops to score -100

When you type `cl`, it picks the account with the highest score.

## Statusline

The statusline shows (left to right):

| Section | Example | Meaning |
|---------|---------|---------|
| Mode | `cl` | Claude Code session |
| Session | `inbox` | tmux session name (if set) |
| Account | `personal` | Active account |
| Model | `Opus 4.6(1M)` | Model + context window |
| Context | `42%` | Context window usage (color-graded) |
| Tokens | `↑ 234K(+12K·180K) ↓ 45K(+2K)` | Input/output with per-turn deltas |
| Rate limits | `23%(2h14m)/46%(3d4h)` | 5h/7d usage with time until reset |

Colors shift from green → blue → yellow → red as values increase. The statusline uses bold truecolor escapes that survive Claude Code's forced dimming.

### Set session name (optional, requires tmux)

```bash
tmux set-option -p @sess "my-project"
```

## Commands

```
claude-multi status                Show all accounts + balance scores
claude-multi add <name>            Add a new account
claude-multi remove <name>         Remove an account
claude-multi switch <name>         Global switch
claude-multi save <name> [--force] Save current live token
claude-multi setup                 Create per-account config dirs
claude-multi balance [--json]      Load balancer recommendation
claude-multi usage [--days N]      Usage report
claude-multi rate-limited [name]   Mark account as rate-limited
claude-multi refresh <name|all>    Refresh expired OAuth tokens
claude-multi help                  Full help
```

## How it works

Each account gets an isolated config directory at `~/.claude-multi/config/<name>/`:

```
~/.claude-multi/
├── config.json                    # Account registry
├── credentials-personal.json      # Saved tokens (chmod 600)
├── credentials-work.json
├── config/
│   ├── personal/
│   │   ├── .credentials.json      # Isolated credentials
│   │   ├── settings.json → ~/.claude/settings.json  # Shared
│   │   ├── skills → ~/.claude/skills                # Shared
│   │   └── ...
│   └── work/
│       └── ...
├── data/
│   └── usage.db                   # Session + rate limit tracking
├── src/                           # TypeScript CLI
├── shell-init.sh                  # Shell aliases
├── statusline-command.sh          # Statusline renderer
└── refresh-token.sh               # OAuth token refresh
```

When you run `cl-personal`, the launcher sets `CLAUDE_CONFIG_DIR` to the account's config dir. Claude Code reads credentials from there, while everything else (settings, skills, memory) is shared via symlinks.

## Token safety

- Tokens are stored with `chmod 600` (owner-only read/write)
- `save` refuses to overwrite if the live token belongs to a different account
- `save` refuses to clobber an existing different token without `--force`
- Duplicate token detection prevents saving the same token under two names

## License

MIT
