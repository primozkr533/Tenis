import { clamp, vlen, vnorm, type Handedness, type Vec3 } from '@swing/shared';
import { MotionEngine } from './engine';
import { boundProfile, defaultProfile } from './profile';
import type { CalibrationProfile, MotionSample, SwingDetection } from './types';

export type CalibrationStep = 'neutral' | 'forehand' | 'backhand' | 'serve';

export interface NeutralResult {
  ok: boolean;
  reason?: 'moving' | 'noSensor' | 'tooFewSamples';
  up: Vec3;
  noiseOmega: number;
  noiseAcc: number;
  sampleRate: number;
  hasGyro: boolean;
}

/** Evaluates ~1.5 s of samples while the player holds the phone still in the neutral racket grip. */
export function analyseNeutral(samples: MotionSample[]): NeutralResult {
  const fallback = { up: { x: 0, y: 1, z: 0 }, noiseOmega: 0.05, noiseAcc: 0.15, sampleRate: 60, hasGyro: false };
  if (samples.length < 8) return { ok: false, reason: 'tooFewSamples', ...fallback };
  const withG = samples.filter((s) => s.accG || s.acc);
  if (withG.length === 0) return { ok: false, reason: 'noSensor', ...fallback };
  const hasGyro = samples.some((s) => s.rot !== null);
  let gx = 0, gy = 0, gz = 0, n = 0;
  for (const s of samples) if (s.accG) {
    gx += s.accG.x; gy += s.accG.y; gz += s.accG.z; n++;
  }
  const up = n > 0 ? vnorm({ x: gx / n, y: gy / n, z: gz / n }) : { x: 0, y: 1, z: 0 };
  const omegas = samples.map((s) => (s.rot ? vlen(s.rot) : 0));
  const accs = samples.map((s) => (s.acc ? vlen(s.acc) : s.accG ? Math.abs(vlen(s.accG) - 9.81) : 0));
  const rms = (a: number[]) => Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length);
  const noiseOmega = rms(omegas);
  const noiseAcc = rms(accs);
  const span = samples[samples.length - 1]!.t - samples[0]!.t;
  const sampleRate = span > 0 ? ((samples.length - 1) * 1000) / span : 60;
  const moving = noiseOmega > 0.45 || noiseAcc > 1.6;
  return { ok: !moving, reason: moving ? 'moving' : undefined, up, noiseOmega, noiseAcc, sampleRate, hasGyro } as NeutralResult;
}

/**
 * Guided calibration: neutral hold, comfortable forehand, comfortable backhand, short serve.
 * It learns which rotation direction is a forehand (covers left-handed players, grips and odd sensor
 * conventions), the player's comfortable swing size and the start-to-contact time. Every value is
 * clamped by `boundProfile` so calibration can never create an unfair advantage.
 */
export class Calibrator {
  private neutral: NeutralResult | null = null;
  private swings: Record<'forehand' | 'backhand' | 'serve', SwingDetection[]> = { forehand: [], backhand: [], serve: [] };
  readonly engine: MotionEngine;

  constructor(private hand: Handedness, private reducedMovement = false, sensitivity = 1) {
    // A permissive engine: the default profile with a lowered reference so that small gestures register.
    const p = defaultProfile(hand);
    p.refPeak = 6;
    p.reducedMovement = reducedMovement;
    this.engine = new MotionEngine(p, { sensitivity, reducedMovement });
  }

  setNeutral(samples: MotionSample[]): NeutralResult {
    this.neutral = analyseNeutral(samples);
    if (this.neutral.ok) {
      this.engine.setProfile({ ...this.engine.profile, neutralUp: this.neutral.up, noiseOmega: this.neutral.noiseOmega, hasGyro: this.neutral.hasGyro });
    }
    return this.neutral;
  }

  addSwing(step: 'forehand' | 'backhand' | 'serve', s: SwingDetection): { accepted: boolean; count: number } {
    this.swings[step].push(s);
    return { accepted: true, count: this.swings[step].length };
  }

  count(step: 'forehand' | 'backhand' | 'serve'): number {
    return this.swings[step].length;
  }

  result(): CalibrationProfile {
    const p = defaultProfile(this.hand);
    p.reducedMovement = this.reducedMovement;
    if (this.neutral) {
      p.neutralUp = this.neutral.up;
      p.noiseOmega = this.neutral.noiseOmega;
      p.noiseAcc = this.neutral.noiseAcc;
      p.sampleRate = this.neutral.sampleRate;
      p.hasGyro = this.neutral.hasGyro;
    }
    const fh = this.swings.forehand;
    const bh = this.swings.backhand;
    // Learn the forehand rotation sign from the recorded gestures: forehand yaw should be opposite to backhand yaw.
    const fhYaw = median(fh.map((s) => s.yawTotal));
    const bhYaw = median(bh.map((s) => s.yawTotal));
    let qualityDirection = 0.5;
    if (fh.length && bh.length && Math.sign(fhYaw) !== Math.sign(bhYaw) && fhYaw !== 0) {
      p.forehandSign = fhYaw > 0 ? 1 : -1;
      qualityDirection = 1;
    } else if (fh.length && fhYaw !== 0) {
      p.forehandSign = fhYaw > 0 ? 1 : -1;
      qualityDirection = 0.6;
    }
    const peaks = [...fh, ...bh].map((s) => s.peakOmega);
    if (peaks.length) p.refPeak = median(peaks);
    const rises = [...fh, ...bh, ...this.swings.serve].map((s) => s.tContact - s.tStart);
    if (rises.length) p.riseMs = median(rises);
    const consistency = peaks.length > 1 ? 1 - clamp(stdev(peaks) / (mean(peaks) || 1), 0, 1) : 0.5;
    const coverage = (Math.min(fh.length, 2) + Math.min(bh.length, 2) + Math.min(this.swings.serve.length, 1)) / 5;
    p.quality = clamp((this.neutral?.ok ? 0.25 : 0) + qualityDirection * 0.35 + consistency * 0.15 + coverage * 0.25, 0, 1);
    return boundProfile(p);
  }
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const stdev = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
export function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
