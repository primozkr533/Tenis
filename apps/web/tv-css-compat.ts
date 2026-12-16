import { transform } from 'lightningcss';
import type { Plugin } from 'vite';

/**
 * Smart TV browsers (Tizen / webOS) run Chromium 68–94 engines. Tailwind 4 output relies on cascade layers
 * (Chromium 99+), which those engines ignore entirely, leaving the TV unstyled. This post-build step:
 *  1. unwraps `@layer` blocks in their declared order (theme → base → components → utilities), which keeps
 *     the cascade order Tailwind intends, and
 *  2. lowers newer syntax (nesting, color-mix with static colours, etc.) with Lightning CSS for Chromium 68.
 */
export function unwrapLayers(css: string): string {
  let out = css.replace(/@layer\s+[\w-]+(\s*,\s*[\w-]+)*\s*;/g, '');
  for (;;) {
    const m = /@layer\s+[\w-]+\s*\{/.exec(out);
    if (!m) break;
    const start = m.index;
    const open = start + m[0].length;
    let depth = 1;
    let i = open;
    for (; i < out.length && depth > 0; i++) {
      if (out[i] === '{') depth++;
      else if (out[i] === '}') depth--;
    }
    out = out.slice(0, start) + out.slice(open, i - 1) + out.slice(i);
  }
  return out;
}

export function tvCssCompat(): Plugin {
  return {
    name: 'swing-tv-css-compat',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
        const src = typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);
        const flat = unwrapLayers(src);
        const res = transform({
          filename: file.fileName,
          code: new TextEncoder().encode(flat),
          minify: true,
          targets: { chrome: 68 << 16, safari: 13 << 16, firefox: 78 << 16 },
        });
        file.source = new TextDecoder().decode(res.code);
      }
    },
  };
}
