import { describe, expect, it } from 'vitest';
import { COURT, DEFAULT_SETTINGS, type AiDifficulty, type AiPersonality, type MatchEvent, type MatchSettings } from '@swing/shared';
import { MatchSim } from '../src';

const PERS: AiPersonality[] = ['defensive', 'aggressive', 'serveVolley', 'allCourt', 'counterpuncher'];

function aiMatch(seed: number, lvl: AiDifficulty, mode: MatchSettings['mode'] = 'quick', extra: Partial<MatchSettings> = {}) {
  const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode, aiDifficulty: lvl, aiPersonality: PERS[seed % PERS.length]!, court: (['hard', 'clay', 'grass', 'night'] as const)[seed % 4]!, ...extra };
  return new MatchSim({ settings, slots: [{ kind: 'ai', hand: seed % 3 === 0 ? 'left' : 'right', characterId: 'marco' }, { kind: 'ai', hand: 'right', characterId: 'nina' }], seed, skipIntro: true });
}

interface Check {
  events: MatchEvent[];
  maxBallY: number;
  minBallY: number;
  ballNaN: boolean;
  netPassThrough: number;
  hitReach: number[];
  stuck: boolean;
}

function runChecked(sim: MatchSim, maxSimMs = 40 * 60_000): Check {
  const c: Check = { events: [], maxBallY: 0, minBallY: Infinity, ballNaN: false, netPassThrough: 0, hitReach: [], stuck: false };
  let lastZ = sim.ball.p.z;
  let lastY = sim.ball.p.y;
  let lastProgress = sim.now;
  let lastPoints = 0;
  while (!sim.matchOver) {
    sim.advanceBy(1000 / 60);
    const b = sim.ball.p;
    if (!Number.isFinite(b.x + b.y + b.z)) c.ballNaN = true;
    if (b.y > -1) {
      c.maxBallY = Math.max(c.maxBallY, b.y);
      c.minBallY = Math.min(c.minBallY, b.y);
    }
    // Crossing the net plane below the tape (minus a little for the cord) would be a tunnel.
    if (Math.sign(lastZ) !== Math.sign(b.z) && Math.abs(lastZ - b.z) < 3 && Math.max(lastY, b.y) < 0.8 && Math.abs(b.x) < 5) c.netPassThrough++;
    lastZ = b.z;
    lastY = b.y;
    for (const e of sim.drainEvents()) {
      c.events.push(e);
      if (e.type === 'hit' && e.body && e.stroke !== 'serve' && e.player !== undefined) c.hitReach.push(Math.hypot(e.pos[0] - e.body[0], e.pos[2] - e.body[1]));
      if (e.type === 'point') lastPoints++;
    }
    if (lastPoints > 0) {
      lastProgress = sim.now;
      lastPoints = 0;
    }
    if (sim.now - lastProgress > 120_000 || sim.now > maxSimMs) {
      c.stuck = true;
      break;
    }
  }
  return c;
}

describe('AI vs AI match simulations', () => {
  it('plays thousands of rallies across all levels without breaking invariants', () => {
    let points = 0;
    let shots = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const lvl = (((seed - 1) % 5) + 1) as AiDifficulty;
      const sim = aiMatch(seed, lvl);
      const c = runChecked(sim);
      expect(c.stuck, `seed ${seed} stuck`).toBe(false);
      expect(c.ballNaN).toBe(false);
      expect(c.netPassThrough, `seed ${seed} net`).toBe(0);
      expect(c.minBallY).toBeGreaterThanOrEqual(0.03);
      // Nobody hits a ball they could not reach: contact within arm + racket reach of the body.
      for (const r of c.hitReach) expect(r).toBeLessThan(2.5);
      const st = sim.getStats();
      expect(st.players[0].pointsWon + st.players[1].pointsWon).toBe(st.pointsPlayed);
      const pointEvents = c.events.filter((e) => e.type === 'point');
      expect(pointEvents.length).toBe(st.pointsPlayed);
      // Score consistency: the final view has a winner with the right number of games.
      const v = sim.score.view();
      expect(v.matchOver).toBe(true);
      const [a, b] = v.sets[0]!;
      expect(Math.max(a, b)).toBe(3);
      points += st.pointsPlayed;
      shots += st.totalRallyShots;
    }
    expect(points).toBeGreaterThan(900);
    expect(shots).toBeGreaterThan(3000);
  });

  it('is deterministic: same seed and inputs produce the same match', () => {
    const run = () => {
      const sim = aiMatch(7, 3);
      const evs: string[] = [];
      while (!sim.matchOver) {
        sim.advanceBy(250);
        for (const e of sim.drainEvents()) if (e.type === 'hit' || e.type === 'point') evs.push(JSON.stringify(e));
      }
      return evs;
    };
    expect(run()).toEqual(run());
  });

  it('completes every game mode', () => {
    const modes: MatchSettings['mode'][] = ['standard', 'tiebreak', 'arcade', 'rally'];
    for (const mode of modes) {
      const sim = aiMatch(3, 4, mode, { arcadeTarget: 7 });
      const c = runChecked(sim, 120 * 60_000);
      expect(c.stuck, mode).toBe(false);
      expect(sim.matchOver, mode).toBe(true);
    }
  });

  it('full match best of three ends with one player winning two sets', () => {
    const sim = aiMatch(11, 5, 'full', { fullBestOf: 3, finalSet: 'matchTiebreak' });
    const c = runChecked(sim, 6 * 3600_000);
    expect(c.stuck).toBe(false);
    const v = sim.score.view();
    expect(Math.max(...v.setsWon)).toBe(2);
  });

  it('ball stays within the physical play volume', () => {
    const sim = aiMatch(5, 2);
    const c = runChecked(sim);
    expect(c.maxBallY).toBeLessThan(12);
    expect(Math.abs(sim.ball.p.z)).toBeLessThan(COURT.halfLength + 12);
  });
});
