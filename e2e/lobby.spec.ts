import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, closeAll } from './helpers';

test.afterEach(closeAll);

test('rooms are isolated and host controls admission (decline, full, remove)', async ({ browser }) => {
  const { code } = await openTv(browser);
  const { code: other } = await openTv(browser);
  expect(other).not.toBe(code);

  const { page: host } = await newPhone(browser);
  await setupPhone(host, code, { name: 'Boss', controller: 'touch' });

  // Declined request
  const { page: p2 } = await newPhone(browser);
  await p2.goto(`/p/${code}?sim=1`);
  await p2.getByTestId('name-input').fill('Nope');
  await p2.getByTestId('name-next').click();
  await expect(host.getByTestId('approval')).toContainText('Nope');
  await host.getByRole('button', { name: 'Decline' }).click();
  await expect(p2.getByTestId('phone-error')).toContainText('declined');

  // Approved, then a third phone finds the room full
  const { page: p3 } = await newPhone(browser);
  await p3.goto(`/p/${code}?sim=1`);
  await p3.getByTestId('name-input').fill('Second');
  await p3.getByTestId('name-next').click();
  await host.getByTestId('approve').click();
  await expect(p3.getByTestId('char-next')).toBeVisible();

  const { page: p4 } = await newPhone(browser);
  await p4.goto(`/p/${code}?sim=1`);
  await p4.getByTestId('name-input').fill('Third');
  await p4.getByTestId('name-next').click();
  await expect(p4.getByTestId('phone-error')).toContainText('two players');

  // Host removes the second player
  await host.getByRole('button', { name: 'Remove' }).click();
  await expect(p3.getByTestId('phone-error')).toContainText('removed');

  // A phone in the other room is unaffected and becomes host there
  const { page: q } = await newPhone(browser);
  await setupPhone(q, other, { name: 'Elsewhere', controller: 'touch' });
  await expect(q.getByTestId('host-panel')).toBeVisible();
});

test('invalid code shows a clear error', async ({ browser }) => {
  const { page } = await newPhone(browser);
  await page.goto('/p/ZZZZZZ');
  await page.getByTestId('name-input').fill('X');
  await page.getByTestId('name-next').click();
  await expect(page.getByTestId('phone-error')).toBeVisible();
});
