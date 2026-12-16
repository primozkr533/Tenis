import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, tvCounters, closeAll } from './helpers';

test.afterEach(closeAll);

test('touch fallback controller swings register in practice mode', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const { page: phone } = await newPhone(browser);
  await setupPhone(phone, code, { name: 'Tap', controller: 'touch' });
  await phone.getByRole('button', { name: 'Practice', exact: true }).click();
  await phone.getByTestId('start-match').click();
  await expect(phone.getByTestId('touch-pad')).toBeVisible();
  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });
  const pad = (await phone.getByTestId('touch-pad').boundingBox())!;
  // Swipe repeatedly on the forehand half; at least one should connect with the machine's feeds.
  for (let i = 0; i < 40; i++) {
    const c = await tvCounters(tv);
    if (c.hits[0] > 0) break;
    const x0 = pad.x + pad.width * 0.85;
    const y = pad.y + pad.height * 0.6;
    await phone.mouse.move(x0, y);
    await phone.mouse.down();
    await phone.mouse.move(x0 - 120, y - 30, { steps: 4 });
    await phone.mouse.up();
    await phone.waitForTimeout(450);
  }
  const c = await tvCounters(tv);
  expect(c.hits[0] + c.whiffs[0]).toBeGreaterThan(0);
});

test('Slovenian and Italian translations', async ({ browser }) => {
  const { tv } = await openTv(browser, { query: '?lang=sl' });
  await expect(tv.getByText('Skeniraj in igraj')).toBeVisible();
  const { page } = await newPhone(browser);
  await page.goto('/join?lang=it');
  await expect(page.getByText('Unisciti a una partita')).toBeVisible();
});
