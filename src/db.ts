import { Database } from "bun:sqlite";
import { mkdirSync } from "fs";

const BASE_DIR = process.env.CLAUDE_MULTI_DIR || `${process.env.HOME}/.claude-power-user`;
const DB_PATH = `${BASE_DIR}/data/usage.db`;

let _db: Database | null = null;

export function getDb(): Database {
  if (_db) return _db;
  mkdirSync(`${BASE_DIR}/data`, { recursive: true });
  _db = new Database(DB_PATH, { create: true });
  _db.exec("PRAGMA journal_mode=WAL");
  _db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account TEXT NOT NULL,
      pid INTEGER,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      duration_secs INTEGER
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account TEXT NOT NULL,
      detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      retry_after_secs INTEGER DEFAULT 300,
      window_type TEXT DEFAULT 'burst'
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account);
    CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_active ON sessions(account, ended_at);
    CREATE INDEX IF NOT EXISTS idx_rate_limits_account ON rate_limits(account);
  `);
  return _db;
}

export function trackSession(account: string, pid: number): void {
  getDb()
    .prepare("INSERT INTO sessions (account, pid) VALUES (?, ?)")
    .run(account, pid);
}

export function untrackSession(pid: number): void {
  getDb()
    .prepare(
      `UPDATE sessions SET ended_at = datetime('now'),
       duration_secs = CAST((julianday('now') - julianday(started_at)) * 86400 AS INTEGER)
       WHERE pid = ? AND ended_at IS NULL`
    )
    .run(pid);
}

export function recordRateLimit(
  account: string,
  retryAfterSecs = 300,
  windowType = "burst"
): void {
  getDb()
    .prepare(
      "INSERT INTO rate_limits (account, retry_after_secs, window_type) VALUES (?, ?, ?)"
    )
    .run(account, retryAfterSecs, windowType);
}

export function cleanStaleSessions(): void {
  getDb()
    .prepare(
      `UPDATE sessions SET ended_at = datetime('now'),
       duration_secs = CAST((julianday('now') - julianday(started_at)) * 86400 AS INTEGER)
       WHERE ended_at IS NULL AND started_at < datetime('now', '-24 hours')`
    )
    .run();
}
