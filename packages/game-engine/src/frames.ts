import { COURT, sideSign, type CourtSide } from '@swing/shared';

/** Player-local frame helpers. Local x = the player's right, d = metres from own baseline toward the net. */
export const rightX = (side: CourtSide): 1 | -1 => (side === 0 ? 1 : -1);
export const forwardZ = (side: CourtSide): 1 | -1 => (side === 0 ? -1 : 1);

export function toWorld(side: CourtSide, lx: number, d: number): { x: number; z: number } {
  return { x: lx * rightX(side), z: sideSign(side) * (COURT.halfLength - d) };
}

export function toLocal(side: CourtSide, x: number, z: number): { x: number; d: number } {
  return { x: x * rightX(side), d: COURT.halfLength - z * sideSign(side) };
}

/** Yaw that faces the opponent's end (0 = facing -z). */
export const facingYaw = (side: CourtSide): number => (side === 0 ? 0 : Math.PI);
