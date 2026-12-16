import { CompatRenderer, type StageRenderer } from './compat';
import { GameRenderer } from './renderer';
import { detectQuality, type QualityInfo } from './quality';
import type { FrameState, WorldSource } from './world';

/**
 * Owns the renderer and the animation loop. A Stage shows whatever WorldSource is attached: a local
 * simulation (lobby warm-up, developer demo) or the server-authoritative network match.
 */
export class Stage {
  readonly renderer: StageRenderer;
  readonly info: QualityInfo;
  source: WorldSource | null = null;
  onFrame?: (fs: FrameState | null, dtMs: number) => void;
  private raf = 0;
  private last = 0;
  private running = false;
  fps = 60;
  private fpsAcc = { n: 0, t: 0 };
  private ro: ResizeObserver | null = null;

  constructor(host: HTMLElement, qualityOverride?: string | null) {
    this.info = detectQuality(qualityOverride);
    let r: StageRenderer;
    if (this.info.quality === 'compat') r = new CompatRenderer(host);
    else {
      try {
        r = new GameRenderer(host, this.info.quality);
      } catch {
        r = new CompatRenderer(host);
        this.info = { ...this.info, quality: 'compat', reason: 'WebGL context creation failed' };
      }
    }
    this.renderer = r;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.renderer.resize());
      this.ro.observe(host);
    } else window.addEventListener('resize', this.onResize);
  }

  private onResize = () => this.renderer.resize();

  setSource(src: WorldSource | null): void {
    if (this.source && this.source !== src) this.source.dispose();
    this.source = src;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (t: number) => {
      if (!this.running) return;
      const dt = Math.min(250, t - this.last);
      this.last = t;
      this.step(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Renders exactly one frame (used by the loop and by deterministic visual tests). */
  step(dtMs: number): void {
    const fs = this.source ? this.source.frame(dtMs) : null;
    this.renderer.render(fs, dtMs);
    this.onFrame?.(fs, dtMs);
    this.fpsAcc.n++;
    this.fpsAcc.t += dtMs;
    if (this.fpsAcc.t > 1000) {
      this.fps = Math.round((this.fpsAcc.n * 1000) / this.fpsAcc.t);
      this.fpsAcc = { n: 0, t: 0 };
    }
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose(): void {
    this.stop();
    this.ro?.disconnect();
    window.removeEventListener('resize', this.onResize);
    this.source?.dispose();
    this.renderer.dispose();
  }
}
