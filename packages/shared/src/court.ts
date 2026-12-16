/**
 * World coordinate system (metres, right-handed, Y up):
 *  - Origin at the centre of the net on the ground.
 *  - X runs across the court (sideline to sideline).
 *  - Z runs along the court. Side 0 ("near end" at match start) is z > 0, side 1 is z < 0.
 * All dimensions follow ITF rules for a singles match.
 */
export const COURT = {
  length: 23.77,
  halfLength: 11.885,
  singlesWidth: 8.23,
  singlesHalfWidth: 4.115,
  doublesHalfWidth: 5.485,
  serviceLineFromNet: 6.4,
  netHeightCenter: 0.914,
  netHeightPost: 1.07,
  /** Singles sticks sit 0.914 m outside the singles sideline. */
  netPostX: 4.115 + 0.914,
  lineWidth: 0.05,
  runoffBehind: 6.4,
  runoffSide: 3.66,
} as const;

/** Net height (top of the band) at lateral position x. */
export function netHeightAt(x: number): number {
  const ax = Math.min(Math.abs(x), COURT.netPostX);
  // The real net sags in a catenary; a quadratic is visually and physically adequate.
  const t = ax / COURT.netPostX;
  return COURT.netHeightCenter + (COURT.netHeightPost - COURT.netHeightCenter) * t * t;
}

export type CourtSide = 0 | 1;
/** +1 for side 0 (z > 0), -1 for side 1 (z < 0). */
export const sideSign = (side: CourtSide): 1 | -1 => (side === 0 ? 1 : -1);
export const sideOfZ = (z: number): CourtSide => (z >= 0 ? 0 : 1);

export type ServiceBox = 'deuce' | 'ad';

/**
 * Returns the rectangle of the service box the server must hit into.
 * `serverSide` is the end the server stands on, `box` is deuce (right side from server's view) or ad.
 */
export function serviceBoxRect(serverSide: CourtSide, box: ServiceBox): { xMin: number; xMax: number; zMin: number; zMax: number } {
  const receiverSign = -sideSign(serverSide);
  // Facing -z (side 0) the player's right is +x (same as a Three.js camera); facing +z it is -x.
  const serverRight = serverSide === 0 ? 1 : -1;
  // Deuce court serve goes diagonally: server stands right of centre and hits into receiver's deuce box,
  // which from the server's view is on the LEFT of the far court.
  const xSign = box === 'deuce' ? -serverRight : serverRight;
  const xMin = xSign > 0 ? 0 : -COURT.singlesHalfWidth;
  const xMax = xSign > 0 ? COURT.singlesHalfWidth : 0;
  const zA = 0;
  const zB = receiverSign * COURT.serviceLineFromNet;
  return { xMin, xMax, zMin: Math.min(zA, zB), zMax: Math.max(zA, zB) };
}

/** Where the server stands for a given box. */
export function serverStance(serverSide: CourtSide, box: ServiceBox): { x: number; z: number } {
  const serverRight = serverSide === 0 ? 1 : -1;
  const x = (box === 'deuce' ? serverRight : -serverRight) * 0.9;
  return { x, z: sideSign(serverSide) * (COURT.halfLength + 0.3) };
}

/** A ball touching any part of the line is in. `r` is the ball radius used for line contact. */
export function inSinglesCourt(x: number, z: number, r = 0.0335): boolean {
  return Math.abs(x) <= COURT.singlesHalfWidth + r && Math.abs(z) <= COURT.halfLength + r;
}

export function inRect(x: number, z: number, rect: { xMin: number; xMax: number; zMin: number; zMax: number }, r = 0.0335): boolean {
  return x >= rect.xMin - r && x <= rect.xMax + r && z >= rect.zMin - r && z <= rect.zMax + r;
}
