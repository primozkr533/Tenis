import { COURT, netHeightAt, type Vec3 } from '@swing/shared';
import { DEFAULT_PHYSICS, type PhysicsParams, type SurfaceParams } from './params';

export interface BallState {
  p: Vec3;
  v: Vec3;
  /** Angular velocity in rad/s (world axes). Topspin for a ball travelling toward -z has negative x component. */
  w: Vec3;
}

export type PhysicsEvent =
  | { type: 'bounce'; time: number; p: Vec3; vIn: Vec3 }
  | { type: 'net'; time: number; p: Vec3; cord: boolean; over: boolean };

export const cloneBall = (b: BallState): BallState => ({ p: { ...b.p }, v: { ...b.v }, w: { ...b.w } });

/** Aerodynamic acceleration (drag + Magnus) for the given state. */
export function aeroAccel(b: BallState, prm: PhysicsParams, out: Vec3): Vec3 {
  const { v, w } = b;
  const speed = Math.hypot(v.x, v.y, v.z);
  out.x = 0;
  out.y = -prm.gravity;
  out.z = 0;
  if (speed < 1e-6) return out;
  const area = Math.PI * prm.radius * prm.radius;
  const k = (0.5 * prm.airDensity * area) / prm.mass;
  const wMag = Math.hypot(w.x, w.y, w.z);
  // Spin parameter S = r*omega/v (Cross & Lindsey 2014 style fits).
  const S = (prm.radius * wMag) / speed;
  const cd = prm.dragCoef + 0.12 * Math.min(S, 1);
  const cl = wMag > 1e-6 ? Math.min(prm.maxLiftCoef, 1 / (2 + 1 / Math.max(S, 1e-4))) : 0;
  // Drag opposes velocity.
  out.x += -k * cd * speed * v.x;
  out.y += -k * cd * speed * v.y;
  out.z += -k * cd * speed * v.z;
  if (cl > 0) {
    // Magnus force along (w x v) direction, magnitude k*cl*v^2.
    const cx = w.y * v.z - w.z * v.y;
    const cy = w.z * v.x - w.x * v.z;
    const cz = w.x * v.y - w.y * v.x;
    const cm = Math.hypot(cx, cy, cz);
    if (cm > 1e-9) {
      const f = (k * cl * speed * speed) / cm;
      out.x += cx * f;
      out.y += cy * f;
      out.z += cz * f;
    }
  }
  return out;
}

const tmpA: Vec3 = { x: 0, y: 0, z: 0 };
const tmpB: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Advances the ball by exactly one fixed step using a velocity-Verlet style integrator (two force
 * evaluations), with continuous collision detection against the ground plane and the net plane.
 * The ball is mutated in place; events are pushed into `events`.
 */
export function stepBall(b: BallState, surface: SurfaceParams, prm: PhysicsParams = DEFAULT_PHYSICS, time = 0, events?: PhysicsEvent[]): void {
  const dt = prm.dt;
  const p0x = b.p.x, p0y = b.p.y, p0z = b.p.z;

  // Integrate (midpoint / RK2).
  const a0 = aeroAccel(b, prm, tmpA);
  const mid: BallState = {
    p: b.p,
    v: { x: b.v.x + a0.x * dt * 0.5, y: b.v.y + a0.y * dt * 0.5, z: b.v.z + a0.z * dt * 0.5 },
    w: b.w,
  };
  const a1 = aeroAccel(mid, prm, tmpB);
  b.p.x += mid.v.x * dt;
  b.p.y += mid.v.y * dt;
  b.p.z += mid.v.z * dt;
  b.v.x += a1.x * dt;
  b.v.y += a1.y * dt;
  b.v.z += a1.z * dt;
  const decay = Math.exp(-prm.spinDecay * dt);
  b.w.x *= decay;
  b.w.y *= decay;
  b.w.z *= decay;

  // --- Swept net test: did the ball's leading surface cross the net plane this step? ---
  const r = prm.radius;
  const crossed = (p0z > r && b.p.z <= r) || (p0z < -r && b.p.z >= -r);
  if (crossed) {
    const plane = p0z > 0 ? r : -r;
    const f = (p0z - plane) / (p0z - b.p.z || 1e-9);
    const cx = p0x + (b.p.x - p0x) * f;
    const cy = p0y + (b.p.y - p0y) * f;
    if (Math.abs(cx) <= prm.netHalfSpan && cy > -r) {
      const h = netHeightAt(cx);
      const hitT = time + dt * f;
      if (cy + r * 0.2 < h - r) {
        // Straight into the net cloth: absorb almost everything and drop on the hitter's side.
        const sgn = p0z > 0 ? 1 : -1;
        b.p.x = cx;
        b.p.y = cy;
        b.p.z = sgn * (r + 0.005);
        b.v.z = -b.v.z * prm.netRestitution;
        b.v.x *= 0.3;
        b.v.y = Math.min(b.v.y * 0.3, 0.5);
        b.w.x *= 0.2; b.w.y *= 0.2; b.w.z *= 0.2;
        events?.push({ type: 'net', time: hitT, p: { x: cx, y: cy, z: 0 }, cord: false, over: false });
      } else if (cy - r < h) {
        // Net cord: the ball clips the tape. Higher contact => more likely to roll over.
        const over = cy > h - r * 0.15;
        if (over) {
          b.v.z *= 0.45;
          b.v.y = Math.abs(b.v.y) * 0.4 + 1.2;
          b.v.x *= 0.7;
        } else {
          const sgn = p0z > 0 ? 1 : -1;
          b.p.z = sgn * (r + 0.005);
          b.v.z = -b.v.z * 0.2;
          b.v.y = Math.abs(b.v.y) * 0.3 + 0.8;
        }
        b.w.x *= 0.4; b.w.y *= 0.4; b.w.z *= 0.4;
        events?.push({ type: 'net', time: hitT, p: { x: cx, y: h, z: 0 }, cord: true, over });
      }
    }
  }

  // --- Swept ground test ---
  if (b.p.y < r && b.v.y < 0) {
    const f = p0y > r ? (p0y - r) / (p0y - b.p.y) : 0;
    const vIn = { ...b.v };
    b.p.x = p0x + (b.p.x - p0x) * f;
    b.p.z = p0z + (b.p.z - p0z) * f;
    b.p.y = r;
    bounce(b, surface, prm);
    // Spend the remainder of the step after the bounce.
    const rem = (1 - f) * dt;
    b.p.x += b.v.x * rem;
    b.p.y += b.v.y * rem;
    b.p.z += b.v.z * rem;
    events?.push({ type: 'bounce', time: time + dt * f, p: { x: b.p.x, y: 0, z: b.p.z }, vIn });
  }
  if (b.p.y < r) b.p.y = r;
}

/**
 * Impulse-based bounce (Brody / Cross model): vertical restitution plus Coulomb friction at the contact
 * point, which either keeps sliding for the whole impact or grips and starts rolling.
 */
export function bounce(b: BallState, surface: SurfaceParams, prm: PhysicsParams = DEFAULT_PHYSICS): void {
  const { v, w } = b;
  const r = prm.radius;
  const m = prm.mass;
  const alpha = prm.inertiaFactor;
  const vyIn = v.y;
  if (vyIn >= 0) return;
  // Steeper, faster impacts lose a little more energy (ball deformation).
  const e = Math.max(0.45, surface.restitution - 0.0035 * Math.max(0, -vyIn - 6));
  v.y = -e * vyIn;
  const jn = m * (1 + e) * -vyIn;
  // Contact-point tangential velocity: v_t + w x (-r*y).
  const ux = v.x + r * w.z;
  const uz = v.z - r * w.x;
  const uMag = Math.hypot(ux, uz);
  if (uMag < 1e-9) return;
  const rollFactor = (m * alpha) / (1 + alpha);
  let jx = -ux * rollFactor;
  let jz = -uz * rollFactor;
  const maxJ = surface.friction * jn;
  const jMag = Math.hypot(jx, jz);
  if (jMag > maxJ) {
    jx = (jx / jMag) * maxJ;
    jz = (jz / jMag) * maxJ;
  }
  v.x += jx / m;
  v.z += jz / m;
  const I = alpha * m * r * r;
  // dw = (r_c x J) / I with r_c = (0,-r,0): r_c x J = (-r*jz, 0, r*jx)
  w.x += (-r * jz) / I;
  w.z += (r * jx) / I;
  // Vertical-axis spin is mostly preserved; damp slightly.
  w.y *= 0.9;
}

export function speedKmh(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z) * 3.6;
}

/** True when the given point is outside any reasonable play volume (used as a safety net in simulations). */
export function outOfWorld(p: Vec3): boolean {
  return Math.abs(p.x) > 40 || Math.abs(p.z) > 50 || p.y > 60 || !Number.isFinite(p.x + p.y + p.z);
}

export { COURT };
