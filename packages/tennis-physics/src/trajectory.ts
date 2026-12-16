import { netHeightAt, type Vec3 } from '@swing/shared';
import { cloneBall, stepBall, type BallState, type PhysicsEvent } from './ball';
import { DEFAULT_PHYSICS, type PhysicsParams, type SurfaceParams } from './params';

export interface TrajectorySample {
  t: number;
  p: Vec3;
  v: Vec3;
}

export interface Prediction {
  samples: TrajectorySample[];
  bounces: { t: number; p: Vec3 }[];
  net: { t: number; p: Vec3; cord: boolean; over: boolean } | null;
  /** Height above the net tape when the ball crossed the net plane (negative = below tape). */
  netClearance: number | null;
}

/** Forward-simulates a copy of the ball. Deterministic: same input => same output. */
export function predict(
  ball: BallState,
  surface: SurfaceParams,
  opts: { maxTime?: number; maxBounces?: number; sampleEvery?: number; prm?: PhysicsParams } = {},
): Prediction {
  const prm = opts.prm ?? DEFAULT_PHYSICS;
  const maxTime = opts.maxTime ?? 4;
  const maxBounces = opts.maxBounces ?? 2;
  const every = opts.sampleEvery ?? 1;
  const b = cloneBall(ball);
  const samples: TrajectorySample[] = [{ t: 0, p: { ...b.p }, v: { ...b.v } }];
  const bounces: { t: number; p: Vec3 }[] = [];
  let net: Prediction['net'] = null;
  let netClearance: number | null = null;
  const ev: PhysicsEvent[] = [];
  let t = 0;
  let i = 0;
  while (t < maxTime) {
    const z0 = b.p.z;
    const y0 = b.p.y;
    const x0 = b.p.x;
    ev.length = 0;
    stepBall(b, surface, prm, t, ev);
    t += prm.dt;
    i++;
    if (netClearance === null && Math.sign(z0) !== Math.sign(b.p.z) && z0 !== 0) {
      const f = z0 / (z0 - b.p.z);
      const x = x0 + (b.p.x - x0) * f;
      const y = y0 + (b.p.y - y0) * f;
      netClearance = y - prm.radius - netHeightAt(x);
    }
    for (const e of ev) {
      if (e.type === 'bounce') bounces.push({ t: e.time, p: e.p });
      else if (!net) {
        net = { t: e.time, p: e.p, cord: e.cord, over: e.over };
        if (netClearance === null) netClearance = e.p.y - netHeightAt(e.p.x) - prm.radius;
      }
    }
    if (i % every === 0) samples.push({ t, p: { ...b.p }, v: { ...b.v } });
    if (bounces.length >= maxBounces) break;
    if (net && !net.over && b.p.y <= prm.radius + 1e-3 && Math.abs(b.v.y) < 0.2) break;
  }
  return { samples, bounces, net, netClearance };
}

/** Ball position at time t (seconds from prediction start), linearly interpolated between samples. */
export function sampleAt(pred: Prediction, t: number): TrajectorySample | null {
  const s = pred.samples;
  if (s.length === 0) return null;
  if (t <= s[0]!.t) return s[0]!;
  for (let i = 1; i < s.length; i++) {
    const b = s[i]!;
    if (b.t >= t) {
      const a = s[i - 1]!;
      const f = (t - a.t) / (b.t - a.t || 1);
      return {
        t,
        p: { x: a.p.x + (b.p.x - a.p.x) * f, y: a.p.y + (b.p.y - a.p.y) * f, z: a.p.z + (b.p.z - a.p.z) * f },
        v: { x: a.v.x + (b.v.x - a.v.x) * f, y: a.v.y + (b.v.y - a.v.y) * f, z: a.v.z + (b.v.z - a.v.z) * f },
      };
    }
  }
  return null;
}

export interface ShotSpec {
  from: Vec3;
  target: { x: number; z: number };
  /** Launch speed in m/s. */
  speed: number;
  /** Rad/s. Positive = topspin, negative = backspin (slice). */
  topspin: number;
  /** Rad/s around the vertical axis. Positive curves the ball toward +x for a ball travelling to -z... (see docs). */
  sidespin: number;
  /** Minimum clearance over the net tape in metres. */
  minNetClearance: number;
  /** If true, prefer the high (lob) branch of the trajectory. */
  lob?: boolean;
}

export interface ShotSolution {
  state: BallState;
  landing: { x: number; z: number } | null;
  netClearance: number | null;
  /** Actual launch speed used (may be reduced to clear the net). */
  speed: number;
  elevation: number;
}

const SOLVER_PRM: PhysicsParams = { ...DEFAULT_PHYSICS, dt: 1 / 120 };

function launch(spec: ShotSpec, dirX: number, dirZ: number, speed: number, elev: number): BallState {
  const c = Math.cos(elev);
  const v = { x: dirX * speed * c, y: speed * Math.sin(elev), z: dirZ * speed * c };
  // Topspin axis = up x d (horizontal, perpendicular to travel).
  const w = { x: dirZ * spec.topspin, y: spec.sidespin, z: -dirX * spec.topspin };
  return { p: { ...spec.from }, v, w };
}

function firstLanding(state: BallState, surface: SurfaceParams): { pred: Prediction; landing: { x: number; z: number } | null } {
  const pred = predict(state, surface, { maxTime: 5, maxBounces: 1, sampleEvery: 1000, prm: SOLVER_PRM });
  const b = pred.bounces[0];
  const landedBeforeNet = pred.net && !pred.net.over;
  return { pred, landing: b && !landedBeforeNet ? { x: b.p.x, z: b.p.z } : null };
}

/**
 * Finds launch conditions that make the simulated ball land on `target`. Uses bisection on the launch
 * elevation (range is monotonic on the low branch), reduces speed until the net is cleared, and corrects
 * the azimuth for lateral drift. The result is a *physical* trajectory: the renderer and the server
 * simulate it with the normal integrator, there is no scripted path.
 */
export function solveShot(spec: ShotSpec, surface: SurfaceParams): ShotSolution {
  let aimX = spec.target.x;
  let aimZ = spec.target.z;
  let speed = spec.speed;
  let best: ShotSolution | null = null;
  for (let azIter = 0; azIter < 3; azIter++) {
    const dx = aimX - spec.from.x;
    const dz = aimZ - spec.from.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const projDist = (l: { x: number; z: number }) => (l.x - spec.from.x) * dirX + (l.z - spec.from.z) * dirZ;
    const desired = (spec.target.x - spec.from.x) * dirX + (spec.target.z - spec.from.z) * dirZ;
    let sol: ShotSolution | null = null;
    for (let speedIter = 0; speedIter < 10; speedIter++) {
      let lo = spec.lob ? 0.35 : -0.25;
      let hi = spec.lob ? 1.05 : 0.62;
      let elev = (lo + hi) / 2;
      let res = firstLanding(launch(spec, dirX, dirZ, speed, elev), surface);
      for (let i = 0; i < 16; i++) {
        elev = (lo + hi) / 2;
        res = firstLanding(launch(spec, dirX, dirZ, speed, elev), surface);
        const d = res.landing ? projDist(res.landing) : -1;
        // On the lob branch range decreases with elevation.
        const tooShort = d < desired;
        if (spec.lob ? !tooShort : tooShort) lo = elev;
        else hi = elev;
      }
      const clearance = res.pred.netClearance;
      sol = { state: launch(spec, dirX, dirZ, speed, elev), landing: res.landing, netClearance: clearance, speed, elevation: elev };
      const ok = clearance !== null && clearance >= spec.minNetClearance && res.landing !== null;
      if (ok) break;
      speed *= 0.93;
      if (speed < 6) break;
    }
    best = sol;
    if (!sol || !sol.landing) break;
    const errX = spec.target.x - sol.landing.x;
    const errZ = spec.target.z - sol.landing.z;
    if (Math.hypot(errX, errZ) < 0.08) break;
    aimX += errX * 0.9;
    aimZ += errZ * 0.9;
  }
  return best!;
}
