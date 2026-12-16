import { expect, test } from '@playwright/test';
import { newPhone, openTv, closeAll } from './helpers';

test.afterEach(closeAll);

/** Visual QA captures at TV and phone resolutions. Also checks the phone UI never scrolls sideways. */
const TV_SIZES = [
  [1280, 720],
  [1920, 1080],
  [3840, 2160],
] as const;
const PHONE_SIZES = [
  [360, 740],
  [390, 844],
  [430, 932],
  [844, 390],
] as const;

for (const [w, h] of TV_SIZES) {
  test(`TV lobby ${w}x${h}`, async ({ browser }) => {
    const { tv } = await openTv(browser, { width: w, height: h });
    await tv.waitForTimeout(1500);
    await tv.screenshot({ path: `qa-screenshots/tv-lobby-${w}x${h}.png` });
    // Key UI stays inside the 5% overscan-safe area.
    const qr = (await tv.getByTestId('tv-qr').boundingBox())!;
    expect(qr.x).toBeGreaterThanOrEqual(w * 0.05 - 2);
    expect(qr.y).toBeGreaterThanOrEqual(h * 0.05 - 2);
  });
}

for (const [w, h] of PHONE_SIZES) {
  test(`phone screens ${w}x${h}`, async ({ browser }) => {
    const { code } = await openTv(browser);
    const { page } = await newPhone(browser, { width: w, height: h });
    await page.goto(`/p/${code}?sim=1`);
    await page.getByTestId('name-input').fill('Visual');
    await page.screenshot({ path: `qa-screenshots/phone-name-${w}x${h}.png` });
    await page.getByTestId('name-next').click();
    await expect(page.getByTestId('char-next')).toBeVisible();
    await page.screenshot({ path: `qa-screenshots/phone-character-${w}x${h}.png` });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
