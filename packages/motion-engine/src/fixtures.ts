import { createRng, vnorm, vscale, type Vec3 } from '@swing/shared';
import type { MotionSample } from './types';

/**
 * Synthetic motion-sensor fixtures. These are MODELS of phone motion, used for deterministic tests and
 * for the developer "simulated controller". They are not recordings of real devices; see
 * docs/MOTION_ENGINE.md for how to record real samples with the diagnostics screen.
 */
export interface FixtureOptions {
  rateHz?: number;
  seed?: number;
  /** Up direction in the device frame while holding the phone (default: phone upright, top up). */
  up?: Vec3;
  noise?: number;
  /** Multiplies the peak angular speed. 1 = comfortable swing (~9 rad/s). */
  intensity?: number;
  durationMs?: number;
  /** Positive => upward linear motion during the swing (topspin/lob), negative => downward (slice). */
  lift?: number;
  hand?: 'right' | 'left';
  startT?: number;
  /** Report rotation in deg/s style magnitudes mistakenly (unit bug simulation). */
  dropGyro?: boolean;
  dropLinear?: boolean;
}

const G = 9.81;

function perpendicular(up: Vec3): Vec3 {
  // Any horizontal axis in the device frame.
  const a = Math.abs(up.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const d = a.x * up.x + a.y * up.y + a.z * up.z;
  return vnorm({ x: a.x - up.x * d, y: a.y - up.y * d, z: a.z - up.z * d });
}

function base(o: FixtureOptions) {
  return {
    rate: o.rateHz ?? 60,
    rng: createRng(o.seed ?? 1),
    up: vnorm(o.up ?? { x: 0, y: 1, z: 0 }),
    noise: o.noise ?? 0.03,
    t0: o.startT ?? 1000,
  };
}

function sample(t: number, up: Vec3, rot: Vec3, lin: Vec3, rng: () => number, noise: number, o: FixtureOptions): MotionSample {
  const n = () => (rng() - 0.5) * 2 * noise;
  const r = { x: rot.x + n(), y: rot.y + n(), z: rot.z + n() };
  const l = { x: lin.x + n() * 3, y: lin.y + n() * 3, z: lin.z + n() * 3 };
  return {
    t,
    rot: o.dropGyro ? null : r,
    acc: o.dropLinear ? null : l,
    accG: { x: l.x + up.x * G, y: l.y + up.y * G, z: l.z + up.z * G },
  };
}

export function stationary(ms: number, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, up, noise, t0 } = base(o);
  const out: MotionSample[] = [];
  for (let i = 0; i < (ms / 1000) * rate; i++) out.push(sample(t0 + (i * 1000) / rate, up, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, rng, noise, o));
  return out;
}

/** Raised-cosine pulse helper (0 at edges, 1 in the middle). */
const bell = (u: number) => (u <= 0 || u >= 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * u));

export type GestureKind = 'forehand' | 'backhand' | 'serve' | 'topspin' | 'slice' | 'volley' | 'lob' | 'drop' | 'smash';

/** A single stroke gesture surrounded by short stationary periods. */
export function gesture(kind: GestureKind, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, noise, t0 } = base(o);
  const overhead = kind === 'serve' || kind === 'smash';
  const up = overhead ? vnorm(o.up ?? { x: 0, y: 0.85, z: 0.5 }) : vnorm(o.up ?? { x: 0, y: 1, z: 0 });
  const hand = o.hand === 'left' ? -1 : 1;
  const intensityDefault = kind === 'volley' ? 0.75 : kind === 'drop' ? 0.45 : kind === 'smash' ? 1.2 : 1;
  const peak = 9 * (o.intensity ?? intensityDefault);
  const dur = o.durationMs ?? (kind === 'volley' ? 170 : kind === 'drop' ? 200 : overhead ? 320 : 280);
  const liftDefault = kind === 'topspin' ? 0.8 : kind === 'slice' ? -0.8 : kind === 'lob' ? 1.6 : kind === 'drop' ? -0.3 : kind === 'smash' ? -0.5 : kind === 'serve' ? -0.2 : 0;
  const lift = o.lift ?? liftDefault;
  const side = kind === 'backhand' ? -1 : 1;
  const horiz = perpendicular(up);
  const pre = 200;
  const post = 250;
  const total = pre + dur + post;
  const out: MotionSample[] = [];
  for (let i = 0; i < (total / 1000) * rate; i++) {
    const t = (i * 1000) / rate;
    const u = (t - pre) / dur;
    const env = bell(u);
    let rot: Vec3;
    if (overhead) {
      // Rotation about a horizontal axis (racket coming over the top), small yaw component.
      rot = { x: horiz.x * peak * env + up.x * peak * 0.15 * env, y: horiz.y * peak * env + up.y * peak * 0.15 * env, z: horiz.z * peak * env + up.z * peak * 0.15 * env };
    } else {
      // Forehand = positive yaw for a right-hander. Tilt component carries some of the lift.
      const yaw = peak * env * side * hand;
      const tilt = peak * 0.22 * env * Math.sign(lift || 0.0001) * Math.min(1, Math.abs(lift));
      rot = { x: up.x * yaw + horiz.x * tilt, y: up.y * yaw + horiz.y * tilt, z: up.z * yaw + horiz.z * tilt };
    }
    // Linear acceleration: forward then braking pulse (no net velocity), plus vertical lift pulse that
    // is positive during the acceleration phase.
    const fwd = Math.sin(2 * Math.PI * Math.min(Math.max(u, 0), 1)) * peak * 1.1;
    const vert = bell(u * 1.5) * lift * 7 - bell(u * 1.5 - 0.5) * lift * 3.5;
    const lin = { x: horiz.x * fwd + up.x * vert, y: horiz.y * fwd + up.y * vert, z: horiz.z * fwd + up.z * vert };
    out.push(sample(t0 + t, up, rot, lin, rng, noise, o));
  }
  return out;
}

export function walking(ms: number, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, up, noise, t0 } = base(o);
  const out: MotionSample[] = [];
  for (let i = 0; i < (ms / 1000) * rate; i++) {
    const t = i / rate;
    const bob = Math.sin(2 * Math.PI * 1.9 * t) * 3.2;
    const sway = Math.sin(2 * Math.PI * 0.95 * t) * 0.7;
    const lin = vscale(up, bob);
    const rot = { x: sway * 0.4, y: sway * 0.5, z: sway * 0.3 };
    out.push(sample(t0 + i * (1000 / rate), up, rot, lin, rng, noise, o));
  }
  return out;
}

export function handling(ms: number, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, up, noise, t0 } = base(o);
  const out: MotionSample[] = [];
  for (let i = 0; i < (ms / 1000) * rate; i++) {
    const t = i / rate;
    const rot = { x: Math.sin(t * 2.1) * 0.9, y: Math.sin(t * 1.3 + 1) * 1.1, z: Math.sin(t * 0.7 + 2) * 0.8 };
    const lin = { x: Math.sin(t * 3) * 0.8, y: Math.sin(t * 2.4) * 0.9, z: Math.cos(t * 2.8) * 0.7 };
    out.push(sample(t0 + i * (1000 / rate), up, rot, lin, rng, noise, o));
  }
  return out;
}

export function shaking(ms: number, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, up, noise, t0 } = base(o);
  const out: MotionSample[] = [];
  const f = 5.5;
  for (let i = 0; i < (ms / 1000) * rate; i++) {
    const t = i / rate;
    const w = Math.sin(2 * Math.PI * f * t) * 11 * (o.intensity ?? 1);
    const rot = vscale(up, w);
    const lin = { x: Math.cos(2 * Math.PI * f * t) * 14, y: 0, z: 0 };
    out.push(sample(t0 + i * (1000 / rate), up, rot, lin, rng, noise, o));
  }
  return out;
}

/** Slowly turning the phone (e.g. switching from portrait to landscape). */
export function rotateDevice(ms: number, o: FixtureOptions = {}): MotionSample[] {
  const { rate, rng, noise, t0 } = base(o);
  const out: MotionSample[] = [];
  const n = (ms / 1000) * rate;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * (Math.PI / 2);
    const up = { x: Math.sin(a), y: Math.cos(a), z: 0 };
    const rot = { x: 0, y: 0, z: (Math.PI / 2) / (ms / 1000) };
    out.push(sample(t0 + i * (1000 / rate), up, rot, { x: 0, y: 0, z: 0 }, rng, noise, o));
  }
  return out;
}

/** Concatenate fixtures, re-timing each so they follow each other with an optional gap. */
export function sequence(parts: MotionSample[][], gapMs = 0, startT = 1000): MotionSample[] {
  const out: MotionSample[] = [];
  let t = startT;
  for (const part of parts) {
    if (!part.length) continue;
    const p0 = part[0]!.t;
    let last = t;
    for (const s of part) {
      last = t + (s.t - p0);
      out.push({ ...s, t: last });
    }
    const step = part.length > 1 ? part[1]!.t - part[0]!.t : 16;
    t = last + step + gapMs;
  }
  return out;
}
