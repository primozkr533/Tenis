import { CHARACTERS, DEFAULT_SETTINGS, type CourtId, type MatchSettings } from '@swing/shared';
import { MatchSim } from '@swing/game-engine';
import { LocalSource } from './world';

/** CPU vs CPU exhibition used as the lobby background and in the developer demo. */
export function createExhibition(opts: { court?: CourtId; seed?: number; chars?: [string, string]; level?: 1 | 2 | 3 | 4 | 5; mode?: MatchSettings['mode'] } = {}): LocalSource {
  const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
  const pick = (n: number) => CHARACTERS[(seed + n) % CHARACTERS.length]!.id;
  const chars = opts.chars ?? [pick(0), pick(3)];
  const settings: MatchSettings = {
    ...DEFAULT_SETTINGS,
    mode: opts.mode ?? 'full',
    fullBestOf: 5,
    court: opts.court ?? 'hard',
    aiDifficulty: opts.level ?? 4,
    cinematics: false,
  };
  const sim = new MatchSim({
    settings,
    slots: [
      { kind: 'ai', hand: seed % 5 === 0 ? 'left' : 'right', characterId: chars[0] },
      { kind: 'ai', hand: 'right', characterId: chars[1] },
    ],
    seed,
    skipIntro: true,
    firstServer: (seed % 2) as 0 | 1,
  });
  return new LocalSource(sim);
}
