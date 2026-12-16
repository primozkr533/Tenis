export type Quality = 'high' | 'medium' | 'low' | 'compat';

export interface QualityInfo {
  quality: Quality;
  reason: string;
  webgl: boolean;
  tvBrowser: string | null;
}

/** Detects the smart TV browser family from the user agent (Tizen, webOS, Android TV / Google TV). */
export function tvBrowser(ua = navigator.userAgent): string | null {
  if (/Tizen/i.test(ua)) return 'Samsung Tizen';
  if (/Web0S|webOS|NetCast/i.test(ua)) return 'LG webOS';
  if (/Android TV|GoogleTV|BRAVIA|AFT[A-Z]|SMART-TV|SmartTV|HbbTV/i.test(ua)) return 'Android/Google TV';
  return null;
}

export function detectQuality(override?: string | null): QualityInfo {
  const tv = tvBrowser();
  let webgl: boolean;
  let renderer = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    webgl = !!gl;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    }
  } catch {
    webgl = false;
  }
  if (override === 'high' || override === 'medium' || override === 'low' || override === 'compat') return { quality: override, reason: 'url override', webgl, tvBrowser: tv };
  if (!webgl) return { quality: 'compat', reason: 'WebGL unavailable', webgl, tvBrowser: tv };
  if (/SwiftShader|llvmpipe|Software/i.test(renderer)) return { quality: 'low', reason: `software renderer (${renderer})`, webgl, tvBrowser: tv };
  if (tv) return { quality: 'medium', reason: `TV browser: ${tv}`, webgl, tvBrowser: tv };
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (mem <= 2) return { quality: 'low', reason: 'low device memory', webgl, tvBrowser: tv };
  if (/Mali-4|Adreno \(TM\) 3|PowerVR/i.test(renderer)) return { quality: 'medium', reason: renderer, webgl, tvBrowser: tv };
  return { quality: 'high', reason: renderer || 'default', webgl, tvBrowser: tv };
}

/** Adaptive resolution: lowers the pixel ratio when frames are slow, raises it again when there is headroom. */
export class AdaptiveResolution {
  private samples: number[] = [];
  scale: number;
  constructor(private readonly max: number, private readonly min = 0.5, private readonly target = 1000 / 55) {
    this.scale = max;
  }
  frame(ms: number): boolean {
    this.samples.push(ms);
    if (this.samples.length < 90) return false;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    const prev = this.scale;
    if (avg > this.target * 1.15) this.scale = Math.max(this.min, this.scale - 0.15);
    else if (avg < this.target * 0.75) this.scale = Math.min(this.max, this.scale + 0.1);
    return prev !== this.scale;
  }
}
