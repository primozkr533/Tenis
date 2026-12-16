import type { MatchSettings, MatchStats, ScoreView } from '@swing/shared';

/** Minimal data retention: nicknames, characters, score and aggregate statistics. Never raw motion data. */
export interface MatchSummary {
  roomCode: string;
  mode: MatchSettings['mode'];
  court: MatchSettings['court'];
  playerMode: MatchSettings['playerMode'];
  aiDifficulty: number | null;
  players: { nickname: string; characterId: string; kind: 'human' | 'ai' }[];
  winner: 0 | 1 | null;
  score: ScoreView;
  stats: MatchStats;
  durationMs: number;
}

export interface Store {
  saveMatch(m: MatchSummary): Promise<void>;
  recentMatches(limit: number): Promise<(MatchSummary & { createdAt: string })[]>;
  close(): Promise<void>;
  readonly kind: 'memory' | 'postgres';
}

export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private items: (MatchSummary & { createdAt: string })[] = [];
  async saveMatch(m: MatchSummary): Promise<void> {
    this.items.unshift({ ...m, createdAt: new Date().toISOString() });
    if (this.items.length > 500) this.items.length = 500;
  }
  async recentMatches(limit: number) {
    return this.items.slice(0, limit);
  }
  async close(): Promise<void> {}
}

export async function createStore(databaseUrl: string | null, log: (msg: string) => void): Promise<Store> {
  if (!databaseUrl) {
    log('No DATABASE_URL set: using in-memory store (match summaries are not persisted).');
    return new MemoryStore();
  }
  const { PostgresStore } = await import('./db/pg-store');
  const s = new PostgresStore(databaseUrl);
  await s.init();
  log('Connected to PostgreSQL.');
  return s;
}
