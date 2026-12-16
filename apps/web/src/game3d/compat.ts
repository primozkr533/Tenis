import { COURT, PLAYER_COLORS, characterById, courtById, sideSign, type CameraPreset, type CourtId, type CourtSide, type MatchEvent } from '@swing/shared';
import type { FrameState } from './world';
import type { Layout } from './renderer';

/** Common surface of the WebGL renderer and the Canvas2D compatibility renderer. */
export interface StageRenderer {
  readonly canvas: HTMLCanvasElement;
  layout: Layout;
  preset: CameraPreset;
  showMarker: boolean;
  ballTrail: boolean;
  showcaseShift: number;
  frameMs: number;
  resize(): void;
  setCourt(id: CourtId): void;
  setCharacters(ids: [string, string], hands: ['left' | 'right', 'left' | 'right']): void;
  playIntro(durMs?: number): void;
  skipIntro(): void;
  onEvents(ev: MatchEvent[], simNow: number): void;
  render(fs: FrameState | null, dtMs: number): void;
  dispose(): void;
}

interface V3 {
  x: number;
  y: number;
  z: number;
}

// Mirrors the WebGL presets in renderer.ts (kept separate so this file does not depend on three.js).
const PRESET_2D: Record<CameraPreset, { dist: number; height: number; fov: number; look: number; lookY: number }> = {
  standard: { dist: 6.4, height: 3.9, fov: 50, look: 1.0, lookY: -1.2 },
  high: { dist: 8.0, height: 6.2, fov: 50, look: 0, lookY: -1.5 },
  close: { dist: 4.6, height: 2.9, fov: 56, look: 2.0, lookY: -0.6 },
  beginner: { dist: 9.0, height: 7.5, fov: 52, look: -1.0, lookY: -1.5 },
};

/** Minimal pinhole camera for the 2D renderer. */
class Cam2D {
  pos: V3 = { x: 0, y: 5, z: 20 };
  private f: V3 = { x: 0, y: 0, z: -1 };
  private r: V3 = { x: 1, y: 0, z: 0 };
  private u: V3 = { x: 0, y: 1, z: 0 };
  private focal = 1;
  constructor(public vx: number, public vy: number, public vw: number, public vh: number) {}
  set(pos: V3, look: V3, fovDeg: number): void {
    this.pos = pos;
    const f = norm({ x: look.x - pos.x, y: look.y - pos.y, z: look.z - pos.z });
    const r = norm(cross(f, { x: 0, y: 1, z: 0 }));
    this.f = f;
    this.r = r;
    this.u = cross(r, f);
    this.focal = this.vh / 2 / Math.tan(((fovDeg * Math.PI) / 180) / 2);
  }
  project(p: V3): { x: number; y: number; d: number } | null {
    const d = { x: p.x - this.pos.x, y: p.y - this.pos.y, z: p.z - this.pos.z };
    const z = dot(d, this.f);
    if (z < 0.2) return null;
    return { x: this.vx + this.vw / 2 + (dot(d, this.r) * this.focal) / z, y: this.vy + this.vh / 2 - (dot(d, this.u) * this.focal) / z, d: z };
  }
  scale(depth: number): number {
    return this.focal / depth;
  }
}

const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a: V3): V3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

/**
 * Canvas2D fallback for TV browsers without (usable) WebGL. Same camera logic, same layouts, simplified
 * visuals: flat court, players as shaded figures, ball with ground shadow. Gameplay is identical.
 */
export class CompatRenderer implements StageRenderer {
  readonly canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  layout: Layout = { kind: 'broadcast' };
  preset: CameraPreset = 'standard';
  showMarker = true;
  ballTrail = true;
  showcaseShift = 0;
  frameMs = 0;
  private court = courtById('hard');
  private colors: [string, string] = [PLAYER_COLORS[0], PLAYER_COLORS[1]];
  private time = 0;
  private camX: [number, number] = [0, 0];

  constructor(private host: HTMLElement) {
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
  }
  setCourt(id: CourtId): void {
    this.court = courtById(id);
  }
  setCharacters(ids: [string, string]): void {
    this.colors = [characterById(ids[0]).outfit.top, characterById(ids[1]).outfit.top];
  }
  playIntro(): void {}
  skipIntro(): void {}
  onEvents(): void {}

  render(fs: FrameState | null, dtMs: number): void {
    const t0 = performance.now();
    this.time += dtMs / 1000;
    const { ctx, canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    const pal = this.court.palette;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, pal.sky);
    sky.addColorStop(0.45, pal.skyHorizon);
    sky.addColorStop(0.46, pal.surround);
    sky.addColorStop(1, pal.surround);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const views: { cam: Cam2D; idx: 0 | 1 | null }[] = [];
    if (fs && this.layout.kind === 'split') {
      views.push({ cam: new Cam2D(0, 0, W / 2, H), idx: 0 }, { cam: new Cam2D(W / 2, 0, W / 2, H), idx: 1 });
    } else if (fs && this.layout.kind === 'single') {
      views.push({ cam: new Cam2D(0, 0, W, H), idx: this.layout.player });
    } else {
      const cam = new Cam2D(0, 0, W, H);
      const a = this.time * 0.05;
      cam.set({ x: Math.sin(a) * 18, y: 11, z: Math.cos(a) * 24 }, { x: 0, y: 0.5, z: 0 }, 44);
      views.push({ cam, idx: null });
    }
    for (const v of views) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(v.cam.vx, v.cam.vy, v.cam.vw, v.cam.vh);
      ctx.clip();
      if (v.idx !== null && fs) {
        const side: CourtSide = fs.score.ends[v.idx];
        const s = sideSign(side);
        const p = PRESET_2D[this.preset];
        const aspect = v.cam.vw / v.cam.vh;
        const narrow = Math.min(1, Math.max(0, (1.4 - aspect) / 0.6));
        const dist = p.dist + 3.6 * narrow;
        const height = p.height + 1.6 * narrow;
        const fov = p.fov + 14 * narrow;
        const tx = Math.max(-4.5, Math.min(4.5, fs.players[v.idx].x * 0.55 + fs.ball.x * 0.12));
        this.camX[v.idx] += (tx - this.camX[v.idx]) * Math.min(1, dtMs / 300);
        const x = this.camX[v.idx];
        v.cam.set({ x, y: height, z: s * (COURT.halfLength + dist) }, { x: x * 0.35, y: p.lookY, z: -s * (p.look - 0.6 * narrow) }, fov);
      }
      this.drawCourt(v.cam);
      if (fs) this.drawDynamic(v.cam, fs);
      ctx.restore();
    }
    if (views.length === 2) {
      ctx.fillStyle = '#040713';
      ctx.fillRect(W / 2 - 2, 0, 4, H);
    }
    this.frameMs = performance.now() - t0;
  }

  private poly(cam: Cam2D, pts: V3[], fill?: string, stroke?: string, lw = 2): void {
    const pr = pts.map((p) => cam.project(p));
    if (pr.some((p) => !p)) return;
    const c = this.ctx;
    c.beginPath();
    pr.forEach((p, i) => (i ? c.lineTo(p!.x, p!.y) : c.moveTo(p!.x, p!.y)));
    c.closePath();
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lw;
      c.stroke();
    }
  }

  private line(cam: Cam2D, a: V3, b: V3, color: string, lw: number): void {
    // Clip to the near plane by sub-dividing (court lines can pass behind the camera).
    const steps = 6;
    const c = this.ctx;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    let started = false;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const p = cam.project({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });
      if (!p) {
        started = false;
        continue;
      }
      if (started) c.lineTo(p.x, p.y);
      else c.moveTo(p.x, p.y);
      started = true;
    }
    c.stroke();
  }

  private drawCourt(cam: Cam2D): void {
    const pal = this.court.palette;
    const L = COURT.halfLength;
    const D = COURT.doublesHalfWidth;
    const S = COURT.singlesHalfWidth;
    const sl = COURT.serviceLineFromNet;
    this.poly(cam, [{ x: -D - 0.6, y: 0, z: -L - 1.5 }, { x: D + 0.6, y: 0, z: -L - 1.5 }, { x: D + 0.6, y: 0, z: L + 1.5 }, { x: -D - 0.6, y: 0, z: L + 1.5 }], pal.surface);
    const lw = Math.max(1, this.canvas.height / 400);
    const lines: [V3, V3][] = [
      [{ x: -D, y: 0, z: -L }, { x: D, y: 0, z: -L }],
      [{ x: -D, y: 0, z: L }, { x: D, y: 0, z: L }],
      [{ x: -D, y: 0, z: -L }, { x: -D, y: 0, z: L }],
      [{ x: D, y: 0, z: -L }, { x: D, y: 0, z: L }],
      [{ x: -S, y: 0, z: -L }, { x: -S, y: 0, z: L }],
      [{ x: S, y: 0, z: -L }, { x: S, y: 0, z: L }],
      [{ x: -S, y: 0, z: -sl }, { x: S, y: 0, z: -sl }],
      [{ x: -S, y: 0, z: sl }, { x: S, y: 0, z: sl }],
      [{ x: 0, y: 0, z: -sl }, { x: 0, y: 0, z: sl }],
    ];
    for (const [a, b] of lines) this.line(cam, a, b, pal.lines, lw);
    // Net
    const nh = COURT.netHeightCenter;
    this.poly(cam, [{ x: -D - 0.9, y: 0, z: 0 }, { x: D + 0.9, y: 0, z: 0 }, { x: D + 0.9, y: COURT.netHeightPost, z: 0 }, { x: 0, y: nh, z: 0 }, { x: -D - 0.9, y: COURT.netHeightPost, z: 0 }], 'rgba(10,14,30,0.55)', '#ffffff', lw * 1.5);
  }

  private drawDynamic(cam: Cam2D, fs: FrameState): void {
    const c = this.ctx;
    type Item = { d: number; draw: () => void };
    const items: Item[] = [];
    fs.players.forEach((p, i) => {
      const feet = cam.project({ x: p.x, y: 0, z: p.z });
      const head = cam.project({ x: p.x, y: 1.8, z: p.z });
      if (!feet || !head) return;
      items.push({
        d: feet.d,
        draw: () => {
          const h = feet.y - head.y;
          const w = h * 0.28;
          c.fillStyle = 'rgba(0,0,0,0.25)';
          c.beginPath();
          c.ellipse(feet.x, feet.y, w * 0.8, w * 0.22, 0, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = this.colors[i]!;
          c.beginPath();
          c.roundRect(feet.x - w / 2, head.y + h * 0.16, w, h * 0.84, w * 0.3);
          c.fill();
          c.fillStyle = i === 0 ? PLAYER_COLORS[0] : PLAYER_COLORS[1];
          c.fillRect(feet.x - w / 2, head.y + h * 0.16, w, h * 0.07);
          c.fillStyle = '#e0b48e';
          c.beginPath();
          c.arc(feet.x, head.y + h * 0.08, h * 0.08, 0, Math.PI * 2);
          c.fill();
          // Racket on the swing side.
          const swing = p.action.kind === 'forehand' || p.action.kind === 'backhand' || p.action.kind === 'serve' || p.action.kind === 'smash';
          const dir = p.action.kind === 'backhand' ? -1 : 1;
          c.strokeStyle = '#111';
          c.lineWidth = Math.max(2, w * 0.12);
          c.beginPath();
          c.moveTo(feet.x + (w / 2) * dir, head.y + h * 0.45);
          c.lineTo(feet.x + (w / 2 + (swing ? w * 1.1 : w * 0.5)) * dir, head.y + h * (swing ? 0.3 : 0.6));
          c.stroke();
        },
      });
    });
    const b = fs.ball;
    if (b.visible) {
      const pb = cam.project({ x: b.x, y: b.y, z: b.z });
      const sh = cam.project({ x: b.x, y: 0.01, z: b.z });
      if (pb && sh) {
        items.push({
          d: pb.d - 0.01,
          draw: () => {
            const r = Math.max(4, cam.scale(pb.d) * 0.08);
            c.fillStyle = 'rgba(0,0,0,0.35)';
            c.beginPath();
            c.ellipse(sh.x, sh.y, r, r * 0.35, 0, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = '#e6ff4a';
            c.strokeStyle = '#1a1a1a';
            c.lineWidth = Math.max(1.5, r * 0.25);
            c.beginPath();
            c.arc(pb.x, pb.y, r, 0, Math.PI * 2);
            c.fill();
            c.stroke();
          },
        });
      }
    }
    if (fs.landing && this.showMarker) {
      const lp = cam.project({ x: fs.landing[0], y: 0.01, z: fs.landing[1] });
      if (lp) {
        const r = Math.max(5, cam.scale(lp.d) * 0.25);
        c.strokeStyle = 'rgba(198,255,61,0.8)';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(lp.x, lp.y, r, r * 0.35, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
    items.sort((a, b2) => b2.d - a.d).forEach((it) => it.draw());
  }

  dispose(): void {
    this.canvas.remove();
  }
}
