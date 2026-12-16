import { DEFAULT_SETTINGS, type AiPersonality, type MatchSettings } from '@swing/shared';
import { MatchSim } from '../src';
for (const lvl of [1, 2, 3, 4, 5] as const) {
  const agg = { pts: 0, shots: 0, fs: 0, fsIn: 0, aces: 0, df: 0, net: 0, longest: 0, ue: 0, win: 0, time: 0, matches: 0 };
  for (let seed = 1; seed <= 4; seed++) {
    const pers: AiPersonality[] = ['allCourt', 'aggressive', 'defensive', 'serveVolley'];
    const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode: 'quick', quickNoAd: false, aiDifficulty: lvl, aiPersonality: pers[seed % 4]! };
    const sim = new MatchSim({ settings, slots: [{ kind: 'ai', hand: 'right', characterId: 'a' }, { kind: 'ai', hand: 'left', characterId: 'b' }], seed, skipIntro: true });
    while (!sim.matchOver && sim.now < 3600_000) { sim.advanceBy(500); sim.drainEvents(); }
    const st = sim.getStats();
    agg.matches++;
    agg.pts += st.pointsPlayed; agg.shots += st.totalRallyShots; agg.longest = Math.max(agg.longest, st.longestRally); agg.time += sim.now;
    for (const p of st.players) { agg.fs += p.firstServes; agg.fsIn += p.firstServesIn; agg.aces += p.aces; agg.df += p.doubleFaults; agg.net += p.netPointsPlayed; agg.ue += p.unforcedErrors; agg.win += p.winners; }
  }
  console.log(`L${lvl} pts/match ${(agg.pts / agg.matches).toFixed(0)} avgRally ${(agg.shots / agg.pts).toFixed(1)} longest ${agg.longest} 1st% ${((100 * agg.fsIn) / agg.fs).toFixed(0)} aces/pt ${(agg.aces / agg.pts).toFixed(2)} DF/pt ${(agg.df / agg.pts).toFixed(2)} net ${agg.net} UE ${agg.ue} W ${agg.win} min/match ${(agg.time / agg.matches / 60000).toFixed(1)}`);
}
