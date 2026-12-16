import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type MatchSettings, type SwingInput } from '@swing/shared';
import { MatchSim, gradeTiming, MAX_REWIND_MS, toLocal, toWorld } from '../src';

const swingInput = (seq: number, tContact: number, side: SwingInput['side'] = 'forehand', over: Partial<SwingInput> = {}): SwingInput => ({
  seq, tStart: tContact - 200, tContact, side, power: 0.8, lift: 0.4, aim: 0, softness: 0, confidence: 0.9, source: 'motion', ...over,
});

function humanVsAi(extra: Partial<MatchSettings> = {}, seed = 3) {
  const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode: 'standard', aiDifficulty: 1, ...extra };
  return new MatchSim({ settings, slots: [{ kind: 'human', hand: 'right', characterId: 'marco' }, { kind: 'ai', hand: 'right', characterId: 'nina' }], seed, skipIntro: true, firstServer: 1 });
}

/** A scripted "perfect human" that swings exactly at the planned contact, delivered with network delay. */
function playHuman(sim: MatchSim, opts: { delayMs: number; timingOffset: number; untilPoints: number }) {
  let seq = 0;
  let points = 0;
  const pending: { at: number; input: SwingInput }[] = [];
  let lastPlanTc = -1;
  const hits: { timing: string }[] = [];
  while (points < opts.untilPoints && !sim.matchOver && sim.now < 30 * 60_000) {
    sim.advanceBy(1000 / 120);
    const me = sim.players[0];
    if (me.plan && me.plan.tc !== lastPlanTc && me.plan.reachable) {
      lastPlanTc = me.plan.tc;
      const tContact = me.plan.tc + opts.timingOffset;
      pending.push({ at: tContact + opts.delayMs, input: swingInput(++seq, tContact, me.plan.side) });
    }
    while (pending.length && pending[0]!.at <= sim.now) sim.swing(0, pending.shift()!.input);
    for (const e of sim.drainEvents()) {
      if (e.type === 'point') points++;
      if (e.type === 'hit' && e.player === 0) hits.push({ timing: e.timing });
    }
  }
  return { hits, points };
}

describe('timing grades', () => {
  it('classifies early / good / perfect / late / miss', () => {
    expect(gradeTiming(0, 1)).toBe('perfect');
    expect(gradeTiming(-50, 1)).toBe('good');
    expect(gradeTiming(-100, 1)).toBe('early');
    expect(gradeTiming(100, 1)).toBe('late');
    expect(gradeTiming(180, 1)).toBe('tooLate');
    expect(gradeTiming(-180, 1)).toBe('tooEarly');
    expect(gradeTiming(400, 1)).toBe('miss');
  });
  it('casual assistance widens the windows', () => {
    expect(gradeTiming(-100, 1.6)).toBe('good');
  });
});

describe('local frames', () => {
  it('round-trips world <-> local for both ends', () => {
    for (const side of [0, 1] as const) {
      const w = toWorld(side, 1.5, 2);
      const l = toLocal(side, w.x, w.z);
      expect(l.x).toBeCloseTo(1.5);
      expect(l.d).toBeCloseTo(2);
    }
  });
  it("player's right is mirrored between ends (split-screen perspectives are consistent)", () => {
    expect(toWorld(0, 1, 0).x).toBe(1);
    expect(toWorld(1, 1, 0).x).toBe(-1);
  });
});

describe('human swings with lag compensation', () => {
  it('hits returns when the swing arrives 120 ms late over the network', () => {
    const sim = humanVsAi();
    const r = playHuman(sim, { delayMs: 120, timingOffset: 0, untilPoints: 6 });
    expect(r.hits.length).toBeGreaterThan(3);
    expect(r.hits.filter((h) => h.timing === 'perfect').length).toBeGreaterThan(r.hits.length * 0.8);
  });

  it('a swing claimed far in the past is clamped to the rewind limit (cannot reach back)', () => {
    const sim = humanVsAi();
    const r = playHuman(sim, { delayMs: MAX_REWIND_MS + 400, timingOffset: 0, untilPoints: 4 });
    expect(r.hits.length).toBe(0);
  });

  it('early swings produce early timing grades', () => {
    const sim = humanVsAi();
    const r = playHuman(sim, { delayMs: 60, timingOffset: -110, untilPoints: 4 });
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits.every((h) => h.timing === 'early' || h.timing === 'good')).toBe(true);
  });

  it('rejects duplicate swing sequence numbers', () => {
    const sim = humanVsAi();
    sim.advanceBy(3000);
    const a = sim.swing(0, swingInput(5, sim.now));
    const b = sim.swing(0, swingInput(5, sim.now + 300));
    expect(a.reason).not.toBe('duplicate');
    expect(b.reason).toBe('duplicate');
  });
});

describe('serving', () => {
  it('a human serve with good timing goes in most of the time', () => {
    let inCount = 0;
    let total = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode: 'standard', aiDifficulty: 1 };
      const sim = new MatchSim({ settings, slots: [{ kind: 'human', hand: 'right', characterId: 'a' }, { kind: 'ai', hand: 'right', characterId: 'b' }], seed, skipIntro: true });
      let tossAt = -1;
      let served = false;
      while (sim.now < 15000 && !served) {
        sim.advanceBy(10);
        for (const e of sim.drainEvents()) {
          if (e.type === 'toss' && e.player === 0) tossAt = e.t;
          if (e.type === 'hit' && e.stroke === 'serve') served = true;
        }
        if (tossAt > 0 && sim.now >= tossAt + 740) {
          sim.swing(0, swingInput(1, tossAt + 740, 'overhead', { power: 0.75, lift: 0 }));
          tossAt = -1;
        }
      }
      if (served) total++;
      sim.advanceBy(1500);
      inCount += sim.getStats().players[0].firstServesIn;
    }
    expect(total).toBe(20);
    expect(inCount).toBeGreaterThanOrEqual(11);
  });
});

describe('practice mode', () => {
  it('ball machine feeds and counts returns without ending', () => {
    const settings: MatchSettings = { ...DEFAULT_SETTINGS, mode: 'practice', practiceDrill: 'forehand', assist: ['casual', 'casual'] };
    const sim = new MatchSim({ settings, slots: [{ kind: 'human', hand: 'right', characterId: 'a' }, { kind: 'machine', hand: 'right', characterId: 'b' }], seed: 2, skipIntro: true });
    const r = playHuman(sim, { delayMs: 50, timingOffset: 0, untilPoints: 999 });
    void r;
    expect(sim.matchOver).toBe(false);
    expect(sim.practiceStats.total).toBeGreaterThan(10);
    expect(sim.practiceStats.good).toBeGreaterThan(sim.practiceStats.total * 0.5);
  });

  it('attributes serve-points-won to the player who actually served (also when the score rotates the server)', () => {
    for (const mode of ['arcade', 'quick'] as const) {
      const sim = new MatchSim({
        settings: { ...DEFAULT_SETTINGS, mode, aiDifficulty: 3, cinematics: false },
        slots: [{ kind: 'ai', hand: 'right', characterId: 'marco' }, { kind: 'ai', hand: 'right', characterId: 'nina' }],
        seed: 21,
        skipIntro: true,
      });
      for (let i = 0; i < 20 * 60 * 30 && !sim.matchOver; i++) sim.advanceBy(1000 / 30);
      const st = sim.getStats();
      for (const p of st.players) {
        expect(p.firstServePointsWon).toBeLessThanOrEqual(p.firstServesIn);
        expect(p.secondServePointsWon).toBeLessThanOrEqual(p.secondServesIn);
      }
      const servePts = st.players.reduce((a, p) => a + p.firstServePointsWon + p.secondServePointsWon, 0);
      // In tennis the server wins most points; a mis-attribution bug makes this drift towards 0 % or 100 %.
      expect(servePts / st.pointsPlayed).toBeGreaterThan(0.3);
      expect(servePts / st.pointsPlayed).toBeLessThan(0.95);
    }
  });
});
