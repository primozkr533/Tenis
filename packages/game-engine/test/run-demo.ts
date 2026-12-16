import { DEFAULT_SETTINGS, type MatchSettings } from '@swing/shared';
import { MatchSim } from '../src';

const lvl = Number(process.argv[2] ?? 3) as 1;
const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode: 'standard', aiDifficulty: lvl };
const sim = new MatchSim({ settings, slots: [{ kind: 'ai', hand: 'right', characterId: 'marco' }, { kind: 'ai', hand: 'left', characterId: 'nina' }], seed: Number(process.argv[3] ?? 1), skipIntro: true });
const counts: Record<string, number> = {};
const reasons: Record<string, number> = {};
const t0 = Date.now();
let lastRally = 0;
while (!sim.matchOver && sim.now < 3600_000) {
  sim.advanceBy(100);
  for (const e of sim.drainEvents()) {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (e.type === 'point') { reasons[e.reason] = (reasons[e.reason] ?? 0) + 1; lastRally = e.rally; }
    if (e.type === 'call' && (e.call === 'fault' || e.call === 'doubleFault')) reasons[e.call] = (reasons[e.call] ?? 0) + 1;
    if (process.env.V && (e.type === 'hit' || e.type === 'whiff' || e.type === 'point' || e.type === 'call')) console.log(Math.round(e.t), JSON.stringify(e).slice(0, 200));
  }
}
const st = sim.getStats();
console.log('wall ms', Date.now() - t0, 'sim min', (sim.now / 60000).toFixed(1), 'over', sim.matchOver, sim.score.view().sets, lastRally);
console.log(counts, reasons);
console.log('longest', st.longestRally, 'avg', (st.totalRallyShots / st.pointsPlayed).toFixed(2), 'p0', JSON.stringify(st.players[0]));
