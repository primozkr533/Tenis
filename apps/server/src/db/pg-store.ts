import { desc } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import type { MatchSummary, Store } from '../store';
import { matchSummaries } from './schema';

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  private sql: ReturnType<typeof postgres>;
  private db: ReturnType<typeof drizzle>;
  constructor(url: string) {
    this.sql = postgres(url, { max: 5 });
    this.db = drizzle(this.sql);
  }
  async init(): Promise<void> {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [path.resolve(here, '../drizzle'), path.resolve(here, '../../drizzle'), path.resolve(process.cwd(), 'apps/server/drizzle'), path.resolve(process.cwd(), 'drizzle')];
    const folder = candidates.find((c) => fs.existsSync(path.join(c, 'meta')));
    if (folder) await migrate(this.db, { migrationsFolder: folder });
  }
  async saveMatch(m: MatchSummary): Promise<void> {
    await this.db.insert(matchSummaries).values({
      roomCode: m.roomCode, mode: m.mode, court: m.court, playerMode: m.playerMode, aiDifficulty: m.aiDifficulty,
      players: m.players, winner: m.winner, score: m.score, stats: m.stats, durationMs: Math.round(m.durationMs),
    });
  }
  async recentMatches(limit: number) {
    const rows = await this.db.select().from(matchSummaries).orderBy(desc(matchSummaries.createdAt)).limit(limit);
    return rows.map((r) => ({
      roomCode: r.roomCode, mode: r.mode as MatchSummary['mode'], court: r.court as MatchSummary['court'], playerMode: r.playerMode as MatchSummary['playerMode'],
      aiDifficulty: r.aiDifficulty, players: r.players as MatchSummary['players'], winner: r.winner as MatchSummary['winner'],
      score: r.score as MatchSummary['score'], stats: r.stats as MatchSummary['stats'], durationMs: r.durationMs, createdAt: r.createdAt.toISOString(),
    }));
  }
  async close(): Promise<void> {
    await this.sql.end();
  }
}
