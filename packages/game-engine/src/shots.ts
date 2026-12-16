import {
  ASSIST_PROFILE, BALL_SPEED_FACTOR, COURT, clamp, lerp, serviceBoxRect, sideSign,
  type AssistLevel, type BallSpeed, type CourtSide, type Handedness, type ServiceBox, type SpinType, type StrokeType, type SwingInput, type TimingGrade, type Vec3,
} from '@swing/shared';
import { solveShot, type BallState, type SurfaceParams } from '@swing/tennis-physics';
import { rightX } from './frames';
import { GRADE_ERROR, STROKE_SPEED, TIMING_WINDOWS } from './tuning';

export function gradeTiming(dtMs: number, scale: number): TimingGrade | 'miss' {
  const a = Math.abs(dtMs);
  const w = TIMING_WINDOWS;
  if (a <= w.perfect * scale) return 'perfect';
  if (a <= w.good * scale) return 'good';
  if (a <= w.ok * scale) return dtMs < 0 ? 'early' : 'late';
  if (a <= w.max * scale) return dtMs < 0 ? 'tooEarly' : 'tooLate';
  return 'miss';
}

export interface ShotRequest {
  from: Vec3;
  hitterSide: CourtSide;
  hand: Handedness;
  input: Pick<SwingInput, 'side' | 'power' | 'lift' | 'aim' | 'softness' | 'confidence'>;
  planSide: 'forehand' | 'backhand';
  planKind: 'ground' | 'volley' | 'smash';
  timing: TimingGrade;
  timingDt: number;
  timingScale: number;
  assist: AssistLevel;
  ballSpeed: BallSpeed;
  stretch: number;
  incomingSpeed: number;
  speedBonus: number;
  rng: () => number;
}

export interface ShotResult {
  state: BallState;
  stroke: StrokeType;
  spin: SpinType;
  target: { x: number; z: number };
  speedKmh: number;
  /** True when the motion side did not match the ball side and assistance did not correct it. */
  wrongSide: boolean;
}

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Rotates a velocity by elevation/azimuth perturbations (degrees) and scales its magnitude. */
function perturb(v: Vec3, dElevDeg: number, dAzimDeg: number, speedMul: number): Vec3 {
  const h = Math.hypot(v.x, v.z);
  const speed = Math.hypot(h, v.y) * speedMul;
  const elev = Math.atan2(v.y, h) + (dElevDeg * Math.PI) / 180;
  const az = Math.atan2(v.x, v.z) + (dAzimDeg * Math.PI) / 180;
  return { x: Math.sin(az) * Math.cos(elev) * speed, y: Math.sin(elev) * speed, z: Math.cos(az) * Math.cos(elev) * speed };
}

/**
 * Turns a classified swing + game context into an outgoing ball. Context decides the stroke family
 * (a high ball near the net is a smash, a pre-bounce ball near the net a volley); the gesture decides
 * spin, power, direction intent; timing shapes direction (early pulls, late pushes) and precision.
 * Errors are applied as angular perturbations of the solved launch, so the physics decides in/out/net.
 */
export function computeShot(req: ShotRequest, surface: SurfaceParams): ShotResult {
  const ap = ASSIST_PROFILE[req.assist];
  const inp = req.input;
  const hs = req.hand === 'right' ? 1 : -1;

  // ---- Stroke family -----------------------------------------------------------------------------
  let side: 'forehand' | 'backhand' = req.planSide;
  let wrongSide = false;
  if (inp.side === 'forehand' || inp.side === 'backhand') {
    if (inp.side !== req.planSide) {
      if (ap.autoStroke || inp.confidence < 0.45) side = req.planSide;
      else wrongSide = true;
    }
  }
  let stroke: StrokeType = side;
  let spin: SpinType = 'flat';
  if (req.planKind === 'smash') stroke = 'smash';
  else if (req.planKind === 'volley') stroke = 'volley';
  if (stroke === 'forehand' || stroke === 'backhand') {
    if (inp.softness > 0.55 && inp.lift < 0.3) stroke = 'drop';
    else if (inp.lift > 0.72) stroke = 'lob';
  }
  if (inp.lift > 0.22) spin = 'topspin';
  else if (inp.lift < -0.22) spin = 'slice';
  if (stroke === 'drop' || stroke === 'volley') spin = spin === 'topspin' ? 'flat' : 'slice';
  if (stroke === 'lob') spin = 'topspin';
  if (stroke === 'smash') spin = 'flat';

  // ---- Direction ---------------------------------------------------------------------------------
  const contactSign = (side === 'forehand' ? 1 : -1) * hs; // +1: contact on the player's right
  const e = clamp(req.timingDt / (TIMING_WINDOWS.ok * req.timingScale), -1, 1); // -1 early .. +1 late
  let aimLocal = clamp(contactSign * e * 0.85 + inp.aim * 0.55, -1, 1);
  aimLocal *= 1 - ap.aimAssist * 0.3;
  const usable = COURT.singlesHalfWidth - 0.55;
  let lx = aimLocal * usable;

  // ---- Depth & speed -----------------------------------------------------------------------------
  const p = clamp(inp.power, 0, 1);
  let depth: number; // metres from the net into the opponent's court
  let speedRange: [number, number];
  let topspin: number;
  let minClear: number;
  let lob = false;
  switch (stroke) {
    case 'drop':
      depth = lerp(2.0, 3.6, p);
      speedRange = STROKE_SPEED.drop;
      topspin = -190;
      minClear = 0.22;
      lx *= 0.7;
      break;
    case 'lob':
      depth = lerp(9.2, 10.9, p);
      speedRange = STROKE_SPEED.lob;
      topspin = 160;
      minClear = 2.4;
      lob = true;
      break;
    case 'volley':
      depth = lerp(5.5, 9.5, p);
      speedRange = STROKE_SPEED.volley;
      topspin = spin === 'slice' ? -120 : 20;
      minClear = 0.12;
      lx *= 1.08;
      break;
    case 'smash':
      depth = lerp(6.5, 9.8, p);
      speedRange = STROKE_SPEED.smash;
      topspin = 30;
      minClear = 0.1;
      break;
    default: {
      const base = spin === 'topspin' ? STROKE_SPEED.topspin : spin === 'slice' ? STROKE_SPEED.slice : STROKE_SPEED.flat;
      const sideMul = side === 'backhand' ? 0.96 : 1;
      speedRange = [base[0] * sideMul, base[1] * sideMul];
      depth = lerp(7.4, 10.6, p);
      topspin = spin === 'topspin' ? lerp(170, 290, Math.min(1, inp.lift)) : spin === 'slice' ? -lerp(110, 200, Math.min(1, -inp.lift)) : 55;
      minClear = spin === 'topspin' ? 0.55 : spin === 'slice' ? 0.22 : 0.3;
    }
  }
  if (wrongSide) depth -= 1.2;
  let speed = lerp(speedRange[0], speedRange[1], p) * BALL_SPEED_FACTOR[req.ballSpeed] * ap.speedScale * (1 + req.speedBonus);
  // A fast incoming ball returned with good timing carries extra pace (cap +8%).
  if (stroke !== 'drop' && stroke !== 'lob') speed *= 1 + clamp((req.incomingSpeed - 22) / 200, 0, 0.08);
  // Stretched shots are weaker.
  speed *= 1 - req.stretch * 0.15;

  // Target expressed in the hitter's frame: x to the hitter's right, z into the opponent's half.
  const target = { x: lx * rightX(req.hitterSide), z: -sideSign(req.hitterSide) * depth };
  const sol = solveShot({ from: req.from, target, speed, topspin, sidespin: 0, minNetClearance: minClear, lob }, surface);

  // ---- Execution error ---------------------------------------------------------------------------
  const g = GRADE_ERROR[req.timing];
  let k = ap.errorScale * (1 + req.stretch * 0.9) * (wrongSide ? 1.9 : 1) * (p > 0.92 ? 1.25 : 1);
  if (stroke === 'drop') k *= 0.6;
  const dElev = gauss(req.rng) * g.elev * k;
  const dAzim = gauss(req.rng) * g.azim * k;
  const v = perturb(sol.state.v, dElev, dAzim, g.speed);
  const state: BallState = { p: { ...req.from }, v, w: { ...sol.state.w } };
  return { state, stroke, spin, target, speedKmh: Math.hypot(v.x, v.y, v.z) * 3.6, wrongSide };
}

export interface ServeRequest {
  from: Vec3;
  serverSide: CourtSide;
  box: ServiceBox;
  input: Pick<SwingInput, 'power' | 'lift' | 'aim'>;
  timing: TimingGrade;
  assist: AssistLevel;
  ballSpeed: BallSpeed;
  second: boolean;
  rng: () => number;
}

export function computeServe(req: ServeRequest, surface: SurfaceParams): ShotResult {
  const ap = ASSIST_PROFILE[req.assist];
  const rect = serviceBoxRect(req.serverSide, req.box);
  const rx = rightX(req.serverSide);
  // Box edges in the server's local x.
  const l0 = Math.min(rect.xMin * rx, rect.xMax * rx);
  const l1 = Math.max(rect.xMin * rx, rect.xMax * rx);
  const p = clamp(req.input.power, 0, 1);
  const kick = req.second || req.input.lift > 0.4;
  const aimFrac = (clamp(req.input.aim, -1, 1) + 1) / 2;
  const margin = 0.45 + ap.aimAssist * 0.5;
  const lx = lerp(l0 + margin, l1 - margin, aimFrac);
  const depthFromNet = COURT.serviceLineFromNet - (0.55 + (1 - p) * 1.4 + ap.aimAssist * 0.3);
  const target = { x: lx * rx, z: (req.serverSide === 0 ? -1 : 1) * depthFromNet };
  let speed = lerp(STROKE_SPEED.serve[0], STROKE_SPEED.serve[1], p) * BALL_SPEED_FACTOR[req.ballSpeed] * ap.speedScale;
  if (kick) speed *= 0.8;
  const sol = solveShot({ from: req.from, target, speed, topspin: kick ? 260 : 40, sidespin: 0, minNetClearance: kick ? 0.4 : 0.1 }, surface);
  const g = GRADE_ERROR[req.timing];
  const k = ap.errorScale * 1.0 * (kick ? 0.75 : 1) * (p > 0.9 ? 1.3 : 1);
  const v = perturb(sol.state.v, gauss(req.rng) * g.elev * k, gauss(req.rng) * g.azim * 0.6 * k, g.speed);
  return {
    state: { p: { ...req.from }, v, w: { ...sol.state.w } },
    stroke: 'serve',
    spin: kick ? 'topspin' : 'flat',
    target,
    speedKmh: Math.hypot(v.x, v.y, v.z) * 3.6,
    wrongSide: false,
  };
}
