import type { StrokeType, TimingGrade } from '@swing/shared';

/** Base half-widths (ms) of the timing windows; multiplied by assistance and serve factors. */
export const TIMING_WINDOWS = { perfect: 32, good: 72, ok: 130, max: 210 } as const;
export const SERVE_TIMING_SCALE = 1.45;
/** Hard limit for lag compensation: a swing can never be applied further back than this. */
export const MAX_REWIND_MS = 200;
/** Points are committed this long after the referee decides, so a lag-compensated hit can still overrule a miss. */
export const POINT_COMMIT_DELAY_MS = 170;
export const SWING_COOLDOWN_MS = 230;
/** Equal for every character: balanced gameplay. */
export const CONTACT_LATERAL = 0.74;
export const CONTACT_FORWARD = 0.38;

export const PHASE_MS = {
  intro: 3600,
  preServe: 1500,
  preServeFast: 900,
  serveWait: 850,
  tossToIdeal: 740,
  tossMax: 1150,
  pointOver: 2300,
  pointOverFast: 1400,
  changeEnds: 2600,
  feedDelay: 1300,
} as const;

export const GRADE_ERROR: Record<TimingGrade, { elev: number; azim: number; speed: number }> = {
  perfect: { elev: 0.5, azim: 1.0, speed: 1.06 },
  good: { elev: 1.0, azim: 2.1, speed: 1 },
  early: { elev: 1.7, azim: 3.4, speed: 0.93 },
  late: { elev: 1.7, azim: 3.4, speed: 0.93 },
  tooEarly: { elev: 2.8, azim: 5.5, speed: 0.82 },
  tooLate: { elev: 2.8, azim: 5.5, speed: 0.82 },
};

/** Launch speed range in m/s for power 0..1 at normal ball speed. */
export const STROKE_SPEED: Record<StrokeType | 'flat' | 'topspin' | 'slice', [number, number]> = {
  forehand: [21, 35],
  backhand: [20, 33],
  flat: [23, 37],
  topspin: [21, 33],
  slice: [18, 26],
  lob: [15.5, 19],
  drop: [10, 13.5],
  volley: [15, 26],
  smash: [30, 42],
  serve: [24, 53],
};
