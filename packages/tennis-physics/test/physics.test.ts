import { describe, expect, it } from 'vitest';
import { COURT, netHeightAt } from '@swing/shared';
import { DEFAULT_PHYSICS, predict, solveShot, stepBall, bounce, type BallState, speedKmh } from '../src';

const HARD = { restitution: 0.76, friction: 0.55 };
const CLAY = { restitution: 0.81, friction: 0.8 };
const GRASS = { restitution: 0.7, friction: 0.42 };

const drop = (h: number): BallState => ({ p: { x: 0, y: h, z: 5 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 } });

describe('ball flight', () => {
  it('falls under gravity and never tunnels through the court', () => {
    const b = drop(2.54);
    let minY = Infinity;
    for (let i = 0; i < 2000; i++) {
      stepBall(b, HARD);
      minY = Math.min(minY, b.p.y);
    }
    expect(minY).toBeGreaterThanOrEqual(DEFAULT_PHYSICS.radius - 1e-9);
  });

  it('ITF drop test: a ball dropped from 254 cm rebounds to roughly 135-147 cm on a hard court', () => {
    const b = drop(2.54);
    const pred = predict(b, HARD, { maxBounces: 2 });
    const firstBounce = pred.bounces[0]!;
    const after = pred.samples.filter((s) => s.t > firstBounce.t && s.t < (pred.bounces[1]?.t ?? 9));
    const peak = Math.max(...after.map((s) => s.p.y));
    expect(peak).toBeGreaterThan(1.25);
    expect(peak).toBeLessThan(1.55);
  });

  it('drag slows a fast ball noticeably over a court length', () => {
    const b: BallState = { p: { x: 0, y: 2.6, z: 11 }, v: { x: 0, y: 0, z: -50 }, w: { x: 0, y: 0, z: 0 } };
    for (let i = 0; i < 0.45 / DEFAULT_PHYSICS.dt; i++) stepBall(b, HARD);
    expect(speedKmh(b.v)).toBeLessThan(160);
    expect(speedKmh(b.v)).toBeGreaterThan(110);
  });

  it('topspin dips the ball (Magnus) compared with a flat ball', () => {
    const base: BallState = { p: { x: 0, y: 1, z: 11 }, v: { x: 0, y: 4, z: -28 }, w: { x: 0, y: 0, z: 0 } };
    const top: BallState = { p: { ...base.p }, v: { ...base.v }, w: { x: -300, y: 0, z: 0 } };
    const slice: BallState = { p: { ...base.p }, v: { ...base.v }, w: { x: 200, y: 0, z: 0 } };
    const lFlat = predict(base, HARD).bounces[0]!.p.z;
    const lTop = predict(top, HARD).bounces[0]!.p.z;
    const lSlice = predict(slice, HARD).bounces[0]!.p.z;
    // Travelling toward -z: shorter flight = less negative z.
    expect(lTop).toBeGreaterThan(lFlat);
    expect(lSlice).toBeLessThan(lFlat);
  });
});

describe('bounce', () => {
  it('slice bounces lower and slower than topspin', () => {
    const mk = (wx: number): BallState => ({ p: { x: 0, y: 0.0335, z: -5 }, v: { x: 0, y: -7, z: -20 }, w: { x: wx, y: 0, z: 0 } });
    const top = mk(-250);
    const slice = mk(250);
    bounce(top, HARD);
    bounce(slice, HARD);
    expect(Math.abs(top.v.z)).toBeGreaterThan(Math.abs(slice.v.z));
  });

  it('clay keeps the ball higher and slower than grass', () => {
    const mk = (): BallState => ({ p: { x: 0, y: 0.0335, z: -5 }, v: { x: 0, y: -6, z: -22 }, w: { x: 0, y: 0, z: 0 } });
    const c = mk();
    const g = mk();
    bounce(c, CLAY);
    bounce(g, GRASS);
    expect(c.v.y).toBeGreaterThan(g.v.y);
    expect(Math.abs(c.v.z)).toBeLessThan(Math.abs(g.v.z));
  });
});

describe('net', () => {
  it('a low fast ball hits the net and stays on the hitter side', () => {
    const b: BallState = { p: { x: 0, y: 0.5, z: 8 }, v: { x: 0, y: 0, z: -40 }, w: { x: 0, y: 0, z: 0 } };
    const pred = predict(b, HARD);
    expect(pred.net).not.toBeNull();
    expect(pred.net!.cord).toBe(false);
    const last = pred.samples.at(-1)!;
    expect(last.p.z).toBeGreaterThan(0);
  });

  it('never passes through the net cloth at any speed (swept test)', () => {
    for (let speed = 20; speed <= 75; speed += 5) {
      const b: BallState = { p: { x: 1, y: 0.6, z: 3 }, v: { x: 0, y: 0, z: -speed }, w: { x: 0, y: 0, z: 0 } };
      const pred = predict(b, HARD, { maxTime: 1 });
      expect(pred.samples.every((s) => s.p.z > 0)).toBe(true);
    }
  });

  it('net height is 0.914 at the centre and 1.07 at the posts', () => {
    expect(netHeightAt(0)).toBeCloseTo(0.914, 3);
    expect(netHeightAt(COURT.netPostX)).toBeCloseTo(1.07, 3);
  });
});

describe('shot solver', () => {
  it('lands a baseline rally ball close to its target and clears the net', () => {
    const sol = solveShot(
      { from: { x: 0.5, y: 1, z: 11.5 }, target: { x: -2.5, z: -9 }, speed: 30, topspin: 200, sidespin: 0, minNetClearance: 0.3 },
      HARD,
    );
    expect(sol.landing).not.toBeNull();
    expect(Math.hypot(sol.landing!.x + 2.5, sol.landing!.z + 9)).toBeLessThan(0.3);
    expect(sol.netClearance!).toBeGreaterThan(0.3);
  });

  it('solves a lob with a high trajectory', () => {
    const sol = solveShot(
      { from: { x: 0, y: 1, z: 10 }, target: { x: 0, z: -10.5 }, speed: 18, topspin: 150, sidespin: 0, minNetClearance: 2, lob: true },
      HARD,
    );
    const pred = predict(sol.state, HARD, { maxBounces: 1 });
    const peak = Math.max(...pred.samples.map((s) => s.p.y));
    expect(peak).toBeGreaterThan(5);
    expect(Math.abs(sol.landing!.z + 10.5)).toBeLessThan(0.5);
  });

  it('is deterministic', () => {
    const spec = { from: { x: 0, y: 1, z: 11 }, target: { x: 3, z: -8 }, speed: 32, topspin: 120, sidespin: 0, minNetClearance: 0.3 };
    const a = solveShot(spec, HARD);
    const b = solveShot(spec, HARD);
    expect(a.state).toEqual(b.state);
  });
});
