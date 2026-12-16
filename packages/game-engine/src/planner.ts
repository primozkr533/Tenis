import { COURT, sideOfZ, type CourtSide, type Handedness, type Vec3 } from '@swing/shared';
import { predict, type BallState, type SurfaceParams } from '@swing/tennis-physics';
import { forwardZ, rightX } from './frames';
import { CONTACT_FORWARD, CONTACT_LATERAL } from './tuning';

export interface InterceptPlan {
  /** Ideal contact time (sim ms). */
  tc: number;
  contact: Vec3;
  /** Where the body must stand at contact. */
  body: { x: number; z: number };
  side: 'forehand' | 'backhand';
  kind: 'ground' | 'volley' | 'smash';
  reachable: boolean;
  /** 0 comfortable .. 1 barely. */
  stretch: number;
  incomingSpeed: number;
}

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
  side: CourtSide;
  hand: Handedness;
  maxSpeed: number;
  accel: number;
  /** Player currently positioned in the front court and willing to volley. */
  atNet: boolean;
}

/** Time to cover `dist` metres from (near) rest with acceleration limits. */
export function timeToCover(dist: number, vmax: number, accel: number): number {
  const dAcc = (vmax * vmax) / accel; // accelerate + decelerate distance
  if (dist < dAcc) return 2 * Math.sqrt(dist / accel);
  return dist / vmax + vmax / accel;
}

export function bodyForContact(c: { x: number; z: number }, side: CourtSide, hand: Handedness, stroke: 'forehand' | 'backhand', lateral = CONTACT_LATERAL): { x: number; z: number } {
  const rx = rightX(side);
  const fz = forwardZ(side);
  const hs = hand === 'right' ? 1 : -1;
  const s = stroke === 'forehand' ? hs : -hs;
  return { x: c.x - rx * s * lateral, z: c.z - fz * CONTACT_FORWARD };
}

/**
 * Plans how a player intercepts the ball currently in flight towards them. Every candidate contact point
 * comes from the physical trajectory prediction. A candidate is reachable only if the player can run
 * there in the available time with their (equal-for-all) speed and acceleration limits.
 */
export function planIntercept(
  m: Mover,
  ball: BallState,
  now: number,
  surface: SurfaceParams,
  opts: { reaction: number; misread?: number; preferEarly?: number; allowVolley?: boolean },
): InterceptPlan | null {
  const pred = predict(ball, surface, { maxTime: 3.2, maxBounces: 2, sampleEvery: 2 });
  const mySide = m.side;
  const sgn = mySide === 0 ? 1 : -1;
  const firstBounce = pred.bounces[0];
  const secondBounce = pred.bounces[1];
  const incomingSpeed = Math.hypot(ball.v.x, ball.v.y, ball.v.z);
  type Cand = { t: number; p: Vec3; kind: InterceptPlan['kind'] };
  const cands: Cand[] = [];
  const allowVolley = opts.allowVolley ?? m.atNet;
  for (const s of pred.samples) {
    if (s.p.z * sgn < 0.4) continue; // not yet on my side
    if (Math.abs(s.p.z) > COURT.halfLength + 5.5 || Math.abs(s.p.x) > COURT.singlesHalfWidth + 4) continue;
    const bounced = firstBounce ? s.t > firstBounce.t + 0.02 : false;
    const bouncedOnMySide = firstBounce ? sideOfZ(firstBounce.p.z) === mySide : false;
    if (secondBounce && s.t >= secondBounce.t - 0.03) break;
    if (bounced && bouncedOnMySide) {
      if (s.p.y >= 0.28 && s.p.y <= 1.75) cands.push({ t: s.t, p: s.p, kind: 'ground' });
    } else if (!bounced) {
      const nearNet = Math.abs(s.p.z) < 8.5;
      if (allowVolley && nearNet && s.p.y >= 0.35 && s.p.y <= 1.95) cands.push({ t: s.t, p: s.p, kind: 'volley' });
      else if (s.p.y > 2.0 && s.p.y < 3.1 && Math.abs(s.p.z) < 10 && s.v.y < 0) cands.push({ t: s.t, p: s.p, kind: 'smash' });
    }
  }
  if (!cands.length) return null;

  const misread = opts.misread ?? 0;
  type Entry = { c: Cand; body: { x: number; z: number }; side: 'forehand' | 'backhand'; score: number; need: number; avail: number };
  let best: Entry | null = null as Entry | null;
  let fallback: Entry | null = null as Entry | null;
  for (const c of cands) {
    const avail = c.t - opts.reaction;
    for (const side of ['forehand', 'backhand'] as const) {
      const lateral = c.kind === 'volley' ? 0.62 : c.kind === 'smash' ? 0.3 : CONTACT_LATERAL;
      const body = bodyForContact({ x: c.p.x + misread, z: c.p.z }, mySide, m.hand, side, lateral);
      // Keep the body on its own half and within the run-off.
      if (body.z * sgn < 0.8) continue;
      const dist = Math.hypot(body.x - m.x, body.z - m.z);
      const need = timeToCover(dist, m.maxSpeed, m.accel);
      const heightPenalty = c.kind === 'ground' ? Math.abs(c.p.y - 0.95) * 1.4 : c.kind === 'volley' ? Math.abs(c.p.y - 1.1) * 0.8 : 0.2;
      const deepPenalty = Math.max(0, Math.abs(c.p.z) - (COURT.halfLength + 1.5)) * 0.6;
      const sidePenalty = side === 'backhand' ? 0.12 : 0;
      const timePenalty = c.t * (opts.preferEarly ?? 0.15);
      const slack = avail - need;
      const score = heightPenalty + deepPenalty + sidePenalty + timePenalty + (slack < 0.15 ? (0.15 - slack) * 2 : 0);
      const entry = { c, body, side, score, need, avail };
      if (need <= avail) {
        if (!best || score < best.score) best = entry;
      } else if (!fallback || need - avail < fallback.need - fallback.avail) fallback = entry;
    }
  }
  const chosen = best ?? fallback;
  if (!chosen) return null;
  const stretch = Math.min(1, Math.max(0, 1 - (chosen.avail - chosen.need) / 0.6));
  return {
    tc: now + chosen.c.t * 1000,
    contact: { ...chosen.c.p },
    body: chosen.body,
    side: chosen.side,
    kind: chosen.c.kind,
    reachable: !!best,
    stretch,
    incomingSpeed,
  };
}
