import { getDb, cleanStaleSessions } from "./db";
import { getAccountNames } from "./accounts";

interface AccountScore {
  account: string;
  score: number;
  burstHours: number;
  rollingHours: number;
  activeSessions: number;
  rateLimited: boolean;
}

export function selectBestAccount(): { account: string; scores: AccountScore[] } {
  const db = getDb();
  cleanStaleSessions();

  const accounts = getAccountNames();
  const rateLimited = new Set<string>();

  const rlRows = db
    .query(
      `SELECT DISTINCT account FROM rate_limits
       WHERE datetime(detected_at, '+' || retry_after_secs || ' seconds') > datetime('now')`
    )
    .all() as { account: string }[];

  for (const row of rlRows) {
    rateLimited.add(row.account);
  }

  const scores: AccountScore[] = accounts.map((account) => {
    const burst = db
      .query(
        `SELECT COUNT(*) as count, COALESCE(SUM(
          CASE WHEN ended_at IS NOT NULL
            THEN (julianday(ended_at) - julianday(started_at)) * 86400
            ELSE (julianday('now') - julianday(started_at)) * 86400
          END
        ), 0) as total_secs
        FROM sessions
        WHERE account = ? AND started_at > datetime('now', '-5 hours')`
      )
      .get(account) as { count: number; total_secs: number };

    const rolling = db
      .query(
        `SELECT COUNT(*) as count, COALESCE(SUM(
          CASE WHEN ended_at IS NOT NULL
            THEN (julianday(ended_at) - julianday(started_at)) * 86400
            ELSE (julianday('now') - julianday(started_at)) * 86400
          END
        ), 0) as total_secs
        FROM sessions
        WHERE account = ? AND started_at > datetime('now', '-7 days')`
      )
      .get(account) as { count: number; total_secs: number };

    const active = db
      .query(
        `SELECT COUNT(*) as count FROM sessions
         WHERE account = ? AND ended_at IS NULL`
      )
      .get(account) as { count: number };

    const burstHours = (burst?.total_secs || 0) / 3600;
    const rollingHours = (rolling?.total_secs || 0) / 3600;
    const activeSessions = active?.count || 0;
    const isRateLimited = rateLimited.has(account);

    // Max plan rough limits: ~4.5h burst (5h window), ~30h rolling (7d)
    const burstRemaining = Math.max(0, 4.5 - burstHours);
    const rollingRemaining = Math.max(0, 30 - rollingHours);

    let score = burstRemaining * 0.7 + rollingRemaining * 0.3;
    score -= activeSessions * 2;
    if (isRateLimited) score = -100;

    return {
      account,
      score,
      burstHours: Math.round(burstHours * 100) / 100,
      rollingHours: Math.round(rollingHours * 100) / 100,
      activeSessions,
      rateLimited: isRateLimited,
    };
  });

  scores.sort((a, b) => b.score - a.score);
  return { account: scores[0].account, scores };
}
