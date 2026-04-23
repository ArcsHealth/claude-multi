import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "fs";
import { createHash } from "crypto";

const BASE_DIR = process.env.CLAUDE_MULTI_DIR || `${process.env.HOME}/.claude-power-user`;
const CONFIG_FILE = `${BASE_DIR}/config.json`;
const ACTIVE_FILE = `${BASE_DIR}/.active-account`;

interface Config {
  accounts: Record<string, string>;
}

function loadConfig(): Config {
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
  } catch {
    return { accounts: {} };
  }
}

export function getAccountNames(): string[] {
  return Object.keys(loadConfig().accounts);
}

export function isValidAccount(name: string): boolean {
  return getAccountNames().includes(name);
}

export function getActiveAccount(): string | null {
  try {
    return readFileSync(ACTIVE_FILE, "utf-8").trim();
  } catch {
    return null;
  }
}

export function setActiveAccount(name: string): void {
  writeFileSync(ACTIVE_FILE, name + "\n");
}

export function credsPath(name: string): string {
  return `${BASE_DIR}/credentials-${name}.json`;
}

interface OAuthCreds {
  subscriptionType?: string;
  rateLimitTier?: string;
  expiresAt?: number;
  refreshToken?: string;
  accessToken?: string;
  scopes?: string[];
}

interface CredsFile {
  claudeAiOauth: OAuthCreds;
}

export function readCreds(path: string): CredsFile | null {
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return null;
  }
}

export function tokenHash(path: string): string {
  const creds = readCreds(path);
  const token = creds?.claudeAiOauth?.accessToken || "";
  if (!token) return "";
  return createHash("sha256").update(token).digest("hex");
}

export function owningAccount(path: string): string | null {
  const h = tokenHash(path);
  if (!h) return null;
  for (const name of getAccountNames()) {
    const stored = credsPath(name);
    if (!existsSync(stored)) continue;
    if (tokenHash(stored) === h) return name;
  }
  return null;
}

export interface AccountMeta {
  name: string;
  plan: string;
  tokenType: string;
  status: string;
  expiresAt: string;
  isActive: boolean;
}

export function getAccountMeta(name: string): AccountMeta {
  const path = credsPath(name);
  const active = getActiveAccount();
  const base = { name, isActive: name === active };

  const creds = readCreds(path);
  if (!creds) {
    return { ...base, plan: "?", tokenType: "none", status: "no credentials", expiresAt: "?" };
  }

  const o = creds.claudeAiOauth;
  const plan = o.subscriptionType || "?";
  const tokenType = o.refreshToken ? "oauth" : "long-lived";
  const expMs = o.expiresAt || 0;
  const now = Date.now();
  const status = expMs > now ? "valid" : "EXPIRED";
  const expiresAt = expMs
    ? new Date(expMs).toISOString().replace("T", " ").slice(0, 16)
    : "?";

  return { ...base, plan, tokenType, status, expiresAt };
}

export function getAllMeta(): AccountMeta[] {
  return getAccountNames().map(getAccountMeta);
}

export function hasDuplicateTokens(): { hasDupes: boolean; dupes: string[] } {
  const hashes = new Map<string, string>();
  const dupes: string[] = [];
  for (const name of getAccountNames()) {
    const path = credsPath(name);
    if (!existsSync(path)) continue;
    const h = tokenHash(path);
    if (!h) continue;
    const existing = hashes.get(h);
    if (existing) {
      dupes.push(`${name} (same as ${existing})`);
    } else {
      hashes.set(h, name);
    }
  }
  return { hasDupes: dupes.length > 0, dupes };
}

export function switchGlobal(name: string): void {
  const src = credsPath(name);
  const destPrimary = `${process.env.HOME}/.claude/.credentials.json`;
  const destAlt = `${process.env.HOME}/.config/claude/.credentials.json`;

  if (!existsSync(src)) {
    console.log(`No saved credentials for '${name}'.`);
    setActiveAccount(name);
    return;
  }

  mkdirSync(`${process.env.HOME}/.config/claude`, { recursive: true });
  copyFileSync(src, destPrimary);
  copyFileSync(src, destAlt);
  setActiveAccount(name);
}

export function addAccount(name: string, label?: string): void {
  const config = loadConfig();
  config.accounts[name] = label || name;
  mkdirSync(BASE_DIR, { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + "\n");
}

export function removeAccount(name: string): void {
  const config = loadConfig();
  delete config.accounts[name];
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + "\n");
}
