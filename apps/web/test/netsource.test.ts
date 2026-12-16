import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type MatchSnapshot } from '@swing/shared';
import { MatchSim } from '@swing/game-engine';
import { NetSource } from '../src/game3d/world';

describe('NetSource (client prediction)', () => {
  it('predicts the ball with the shared physics and stays within a few cm of the authoritative simulation', () => {
    const sim = new MatchSim({
      settings: { ...DEFAULT_SETTINGS, cinematics: false },
      slots: [
        { kind: 'ai', hand: 'right', characterId: 'marco' },
        { kind: 'ai', hand: 'right', characterId: 'nina' },
      ],
      seed: 11,
      skipIntro: true,
    });
    const serverStart = 1_000_000;
    let serverNow = serverStart;
    const ns = new NetSource(() => serverNow, 'hard');
    let maxErr = 0;
    let compared = 0;
    for (let i = 0; i < 1500; i++) {
      sim.advanceBy(1000 / 60);
      serverNow = serverStart + sim.now;
      const ev = sim.drainEvents();
      if (ev.length) ns.pushEvents(ev);
      // Snapshots arrive at ~30 Hz.
      if (i % 2 === 0) {
        const snap: MatchSnapshot = { ...sim.snapshot(serverNow), st: serverNow };
        ns.pushSnapshot(snap);
      }
      const f = ns.frame(1000 / 60);
      const truth = sim.snapshot();
      if (f && truth.ball.visible && truth.ball.inPlay && truth.phase === 'rally') {
        maxErr = Math.max(maxErr, Math.hypot(f.ball.x - truth.ball.p[0], f.ball.y - truth.ball.p[1], f.ball.z - truth.ball.p[2]));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(100);
    expect(maxErr).toBeLessThan(0.35);
    expect(ns.corrections).toBeLessThan(5);
  });
});
