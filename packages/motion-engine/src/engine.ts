import { clamp, vdot, vlen, vnorm, vscale, vsub, type Vec3 } from '@swing/shared';
import { boundProfile, defaultProfile } from './profile';
import {
  DEFAULT_MOTION_CONFIG,
  type CalibrationProfile,
  type MotionConfig,
  type MotionEvent,
  type MotionSample,
  type ProcessedSample,
  type SwingDetection,
} from './types';

const G = 9.81;
const GAP_MS = 220;
const BUFFER_MS = 2500;

interface Active {
  tStart: number;
  tPeak: number;
  peak: number;
  peakAcc: number;
  samples: ProcessedSample[];
  /** device "y" axis (phone top) dotted with up at gesture start: >0.55 means phone raised. */
  topUpAtStart: number;
  startSent: boolean;
  belowSince: number | null;
}

/**
 * Real-time smartphone stroke detector.
 *
 * Pipeline per sample: unit/field normalisation -> gravity estimate (low-pass, frozen during fast motion)
 * -> rotation about the vertical axis ("yaw", the main racket-swing signal) and about horizontal axes
 * ("tilt", serve/smash) -> energy envelope -> gesture state machine (start, peak = estimated contact,
 * follow-through, completion) -> classification and bounded power/lift/aim curves.
 *
 * The engine never double-integrates acceleration into positions. The only integration is a short
 * (< 0.5 s) vertical velocity estimate used to distinguish topspin/lob from slice/drop intention.
 */
export class MotionEngine {
  profile: CalibrationProfile;
  config: MotionConfig;
  private buf: ProcessedSample[] = [];
  private lastT: number | null = null;
  private up: Vec3 = { x: 0, y: 1, z: 0 };
  private gravity: Vec3 | null = null;
  private rateEma = 0;
  private active: Active | null = null;
  private cooldownUntil = 0;
  private shakeUntil = 0;
  private seq = 0;
  private yawSignFlips: number[] = [];
  private lastYawSign = 0;
  private listeners: ((e: MotionEvent) => void)[] = [];
  private lastTopUp = 0;
  /** Optional diagnostic hook for every processed sample. */
  onSample: ((s: ProcessedSample) => void) | null = null;

  constructor(profile?: CalibrationProfile, config?: Partial<MotionConfig>) {
    this.profile = boundProfile(profile ?? defaultProfile());
    this.config = { ...DEFAULT_MOTION_CONFIG, ...config };
    this.up = { ...this.profile.neutralUp };
  }

  on(fn: (e: MotionEvent) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  private emit(e: MotionEvent): void {
    for (const l of this.listeners) l(e);
  }

  setProfile(p: CalibrationProfile): void {
    this.profile = boundProfile(p);
  }

  get sampleRate(): number {
    return this.rateEma;
  }
  get currentUp(): Vec3 {
    return this.up;
  }
  get buffer(): readonly ProcessedSample[] {
    return this.buf;
  }

  /** Start threshold on angular speed (rad/s). Scales with sensitivity and the calibrated swing size. */
  get startThreshold(): number {
    const sens = clamp(this.config.sensitivity, 0.5, 1.5);
    const base = this.config.reducedMovement || this.profile.reducedMovement ? 1.3 : 2.1;
    const fromProfile = this.profile.refPeak * 0.24;
    return Math.max(base, Math.min(fromProfile, 3.6), this.profile.noiseOmega * 8) / sens;
  }

  reset(): void {
    this.active = null;
    this.buf = [];
    this.lastT = null;
    this.yawSignFlips = [];
  }

  push(raw: MotionSample): void {
    const t = raw.t;
    if (this.lastT !== null) {
      const dt = t - this.lastT;
      if (dt <= 0) return; // duplicate or out-of-order sample
      if (dt > GAP_MS) {
        // Sensor interruption / backgrounding: drop any half-finished gesture.
        if (this.active) this.emit({ type: 'reject', t, reason: 'interrupted', peak: this.active.peak });
        this.active = null;
        this.emit({ type: 'interrupted', t, gapMs: dt });
      } else {
        const inst = 1000 / dt;
        this.rateEma = this.rateEma === 0 ? inst : this.rateEma * 0.95 + inst * 0.05;
      }
    }
    const dtS = this.lastT === null ? 1 / 60 : clamp((t - this.lastT) / 1000, 0.001, 0.1);
    this.lastT = t;

    const rot = sanitize(raw.rot);
    const accG = sanitize(raw.accG);
    let acc = sanitize(raw.acc);
    const omegaMag = rot ? vlen(rot) : 0;

    // Gravity estimate: low-pass of accG while the phone is not swinging.
    if (accG) {
      const quiet = omegaMag < 1.2 && Math.abs(vlen(accG) - G) < 2.5;
      if (!this.gravity) this.gravity = { ...accG };
      else if (quiet) {
        const a = 1 - Math.exp(-dtS / 0.35);
        this.gravity = {
          x: this.gravity.x + (accG.x - this.gravity.x) * a,
          y: this.gravity.y + (accG.y - this.gravity.y) * a,
          z: this.gravity.z + (accG.z - this.gravity.z) * a,
        };
      }
      if (vlen(this.gravity) > 3) this.up = vnorm(this.gravity);
      if (!acc) acc = vsub(accG, vscale(this.up, G));
    }
    const lin = acc ?? { x: 0, y: 0, z: 0 };
    const accUp = vdot(lin, this.up);
    const accLin = vlen(lin);
    let yawRate = 0;
    let tiltRate = 0;
    if (rot) {
      yawRate = vdot(rot, this.up);
      tiltRate = Math.sqrt(Math.max(0, omegaMag * omegaMag - yawRate * yawRate));
    }
    // Energy envelope in rad/s units. Without a gyroscope we fall back to linear acceleration.
    const energy = rot ? omegaMag : accLin / 3;
    const s: ProcessedSample = { t, omega: omegaMag, yawRate, tiltRate, accLin, accUp, energy, up: this.up };
    this.buf.push(s);
    while (this.buf.length > 2 && this.buf[0]!.t < t - BUFFER_MS) this.buf.shift();
    this.lastTopUp = this.up.y; // device y-axis (top of the phone) dotted with up
    this.onSample?.(s);

    this.trackShake(s);
    this.detect(s);
  }

  private trackShake(s: ProcessedSample): void {
    const thr = this.startThreshold * 0.7;
    const sign = s.yawRate > thr ? 1 : s.yawRate < -thr ? -1 : 0;
    if (sign !== 0 && sign !== this.lastYawSign) {
      if (this.lastYawSign !== 0) this.yawSignFlips.push(s.t);
      this.lastYawSign = sign;
    }
    while (this.yawSignFlips.length && this.yawSignFlips[0]! < s.t - 1000) this.yawSignFlips.shift();
    if (this.yawSignFlips.length >= 4) {
      if (s.t > this.shakeUntil) this.emit({ type: 'shake', t: s.t });
      this.shakeUntil = s.t + 650;
      if (this.active) {
        this.emit({ type: 'reject', t: s.t, reason: 'shake', peak: this.active.peak });
        this.active = null;
        this.cooldownUntil = s.t + this.config.cooldownMs;
      }
    }
  }

  private detect(s: ProcessedSample): void {
    const thr = this.startThreshold;
    const a = this.active;
    if (!a) {
      if (s.energy < thr) return;
      if (s.t < this.cooldownUntil || s.t < this.shakeUntil) return;
      // Require the previous sample to be rising as well (one-sample spikes are noise).
      const prev = this.buf[this.buf.length - 2];
      if (prev && prev.energy < thr * 0.35 && s.energy < thr * 1.6) return;
      this.active = {
        tStart: prev && prev.energy > thr * 0.5 ? prev.t : s.t,
        tPeak: s.t,
        peak: s.energy,
        peakAcc: s.accLin,
        samples: prev ? [prev, s] : [s],
        topUpAtStart: this.lastTopUp,
        startSent: false,
        belowSince: null,
      };
      return;
    }
    a.samples.push(s);
    if (s.energy > a.peak) {
      a.peak = s.energy;
      a.tPeak = s.t;
    }
    a.peakAcc = Math.max(a.peakAcc, s.accLin);
    const elapsed = s.t - a.tStart;

    // Early feedback: once the gesture is clearly a swing (two strong samples), announce it with a predicted contact time.
    if (!a.startSent && a.samples.length >= 2 && a.peak > thr * 1.25) {
      a.startSent = true;
      const yaw = a.samples.reduce((acc, x) => acc + x.yawRate, 0);
      const tilt = a.samples.reduce((acc, x) => acc + x.tiltRate, 0);
      const side = a.topUpAtStart > 0.55 && tilt > Math.abs(yaw) ? 'overhead' : yaw * this.profile.forehandSign >= 0 ? 'forehand' : 'backhand';
      this.emit({ type: 'start', t: s.t, predictedContact: Math.max(s.t, a.tStart + this.profile.riseMs), side });
    }

    if (elapsed > this.config.maxGestureMs) {
      this.emit({ type: 'reject', t: s.t, reason: 'tooLong', peak: a.peak });
      this.finish(s.t);
      return;
    }
    // Peak passed: energy has fallen well below the peak.
    const fallen = s.energy < a.peak * 0.5 && s.t - a.tPeak >= 20;
    const ended = s.energy < thr * 0.45;
    if (fallen || ended) {
      if (a.belowSince === null) a.belowSince = s.t;
      this.complete(a, s.t);
    }
  }

  private finish(t: number): void {
    this.active = null;
    this.cooldownUntil = t + this.config.cooldownMs;
  }

  private complete(a: Active, t: number): void {
    const thr = this.startThreshold;
    const duration = a.tPeak - a.tStart + 40;
    this.finish(t);
    if (t < this.shakeUntil) {
      this.emit({ type: 'reject', t, reason: 'shake', peak: a.peak });
      return;
    }
    if (a.tPeak - a.tStart < this.config.minGestureMs && a.samples.length < 3 && a.peak < thr * 2) {
      this.emit({ type: 'reject', t, reason: 'tooShort', peak: a.peak });
      return;
    }
    if (a.peak < thr * 1.2) {
      this.emit({ type: 'reject', t, reason: 'weak', peak: a.peak });
      return;
    }
    const swing = this.classify(a, duration);
    if (!swing) {
      this.emit({ type: 'reject', t, reason: 'ambiguous', peak: a.peak });
      return;
    }
    this.emit({ type: 'swing', swing });
  }

  private classify(a: Active, durationMs: number): SwingDetection | null {
    let yaw = 0;
    let tilt = 0;
    let liftVel = 0;
    let yawBefore = 0;
    let yawAfter = 0;
    for (let i = 1; i < a.samples.length; i++) {
      const s = a.samples[i]!;
      const dt = Math.min(0.05, (s.t - a.samples[i - 1]!.t) / 1000);
      yaw += s.yawRate * dt;
      tilt += s.tiltRate * dt;
      if (s.t <= a.tPeak + 30) liftVel += s.accUp * dt;
      if (s.t <= a.tPeak) yawBefore += Math.abs(s.yawRate) * dt;
      else yawAfter += Math.abs(s.yawRate) * dt;
    }
    const prof = this.profile;
    const hasGyro = prof.hasGyro && a.samples.some((s) => s.omega > 0);
    const raised = a.topUpAtStart > 0.55;
    const overhead = hasGyro ? raised && tilt > Math.abs(yaw) * 1.15 : raised && liftVel < -0.4;
    let side: SwingDetection['side'];
    let dominance: number;
    if (overhead) {
      side = 'overhead';
      dominance = clamp(tilt / (Math.abs(yaw) + tilt + 1e-6), 0, 1);
    } else if (hasGyro) {
      side = yaw * prof.forehandSign >= 0 ? 'forehand' : 'backhand';
      dominance = clamp(Math.abs(yaw) / (Math.abs(yaw) + tilt * 0.6 + 1e-6), 0, 1);
    } else {
      // Accelerometer-only phones: no reliable left/right information.
      side = 'unknown';
      dominance = 0.35;
    }
    const x = a.peak / prof.refPeak;
    // Bounded, diminishing returns: comfortable swing (x~1) already gives ~80% power.
    let power = 1 - Math.exp(-1.65 * x);
    const excessive = x > 2.6;
    if (excessive) power -= Math.min(0.2, (x - 2.6) * 0.08); // uncontrolled swings are not rewarded
    power = clamp(power, 0.12, 1);
    const lift = clamp(liftVel / 1.4 + (overhead ? 0 : 0), -1, 1);
    const softness = clamp((0.6 - x) / 0.35, 0, 1) * clamp((200 - durationMs) / 120 + 0.4, 0, 1);
    const follow = yawBefore > 1e-3 ? yawAfter / yawBefore : 1;
    const aim = clamp((follow - 0.8) * 0.6, -0.6, 0.6) * (side === 'backhand' ? -1 : 1);
    const strength = clamp((a.peak / this.startThreshold - 1.2) / 1.5, 0, 1);
    const confidence = clamp(dominance * 0.7 + strength * 0.3, 0, 1);
    if (confidence < 0.2) return null;
    return {
      seq: ++this.seq,
      tStart: a.tStart,
      tContact: a.tPeak,
      side,
      power,
      lift,
      aim,
      softness,
      confidence,
      source: 'motion',
      peakOmega: a.peak,
      peakAcc: a.peakAcc,
      durationMs,
      yawTotal: yaw,
      tiltTotal: tilt,
      liftVel,
      overhead,
      excessive,
    };
  }
}

function sanitize(v: Vec3 | null | undefined): Vec3 | null {
  if (!v) return null;
  const x = Number(v.x);
  const y = Number(v.y);
  const z = Number(v.z);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  // Clip obviously broken readings (sensor saturation or garbage): 16 g / 40 rad/s.
  const lim = 160;
  return { x: clamp(x, -lim, lim), y: clamp(y, -lim, lim), z: clamp(z, -lim, lim) };
}
