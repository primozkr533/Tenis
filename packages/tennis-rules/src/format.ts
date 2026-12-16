import type { MatchSettings } from '@swing/shared';

export interface ScoringFormat {
  kind: 'standard' | 'tiebreakOnly' | 'simple' | 'rally' | 'practice';
  /** Games needed to win a set (with a two-game margin unless a tie-break decides it). */
  gamesPerSet: number;
  setsToWin: number;
  /** Games-all score at which a tie-break is played (e.g. 6 for 6-6). null = advantage set. */
  tiebreakAt: number | null;
  tiebreakPoints: number;
  noAd: boolean;
  finalSet: 'tiebreak' | 'advantage' | 'matchTiebreak';
  matchTiebreakPoints: number;
  /** For tiebreakOnly / simple: points needed. */
  targetPoints: number;
  winByTwo: boolean;
  /** Rally challenge attempts. */
  attempts: number;
}

const base: ScoringFormat = {
  kind: 'standard', gamesPerSet: 6, setsToWin: 1, tiebreakAt: 6, tiebreakPoints: 7, noAd: false,
  finalSet: 'tiebreak', matchTiebreakPoints: 10, targetPoints: 7, winByTwo: true, attempts: 5,
};

/** Maps the user-facing game mode to a precise scoring format. Documented in docs/TENNIS_RULES.md. */
export function formatFromSettings(s: Pick<MatchSettings, 'mode' | 'quickNoAd' | 'fullBestOf' | 'finalSet' | 'tiebreakTarget' | 'arcadeTarget'>): ScoringFormat {
  switch (s.mode) {
    case 'quick':
      return { ...base, gamesPerSet: 3, tiebreakAt: 2, noAd: s.quickNoAd };
    case 'standard':
      return { ...base };
    case 'full':
      return { ...base, setsToWin: s.fullBestOf === 5 ? 3 : 2, finalSet: s.finalSet };
    case 'tiebreak':
      return { ...base, kind: 'tiebreakOnly', targetPoints: s.tiebreakTarget, winByTwo: true };
    case 'arcade':
      return { ...base, kind: 'simple', targetPoints: s.arcadeTarget, winByTwo: false };
    case 'rally':
      return { ...base, kind: 'rally' };
    case 'practice':
      return { ...base, kind: 'practice' };
  }
}
