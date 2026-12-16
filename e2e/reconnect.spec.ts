import { expect, test } from '@playwright/test';
import { newPhone, openTv, setupPhone, closeAll } from './helpers';

test.afterEach(closeAll);

test('phone reload mid-match pauses the game and resumes it in the same slot', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const { page: phone } = await newPhone(browser);
  await setupPhone(phone, code, { name: 'Zoe', autoplay: true });
  await phone.getByTestId('start-match').click();
  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });

  await phone.reload();
  // The server pauses while the participant is away; the phone rejoins with its session token.
  await expect(phone.getByTestId('controller')).toBeVisible({ timeout: 30_000 });
  await expect(tv.getByTestId('pause-overlay')).toBeHidden({ timeout: 30_000 });
  await expect(tv.getByTestId('scoreboard')).toContainText('Zoe');
});

test('host can pause and resume with a synchronised countdown', async ({ browser }) => {
  const { tv, code } = await openTv(browser);
  const { page: phone } = await newPhone(browser);
  await setupPhone(phone, code, { name: 'Max', controller: 'touch' });
  await phone.getByTestId('start-match').click();
  await expect(tv.getByTestId('scoreboard')).toBeVisible({ timeout: 40_000 });
  const hold = phone.getByTestId('hold-pause');
  const box = (await hold.boundingBox())!;
  await phone.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await phone.mouse.down();
  await phone.waitForTimeout(1000);
  await phone.mouse.up();
  await expect(phone.getByTestId('pause-menu')).toBeVisible();
  await expect(tv.getByTestId('pause-overlay')).toBeVisible();
  await phone.getByTestId('resume').click();
  await expect(tv.getByTestId('pause-overlay')).toContainText(/Resuming|GO|\d/);
  await expect(tv.getByTestId('pause-overlay')).toBeHidden({ timeout: 10_000 });
});
