import { expect, test } from '@playwright/test';
import { open } from './helpers';

/* Approving is the main job: /games opens Approve questions for HoDs and admins, first in the tabs; everyone on the team lands on Approve questions (members can approve too). */
test('an admin lands on Approve questions, first in the tabs, and Write questions is one click away', async ({ page }) => {
  await open(page, '/games');
  await expect(page.getByRole('heading', { name: 'Approve questions' })).toBeVisible();
  const tabs = await page.getByRole('navigation', { name: 'Games team' }).getByRole('link').allInnerTexts();
  expect(tabs[0]).toMatch(/^Approve questions/);
  expect(tabs[1]).toMatch(/^Write questions/);
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Write questions/ }).click();
  await expect(page).toHaveURL(/\/games\/write/);
  await expect(page.getByRole('heading', { name: 'Write questions' })).toBeVisible();
});

test('a member lands on Approve questions at /games too, and Write questions is one click away', async ({ page }) => {
  await open(page, '/games');
  await page.getByRole('button', { name: 'Member' }).click();
  await expect(page.getByRole('heading', { name: 'Approve questions' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Write questions/ }).click();
  await expect(page.getByRole('heading', { name: 'Write questions' })).toBeVisible();
});

test('/games/approve still works for HoDs', async ({ page }) => {
  await open(page, '/games/approve');
  await expect(page.getByRole('heading', { name: 'Approve questions' })).toBeVisible();
});
