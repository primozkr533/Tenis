import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const PHONE = { width: 390, height: 844 };

// Contexts are tracked and closed after every test: a forgotten 4K WebGL TV page keeps rendering and
// starves the following tests of CPU.
const opened: BrowserContext[] = [];
export async function closeAll(): Promise<void> {
  await Promise.all(opened.splice(0).map((c) => c.close().catch(() => undefined)));
}

export async function openTv(browser: Browser, opts: { width?: number; height?: number; query?: string } = {}): Promise<{ tv: Page; code: string; ctx: BrowserContext }> {
  const ctx = await browser.newContext({ viewport: { width: opts.width ?? 1280, height: opts.height ?? 720 } });
  opened.push(ctx);
  const tv = await ctx.newPage();
  await tv.goto(`/${opts.query ?? ''}`);
  await expect(tv.getByTestId('tv-code')).toBeVisible();
  const code = (await tv.getByTestId('tv-code').innerText()).replace(/\s/g, '');
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  return { tv, code, ctx };
}

export async function newPhone(browser: Browser, size = PHONE): Promise<{ page: Page; ctx: BrowserContext }> {
  const ctx = await browser.newContext({ viewport: size, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  opened.push(ctx);
  const page = await ctx.newPage();
  return { page, ctx };
}

/** Walks a phone through name, character, hand and either simulated-motion calibration or touch controls. */
export async function setupPhone(page: Page, code: string, o: { name: string; character?: string; controller?: 'motion' | 'touch'; autoplay?: boolean; query?: string }) {
  await page.goto(`/p/${code}?sim=1${o.autoplay ? '&autoplay=1' : ''}${o.query ?? ''}`);
  await page.getByTestId('name-input').fill(o.name);
  await page.getByTestId('name-next').click();
  if (o.character) await page.getByTestId(`char-${o.character}`).click();
  await page.getByTestId('char-next').click();
  await page.getByTestId('hand-right').click();
  if (o.controller === 'touch') {
    await page.getByTestId('use-touch').click();
  } else {
    await page.getByTestId('enable-motion').click();
    await calibrate(page);
  }
  await expect(page.getByTestId('phone-lobby')).toBeVisible();
}

export async function calibrate(page: Page) {
  await page.getByTestId('cal-hold').click();
  for (let i = 0; i < 30; i++) {
    if (await page.getByTestId('cal-done').count()) break;
    const g = page.getByTestId('sim-gesture');
    if (await g.count()) {
      await g.click({ timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    } else await page.waitForTimeout(400);
  }
  await expect(page.getByTestId('cal-quality')).toBeVisible();
  await page.getByTestId('cal-done').click();
}

export type TvCounters = { hits: number[]; whiffs: number[]; points: number; calls: string[] };
export const tvCounters = (tv: Page) => tv.evaluate(() => (window as unknown as { __tv?: TvCounters }).__tv ?? { hits: [0, 0], whiffs: [0, 0], points: 0, calls: [] });
