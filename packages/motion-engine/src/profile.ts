import type { Handedness } from '@swing/shared';
import type { CalibrationProfile } from './types';

export const PROFILE_BOUNDS = {
  refPeak: { min: 4.5, max: 18 },
  refPeakReduced: { min: 2.6, max: 18 },
  riseMs: { min: 35, max: 160 },
} as const;

export function defaultProfile(hand: Handedness = 'right'): CalibrationProfile {
  return {
    version: 1,
    neutralUp: { x: 0, y: 1, z: 0 },
    noiseOmega: 0.05,
    noiseAcc: 0.15,
    sampleRate: 60,
    forehandSign: hand === 'right' ? 1 : -1,
    refPeak: 9,
    riseMs: 80,
    hasGyro: true,
    quality: 0,
    reducedMovement: false,
  };
}

/** Clamps every calibration parameter so calibration cannot produce an unfair advantage. */
export function boundProfile(p: CalibrationProfile): CalibrationProfile {
  const rp = p.reducedMovement ? PROFILE_BOUNDS.refPeakReduced : PROFILE_BOUNDS.refPeak;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  return {
    ...p,
    refPeak: clamp(p.refPeak, rp.min, rp.max),
    riseMs: clamp(p.riseMs, PROFILE_BOUNDS.riseMs.min, PROFILE_BOUNDS.riseMs.max),
    noiseOmega: clamp(p.noiseOmega, 0.005, 0.6),
    noiseAcc: clamp(p.noiseAcc, 0.01, 2),
    sampleRate: clamp(p.sampleRate, 10, 1000),
    quality: clamp(p.quality, 0, 1),
  };
}
