#!/usr/bin/env bash
# Claude Code statusline — rich truecolor status with token tracking
# Install: add to ~/.claude/settings.json:
#   "statusline": { "command": "bash ~/.claude-multi/statusline-command.sh" }

CLAUDE_MULTI_DIR="${CLAUDE_MULTI_DIR:-$HOME/.claude-power-user}"

input=$(cat)
j() { echo "$input" | jq -r "$1 // empty" 2>/dev/null; }

# ── Palette (bold truecolor — survives Claude Code's forced dimColor) ─
R=$'\033[0m'; BOLD=$'\033[1m'
magenta=$'\033[1;38;2;255;85;255m'
lavender=$'\033[1;38;2;180;190;254m'
teal=$'\033[1;38;2;80;250;210m'
blue=$'\033[1;38;2;100;160;255m'
green=$'\033[1;38;2;80;255;120m'
yellow=$'\033[1;38;2;255;230;120m'
peach=$'\033[1;38;2;255;170;100m'
pink=$'\033[1;38;2;255;80;160m'
red=$'\033[1;38;2;255;100;120m'
sub=$'\033[38;2;180;190;210m'
sep=$'\033[38;2;88;91;112m'

# ── Color-grade 0-100: green -> blue -> yellow -> red ─────────────────
grade() {
    awk -v v="$1" -v g="$green" -v b="$blue" -v y="$yellow" -v r="$red" \
        'BEGIN{ if (v<33) print g; else if (v<66) print b; else if (v<85) print y; else print r }'
}

# ── Token formatter: 1.2M / 34K / 567 ────────────────────────────────
fmt_tok() {
    local n=${1:-0}
    [ "$n" = "0" ] && return
    awk -v n="$n" 'BEGIN{
        if (n>=1000000) printf "%.1fM", n/1000000
        else if (n>=1000) printf "%.0fK", n/1000
        else printf "%d", n
    }'
}

# ── Model + context window size ──────────────────────────────────────
model=$(j '.model.display_name'); [ -z "$model" ] && model=$(j '.model.id')
model=$(echo "$model" | sed -E 's/^Claude //; s/ *\(.*\)$//')

limit=$(j '.context_window.context_window_size')
limit_fmt=""
if [ -n "$limit" ]; then
    if   [ "$limit" -ge 1000000 ]; then limit_fmt="$((limit/1000000))M"
    elif [ "$limit" -ge 1000 ];    then limit_fmt="$((limit/1000))K"
    else                                limit_fmt="$limit"
    fi
fi

ctx_pct=$(j '.context_window.used_percentage')

# ── Session tokens from transcript JSONL ─────────────────────────────
transcript=$(j '.transcript_path')
sess_in_raw=0; sess_out_raw=0; last_fresh_raw=0; last_cr_raw=0; last_out_raw=0
if [ -n "$transcript" ] && [ -r "$transcript" ]; then
    read -r sess_in_raw sess_out_raw last_fresh_raw last_cr_raw last_out_raw < <(
        jq -sr '
            map(select(.type=="assistant") | .message.usage // {}) as $u |
            {
              si: ($u | map((.input_tokens//0) + (.cache_creation_input_tokens//0)) | add // 0),
              so: ($u | map(.output_tokens//0) | add // 0),
              lf: ($u[-1].input_tokens // 0),
              lc: ($u[-1].cache_read_input_tokens // 0),
              lo: ($u[-1].output_tokens // 0)
            } | "\(.si) \(.so) \(.lf) \(.lc) \(.lo)"
        ' "$transcript" 2>/dev/null
    )
fi

sess_in=$(fmt_tok "$sess_in_raw")
sess_out=$(fmt_tok "$sess_out_raw")
last_fresh=$(fmt_tok "$last_fresh_raw")
last_cr=$(fmt_tok "$last_cr_raw")
last_out=$(fmt_tok "$last_out_raw")

mag_color() {
    local n=${1:-0}
    if   [ "$n" -ge 50000 ] 2>/dev/null; then printf '\033[1;38;2;255;80;160m'
    elif [ "$n" -ge 10000 ] 2>/dev/null; then printf '\033[1;38;2;255;170;100m'
    elif [ "$n" -ge 1000  ] 2>/dev/null; then printf '\033[1;38;2;255;230;120m'
    elif [ "$n" -ge 100   ] 2>/dev/null; then printf '\033[1;38;2;80;255;120m'
    elif [ "$n" -gt 0     ] 2>/dev/null; then printf '\033[1;38;2;100;160;255m'
    else                                      printf '\033[2;38;2;110;115;130m'
    fi
}

grad_delta() {
    local text="$1" mag="${2:-0}"
    [ -z "$text" ] && return
    printf "$(mag_color "$mag")%s\033[0m" "$text"
}

# ── Rate limits + account ────────────────────────────────────────────
five=$(j '.rate_limits.five_hour.used_percentage')
week=$(j '.rate_limits.seven_day.used_percentage')
five_reset=$(j '.rate_limits.five_hour.resets_at')
week_reset=$(j '.rate_limits.seven_day.resets_at')

fmt_until() {
    local target=$1
    [ -z "$target" ] && return
    local now=$(date +%s)
    local s=$((target - now))
    [ "$s" -le 0 ] && { printf 'now'; return; }
    local d=$((s/86400)) h=$(((s%86400)/3600)) m=$(((s%3600)/60))
    if   [ "$d" -gt 0 ]; then printf '%dd%dh' "$d" "$h"
    elif [ "$h" -gt 0 ]; then printf '%dh%dm' "$h" "$m"
    elif [ "$m" -gt 0 ]; then printf '%dm' "$m"
    else printf '<1m'
    fi
}

account=""
if [ -n "$CLAUDE_CONFIG_DIR" ]; then
    account=$(basename "$CLAUDE_CONFIG_DIR" 2>/dev/null)
elif [ -r "$CLAUDE_MULTI_DIR/.active-account" ]; then
    account=$(cat "$CLAUDE_MULTI_DIR/.active-account" 2>/dev/null)
fi

# ── Session name (tmux pane user-option) ─────────────────────────────
sess_name=""
if [ -n "$TMUX_PANE" ]; then
    sess_name=$(tmux display-message -p -t "$TMUX_PANE" '#{@sess}' 2>/dev/null)
fi

# ── Build sections ───────────────────────────────────────────────────
sections=()

sections+=("${green}${BOLD}cl${R}")
[ -n "$sess_name" ] && sections+=("${yellow}${BOLD}${sess_name}${R}")
[ -n "$account" ] && sections+=("${magenta}${BOLD}${account}${R}")

if [ -n "$model" ]; then
    m="${lavender}${BOLD}${model}"
    [ -n "$limit_fmt" ] && m="${m}${teal}(${limit_fmt})"
    sections+=("${m}${R}")
fi

[ -n "$ctx_pct" ] && sections+=("$(grade "$ctx_pct")$(printf '%.0f' "$ctx_pct")%${R}")

if [ -n "$sess_in" ] || [ -n "$sess_out" ]; then
    up="$(mag_color "${last_fresh_raw:-0}")↑${R} ${teal}${sess_in:-0}${R}"
    if [ -n "$last_fresh" ] || [ -n "$last_cr" ]; then
        up="${up}${sub}($(grad_delta "+${last_fresh:-0}" "${last_fresh_raw:-0}")${sub}·${last_cr:-0})${R}"
    fi
    dn="$(mag_color "${last_out_raw:-0}")↓${R} ${blue}${sess_out:-0}${R}"
    [ -n "$last_out" ] && dn="${dn}${sub}($(grad_delta "+${last_out}" "${last_out_raw:-0}")${sub})${R}"
    sections+=("${up} ${dn}")
fi

IFS=' ' left="${sections[*]}"

# ── Rate-limit section ───────────────────────────────────────────────
fmt_limit() {
    local pct=$1 reset=$2
    local body
    body="$(grade "$pct")$(printf '%.0f' "$pct")%${R}"
    [ -n "$reset" ] && body="${body}${sub}(${peach}$(fmt_until "$reset")${sub})${R}"
    printf '%s' "$body"
}
right=""
[ -n "$five" ] && right="$(fmt_limit "$five" "$five_reset")"
[ -n "$week" ] && {
    w="$(fmt_limit "$week" "$week_reset")"
    [ -n "$right" ] && right="${right}${sub}/${R}${w}" || right="$w"
}

# ── Final output ─────────────────────────────────────────────────────
if [ -n "$right" ]; then
    [ -n "$left" ] && printf '%b %b\n' "$left" "$right" || printf '%b\n' "$right"
else
    printf '%b\n' "$left"
fi
