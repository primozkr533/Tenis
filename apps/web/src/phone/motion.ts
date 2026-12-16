import {
  MotionEngine,
  defaultProfile,
  gesture,
  requestMotionPermission,
  startMotionStream,
  stationary,
  type CalibrationProfile,
  type GestureKind,
  type MotionEvent,
  type MotionSample,
  type PermissionOutcome,
} from '@swing/motion-engine';
import type { Handedness } from '@swing/shared';

type Sink = (s: MotionSample) => void;

/**
 * Owns the phone's motion pipeline: sensor stream (or the simulated test source) -> current sink.
 * During calibration the sink is the Calibrator's engine; during play it is the game MotionEngine.
 * Raw samples are processed in memory only and are never stored or uploaded.
 */
export class MotionController {
  engine: MotionEngine;
  private stop: (() => void) | null = null;
  private sink: Sink | null = null;
  sampleCount = 0;
  private rateWindow: number[] = [];
  simulated = false;
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private simQueue: MotionSample[] = [];
  private simUp = { x: 0, y: 1, z: 0 };
  lastSampleAt = 0;
  hand: Handedness = 'right';

  constructor(profile?: CalibrationProfile, sensitivity = 1, reduced = false) {
    this.engine = new MotionEngine(profile ?? defaultProfile(), { sensitivity, reducedMovement: reduced });
    this.sink = (s) => this.engine.push(s);
  }

  /** Must be called from a tap handler (iOS permission prompt). */
  async enable(): Promise<PermissionOutcome> {
    if (this.simulated) return 'granted';
    const r = await requestMotionPermission();
    if (r === 'granted') this.startStream();
    return r;
  }

  startStream(onNoData?: () => void): void {
    if (this.stop) return;
    this.stop = startMotionStream((s) => this.feed(s), onNoData);
  }

  /** Enables the simulated sensor (developer / automated browser tests). Gestures come from fixtures. */
  enableSimulation(): void {
    this.simulated = true;
    if (this.simTimer) return;
    let next = performance.now();
    let n = 0;
    this.simTimer = setInterval(() => {
      const now = performance.now();
      while (this.simQueue.length && this.simQueue[0]!.t <= now) this.feed(this.simQueue.shift()!);
      if (this.simQueue.length) {
        next = now;
        return;
      }
      // Hold still between gestures (tiny sensor noise), 60 Hz.
      while (next <= now) {
        const s = stationary(17, { rateHz: 60, startT: next, up: this.simUp, seed: ++n })[0];
        if (s) this.feed(s);
        next += 1000 / 60;
      }
    }, 16);
  }

  /** Plays a synthetic gesture in real time so that its peak (contact) happens at `contactAt` (performance.now ms). */
  simulateGesture(kind: GestureKind, contactAt?: number, intensity = 1): void {
    if (!this.simulated) this.enableSimulation();
    const g = gesture(kind, { rateHz: 100, startT: 0, intensity, hand: this.hand, up: this.simUp, seed: Math.floor(Math.random() * 1e6) });
    // Peak angular speed marks the contact moment of the fixture.
    let peakT = g[0]?.t ?? 0;
    let peak = -1;
    for (const s of g) {
      const w = s.rot ? Math.hypot(s.rot.x, s.rot.y, s.rot.z) : 0;
      if (w > peak) {
        peak = w;
        peakT = s.t;
      }
    }
    const t0 = (contactAt ?? performance.now() + 250) - peakT;
    const start = Math.max(performance.now() + 5, t0);
    this.simQueue = g.map((s) => ({ ...s, t: s.t + start }));
  }

  private feed(s: MotionSample): void {
    this.sampleCount++;
    this.lastSampleAt = s.t;
    this.rateWindow.push(s.t);
    while (this.rateWindow.length && s.t - this.rateWindow[0]! > 1000) this.rateWindow.shift();
    this.sink?.(s);
  }

  get rate(): number {
    return this.rateWindow.length;
  }

  /** Route samples to another consumer (the calibrator); null restores the game engine. */
  route(sink: Sink | null): void {
    this.sink = sink ?? ((s) => this.engine.push(s));
    if (!sink) this.engine.reset();
  }

  setProfile(p: CalibrationProfile, sensitivity: number, reduced: boolean): void {
    this.engine.setProfile(p);
    this.engine.config = { ...this.engine.config, sensitivity, reducedMovement: reduced };
  }

  on(fn: (e: MotionEvent) => void): () => void {
    return this.engine.on(fn);
  }

  dispose(): void {
    this.stop?.();
    this.stop = null;
    if (this.simTimer) clearInterval(this.simTimer);
  }
}

export const GESTURE_FOR_SIDE: Record<'forehand' | 'backhand' | 'overhead', GestureKind> = {
  forehand: 'forehand',
  backhand: 'backhand',
  overhead: 'serve',
};
