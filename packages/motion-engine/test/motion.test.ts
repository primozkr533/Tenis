import { describe, expect, it } from 'vitest';
import {
  Calibrator, MotionEngine, defaultProfile, gesture, handling, rotateDevice, sequence, shaking, stationary, walking,
  boundProfile, analyseNeutral, type MotionEvent, type MotionSample, type SwingDetection,
} from '../src';

function run(samples: MotionSample[], engine = new MotionEngine(defaultProfile('right'))) {
  const events: MotionEvent[] = [];
  engine.on((e) => events.push(e));
  for (const s of samples) engine.push(s);
  const swings = events.filter((e): e is { type: 'swing'; swing: SwingDetection } => e.type === 'swing').map((e) => e.swing);
  return { events, swings, engine };
}

describe('false positive rejection', () => {
  it('ignores a stationary phone', () => {
    expect(run(stationary(3000)).swings).toHaveLength(0);
  });
  it('ignores ordinary handling', () => {
    expect(run(handling(5000)).swings).toHaveLength(0);
  });
  it('ignores walking with the phone', () => {
    expect(run(walking(6000)).swings).toHaveLength(0);
  });
  it('ignores slowly rotating the device', () => {
    expect(run(rotateDevice(1200)).swings).toHaveLength(0);
  });
  it('rejects continuous shaking', () => {
    const r = run(shaking(2000));
    expect(r.swings.length).toBeLessThanOrEqual(1);
    expect(r.events.some((e) => e.type === 'shake')).toBe(true);
  });
});

describe('stroke detection (right-handed)', () => {
  it('detects a forehand with high confidence', () => {
    const { swings } = run(gesture('forehand'));
    expect(swings).toHaveLength(1);
    expect(swings[0]!.side).toBe('forehand');
    expect(swings[0]!.confidence).toBeGreaterThan(0.6);
  });
  it('detects a backhand', () => {
    const { swings } = run(gesture('backhand'));
    expect(swings).toHaveLength(1);
    expect(swings[0]!.side).toBe('backhand');
  });
  it('detects an overhead serve gesture', () => {
    const { swings } = run(gesture('serve'));
    expect(swings).toHaveLength(1);
    expect(swings[0]!.side).toBe('overhead');
  });
  it('estimates contact time near the peak of the gesture', () => {
    const g = gesture('forehand', { rateHz: 100 });
    const { swings } = run(g);
    // Fixture peak is at pre (200 ms) + duration/2 (140 ms) after the first sample.
    const expected = g[0]!.t + 200 + 140;
    expect(Math.abs(swings[0]!.tContact - expected)).toBeLessThan(25);
  });
  it('announces the swing early, before the contact point', () => {
    const { events, swings } = run(gesture('forehand', { rateHz: 100 }));
    const start = events.find((e) => e.type === 'start');
    expect(start).toBeDefined();
    expect(start!.t).toBeLessThan(swings[0]!.tContact);
  });
});

describe('left-handed players', () => {
  it('uses the handedness to map forehand and backhand', () => {
    const eng = () => new MotionEngine(defaultProfile('left'));
    expect(run(gesture('forehand', { hand: 'left' }), eng()).swings[0]!.side).toBe('forehand');
    expect(run(gesture('backhand', { hand: 'left' }), eng()).swings[0]!.side).toBe('backhand');
  });
});

describe('spin intention', () => {
  it('topspin gesture has positive lift, slice negative, flat near zero', () => {
    const top = run(gesture('topspin')).swings[0]!;
    const slice = run(gesture('slice')).swings[0]!;
    const flat = run(gesture('forehand')).swings[0]!;
    expect(top.lift).toBeGreaterThan(0.25);
    expect(slice.lift).toBeLessThan(-0.25);
    expect(Math.abs(flat.lift)).toBeLessThan(0.25);
  });
  it('lob has stronger lift than topspin', () => {
    expect(run(gesture('lob')).swings[0]!.lift).toBeGreaterThan(run(gesture('topspin')).swings[0]!.lift);
  });
});

describe('power curve', () => {
  it('has diminishing returns and does not reward extreme swings', () => {
    const p = (i: number) => run(gesture('forehand', { intensity: i })).swings[0]!.power;
    const comfy = p(1);
    const hard = p(1.8);
    const extreme = p(3.5);
    expect(comfy).toBeGreaterThan(0.7);
    expect(hard - comfy).toBeLessThan(0.2);
    expect(extreme).toBeLessThanOrEqual(hard + 0.02);
  });
  it('a soft short gesture reads as a drop shot intention', () => {
    const d = run(gesture('drop')).swings[0]!;
    expect(d.softness).toBeGreaterThan(0.3);
    expect(d.power).toBeLessThan(0.6);
  });
  it('volley gesture is detected and shorter', () => {
    const v = run(gesture('volley')).swings[0]!;
    const f = run(gesture('forehand')).swings[0]!;
    expect(v.durationMs).toBeLessThan(f.durationMs);
  });
});

describe('robustness', () => {
  it('works at 30, 60, 100 and 200 Hz', () => {
    for (const rateHz of [30, 60, 100, 200]) {
      const { swings } = run(gesture('forehand', { rateHz }));
      expect(swings, `rate ${rateHz}`).toHaveLength(1);
      expect(swings[0]!.side).toBe('forehand');
    }
  });
  it('prevents duplicate detection from one swing (cooldown) but accepts the next real swing', () => {
    const s = sequence([gesture('forehand'), stationary(400), gesture('backhand')]);
    const { swings } = run(s);
    expect(swings.map((x) => x.side)).toEqual(['forehand', 'backhand']);
  });
  it('handles a sensor interruption mid-gesture', () => {
    const g = gesture('forehand', { rateHz: 60 });
    const cut = [...g.slice(0, 16), ...g.slice(16).map((s) => ({ ...s, t: s.t + 600 }))];
    const { events } = run(cut);
    expect(events.some((e) => e.type === 'interrupted')).toBe(true);
  });
  it('survives null fields and garbage values', () => {
    const e = new MotionEngine();
    const bad: MotionSample[] = [
      { t: 1, rot: null, acc: null, accG: null },
      { t: 2, rot: { x: NaN, y: 0, z: 0 }, acc: null, accG: { x: Infinity, y: 0, z: 0 } },
      { t: 2, rot: null, acc: null, accG: null },
    ];
    expect(() => bad.forEach((s) => e.push(s))).not.toThrow();
  });
  it('detects without a gyroscope using acceleration only (low confidence, unknown side)', () => {
    const { swings } = run(gesture('forehand', { dropGyro: true, intensity: 1.2 }), new MotionEngine({ ...defaultProfile('right'), hasGyro: false }));
    expect(swings.length).toBe(1);
    expect(swings[0]!.side).toBe('unknown');
  });
  it('is deterministic for identical input', () => {
    const a = run(gesture('topspin', { seed: 7 })).swings[0]!;
    const b = run(gesture('topspin', { seed: 7 })).swings[0]!;
    expect(a).toEqual(b);
  });
  it('works with an arbitrary grip orientation', () => {
    const up = { x: 0.5, y: 0.2, z: 0.84 };
    const fh = run(sequence([stationary(600, { up }), gesture('forehand', { up })])).swings;
    expect(fh[0]!.side).toBe('forehand');
  });
});

describe('calibration', () => {
  it('neutral hold is accepted when still and refused when moving', () => {
    expect(analyseNeutral(stationary(1500)).ok).toBe(true);
    expect(analyseNeutral(handling(1500)).ok).toBe(false);
  });

  it('learns an inverted sensor convention from the forehand/backhand gestures', () => {
    // Simulate a device whose gravity reading is inverted: the "up" vector points down.
    const up = { x: 0, y: -1, z: 0 };
    const cal = new Calibrator('right');
    cal.setNeutral(stationary(1500, { up }));
    let startT = 1000;
    const collect = (k: 'forehand' | 'backhand') => {
      const evs: SwingDetection[] = [];
      const off = cal.engine.on((e) => e.type === 'swing' && evs.push(e.swing));
      for (const s of gesture(k, { up, startT })) cal.engine.push(s);
      startT += 2000;
      off();
      return evs[0]!;
    };
    cal.addSwing('forehand', collect('forehand'));
    cal.addSwing('backhand', collect('backhand'));
    const prof = cal.result();
    const eng = new MotionEngine(prof);
    expect(run(gesture('forehand', { up }), eng).swings[0]!.side).toBe('forehand');
    expect(prof.quality).toBeGreaterThan(0.5);
  });

  it('bounds calibration so tiny calibration swings cannot inflate power', () => {
    const p = boundProfile({ ...defaultProfile(), refPeak: 0.5 });
    expect(p.refPeak).toBeGreaterThanOrEqual(4.5);
    const reduced = boundProfile({ ...defaultProfile(), refPeak: 0.5, reducedMovement: true });
    expect(reduced.refPeak).toBeGreaterThanOrEqual(2.6);
  });

  it('reduced-movement mode accepts smaller gestures', () => {
    const small = gesture('forehand', { intensity: 0.25 });
    const normal = run(small, new MotionEngine(defaultProfile())).swings.length;
    const reduced = run(small, new MotionEngine({ ...defaultProfile(), refPeak: 3, reducedMovement: true }, { reducedMovement: true })).swings.length;
    expect(normal).toBe(0);
    expect(reduced).toBe(1);
  });
});
