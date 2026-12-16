import * as THREE from 'three';
import { COURT, characterById, courtById, sideSign, type CameraPreset, type CharacterDef, type CourtId, type CourtSide, type MatchEvent } from '@swing/shared';
import { CharacterRig } from './character';
import { buildVenue, type Venue } from './environment';
import { BallView } from './ball';
import { AdaptiveResolution, type Quality } from './quality';
import type { FrameState } from './world';

export type Layout =
  | { kind: 'single'; player: 0 | 1 }
  | { kind: 'split' }
  | { kind: 'broadcast' }
  | { kind: 'showcase'; count: 1 | 2 };

interface PresetDef {
  dist: number;
  height: number;
  fov: number;
  /** Look-at point: metres past the net (toward the opponent) and height (negative tilts the camera down). */
  look: number;
  lookY: number;
}

const PRESETS: Record<CameraPreset, PresetDef> = {
  standard: { dist: 6.4, height: 3.9, fov: 50, look: 1.0, lookY: -1.2 },
  high: { dist: 8.0, height: 6.2, fov: 50, look: 0, lookY: -1.5 },
  close: { dist: 4.6, height: 2.9, fov: 56, look: 2.0, lookY: -0.6 },
  beginner: { dist: 9.0, height: 7.5, fov: 52, look: -1.0, lookY: -1.5 },
};

/** Narrow (split-screen) viewports need a wider vertical FOV and a camera further back, not a crop. */
export function cameraParams(preset: CameraPreset, aspect: number): PresetDef {
  const p = PRESETS[preset];
  if (aspect >= 1.4) return p;
  // Keep ~11.5 m of court width visible at the near baseline.
  const t = Math.min(1, (1.4 - aspect) / 0.6);
  return { dist: p.dist + 3.6 * t, height: p.height + 1.6 * t, fov: p.fov + 14 * t, look: p.look - 0.6 * t, lookY: p.lookY };
}

/**
 * Computes where a player-relative camera should be. Exported for tests: both split-screen cameras view
 * the same world from opposite ends, so a ball travelling to +x appears on the RIGHT for the player at
 * side 1 and on the LEFT for the player at side 0 (correct mirrored perspective).
 */
export function playerCameraPose(side: CourtSide, playerX: number, ballX: number, p: PresetDef): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const s = sideSign(side);
  const x = THREE.MathUtils.clamp(playerX * 0.55 + ballX * 0.12, -4.5, 4.5);
  return {
    pos: new THREE.Vector3(x, p.height, s * (COURT.halfLength + p.dist)),
    look: new THREE.Vector3(x * 0.35, p.lookY, -s * p.look),
  };
}

class CameraRig {
  readonly cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900);
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private side: CourtSide | null = null;
  shake = 0;

  update(side: CourtSide, playerX: number, ballX: number, preset: CameraPreset, aspect: number, dt: number): void {
    const p = cameraParams(preset, aspect);
    const target = playerCameraPose(side, playerX, ballX, p);
    if (this.side !== side) {
      // Change of ends: cut, do not fly through the net.
      this.pos.copy(target.pos);
      this.look.copy(target.look);
      this.vel.set(0, 0, 0);
      this.side = side;
    }
    // Critically damped follow: smooth, no overshoot, never loses the ball.
    const w = 3.2;
    const k = Math.min(1, dt);
    const d = target.pos.clone().sub(this.pos);
    this.vel.addScaledVector(d, w * w * k).multiplyScalar(Math.max(0, 1 - 2 * w * k));
    this.pos.addScaledVector(this.vel, k);
    this.look.lerp(target.look, Math.min(1, dt * 4));
    this.cam.fov = p.fov;
    this.cam.aspect = aspect;
    this.cam.position.copy(this.pos);
    if (this.shake > 0) {
      this.cam.position.x += (Math.random() - 0.5) * this.shake;
      this.cam.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 0.2);
    }
    this.cam.lookAt(this.look);
    this.cam.updateProjectionMatrix();
  }
}

interface Particle {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
}

/**
 * One WebGL renderer, one scene, one ball, one pair of characters. Split-screen uses two cameras and
 * viewport/scissor rendering of the SAME scene, so both players always see the same physical match.
 */
export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private venue: Venue | null = null;
  private courtId: CourtId | null = null;
  readonly chars: [CharacterRig | null, CharacterRig | null] = [null, null];
  private charDefs: [CharacterDef, CharacterDef] = [characterById('marco'), characterById('nina')];
  readonly ball = new BallView();
  private rigs: [CameraRig, CameraRig] = [new CameraRig(), new CameraRig()];
  private broadcastCam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 900);
  layout: Layout = { kind: 'broadcast' };
  preset: CameraPreset = 'standard';
  showMarker = true;
  set ballTrail(on: boolean) {
    this.ball.trailEnabled = on;
  }
  private adaptive: AdaptiveResolution;
  private time = 0;
  private excitement = 0;
  private lastHit: { player: 0 | 1; pos: THREE.Vector3; t: number }[] = [];
  private particles: Particle[] = [];
  private particleMesh: THREE.InstancedMesh;
  private intro: { start: number; dur: number } | null = null;
  private dummy = new THREE.Object3D();
  frameMs = 16;
  showcaseSpin = 0;
  /** Horizontal camera shift for the character showcase so UI can sit beside the characters. */
  showcaseShift = 0;

  constructor(private readonly host: HTMLElement, readonly quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ antialias: quality === 'high', powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = quality === 'high' || quality === 'medium';
    this.renderer.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const maxRatio = quality === 'high' ? Math.min(2, window.devicePixelRatio) : quality === 'medium' ? 1 : 0.75;
    this.adaptive = new AdaptiveResolution(maxRatio, quality === 'high' ? 0.6 : 0.5);
    this.renderer.setPixelRatio(maxRatio);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    host.appendChild(this.renderer.domElement);
    this.scene.add(this.ball.group);
    this.scene.fog = null;
    const pg = new THREE.SphereGeometry(0.02, 6, 4);
    this.particleMesh = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }), 160);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    this.resize();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  resize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
  }

  setCourt(id: CourtId): void {
    if (this.courtId === id) return;
    if (this.venue) {
      this.scene.remove(this.venue.group);
      this.venue.dispose();
    }
    this.courtId = id;
    const def = courtById(id);
    this.venue = buildVenue(def, this.quality);
    this.scene.add(this.venue.group);
    this.scene.background = new THREE.Color(def.palette.skyHorizon);
  }

  setCharacters(ids: [string, string], hands: ['left' | 'right', 'left' | 'right']): void {
    for (const i of [0, 1] as const) {
      const def = characterById(ids[i]);
      if (!this.chars[i] || this.chars[i]!.def.id !== def.id) {
        if (this.chars[i]) this.scene.remove(this.chars[i]!.root);
        const rig = new CharacterRig(def, this.quality);
        this.chars[i] = rig;
        this.scene.add(rig.root);
      }
      this.chars[i]!.setHand(hands[i]);
      this.charDefs[i] = def;
    }
  }

  playIntro(durMs = 3400): void {
    this.intro = { start: performance.now(), dur: durMs };
  }

  skipIntro(): void {
    this.intro = null;
  }

  /** Feed match events for visual reactions (split-step, impact particles, crowd excitement). */
  onEvents(ev: MatchEvent[], simNow: number): void {
    for (const e of ev) {
      if (e.type === 'hit') {
        this.lastHit.push({ player: e.player, pos: new THREE.Vector3(...e.pos), t: e.t });
        if (this.lastHit.length > 4) this.lastHit.shift();
        const opp = this.chars[e.player === 0 ? 1 : 0];
        opp?.splitStep(simNow + 60);
        this.burst(new THREE.Vector3(...e.pos), e.timing === 'perfect' ? 18 : 8, '#ffffff');
        if (e.speedKmh > 170 || e.stroke === 'smash') this.excitement = Math.min(1, this.excitement + 0.3);
      } else if (e.type === 'bounce' && this.courtId === 'clay') {
        this.burst(new THREE.Vector3(e.pos[0], 0.02, e.pos[2]), 10, '#d06a3c', 0.6);
      } else if (e.type === 'target') {
        this.ball.setTarget({ x: e.x, z: e.z, r: e.r });
      } else if (e.type === 'point') {
        this.excitement = Math.min(1, this.excitement + (e.rally > 6 ? 0.9 : 0.5));
      }
    }
  }

  private burst(at: THREE.Vector3, n: number, color: string, speed = 1.6): void {
    (this.particleMesh.material as THREE.MeshBasicMaterial).color.set(color);
    for (let i = 0; i < n && this.particles.length < 160; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random()));
      this.particles.push({ p: at.clone(), v, life: 0, max: 0.35 + Math.random() * 0.3 });
    }
  }

  private updateParticles(dt: number): void {
    let n = 0;
    this.particles = this.particles.filter((p) => (p.life += dt) < p.max);
    for (const p of this.particles) {
      p.v.y -= 6 * dt;
      p.p.addScaledVector(p.v, dt);
      this.dummy.position.copy(p.p);
      this.dummy.scale.setScalar(1 - p.life / p.max);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(n++, this.dummy.matrix);
    }
    this.particleMesh.count = n;
    this.particleMesh.instanceMatrix.needsUpdate = true;
  }

  /** Contact point for IK: the hit event position if this player's stroke is happening now. */
  private contactFor(idx: 0 | 1, contactT: number, fs: FrameState): THREE.Vector3 | null {
    const h = [...this.lastHit].reverse().find((x) => x.player === idx && Math.abs(x.t - contactT) < 30);
    if (h) return h.pos;
    // Before the server confirmed the hit, aim at the live ball if it is close.
    if (Math.abs(fs.simNow - contactT) < 120) {
      const p = fs.players[idx];
      const b = new THREE.Vector3(fs.ball.x, fs.ball.y, fs.ball.z);
      if (Math.hypot(b.x - p.x, b.z - p.z) < 2) return b;
    }
    return null;
  }

  render(fs: FrameState | null, dtMs: number, names?: [string, string]): void {
    void names;
    const t0 = performance.now();
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    this.excitement = Math.max(0, this.excitement - dt * 0.25);
    this.venue?.update(this.time, this.excitement);
    this.updateParticles(dt);

    const w = this.renderer.domElement.width / this.renderer.getPixelRatio();
    const h = this.renderer.domElement.height / this.renderer.getPixelRatio();
    const cams: THREE.PerspectiveCamera[] = [];

    if (fs) {
      for (const i of [0, 1] as const) {
        const c = this.chars[i];
        if (!c) continue;
        const ps = fs.players[i];
        c.update(ps, fs.simNow, dt, { flair: this.charDefs[i].flair, contactPoint: this.contactFor(i, ps.action.contact, fs) });
        c.root.visible = this.layout.kind !== 'showcase';
      }
    }

    if (this.layout.kind === 'showcase') {
      this.renderShowcase(dt, w, h);
      return;
    }

    if (fs && (this.layout.kind === 'single' || this.layout.kind === 'split')) {
      const views: { idx: 0 | 1; x: number; w: number }[] = this.layout.kind === 'split' ? [{ idx: 0, x: 0, w: w / 2 }, { idx: 1, x: w / 2, w: w / 2 }] : [{ idx: this.layout.player, x: 0, w }];
      for (const v of views) {
        const rig = this.rigs[v.idx];
        rig.update(fs.score.ends[v.idx], fs.players[v.idx].x, fs.ball.x, this.preset, v.w / h, dt);
        cams.push(rig.cam);
      }
      this.ball.update(new THREE.Vector3(fs.ball.x, fs.ball.y, fs.ball.z), fs.ball.visible, cams, h, fs.landing, this.showMarker, this.time);
      if (this.intro && this.layout.kind === 'single') {
        const u = (performance.now() - this.intro.start) / this.intro.dur;
        if (u >= 1) this.intro = null;
        else this.applyIntro(cams[0]!, u, fs.score.ends[this.layout.player]);
      }
      this.renderer.setScissorTest(true);
      for (let i = 0; i < views.length; i++) {
        const v = views[i]!;
        this.renderer.setViewport(v.x, 0, v.w, h);
        this.renderer.setScissor(v.x, 0, v.w, h);
        this.renderer.render(this.scene, cams[i]!);
      }
      this.renderer.setScissorTest(false);
    } else {
      // Broadcast / lobby cinematic: slow orbit around the stadium.
      // Classic elevated TV angle from behind one baseline with a slow, gentle drift (stays inside the bowl).
      const a = this.time * 0.07;
      this.broadcastCam.position.set(Math.sin(a) * 4.5, 8.2 + Math.sin(this.time * 0.11) * 0.8, 20.2);
      this.broadcastCam.lookAt(Math.sin(a) * 1.2, 0, -0.5);
      this.broadcastCam.aspect = w / h;
      this.broadcastCam.fov = 42;
      this.broadcastCam.updateProjectionMatrix();
      cams.push(this.broadcastCam);
      if (fs) this.ball.update(new THREE.Vector3(fs.ball.x, fs.ball.y, fs.ball.z), fs.ball.visible, cams, h, null, false, this.time);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.render(this.scene, this.broadcastCam);
    }
    this.frameMs = performance.now() - t0;
    if (this.adaptive.frame(dtMs)) this.renderer.setPixelRatio(this.adaptive.scale);
  }

  private applyIntro(cam: THREE.PerspectiveCamera, u: number, side: CourtSide): void {
    // Sweeping crane shot from high above the far end down to the player-perspective camera.
    const s = sideSign(side);
    const e = 1 - Math.pow(1 - u, 3);
    const from = new THREE.Vector3(-14, 16, -s * 4);
    const to = cam.position.clone();
    cam.position.lerpVectors(from, to, e);
    cam.lookAt(new THREE.Vector3(0, 0.5, 0).lerp(new THREE.Vector3(0, 0.4, -s * 3.5), e));
  }

  private showcaseCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  /** Character presentation (character selection screen on the TV). */
  private renderShowcase(dt: number, w: number, h: number): void {
    const count = this.layout.kind === 'showcase' ? this.layout.count : 1;
    this.showcaseSpin += dt * 0.4;
    for (const i of [0, 1] as const) {
      const c = this.chars[i];
      if (!c) continue;
      c.root.visible = i < count;
      const x = count === 2 ? (i === 0 ? -0.95 : 0.95) : 0;
      c.root.position.set(x, 0, 8);
      c.root.rotation.y = Math.sin(this.showcaseSpin + i) * 0.5;
      c.update(
        { x, z: 8, vx: 0, vz: 0, yaw: Math.sin(this.showcaseSpin + i) * 0.5, hand: 'right', prep: null, effort: 0, action: { kind: 'idle', start: 0, contact: 0, reach: 0, height: 1 } },
        this.time * 1000,
        dt,
        { flair: this.charDefs[i].flair },
      );
      c.root.position.set(x, 0, 8);
    }
    this.ball.update(new THREE.Vector3(0, -5, 0), false, [], h, null, false, this.time);
    this.showcaseCam.position.set(this.showcaseShift, 1.3, 8 - 5.4);
    this.showcaseCam.lookAt(this.showcaseShift, 1.0, 8);
    this.showcaseCam.aspect = w / h;
    this.showcaseCam.updateProjectionMatrix();
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.render(this.scene, this.showcaseCam);
  }

  dispose(): void {
    this.venue?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
