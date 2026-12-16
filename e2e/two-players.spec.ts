import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, tvCounters, closeAll } from './helpers';

test.afterEach(closeAll);

test('two players: approval, split-screen, shared match', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const { page: a } = await newPhone(browser);
  await setupPhone(a, code, { name: 'Host', autoplay: true });

  const { page: b } = await newPhone(browser);
  await b.goto(`/p/${code}?sim=1&autoplay=1`);
  await b.getByTestId('name-input').fill('Guest');
  await b.getByTestId('name-next').click();
  await expect(b.getByText('Waiting for the host to let you in')).toBeVisible();
  await expect(a.getByTestId('approval')).toContainText('Guest');
  await a.getByTestId('approve').click();

  // Guest continues its own setup after approval.
  await b.getByTestId('char-next').click();
  await b.getByTestId('hand-right').click();
  await b.getByTestId('enable-motion').click();
  const { calibrate } = await import('./helpers');
  await calibrate(b);
  await expect(b.getByTestId('phone-lobby')).toBeVisible();

  await a.getByRole('button', { name: 'Two players' }).click();
  await expect(a.getByTestId('start-match')).toBeEnabled();
  await a.getByTestId('start-match').click();

  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });
  const layout = await tv.evaluate(() => (window as unknown as { __stage: { renderer: { layout: { kind: string } } } }).__stage.renderer.layout.kind);
  expect(layout).toBe('split');
  await expect(a.getByTestId('controller')).toBeVisible();
  await expect(b.getByTestId('controller')).toBeVisible();
  await expect.poll(async () => {
    const c = await tvCounters(tv);
    return c.hits[0] + c.hits[1];
  }, { timeout: 90_000 }).toBeGreaterThan(1);
  await tv.screenshot({ path: 'qa-screenshots/tv-split-1280x720.png' });
});
