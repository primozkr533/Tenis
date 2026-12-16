import type { SwingInput, Vec3 } from '@swing/shared';

/** One raw sensor reading, already converted to SI units (m/s^2, rad/s) in the DEVICE frame. */
export interface MotionSample {
  /** Monotonic timestamp in milliseconds. */
  t: number;
  /** Linear acceleration without gravity, if the platform provides it. */
  acc: Vec3 | null;
  /** Acceleration including gravity (points "up" when at rest), if available. */
  accG: Vec3 | null;
  /** Angular velocity in rad/s around device x, y, z, if a gyroscope is available. */
  rot: Vec3 | null;
}

export interface CalibrationProfile {
  version: 1;
  /** Gravity (up) direction in the device frame while holding the neutral grip. */
  neutralUp: Vec3;
  noiseOmega: number;
  noiseAcc: number;
  sampleRate: number;
  /** +1 if a forehand produces positive rotation about the up axis, otherwise -1. */
  forehandSign: 1 | -1;
  /** Typical peak angular speed of a comfortable swing (rad/s). Bounded. */
  refPeak: number;
  /** Typical time from gesture start to peak (ms). Bounded. */
  riseMs: number;
  hasGyro: boolean;
  quality: number;
  reducedMovement: boolean;
}

export interface MotionConfig {
  /** User sensitivity 0.5 (needs bigger gestures) .. 1.5 (small gestures are enough). */
  sensitivity: number;
  reducedMovement: boolean;
  cooldownMs: number;
  maxGestureMs: number;
  minGestureMs: number;
}

export const DEFAULT_MOTION_CONFIG: MotionConfig = {
  sensitivity: 1,
  reducedMovement: false,
  cooldownMs: 260,
  maxGestureMs: 900,
  minGestureMs: 45,
};

export type RejectReason = 'tooShort' | 'tooLong' | 'weak' | 'shake' | 'cooldown' | 'interrupted' | 'ambiguous';

export interface SwingDetection extends SwingInput {
  /** Diagnostics */
  peakOmega: number;
  peakAcc: number;
  durationMs: number;
  yawTotal: number;
  tiltTotal: number;
  liftVel: number;
  overhead: boolean;
  excessive: boolean;
}

export interface ProcessedSample {
  t: number;
  omega: number;
  yawRate: number;
  tiltRate: number;
  accLin: number;
  accUp: number;
  energy: number;
  up: Vec3;
}

export type MotionEvent =
  | { type: 'start'; t: number; predictedContact: number; side: SwingInput['side'] }
  | { type: 'swing'; swing: SwingDetection }
  | { type: 'reject'; t: number; reason: RejectReason; peak: number }
  | { type: 'shake'; t: number }
  | { type: 'interrupted'; t: number; gapMs: number };
