import type { MotionSample } from './types';

export type PermissionOutcome = 'granted' | 'denied' | 'unsupported' | 'insecure';

interface PermissionCapable {
  requestPermission?: () => Promise<'granted' | 'denied' | 'default'>;
}

export function motionSupport(): { motion: boolean; orientation: boolean; needsPermission: boolean; secure: boolean } {
  const w = typeof window !== 'undefined' ? window : undefined;
  const motion = !!w && 'DeviceMotionEvent' in w;
  const orientation = !!w && 'DeviceOrientationEvent' in w;
  const needsPermission = motion && typeof (w!.DeviceMotionEvent as unknown as PermissionCapable).requestPermission === 'function';
  return { motion, orientation, needsPermission, secure: !!w && w.isSecureContext };
}

/**
 * Must be called synchronously from a user gesture (tap) handler: iOS Safari only shows the motion
 * permission prompt for an explicit interaction. Motion and orientation permissions are requested
 * separately because iOS treats them as separate permissions.
 */
export async function requestMotionPermission(): Promise<PermissionOutcome> {
  const sup = motionSupport();
  if (!sup.secure) return 'insecure';
  if (!sup.motion) return 'unsupported';
  const DME = window.DeviceMotionEvent as unknown as PermissionCapable;
  const DOE = (window.DeviceOrientationEvent ?? {}) as unknown as PermissionCapable;
  try {
    if (typeof DME.requestPermission === 'function') {
      const motionP = DME.requestPermission();
      const orientP = typeof DOE.requestPermission === 'function' ? DOE.requestPermission().catch(() => 'denied' as const) : Promise.resolve('granted' as const);
      const [m] = await Promise.all([motionP, orientP]);
      return m === 'granted' ? 'granted' : 'denied';
    }
  } catch {
    return 'denied';
  }
  return 'granted';
}

const DEG = Math.PI / 180;

/**
 * Subscribes to devicemotion and converts each event into a MotionSample (SI units, rad/s).
 * The W3C spec defines rotationRate in deg/s; a few old Android builds reported rad/s, so the unit is
 * auto-detected from the first strong readings.
 */
export function startMotionStream(onSample: (s: MotionSample) => void, onNoData?: () => void): () => void {
  let unit: 'deg' | 'rad' | null = null;
  let maxRaw = 0;
  let got = false;
  const handler = (e: DeviceMotionEvent) => {
    got = true;
    const rr = e.rotationRate;
    const a = e.acceleration;
    const g = e.accelerationIncludingGravity;
    let rot: MotionSample['rot'] = null;
    if (rr && rr.alpha !== null && rr.beta !== null && rr.gamma !== null) {
      const raw = Math.max(Math.abs(rr.alpha), Math.abs(rr.beta), Math.abs(rr.gamma));
      maxRaw = Math.max(maxRaw, raw);
      if (!unit && maxRaw > 60) unit = 'deg';
      const k = unit === 'rad' ? 1 : DEG;
      // Device frame: beta = rotation around x, gamma = around y, alpha = around z.
      rot = { x: rr.beta * k, y: rr.gamma * k, z: rr.alpha * k };
    }
    onSample({
      t: performance.now(),
      rot,
      acc: a && a.x !== null && a.y !== null && a.z !== null ? { x: a.x, y: a.y, z: a.z } : null,
      accG: g && g.x !== null && g.y !== null && g.z !== null ? { x: g.x, y: g.y, z: g.z } : null,
    });
  };
  window.addEventListener('devicemotion', handler);
  const timer = setTimeout(() => {
    if (!got) onNoData?.();
  }, 1500);
  return () => {
    clearTimeout(timer);
    window.removeEventListener('devicemotion', handler);
  };
}

/** Requests a screen wake lock where supported; re-acquires when the page becomes visible again. */
export function keepScreenAwake(): () => void {
  type WakeLockSentinel = { release: () => Promise<void> };
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinel> } };
  let lock: WakeLockSentinel | null = null;
  const acquire = () => {
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
  };
  const vis = () => {
    if (document.visibilityState === 'visible') acquire();
  };
  acquire();
  document.addEventListener('visibilitychange', vis);
  return () => {
    document.removeEventListener('visibilitychange', vis);
    lock?.release().catch(() => undefined);
  };
}

export function vibrate(pattern: number | number[], enabled = true): void {
  if (!enabled) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
