import { index, integer, jsonb, pgTable, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';

export const matchSummaries = pgTable(
  'match_summaries',
  {
    id: serial('id').primaryKey(),
    roomCode: varchar('room_code', { length: 8 }).notNull(),
    mode: varchar('mode', { length: 16 }).notNull(),
    court: varchar('court', { length: 16 }).notNull(),
    playerMode: varchar('player_mode', { length: 8 }).notNull(),
    aiDifficulty: integer('ai_difficulty'),
    players: jsonb('players').notNull(),
    winner: integer('winner'),
    score: jsonb('score').notNull(),
    stats: jsonb('stats').notNull(),
    durationMs: integer('duration_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('match_summaries_created_idx').on(t.createdAt)],
);

/** Foundation for future venue accounts (hotels, bars): permanent QR codes and branding. Unused in v1. */
export const venues = pgTable('venues', {
  id: serial('id').primaryKey(),
  slug: varchar('slug', { length: 64 }).notNull().unique(),
  name: text('name').notNull(),
  branding: jsonb('branding'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
