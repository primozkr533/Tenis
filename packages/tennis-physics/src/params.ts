/**
 * All tunable physical constants live here. Values are SI units and close to measured tennis-ball data
 * (ITF ball: 56–59.4 g, 6.54–6.86 cm diameter). Arcade tuning multiplies a few of them.
 */
export interface PhysicsParams {
  gravity: number;
  radius: number;
  mass: number;
  airDensity: number;
  /** Base aerodynamic drag coefficient (non-spinning ball, fuzzy felt). */
  dragCoef: number;
  /** Upper bound for the Magnus lift coefficient. */
  maxLiftCoef: number;
  /** Fraction of spin lost per second in flight. */
  spinDecay: number;
  /** Moment of inertia factor: I = inertiaFactor * m * r^2 (hollow rubber shell ~0.55). */
  inertiaFactor: number;
  /** Fixed simulation step in seconds. */
  dt: number;
  /** Net: how much normal velocity survives a hit into the cloth. */
  netRestitution: number;
  /** Lateral extent of the net from the centre line. */
  netHalfSpan: number;
}

export const DEFAULT_PHYSICS: PhysicsParams = {
  gravity: 9.81,
  radius: 0.0335,
  mass: 0.0577,
  airDensity: 1.21,
  dragCoef: 0.55,
  maxLiftCoef: 0.32,
  spinDecay: 0.04,
  inertiaFactor: 0.55,
  dt: 1 / 240,
  netRestitution: 0.12,
  netHalfSpan: 5.5,
};

export interface SurfaceParams {
  restitution: number;
  friction: number;
}
