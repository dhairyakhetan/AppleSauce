import { expect, test } from '@playwright/test';
import { open } from './helpers';

/* The Team page: admins manage the team and see what each person has approved and rejected (the last 7 days and all time);
   HoDs see the same numbers and nothing to change; members don't have the page. */

test('admins see the numbers and the controls; HoDs see only the numbers; members have no Team tab', async ({ page }) => {
  await open(page, '/games/team');
  const nav = page.getByRole('navigation', { name: 'Games team' });
  await expect(page.getByRole('heading', { name: 'What each person has decided' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Questions each person has approved and rejected' });
  await expect(table.getByRole('columnheader', { name: 'Last 7 days' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'All time' })).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: 'Vikram Singh' })).toContainText(/\d/); // someone who has decided questions
  await expect(page.getByRole('heading', { name: 'Add someone' })).toBeVisible();

  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Team' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What each person has decided' })).toBeVisible();
  await expect(table).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add someone' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Team' })).toHaveCount(0);
});
