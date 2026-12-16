import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ActionKind, CharacterDef, PlayerSnap } from '@swing/shared';

/**
 * Procedurally built, rigged stylised tennis player. The rig is a joint hierarchy (Object3D bones) with
 * tapered lathe-geometry body parts attached. Animation = keyframed pose tracks blended with a
 * locomotion cycle, plus analytic two-bone IK that drives the racket head onto the real contact point.
 *
 * Asset status (honest): these are procedural meshes generated in code, not artist-made GLB models.
 * The rig interface (joint names, pose tracks) is designed so GLB characters can replace them later.
 */

export type Joint =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'shoulderR' | 'upperArmR' | 'foreArmR' | 'handR'
  | 'shoulderL' | 'upperArmL' | 'foreArmL' | 'handL'
  | 'thighR' | 'shinR' | 'footR' | 'thighL' | 'shinL' | 'footL';

type Euler3 = [number, number, number];
export type Pose = Partial<Record<Joint, Euler3>> & { root?: { y?: number; lean?: number; twist?: number } };

const JOINTS: Joint[] = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulderR', 'upperArmR', 'foreArmR', 'handR', 'shoulderL', 'upperArmL', 'foreArmL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];

// ---------------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------------

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

/** Tapered capsule hanging down from the origin along -y. */
function limbGeo(rTop: number, rBot: number, len: number, seg = 14): THREE.BufferGeometry {
  return cached(`limb${rTop}-${rBot}-${len}-${seg}`, () => {
    const pts: THREE.Vector2[] = [];
    const caps = 5;
    for (let i = 0; i <= caps; i++) {
      const a = (i / caps) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.sin(a) * rBot, -len - Math.cos(a) * rBot * 0.9 + rBot * 0.9 - rBot * 0.9));
    }
    pts.push(new THREE.Vector2(rBot, -len * 0.85));
    pts.push(new THREE.Vector2((rTop + rBot) / 2 * 1.04, -len * 0.5));
    pts.push(new THREE.Vector2(rTop, -len * 0.12));
    for (let i = caps; i >= 0; i--) {
      const a = (i / caps) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.sin(a) * rTop, Math.cos(a) * rTop * 0.8));
    }
    const g = new THREE.LatheGeometry(pts, seg);
    g.computeVertexNormals();
    return g;
  });
}

/** Lathe from a radius profile (bottom to top). */
function profileGeo(key: string, profile: [number, number][], seg = 20): THREE.BufferGeometry {
  return cached(key, () => {
    const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
    g.computeVertexNormals();
    return g;
  });
}

const matCache = new Map<string, THREE.Material>();
function mat(color: string, rough = 0.7, metal = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}|${JSON.stringify(extra)}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    matCache.set(key, m);
  }
  return m;
}

function skinMat(color: string): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return mat(color, 0.62, 0, { emissive: c.clone().multiplyScalar(0.08) });
}

let stringTex: THREE.Texture | null = null;
function stringsTexture(): THREE.Texture {
  if (stringTex) return stringTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 1.6;
  for (let i = 4; i < 128; i += 8) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 128);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(128, i);
    g.stroke();
  }
  stringTex = new THREE.CanvasTexture(cv);
  stringTex.wrapS = stringTex.wrapT = THREE.RepeatWrapping;
  stringTex.repeat.set(2, 2.6);
  return stringTex;
}

export function buildRacket(def: CharacterDef['racket']): THREE.Group {
  const g = new THREE.Group();
  g.name = 'racket';
  // Racket points along -y from the grip (the hand holds the handle end).
  const handle = new THREE.Mesh(limbGeo(0.016, 0.017, 0.18, 8), mat('#1a1a1a', 0.85));
  handle.position.y = 0.04;
  g.add(handle);
  const butt = new THREE.Mesh(cached('butt', () => new THREE.CylinderGeometry(0.02, 0.02, 0.02, 10)), mat(def.accent, 0.4));
  butt.position.y = 0.05;
  g.add(butt);
  const frameMat = mat(def.frame, 0.35, 0.3);
  const throatL = new THREE.Mesh(cached('throat', () => new THREE.CylinderGeometry(0.008, 0.009, 0.17, 6)), frameMat);
  throatL.position.set(0.04, -0.21, 0);
  throatL.rotation.z = 0.33;
  g.add(throatL);
  const throatR = throatL.clone();
  throatR.position.x = -0.04;
  throatR.rotation.z = -0.33;
  g.add(throatR);
  const head = new THREE.Mesh(cached('rhead', () => new THREE.TorusGeometry(0.125, 0.011, 8, 40)), frameMat);
  head.scale.set(1, 1.3, 1);
  head.position.y = -0.44;
  g.add(head);
  const accent = new THREE.Mesh(cached('rheadacc', () => new THREE.TorusGeometry(0.126, 0.0115, 6, 40, Math.PI * 0.5)), mat(def.accent, 0.4));
  accent.scale.set(1, 1.3, 1.02);
  accent.position.y = -0.44;
  accent.rotation.z = Math.PI * 0.25;
  g.add(accent);
  const strings = new THREE.Mesh(
    cached('rstr', () => new THREE.CircleGeometry(0.122, 32)),
    new THREE.MeshStandardMaterial({ color: def.strings, map: stringsTexture(), transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.6 }),
  );
  strings.scale.set(1, 1.3, 1);
  strings.position.y = -0.44;
  g.add(strings);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

// ---------------------------------------------------------------------------------------------------
// Pose library (right-handed; left-handed players are mirrored at the root)
// Euler order XYZ. Upper arm rest = hanging down. x>0 rotates a limb backward, x<0 forward/up.
// z>0 for the right arm raises it out to the side (abduction); for the left arm z<0.
// ---------------------------------------------------------------------------------------------------

const P = (o: Pose): Pose => o;

const READY = P({
  root: { y: -0.07, lean: 0.24 },
  thighR: [-0.5, 0, 0.12], shinR: [0.85, 0, 0], footR: [-0.32, 0, 0],
  thighL: [-0.5, 0, -0.12], shinL: [0.85, 0, 0], footL: [-0.32, 0, 0],
  spine: [0.05, 0, 0], chest: [0.05, 0, 0], neck: [-0.18, 0, 0], head: [-0.1, 0, 0],
  upperArmR: [-0.55, 0, 0.32], foreArmR: [-1.05, 0, 0], handR: [-0.5, 0.2, -1.2],
  upperArmL: [-0.65, 0, -0.18], foreArmL: [-1.15, 0, 0], handL: [0, 0, 0.3],
});

const IDLE = P({
  root: { y: 0, lean: 0.04 },
  thighR: [-0.05, 0, 0.06], shinR: [0.08, 0, 0], thighL: [0.03, 0, -0.06], shinL: [0.06, 0, 0],
  upperArmR: [-0.2, 0, 0.12], foreArmR: [-0.6, 0, 0], handR: [-0.3, 0, -1.0],
  upperArmL: [-0.15, 0, -0.1], foreArmL: [-0.5, 0, 0], handL: [0, 0, 0],
  neck: [-0.05, 0, 0],
});

/** Keyframes relative to contact (ms). */
type Track = { t: number; pose: Pose }[];

const FOREHAND: Track = [
  { t: -420, pose: READY },
  { t: -260, pose: P({ root: { y: -0.09, lean: 0.2, twist: 0.95 }, chest: [0, 0.35, 0], upperArmR: [0.35, 0, 1.05], foreArmR: [-0.65, 0, 0], handR: [-0.2, 0, -1.3], upperArmL: [-1.2, 0, -0.55], foreArmL: [-0.3, 0, 0], thighR: [-0.45, 0, 0.18], shinR: [0.8, 0, 0], thighL: [-0.3, 0, -0.08], shinL: [0.5, 0, 0], neck: [-0.15, -0.5, 0] }) },
  { t: -90, pose: P({ root: { y: -0.08, lean: 0.22, twist: 0.45 }, chest: [0, 0.2, 0], upperArmR: [0.15, 0, 1.25], foreArmR: [-0.35, 0, 0], handR: [-0.2, 0, -1.45], upperArmL: [-1.0, 0, -0.75], foreArmL: [-0.4, 0, 0], thighR: [-0.4, 0, 0.18], shinR: [0.7, 0, 0], thighL: [-0.4, 0, -0.08], shinL: [0.6, 0, 0], neck: [-0.15, -0.3, 0] }) },
  { t: 0, pose: P({ root: { y: -0.07, lean: 0.2, twist: -0.1 }, chest: [0, -0.15, 0], upperArmR: [-0.75, 0, 1.15], foreArmR: [-0.3, 0, 0], handR: [-0.1, 0, -1.55], upperArmL: [-0.6, 0, -0.9], foreArmL: [-0.5, 0, 0], thighR: [-0.35, 0, 0.15], shinR: [0.55, 0, 0], thighL: [-0.45, 0, -0.1], shinL: [0.65, 0, 0], neck: [-0.15, 0.05, 0] }) },
  { t: 160, pose: P({ root: { y: -0.05, lean: 0.12, twist: -0.85 }, chest: [0, -0.45, 0], upperArmR: [-1.9, 0, 0.35], foreArmR: [-1.6, 0, 0], handR: [0, 0, -1.2], upperArmL: [-0.4, 0, -0.35], foreArmL: [-1.4, 0, 0], thighR: [-0.25, 0, 0.1], shinR: [0.6, 0, 0], thighL: [-0.4, 0, -0.08], shinL: [0.45, 0, 0], neck: [-0.1, 0.25, 0] }) },
  { t: 520, pose: READY },
];

const BACKHAND: Track = [
  { t: -420, pose: READY },
  { t: -260, pose: P({ root: { y: -0.09, lean: 0.2, twist: -1.05 }, chest: [0, -0.4, 0], upperArmR: [-0.75, 0, -0.55], foreArmR: [-0.65, 0, 0], handR: [-0.2, 0, -1.0], upperArmL: [-0.8, 0, 0.35], foreArmL: [-1.1, 0, 0], thighR: [-0.3, 0, 0.08], shinR: [0.5, 0, 0], thighL: [-0.45, 0, -0.18], shinL: [0.8, 0, 0], neck: [-0.15, 0.55, 0] }) },
  { t: -90, pose: P({ root: { y: -0.08, lean: 0.22, twist: -0.6 }, chest: [0, -0.25, 0], upperArmR: [-0.55, 0, -0.2], foreArmR: [-0.4, 0, 0], handR: [-0.2, 0, -1.2], upperArmL: [-0.4, 0, 0.1], foreArmL: [-0.9, 0, 0], neck: [-0.15, 0.35, 0] }) },
  { t: 0, pose: P({ root: { y: -0.07, lean: 0.2, twist: -0.05 }, chest: [0, 0.05, 0], upperArmR: [-1.0, 0, 0.35], foreArmR: [-0.15, 0, 0], handR: [-0.1, 0, -1.4], upperArmL: [0.2, 0, -0.4], foreArmL: [-0.3, 0, 0], neck: [-0.15, 0.1, 0] }) },
  { t: 160, pose: P({ root: { y: -0.05, lean: 0.12, twist: 0.6 }, chest: [0, 0.3, 0], upperArmR: [-2.1, 0, 1.0], foreArmR: [-0.3, 0, 0], handR: [0, 0, -1.2], upperArmL: [0.5, 0, -0.6], foreArmL: [-0.4, 0, 0], neck: [-0.1, -0.2, 0] }) },
  { t: 520, pose: READY },
];

const SERVE: Track = [
  { t: -760, pose: P({ ...IDLE, upperArmL: [-0.5, 0, -0.1], foreArmL: [-0.4, 0, 0] }) },
  { t: -520, pose: P({ root: { y: -0.02, lean: -0.05, twist: 0.9 }, upperArmL: [-2.9, 0, -0.1], foreArmL: [-0.05, 0, 0], upperArmR: [0.4, 0, 0.6], foreArmR: [-0.4, 0, 0], handR: [-0.2, 0, -1.2], thighR: [-0.2, 0, 0.1], shinR: [0.3, 0, 0], thighL: [-0.25, 0, -0.1], shinL: [0.35, 0, 0], neck: [-0.4, -0.3, 0], head: [-0.3, 0, 0] }) },
  { t: -260, pose: P({ root: { y: -0.12, lean: -0.15, twist: 0.8 }, chest: [-0.25, 0.2, 0], upperArmL: [-2.7, 0, -0.2], foreArmL: [-0.1, 0, 0], upperArmR: [-0.2, 0, 1.6], foreArmR: [-1.9, 0, 0], handR: [0.4, 0, -1.2], thighR: [-0.55, 0, 0.1], shinR: [1.0, 0, 0], thighL: [-0.55, 0, -0.1], shinL: [1.0, 0, 0], neck: [-0.55, -0.2, 0], head: [-0.35, 0, 0] }) },
  { t: -70, pose: P({ root: { y: 0.04, lean: -0.08, twist: 0.3 }, chest: [-0.35, 0.1, 0], upperArmL: [-1.6, 0, -0.5], foreArmL: [-0.8, 0, 0], upperArmR: [-2.4, 0, 0.6], foreArmR: [-1.3, 0, 0], handR: [0.2, 0, -1.4], thighR: [-0.1, 0, 0.1], shinR: [0.1, 0, 0], thighL: [-0.05, 0, -0.1], shinL: [0.1, 0, 0], neck: [-0.5, 0, 0], head: [-0.3, 0, 0] }) },
  { t: 0, pose: P({ root: { y: 0.09, lean: 0.05, twist: -0.1 }, chest: [-0.2, -0.1, 0], upperArmL: [-0.6, 0, -0.6], foreArmL: [-1.0, 0, 0], upperArmR: [-2.95, 0, 0.15], foreArmR: [-0.12, 0, 0], handR: [0.1, 0, -1.5], thighR: [0.05, 0, 0.1], shinR: [0.05, 0, 0], thighL: [0.1, 0, -0.1], shinL: [0.05, 0, 0], neck: [-0.35, 0, 0], head: [-0.2, 0, 0] }) },
  { t: 220, pose: P({ root: { y: -0.05, lean: 0.45, twist: -0.8 }, chest: [0.3, -0.4, 0], upperArmL: [-0.2, 0, -0.3], foreArmL: [-1.3, 0, 0], upperArmR: [-0.5, 0, -0.4], foreArmR: [-0.6, 0, 0], handR: [0, 0, -1.2], thighR: [-0.8, 0, 0.1], shinR: [0.6, 0, 0], thighL: [0.4, 0, -0.1], shinL: [0.9, 0, 0], neck: [-0.1, 0.1, 0] }) },
  { t: 650, pose: READY },
];

const SMASH: Track = [
  { t: -420, pose: READY },
  { t: -240, pose: SERVE[2]!.pose },
  { t: -60, pose: SERVE[3]!.pose },
  { t: 0, pose: SERVE[4]!.pose },
  { t: 220, pose: SERVE[5]!.pose },
  { t: 560, pose: READY },
];

const VOLLEY_FH: Track = [
  { t: -300, pose: READY },
  { t: -150, pose: P({ root: { y: -0.12, lean: 0.25, twist: 0.4 }, upperArmR: [-0.4, 0, 0.9], foreArmR: [-1.2, 0, 0], handR: [-0.2, 0, -1.5], upperArmL: [-1.0, 0, -0.4], foreArmL: [-0.6, 0, 0], thighR: [-0.6, 0, 0.2], shinR: [1.0, 0, 0], thighL: [-0.6, 0, -0.1], shinL: [1.0, 0, 0] }) },
  { t: 0, pose: P({ root: { y: -0.13, lean: 0.28, twist: 0.05 }, upperArmR: [-0.9, 0, 0.75], foreArmR: [-0.9, 0, 0], handR: [-0.2, 0, -1.55], upperArmL: [-0.8, 0, -0.5], foreArmL: [-0.6, 0, 0], thighR: [-0.6, 0, 0.2], shinR: [1.0, 0, 0], thighL: [-0.7, 0, -0.1], shinL: [1.0, 0, 0] }) },
  { t: 150, pose: P({ root: { y: -0.12, lean: 0.25, twist: -0.15 }, upperArmR: [-1.1, 0, 0.5], foreArmR: [-0.9, 0, 0], handR: [-0.2, 0, -1.5], upperArmL: [-0.7, 0, -0.4], foreArmL: [-0.8, 0, 0] }) },
  { t: 420, pose: READY },
];

const VOLLEY_BH: Track = [
  { t: -300, pose: READY },
  { t: -150, pose: P({ root: { y: -0.12, lean: 0.25, twist: -0.5 }, upperArmR: [-0.8, 0, -0.35], foreArmR: [-1.0, 0, 0], handR: [-0.2, 0, -1.2], upperArmL: [-0.7, 0, 0.3], foreArmL: [-1.0, 0, 0], thighR: [-0.6, 0, 0.1], shinR: [1.0, 0, 0], thighL: [-0.6, 0, -0.2], shinL: [1.0, 0, 0] }) },
  { t: 0, pose: P({ root: { y: -0.13, lean: 0.28, twist: -0.15 }, upperArmR: [-1.0, 0, 0.1], foreArmR: [-0.5, 0, 0], handR: [-0.2, 0, -1.4], upperArmL: [-0.2, 0, -0.3], foreArmL: [-0.6, 0, 0] }) },
  { t: 150, pose: P({ root: { y: -0.12, lean: 0.25, twist: 0.1 }, upperArmR: [-1.2, 0, 0.35], foreArmR: [-0.4, 0, 0], handR: [-0.2, 0, -1.4] }) },
  { t: 420, pose: READY },
];

const CELEBRATE: Record<CharacterDef['flair'], Pose> = {
  showman: P({ root: { y: 0.02, lean: -0.1 }, upperArmR: [-2.6, 0, 0.5], foreArmR: [-0.3, 0, 0], upperArmL: [-2.6, 0, -0.5], foreArmL: [-0.3, 0, 0], neck: [-0.3, 0, 0], head: [-0.2, 0, 0] }),
  fiery: P({ root: { y: -0.12, lean: 0.25 }, thighR: [-0.6, 0, 0.2], shinR: [1.0, 0, 0], thighL: [-0.6, 0, -0.2], shinL: [1.0, 0, 0], upperArmL: [-0.6, 0, -0.4], foreArmL: [-2.3, 0, 0], upperArmR: [-0.3, 0, 0.4], foreArmR: [-0.9, 0, 0], neck: [-0.1, 0, 0] }),
  calm: P({ root: { y: 0, lean: 0.02 }, upperArmR: [-1.6, 0, 0.4], foreArmR: [-0.3, 0, 0], upperArmL: [-0.1, 0, -0.1], foreArmL: [-0.3, 0, 0] }),
  focused: P({ root: { y: -0.02, lean: 0.12 }, upperArmL: [-0.5, 0, -0.2], foreArmL: [-1.9, 0, 0], upperArmR: [-0.2, 0, 0.15], foreArmR: [-0.5, 0, 0], neck: [0.35, 0, 0] }),
};

const DISAPPOINTED = P({ root: { y: -0.02, lean: 0.12 }, neck: [0.5, 0, 0], head: [0.25, 0, 0], upperArmR: [0.05, 0, 0.08], foreArmR: [-0.2, 0, 0], handR: [0.2, 0, -0.5], upperArmL: [0.3, 0, -0.45], foreArmL: [-1.7, 0, 0], thighR: [-0.05, 0, 0.05], thighL: [0, 0, -0.05] });
const DEFEAT = P({ root: { y: -0.3, lean: 0.75 }, thighR: [-0.9, 0, 0.15], shinR: [1.2, 0, 0], thighL: [-0.9, 0, -0.15], shinL: [1.2, 0, 0], upperArmR: [-0.65, 0, 0.1], foreArmR: [-0.3, 0, 0], upperArmL: [-0.65, 0, -0.1], foreArmL: [-0.3, 0, 0], neck: [0.4, 0, 0] });
const VICTORY = P({ root: { y: 0.05, lean: -0.15 }, upperArmR: [-2.9, 0, 0.35], foreArmR: [-0.1, 0, 0], upperArmL: [-2.9, 0, -0.35], foreArmL: [-0.1, 0, 0], neck: [-0.45, 0, 0], head: [-0.3, 0, 0] });

function lerpPose(a: Pose, b: Pose, t: number, out: Pose = {}): Pose {
  for (const j of JOINTS) {
    const pa = a[j] ?? ZERO;
    const pb = b[j] ?? ZERO;
    out[j] = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
  }
  const ra = a.root ?? {};
  const rb = b.root ?? {};
  out.root = {
    y: (ra.y ?? 0) + ((rb.y ?? 0) - (ra.y ?? 0)) * t,
    lean: (ra.lean ?? 0) + ((rb.lean ?? 0) - (ra.lean ?? 0)) * t,
    twist: (ra.twist ?? 0) + ((rb.twist ?? 0) - (ra.twist ?? 0)) * t,
  };
  return out;
}
const ZERO: Euler3 = [0, 0, 0];
const ease = (x: number) => x * x * (3 - 2 * x);

function sampleTrack(track: Track, tRel: number): Pose {
  if (tRel <= track[0]!.t) return track[0]!.pose;
  for (let i = 1; i < track.length; i++) {
    const k1 = track[i]!;
    if (tRel <= k1.t) {
      const k0 = track[i - 1]!;
      return lerpPose(k0.pose, k1.pose, ease((tRel - k0.t) / (k1.t - k0.t)));
    }
  }
  return track[track.length - 1]!.pose;
}

function locomotion(phase: number, speed01: number, lateral: number, prepared: boolean): Pose {
  // Running (forward/back) and side-stepping cycles; phase in radians advanced by distance.
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const amp = 0.25 + 0.65 * speed01;
  const side = Math.abs(lateral);
  const run = 1 - side;
  const base = prepared ? READY : READY;
  const p = lerpPose(base, base, 0);
  const leg = (sign: number): [Euler3, Euler3, Euler3] => {
    const sw = s * sign;
    const lift = Math.max(0, -c * sign);
    return [
      [-0.45 + sw * amp * run * 0.9 - lift * 0.2 * side, 0, (sign > 0 ? 0.12 : -0.12) + sw * 0.25 * side * Math.sign(lateral || 1)],
      [0.75 + lift * 0.9 * amp, 0, 0],
      [-0.3 - sw * 0.25 * run, 0, 0],
    ];
  };
  const [tr, sr, fr] = leg(1);
  const [tl, sl, fl] = leg(-1);
  p.thighR = tr; p.shinR = sr; p.footR = fr;
  p.thighL = tl; p.shinL = sl; p.footL = fl;
  p.root = { y: -0.06 + Math.abs(c) * 0.05 * amp, lean: 0.22 + 0.12 * speed01 * run, twist: 0 };
  p.upperArmL = [-0.6 - s * 0.5 * amp * run, 0, -0.2 - 0.25 * side];
  p.foreArmL = [-1.2, 0, 0];
  p.spine = [0, s * 0.12 * amp * run, 0];
  return p;
}

// ---------------------------------------------------------------------------------------------------
// Character
// ---------------------------------------------------------------------------------------------------

export class CharacterRig {
  readonly root = new THREE.Group();
  /** Inner node that carries the handedness mirror. */
  private body = new THREE.Group();
  private j = {} as Record<Joint, THREE.Object3D>;
  readonly racket: THREE.Group;
  private racketHead = new THREE.Object3D();
  private phase = 0;
  private lastPos = new THREE.Vector3();
  private pose: Pose = {};
  private hopUntil = 0;
  private hopStart = 0;
  private lastAction: ActionKind = 'idle';
  private actionBlend = 0;
  readonly scale: number;
  private shadow: THREE.Mesh;
  private ikTarget: THREE.Vector3 | null = null;
  private ikWeight = 0;
  private mirror = 1;

  constructor(public readonly def: CharacterDef, quality: 'high' | 'medium' | 'low' | 'compat' = 'high') {
    const seg = quality === 'high' ? 18 : quality === 'medium' ? 12 : 8;
    this.scale = def.height / 1.8;
    this.root.add(this.body);
    this.body.scale.setScalar(this.scale);
    const skin = skinMat(def.skin);
    const top = mat(def.outfit.top, 0.82);
    const accent = mat(def.outfit.topAccent, 0.7);
    const bottom = mat(def.outfit.bottom, 0.8);
    const shoe = mat(def.outfit.shoes, 0.55);
    const sole = mat(def.outfit.sole, 0.6);
    const hair = mat(def.hair.color, 0.9);
    const build = def.build === 'strong' ? 1.08 : def.build === 'lean' ? 0.93 : 1;
    const female = def.presentation === 'female';

    const J = (name: Joint, parent: THREE.Object3D | null, x: number, y: number, z: number) => {
      const o = new THREE.Object3D();
      o.name = name;
      o.position.set(x, y, z);
      (parent ?? this.body).add(o);
      this.j[name] = o;
      return o;
    };
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, pos?: [number, number, number], scale?: [number, number, number], rot?: [number, number, number]) => {
      const mesh = new THREE.Mesh(geo, m);
      if (pos) mesh.position.set(...pos);
      if (scale) mesh.scale.set(...scale);
      if (rot) mesh.rotation.set(...rot);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const hips = J('hips', null, 0, 0.95, 0);
    const spine = J('spine', hips, 0, 0.08, 0);
    const chest = J('chest', spine, 0, 0.2, 0);
    const neck = J('neck', chest, 0, 0.23, 0);
    const head = J('head', neck, 0, 0.09, 0);
    const shR = J('shoulderR', chest, 0.17 * build, 0.17, 0);
    const uaR = J('upperArmR', shR, 0.03, 0, 0);
    const faR = J('foreArmR', uaR, 0, -0.29, 0);
    const hR = J('handR', faR, 0, -0.26, 0);
    const shL = J('shoulderL', chest, -0.17 * build, 0.17, 0);
    const uaL = J('upperArmL', shL, -0.03, 0, 0);
    const faL = J('foreArmL', uaL, 0, -0.29, 0);
    const hL = J('handL', faL, 0, -0.26, 0);
    const thR = J('thighR', hips, 0.095, -0.04, 0);
    const snR = J('shinR', thR, 0, -0.43, 0);
    const ftR = J('footR', snR, 0, -0.42, 0);
    const thL = J('thighL', hips, -0.095, -0.04, 0);
    const snL = J('shinL', thL, 0, -0.43, 0);
    const ftL = J('footL', snL, 0, -0.42, 0);

    // Torso (shirt): lathe profile, elliptical cross-section.
    const chestW = (female ? 0.155 : 0.17) * build;
    const torso = profileGeo(`torso-${female}-${build}-${seg}`, [
      [0.001, -0.06], [0.13 * build, -0.05], [(female ? 0.135 : 0.13) * build, 0.04], [0.125 * build, 0.12], [chestW * 0.95, 0.2], [chestW, 0.3], [chestW * 0.96, 0.38], [0.11 * build, 0.43], [0.06, 0.46], [0.001, 0.465],
    ], seg);
    add(spine, torso, top, [0, -0.02, 0], [1, 1, 0.62]);
    // Collar & side stripes accents.
    add(chest, cached('collar', () => new THREE.TorusGeometry(0.06, 0.012, 6, 18)), accent, [0, 0.215, 0.005], [1, 1, 0.8], [Math.PI / 2, 0, 0]);
    add(spine, cached(`stripe-${build}`, () => new THREE.BoxGeometry(0.012, 0.36, 0.05)), accent, [chestW * 0.97, 0.2, 0], [1, 1, 1]);
    add(spine, cached(`stripe-${build}`, () => new THREE.BoxGeometry(0.012, 0.36, 0.05)), accent, [-chestW * 0.97, 0.2, 0], [1, 1, 1]);
    // Bottoms.
    if (def.outfit.bottomStyle === 'skirt') {
      add(hips, profileGeo(`skirt-${seg}`, [[0.215, -0.2], [0.2, -0.12], [0.155, 0.0], [0.135, 0.07], [0.001, 0.075]], seg), bottom, [0, 0, 0], [1, 1, 0.78]);
    } else {
      add(hips, profileGeo(`shorts-${build}-${seg}`, [[0.001, -0.08], [0.15 * build, -0.07], [0.155 * build, 0.0], [0.14 * build, 0.07], [0.001, 0.075]], seg), bottom, [0, 0, 0], [1, 1, 0.72]);
      add(thR, limbGeo(0.085 * build, 0.08 * build, 0.17, seg), bottom);
      add(thL, limbGeo(0.085 * build, 0.08 * build, 0.17, seg), bottom);
    }
    // Neck & head.
    add(neck, limbGeo(0.045, 0.05, 0.08, seg), skin, [0, 0.08, 0]);
    const headR = 0.108;
    add(head, cached(`head-${seg}`, () => new THREE.SphereGeometry(headR, seg + 6, seg)), skin, [0, 0.1, 0.005], [0.9, 1.08, 0.98]);
    // Jaw for definition.
    add(head, cached(`jaw-${seg}`, () => new THREE.SphereGeometry(0.075, seg, seg / 2)), skin, [0, 0.045, 0.035], [female ? 0.95 : 1.05, 0.7, 0.9]);
    // Ears.
    const ear = cached('ear', () => new THREE.SphereGeometry(0.022, 8, 8));
    add(head, ear, skin, [0.095, 0.095, 0], [0.5, 1, 0.8]);
    add(head, ear, skin, [-0.095, 0.095, 0], [0.5, 1, 0.8]);
    // Stylised eyes and brows (read well at TV distance without uncanny detail).
    const eyeM = mat('#1c140f', 0.3);
    const eye = cached('eye', () => new THREE.SphereGeometry(0.0135, 10, 8));
    add(head, eye, eyeM, [0.036, 0.11, 0.094], [1, 1.15, 0.5]);
    add(head, eye, eyeM, [-0.036, 0.11, 0.094], [1, 1.15, 0.5]);
    const brow = cached('brow', () => new THREE.BoxGeometry(0.036, 0.008, 0.01));
    add(head, brow, hair, [0.037, 0.137, 0.094], undefined, [0, 0, -0.12]);
    add(head, brow, hair, [-0.037, 0.137, 0.094], undefined, [0, 0, 0.12]);
    add(head, cached('nose', () => new THREE.ConeGeometry(0.012, 0.04, 6)), skin, [0, 0.085, 0.108], [1, 1, 1.2], [Math.PI * 0.62, 0, 0]);
    this.buildHair(head, def, hair, seg);
    if (def.outfit.band) {
      add(head, cached('band', () => new THREE.CylinderGeometry(0.103, 0.103, 0.028, 24, 1, true)), mat(def.outfit.band, 0.8, 0, { side: THREE.DoubleSide }), [0, 0.15, 0], [0.92, 1, 1]);
    }
    // Arms.
    const sleeve = (parent: THREE.Object3D) => add(parent, limbGeo(0.058 * build, 0.052 * build, 0.1, seg), top);
    add(shR, cached(`delt-${seg}`, () => new THREE.SphereGeometry(0.062 * build, seg, seg / 2)), top, [0.02, -0.01, 0]);
    add(shL, cached(`delt-${seg}`, () => new THREE.SphereGeometry(0.062 * build, seg, seg / 2)), top, [-0.02, -0.01, 0]);
    sleeve(uaR);
    sleeve(uaL);
    add(uaR, limbGeo(0.045 * build, 0.038, 0.29, seg), skin);
    add(uaL, limbGeo(0.045 * build, 0.038, 0.29, seg), skin);
    add(faR, limbGeo(0.038, 0.03, 0.26, seg), skin);
    add(faL, limbGeo(0.038, 0.03, 0.26, seg), skin);
    const wrist = cached('wrist', () => new THREE.CylinderGeometry(0.036, 0.036, 0.05, 12));
    add(faR, wrist, accent, [0, -0.215, 0]);
    add(faL, wrist, accent, [0, -0.215, 0]);
    const hand = cached('hand', () => new RoundedBoxGeometry(0.075, 0.09, 0.035, 2, 0.015));
    add(hR, hand, skin, [0, -0.04, 0]);
    add(hL, hand, skin, [0, -0.04, 0]);
    // Legs.
    add(thR, limbGeo(0.075 * build, 0.052, 0.43, seg), skin);
    add(thL, limbGeo(0.075 * build, 0.052, 0.43, seg), skin);
    add(snR, limbGeo(0.052, 0.036, 0.42, seg), skin);
    add(snL, limbGeo(0.052, 0.036, 0.42, seg), skin);
    const sock = cached('sock', () => new THREE.CylinderGeometry(0.039, 0.037, 0.07, 12));
    add(snR, sock, mat('#f4f4f4', 0.9), [0, -0.38, 0]);
    add(snL, sock, mat('#f4f4f4', 0.9), [0, -0.38, 0]);
    const shoeG = cached('shoe', () => new RoundedBoxGeometry(0.095, 0.075, 0.27, 3, 0.03));
    const soleG = cached('sole', () => new RoundedBoxGeometry(0.1, 0.025, 0.28, 2, 0.01));
    for (const f of [ftR, ftL]) {
      add(f, shoeG, shoe, [0, -0.015, 0.06]);
      add(f, soleG, sole, [0, -0.05, 0.06]);
    }
    // Racket in the right hand (mirrored for left-handers).
    this.racket = buildRacket(def.racket);
    this.racket.position.set(0, -0.06, 0.01);
    this.racket.rotation.set(0, 0, 0);
    hR.add(this.racket);
    this.racketHead.position.set(0, -0.44, 0);
    this.racket.add(this.racketHead);

    // Blob shadow (always visible; real shadows are added on higher quality levels).
    this.shadow = new THREE.Mesh(
      cached('blob', () => new THREE.CircleGeometry(0.42, 24)),
      new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.28, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.004;
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);
    this.applyPose(IDLE);
  }

  private buildHair(head: THREE.Object3D, def: CharacterDef, m: THREE.Material, seg: number): void {
    const cap = (s: [number, number, number], thetaLen = Math.PI * 0.55, y = 0.105) => {
      const g = cached(`cap-${thetaLen}-${seg}`, () => new THREE.SphereGeometry(0.114, seg + 6, seg, 0, Math.PI * 2, 0, thetaLen));
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(0, y, -0.004);
      mesh.scale.set(...s);
      mesh.rotation.x = -0.2;
      mesh.castShadow = true;
      head.add(mesh);
      return mesh;
    };
    const blob = (r: number, p: [number, number, number], s: [number, number, number] = [1, 1, 1]) => {
      const mesh = new THREE.Mesh(cached(`hb-${r}`, () => new THREE.SphereGeometry(r, 12, 10)), m);
      mesh.position.set(...p);
      mesh.scale.set(...s);
      mesh.castShadow = true;
      head.add(mesh);
      return mesh;
    };
    switch (def.hair.style) {
      case 'buzz':
        cap([0.93, 1.07, 1.0], Math.PI * 0.5);
        break;
      case 'crop':
        cap([0.96, 1.1, 1.03], Math.PI * 0.52);
        blob(0.05, [0, 0.19, 0.06], [1.6, 0.5, 1]);
        break;
      case 'swept':
        cap([0.97, 1.12, 1.04], Math.PI * 0.55);
        blob(0.06, [0.02, 0.2, 0.06], [1.7, 0.6, 1.1]);
        blob(0.045, [0.05, 0.215, 0.02], [1.2, 0.6, 1.6]);
        break;
      case 'curls':
        cap([0.98, 1.1, 1.03], Math.PI * 0.55);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          blob(0.035, [Math.cos(a) * 0.08, 0.17 + Math.sin(i * 1.7) * 0.02, Math.sin(a) * 0.08 - 0.005]);
        }
        blob(0.05, [0, 0.21, 0]);
        break;
      case 'ponytail': {
        cap([0.97, 1.1, 1.04], Math.PI * 0.6);
        blob(0.03, [0, 0.16, -0.1]);
        const tail = new THREE.Mesh(limbGeo(0.032, 0.012, 0.2, 10), m);
        tail.position.set(0, 0.16, -0.12);
        tail.rotation.x = 0.35;
        tail.castShadow = true;
        tail.name = 'ponytail';
        head.add(tail);
        break;
      }
      case 'bun':
        cap([0.97, 1.1, 1.03], Math.PI * 0.6);
        blob(0.05, [0, 0.21, -0.07]);
        break;
      case 'bob':
        cap([1.02, 1.1, 1.06], Math.PI * 0.72, 0.1);
        blob(0.07, [0, 0.08, -0.04], [1.55, 1.2, 1.2]);
        break;
      case 'braids':
        cap([0.97, 1.1, 1.03], Math.PI * 0.6);
        for (const x of [-0.07, -0.035, 0, 0.035, 0.07]) {
          const b = new THREE.Mesh(limbGeo(0.014, 0.01, 0.26, 6), m);
          b.position.set(x, 0.1, -0.09);
          b.rotation.x = 0.15;
          b.castShadow = true;
          head.add(b);
        }
        break;
    }
  }

  setHand(hand: 'left' | 'right'): void {
    this.mirror = hand === 'left' ? -1 : 1;
    this.body.scale.set(this.scale * this.mirror, this.scale, this.scale);
  }

  private applyPose(p: Pose): void {
    for (const j of JOINTS) {
      const r = p[j] ?? ZERO;
      this.j[j].rotation.set(r[0], r[1], r[2]);
    }
    const root = p.root ?? {};
    this.j.hips.position.y = 0.95 + (root.y ?? 0);
    this.j.hips.rotation.y = (root.twist ?? 0) * 0.35;
    this.j.spine.rotation.x += root.lean ?? 0;
    this.j.spine.rotation.y += (root.twist ?? 0) * 0.35;
    this.j.chest.rotation.y += (root.twist ?? 0) * 0.3;
  }

  /** Trigger a split-step (small hop) e.g. when the opponent strikes the ball. */
  splitStep(now: number): void {
    this.hopStart = now;
    this.hopUntil = now + 260;
  }

  /**
   * Update the character. `simNow` is the simulation time being rendered; `contactPoint` (world) lets IK
   * place the racket on the ball when a stroke is happening.
   */
  update(snap: PlayerSnap, simNow: number, dt: number, opts: { flair: CharacterDef['flair']; contactPoint?: THREE.Vector3 | null }): void {
    this.root.position.set(snap.x, 0, snap.z);
    // Facing: yaw 0 faces -z.
    this.root.rotation.y = snap.yaw;
    const dist = Math.hypot(snap.x - this.lastPos.x, snap.z - this.lastPos.z);
    this.lastPos.set(snap.x, 0, snap.z);
    const speed = Math.hypot(snap.vx, snap.vz);
    // Movement direction in the character's local frame.
    const fx = -Math.sin(snap.yaw);
    const fz = -Math.cos(snap.yaw);
    const fwd = (snap.vx * fx + snap.vz * fz) / (speed || 1);
    const lateral = speed > 0.2 ? Math.sqrt(Math.max(0, 1 - fwd * fwd)) * Math.sign(snap.vx * -fz + snap.vz * fx || 1) : 0;
    const stride = Math.abs(lateral) > 0.6 ? 1.0 : 1.7;
    this.phase += (dist / stride) * Math.PI * 2 * (fwd < -0.3 ? -1 : 1);

    const a = snap.action;
    const tRel = simNow - a.contact;
    let actionPose: Pose | null = null;
    let w = 0;
    let track: Track | null = null;
    switch (a.kind) {
      case 'forehand': track = FOREHAND; break;
      case 'backhand': track = BACKHAND; break;
      case 'serve': track = SERVE; break;
      case 'smash': track = SMASH; break;
      case 'volleyFh': track = VOLLEY_FH; break;
      case 'volleyBh': track = VOLLEY_BH; break;
      case 'toss': track = SERVE; break;
      default: break;
    }
    if (track) {
      const start = track[0]!.t;
      const end = track[track.length - 1]!.t;
      const rel = a.kind === 'toss' ? Math.min(tRel, -270) : tRel;
      if (rel >= start - 150 && rel <= end) {
        actionPose = sampleTrack(track, rel);
        w = Math.min(1, (rel - (start - 150)) / 150) * Math.min(1, (end - rel) / 200);
      }
    } else if (a.kind === 'celebrate' || a.kind === 'victory') {
      if (simNow >= a.start) {
        const k = Math.min(1, (simNow - a.start) / 250);
        const bounce = a.kind === 'victory' ? Math.abs(Math.sin((simNow - a.start) / 180)) * 0.12 : 0;
        actionPose = lerpPose(READY, a.kind === 'victory' ? VICTORY : CELEBRATE[opts.flair], k);
        actionPose.root = { ...actionPose.root, y: (actionPose.root?.y ?? 0) + bounce };
        w = Math.min(1, (simNow - a.start) / 200) * (a.kind === 'victory' ? 1 : Math.min(1, (a.start + 1900 - simNow) / 300));
        if (w < 0) w = 0;
      }
    } else if (a.kind === 'disappointed' || a.kind === 'defeat') {
      if (simNow >= a.start) {
        actionPose = a.kind === 'defeat' ? DEFEAT : DISAPPOINTED;
        w = Math.min(1, (simNow - a.start) / 350) * (a.kind === 'defeat' ? 1 : Math.max(0, Math.min(1, (a.start + 1900 - simNow) / 300)));
      }
    }
    // Racket preparation when a ball is coming.
    let base: Pose;
    const moving = Math.min(1, speed / 3);
    const prepared = !!snap.prep && snap.prep.tc - simNow < 900;
    const idleish = !snap.prep && (a.kind === 'idle' || a.kind === 'walk');
    if (moving > 0.05) base = lerpPose(idleish ? IDLE : READY, locomotion(this.phase, Math.min(1, speed / 6.5), lateral, prepared), moving);
    else base = idleish ? IDLE : READY;
    if (snap.prep && !actionPose && snap.prep.kind !== 'serve') {
      const tt = snap.prep.tc - simNow;
      if (tt < 650 && tt > -100) {
        const trackPrep = snap.prep.side === 'backhand' ? BACKHAND : snap.prep.side === 'overhead' ? SMASH : FOREHAND;
        const k = Math.max(0, Math.min(1, (650 - tt) / 350));
        const backswing = sampleTrack(trackPrep, -260);
        // Upper body only; legs keep running.
        const upper: Pose = { ...base };
        for (const jn of ['spine', 'chest', 'neck', 'upperArmR', 'foreArmR', 'handR', 'upperArmL', 'foreArmL', 'handL'] as Joint[]) upper[jn] = backswing[jn];
        upper.root = { ...base.root, twist: backswing.root?.twist };
        base = lerpPose(base, upper, k * 0.85);
      }
    }
    // Idle breathing / personality sway.
    const breath = Math.sin(simNow / 600) * 0.02;
    base.chest = [(base.chest?.[0] ?? 0) + breath, base.chest?.[1] ?? 0, base.chest?.[2] ?? 0];

    this.actionBlend += ((actionPose ? w : 0) - this.actionBlend) * Math.min(1, dt * 18);
    const final = actionPose ? lerpPose(base, actionPose, w) : base;
    this.pose = final;
    if (a.kind !== this.lastAction) this.lastAction = a.kind;
    this.applyPose(final);
    // Split-step hop.
    if (simNow < this.hopUntil) {
      const u = (simNow - this.hopStart) / (this.hopUntil - this.hopStart);
      this.j.hips.position.y += Math.sin(u * Math.PI) * 0.07;
    }
    // Shadow shrinks slightly with hop height.
    this.shadow.scale.setScalar(1 - (this.j.hips.position.y - 0.95) * 0.5);

    // IK: pull the racket head onto the contact point around the moment of contact.
    const isStroke = track && a.kind !== 'toss';
    if (isStroke && opts.contactPoint) {
      const k = Math.max(0, 1 - Math.abs(tRel) / 110);
      this.ikWeight = k * k * (3 - 2 * k);
      this.ikTarget = opts.contactPoint;
      if (this.ikWeight > 0.01) this.solveArmIK(opts.contactPoint, this.ikWeight);
    } else this.ikWeight = 0;
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();

  /**
   * Analytic two-bone IK on the racket arm: shoulder -> elbow -> hand. The hand target is placed so that
   * the racket head (0.44 m beyond the grip) lands on the contact point.
   */
  private solveArmIK(contact: THREE.Vector3, weight: number): void {
    this.root.updateMatrixWorld(true);
    const ua = this.j.upperArmR;
    const fa = this.j.foreArmR;
    const hand = this.j.handR;
    const S = ua.getWorldPosition(new THREE.Vector3());
    const headNow = this.racketHead.getWorldPosition(new THREE.Vector3());
    const handNow = hand.getWorldPosition(new THREE.Vector3());
    // Keep the current racket direction, translate so the head reaches the contact.
    const racketVec = this.tmpA.copy(headNow).sub(handNow);
    const desiredHand = this.tmpB.copy(contact).sub(racketVec);
    const target = handNow.clone().lerp(desiredHand, weight);
    const l1 = 0.29 * this.scale;
    const l2 = 0.3 * this.scale;
    const toT = target.clone().sub(S);
    const d = Math.min(toT.length(), (l1 + l2) * 0.999);
    if (d < 1e-4) return;
    toT.normalize();
    // Elbow bends down/back: pole vector.
    const pole = this.tmpC.set(0, -1, 0.3).normalize();
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const a = Math.acos(Math.min(1, Math.max(-1, cosA)));
    const planeN = new THREE.Vector3().crossVectors(toT, pole).normalize();
    const bendDir = new THREE.Vector3().crossVectors(planeN, toT).normalize();
    const elbow = S.clone().add(toT.clone().multiplyScalar(Math.cos(a) * l1)).add(bendDir.multiplyScalar(Math.sin(a) * l1));
    const handPos = S.clone().add(toT.clone().multiplyScalar(d));
    this.aimBone(ua, elbow, weight);
    ua.updateMatrixWorld(true);
    this.aimBone(fa, handPos, weight);
  }

  /** Rotate a bone (whose child extends along local -y) so it points at a world target. */
  private aimBone(bone: THREE.Object3D, worldTarget: THREE.Vector3, weight: number): void {
    const parent = bone.parent!;
    parent.updateMatrixWorld(true);
    const origin = bone.getWorldPosition(new THREE.Vector3());
    const dirWorld = worldTarget.clone().sub(origin).normalize();
    const parentQ = parent.getWorldQuaternion(new THREE.Quaternion());
    // Account for mirrored scale: transform the direction with the inverse world matrix of the parent.
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    const p0 = origin.clone().applyMatrix4(inv);
    const p1 = origin.clone().add(dirWorld).applyMatrix4(inv);
    const dirLocal = p1.sub(p0).normalize();
    void parentQ;
    this.tmpQ.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirLocal);
    bone.quaternion.slerp(this.tmpQ, weight);
  }

  /** World position of the racket head (for effects and tests). */
  racketHeadWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.racketHead.getWorldPosition(out);
  }

  /** World position of the dominant hand (ball toss origin etc.). */
  handWorld(which: 'racket' | 'free', out = new THREE.Vector3()): THREE.Vector3 {
    return (which === 'racket' ? this.j.handR : this.j.handL).getWorldPosition(out);
  }

  setShadowVisible(v: boolean): void {
    this.shadow.visible = v;
  }
}
