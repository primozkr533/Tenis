import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, tvCounters, closeAll } from './helpers';

test.afterEach(closeAll);

test('single player: TV room, phone becomes host, calibrates with simulated motion, plays vs computer', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  await expect(tv.getByTestId('tv-qr')).toBeVisible();

  const { page: phone } = await newPhone(browser);
  await setupPhone(phone, code, { name: 'Ana', character: 'nina', autoplay: true });
  await expect(phone.getByTestId('host-panel')).toBeVisible();
  await expect(tv.getByTestId('tv-player-0')).toContainText('Ana');

  await phone.getByTestId('start-match').click();
  await expect(phone.getByTestId('controller')).toBeVisible();
  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });
  await expect(tv.getByTestId('scoreboard')).toContainText('Ana');

  // The simulated phone swings through the real motion engine; the server registers real hits.
  await expect.poll(async () => (await tvCounters(tv)).hits[0], { timeout: 90_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await tvCounters(tv)).points, { timeout: 90_000 }).toBeGreaterThan(1);
  const metrics = await (await tv.request.get('/api/metrics')).json();
  expect(metrics.activeMatches).toBeGreaterThanOrEqual(1);
});
