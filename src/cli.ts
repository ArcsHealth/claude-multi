#!/usr/bin/env bun
import {
  isValidAccount,
  getAccountNames,
  getActiveAccount,
  setActiveAccount,
  getAccountMeta,
  getAllMeta,
  switchGlobal,
  credsPath,
  readCreds,
  tokenHash,
  owningAccount,
  hasDuplicateTokens,
  addAccount,
  removeAccount,
} from "./accounts";
import { getDb, trackSession, untrackSession, recordRateLimit, cleanStaleSessions } from "./db";
import { selectBestAccount } from "./balance";
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  lstatSync,
  readFileSync,
} from "fs";
import { join } from "path";

const BASE_DIR = process.env.CLAUDE_MULTI_DIR || `${process.env.HOME}/.claude-power-user`;
const [cmd, ...args] = process.argv.slice(2);

async function main() {
  switch (cmd) {
    case undefined:
    case "status":
      return cmdStatus();
    case "switch":
      return cmdSwitch(args);
    case "save":
      return cmdSave(args);
    case "refresh":
      return await cmdRefresh(args);
    case "balance":
      return cmdBalance(args);
    case "setup":
      return cmdSetup();
    case "track":
      return cmdTrack(args);
    case "untrack":
      return cmdUntrack(args);
    case "rate-limited":
      return cmdRateLimited(args);
    case "usage":
      return cmdUsage(args);
    case "config-dir":
      return cmdConfigDir(args);
    case "add":
      return cmdAdd(args);
    case "remove":
      return cmdRemove(args);
    case "help":
      return cmdHelp();
    default:
      if (isValidAccount(cmd)) {
        return cmdSwitch([cmd, ...args]);
      }
      console.log(`Unknown command: ${cmd}. Run 'claude-multi help' for usage.`);
      process.exit(1);
  }
}

function cmdStatus() {
  const active = getActiveAccount() || "(none)";
  const accounts = getAccountNames();

  if (accounts.length === 0) {
    console.log("No accounts configured yet.\n");
    console.log("Add accounts with:");
    console.log("  claude-multi add personal");
    console.log("  claude-multi add work");
    console.log("\nThen save credentials:");
    console.log("  claude-multi save personal");
    return;
  }

  console.log(`Active (global): ${active}\n`);

  const metas = getAllMeta();
  for (const m of metas) {
    const marker = m.isActive ? "->" : "  ";
    console.log(
      `${marker} ${m.name.padEnd(12)}  ${m.plan} | ${m.tokenType} | ${m.status} (expires ${m.expiresAt})`
    );
  }

  try {
    const { account: best, scores } = selectBestAccount();
    console.log(`\nLoad balancer recommendation: ${best}`);
    console.log("  Account      5h-use  7d-use  Active  Score");
    for (const s of scores) {
      const rl = s.rateLimited ? " [RATE LIMITED]" : "";
      console.log(
        `  ${s.account.padEnd(12)} ${s.burstHours.toFixed(1).padStart(5)}h  ${s.rollingHours.toFixed(1).padStart(5)}h  ${String(s.activeSessions).padStart(6)}  ${s.score.toFixed(1).padStart(5)}${rl}`
      );
    }
  } catch {}
}

function cmdSwitch(args: string[]) {
  const name = args.find((a) => !a.startsWith("-"));

  if (!name || !isValidAccount(name)) {
    console.log(`Usage: claude-multi switch <${getAccountNames().join("|")}>`);
    process.exit(1);
  }

  const creds = readCreds(credsPath(name));
  if (!creds) {
    console.log(`No saved credentials for '${name}'.`);
    setActiveAccount(name);
    return;
  }

  const oauth = creds.claudeAiOauth;
  const expired = (oauth.expiresAt || 0) < Date.now();
  if (expired && oauth.refreshToken) {
    console.log("Token expired, attempting refresh...");
    try {
      Bun.spawnSync(["bash", `${BASE_DIR}/refresh-token.sh`, name]);
      console.log("Token refreshed.");
    } catch {
      console.log("Auto-refresh failed.");
    }
  } else if (expired) {
    console.log(`Token for '${name}' expired. Re-login: claude login`);
  }

  switchGlobal(name);
  const meta = getAccountMeta(name);
  console.log(`Switched to: ${name} (${meta.plan} | ${meta.tokenType} | ${meta.status})`);
}

function cmdSave(args: string[]) {
  const force = args.includes("--force");
  let target = args.find((a) => !a.startsWith("-"));

  if (!target) {
    target = getActiveAccount() || undefined;
  }
  if (!target || !isValidAccount(target)) {
    console.log(`Usage: claude-multi save <${getAccountNames().join("|")}> [--force]`);
    process.exit(1);
  }

  const livePath = `${process.env.HOME}/.claude/.credentials.json`;
  if (!existsSync(livePath)) {
    console.log(`No active credentials at ${livePath}`);
    console.log("Log in first: claude login");
    process.exit(1);
  }

  const liveHash = tokenHash(livePath);
  if (!liveHash) {
    console.log(`ERROR: could not parse live credentials at ${livePath}`);
    process.exit(1);
  }

  const destPath = credsPath(target);
  const destHash = existsSync(destPath) ? tokenHash(destPath) : "";

  if (liveHash === destHash) {
    console.log(`Live token already matches '${target}' -- nothing to do.`);
    return;
  }

  const owner = owningAccount(livePath);
  if (owner && owner !== target) {
    console.log(`REFUSED: live token belongs to '${owner}', not '${target}'.`);
    process.exit(1);
  }

  if (destHash && destHash !== liveHash && !force) {
    console.log(`REFUSED: '${target}' already has a different saved token. Use --force.`);
    process.exit(1);
  }

  copyFileSync(livePath, destPath);
  console.log(`Saved current token -> ${target}`);
  const meta = getAccountMeta(target);
  console.log(`  ${meta.plan} | ${meta.tokenType} | ${meta.status}`);
}

async function cmdRefresh(args: string[]) {
  const target = args[0] || "all";
  const names = target === "all" ? [...getAccountNames()] : [target];

  for (const name of names) {
    if (!isValidAccount(name)) {
      console.log(`Unknown account: ${name}`);
      continue;
    }
    console.log(`--- ${name} ---`);
    try {
      const result = Bun.spawnSync(["bash", `${BASE_DIR}/refresh-token.sh`, name], {
        stdout: "inherit",
        stderr: "inherit",
      });
      if (result.exitCode !== 0) console.log("  (refresh failed)");
    } catch (e) {
      console.log(`  (refresh error: ${e})`);
    }
  }
}

function cmdBalance(args: string[]) {
  const json = args.includes("--json");
  const dirOnly = args.includes("--dir-only");
  const nameOnly = args.includes("--name-only");

  const { account, scores } = selectBestAccount();

  if (dirOnly) {
    console.log(`${BASE_DIR}/config/${account}`);
    return;
  }
  if (nameOnly) {
    console.log(account);
    return;
  }
  if (json) {
    console.log(JSON.stringify({ recommended: account, scores }, null, 2));
    return;
  }

  console.log(`Recommended: ${account}\n`);
  console.log("  Account      5h-use  7d-use  Active  Rate-Ltd  Score");
  for (const s of scores) {
    console.log(
      `  ${s.account.padEnd(12)} ${s.burstHours.toFixed(1).padStart(5)}h  ${s.rollingHours.toFixed(1).padStart(5)}h  ${String(s.activeSessions).padStart(6)}  ${String(s.rateLimited).padStart(8)}  ${s.score.toFixed(1).padStart(5)}`
    );
  }
}

function cmdSetup() {
  const homeDir = process.env.HOME!;
  const claudeDir = `${homeDir}/.claude`;

  for (const name of getAccountNames()) {
    const configDir = `${BASE_DIR}/config/${name}`;
    mkdirSync(configDir, { recursive: true });

    const srcCreds = credsPath(name);
    const destCreds = `${configDir}/.credentials.json`;
    if (existsSync(srcCreds)) {
      copyFileSync(srcCreds, destCreds);
      Bun.spawnSync(["chmod", "600", destCreds]);
    }

    if (existsSync(claudeDir)) {
      const entries = readdirSync(claudeDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === ".credentials.json") continue;
        if (entry.name === "." || entry.name === "..") continue;
        const target = join(claudeDir, entry.name);
        const link = join(configDir, entry.name);
        try {
          lstatSync(link);
          continue;
        } catch {}
        try {
          symlinkSync(target, link);
        } catch {}
      }
    }

    console.log(`  ${name}: ${configDir}`);
  }

  getDb();
  console.log("\nSetup complete. Config dirs created with credential isolation.");
}

function cmdTrack(args: string[]) {
  const [account, pidStr] = args;
  if (!account || !pidStr) return;
  trackSession(account, parseInt(pidStr));
}

function cmdUntrack(args: string[]) {
  const pidStr = args[0];
  if (!pidStr) return;
  untrackSession(parseInt(pidStr));
}

function cmdRateLimited(args: string[]) {
  const name = args[0] || getActiveAccount();
  const retryAfter = parseInt(args[1] || "300");
  const windowType = args[2] || "burst";

  if (!name || !isValidAccount(name)) {
    console.log(`Usage: claude-multi rate-limited <${getAccountNames().join("|")}> [retry_secs] [burst|rolling]`);
    process.exit(1);
  }

  recordRateLimit(name, retryAfter, windowType);
  console.log(`Marked '${name}' as rate-limited (${windowType}, retry after ${retryAfter}s)`);

  const { account: best } = selectBestAccount();
  console.log(`Load balancer now recommends: ${best}`);
}

function cmdUsage(args: string[]) {
  const daysIdx = args.indexOf("--days");
  const days = daysIdx >= 0 ? parseInt(args[daysIdx + 1] || "7") : 7;
  const db = getDb();
  cleanStaleSessions();

  console.log(`Usage report (last ${days} days)\n`);

  for (const name of getAccountNames()) {
    const sessions = db
      .query(
        `SELECT COUNT(*) as count,
         COALESCE(SUM(duration_secs), 0) as total_secs,
         MAX(started_at) as last_session
         FROM sessions
         WHERE account = ? AND started_at > datetime('now', '-' || ? || ' days')`
      )
      .get(name, days) as { count: number; total_secs: number; last_session: string | null };

    const active = db
      .query(`SELECT COUNT(*) as count FROM sessions WHERE account = ? AND ended_at IS NULL`)
      .get(name) as { count: number };

    const rateLimits = db
      .query(
        `SELECT COUNT(*) as count FROM rate_limits
         WHERE account = ? AND detected_at > datetime('now', '-' || ? || ' days')`
      )
      .get(name, days) as { count: number };

    const hours = (sessions.total_secs / 3600).toFixed(1);
    const lastUsed = sessions.last_session || "never";

    console.log(`  ${name}:`);
    console.log(`    Sessions: ${sessions.count} (${hours}h total)`);
    console.log(`    Active now: ${active.count}`);
    console.log(`    Rate limits hit: ${rateLimits.count}`);
    console.log(`    Last used: ${lastUsed}`);
    console.log();
  }

  const recent = db
    .query(
      `SELECT account, pid, started_at, ended_at, duration_secs
       FROM sessions ORDER BY started_at DESC LIMIT 20`
    )
    .all() as {
    account: string;
    pid: number;
    started_at: string;
    ended_at: string | null;
    duration_secs: number | null;
  }[];

  if (recent.length > 0) {
    console.log("Recent sessions:");
    console.log("  Account      PID      Started              Duration");
    for (const s of recent) {
      const dur = s.ended_at
        ? `${Math.round((s.duration_secs || 0) / 60)}m`
        : "running";
      console.log(
        `  ${s.account.padEnd(12)} ${String(s.pid).padEnd(8)} ${s.started_at.padEnd(20)} ${dur}`
      );
    }
  }
}

function cmdConfigDir(args: string[]) {
  const name = args[0];
  if (!name || !isValidAccount(name)) {
    console.log(`Usage: claude-multi config-dir <${getAccountNames().join("|")}>`);
    process.exit(1);
  }
  console.log(`${BASE_DIR}/config/${name}`);
}

function cmdAdd(args: string[]) {
  const name = args[0];
  if (!name) {
    console.log("Usage: claude-multi add <account-name>");
    console.log("Example: claude-multi add personal");
    process.exit(1);
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
    console.log("Account name must be alphanumeric (plus _ and -)");
    process.exit(1);
  }
  if (isValidAccount(name)) {
    console.log(`Account '${name}' already exists.`);
    return;
  }
  addAccount(name);
  console.log(`Added account '${name}'.`);
  console.log(`\nNext steps:`);
  console.log(`  1. Log into this account in the browser`);
  console.log(`  2. Run: claude login`);
  console.log(`  3. Run: claude-multi save ${name}`);
  console.log(`  4. Run: claude-multi setup`);
}

function cmdRemove(args: string[]) {
  const name = args[0];
  if (!name || !isValidAccount(name)) {
    console.log(`Usage: claude-multi remove <${getAccountNames().join("|")}>`);
    process.exit(1);
  }
  removeAccount(name);
  console.log(`Removed account '${name}'.`);
}

function cmdHelp() {
  console.log(`claude-multi — Multi-account Claude Code manager with load balancing

SETUP:
  add <name>                Add a new account
  remove <name>             Remove an account
  setup                     Create per-account config dirs for session isolation

ACCOUNT MANAGEMENT:
  status                    Show all accounts, usage, and balance scores
  switch <name>             Switch global active account (mutates ~/.claude)
  save <name> [--force]     Save current live token to named account
  refresh <name|all>        Refresh expired OAuth tokens
  config-dir <name>         Print config dir path

LOAD BALANCING:
  balance [--json|--name-only|--dir-only]
                            Show or return load balancer recommendation
  usage [--days N]          Show usage report (default: 7 days)
  rate-limited [name] [secs] [burst|rolling]
                            Mark account as rate-limited

SESSION TRACKING:
  track <name> <pid>        Record session start (used by shell-init.sh)
  untrack <pid>             Record session end (used by shell-init.sh)

SHELL ALIASES (per-session, no global mutation):
  cl                        Auto-balance: picks least-loaded account
  cl-<name>                 Use specific account for this session
  cl-<name>-switch          Global switch to specific account
`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
