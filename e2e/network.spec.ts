import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, tvCounters, closeAll } from './helpers';

test.afterEach(closeAll);

test('match keeps working with 150 ms added phone latency', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const { page: phone, ctx } = await newPhone(browser);
  const cdp = await ctx.newCDPSession(phone);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1_500_000, uploadThroughput: 750_000 });
  await setupPhone(phone, code, { name: 'Lag', autoplay: true });
  await phone.getByTestId('start-match').click();
  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });
  await expect.poll(async () => (await tvCounters(tv)).points, { timeout: 120_000 }).toBeGreaterThan(1);
  const c = await tvCounters(tv);
  expect(c.hits[0] + c.whiffs[0]).toBeGreaterThan(0);
});
