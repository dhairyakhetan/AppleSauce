import { expect, test } from '@playwright/test';
import { dismissPopups } from './helpers';

/* A database that hasn't had games_update.sql (dummy mode: ?dummy=1&legacy=1): nothing breaks. HoDs and admins see everything waiting, as
   before, with no Get questions or Details; members land on Write questions; Write, Try the games and Team keep working. */
const old = '?dummy=1&legacy=1';
async function go(page: import('@playwright/test').Page, path: string) {
  await page.goto(`${path}${old}`);
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await dismissPopups(page);
}

test('an admin lands on Approve questions with everything waiting, an explanation, and no Get questions or Details', async ({ page }) => {
  await go(page, '/games');
  await expect(page.getByRole('heading', { name: 'Approve questions' })).toBeVisible();
  await expect(page.getByText("The database hasn't had its latest update yet")).toBeVisible();
  await expect(page.locator('section[aria-label^="Batch"]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get questions' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Details' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Rejected' }).click();
  await expect(page.getByRole('tabpanel')).toBeVisible();
});

test('approving still works, and no Get questions pop-ups appear', async ({ page }) => {
  await go(page, '/games');
  const first = page.locator('section[aria-label^="Batch"]').first();
  await expect(first).toBeVisible();
  const before = await page.locator('section[aria-label^="Batch"]').count();
  await first.getByRole('button', { name: /^Approve all/ }).click();
  const ask = page.getByRole('dialog');
  if (await ask.count()) await ask.getByRole('button', { name: /Approve all anyway/ }).click();
  await expect(page.locator('section[aria-label^="Batch"]')).toHaveCount(before - 1);
  await expect(page.getByRole('dialog')).toHaveCount(0); // no Details popup, no tour
});

test('a member lands on Write questions and has no Approve tab', async ({ page }) => {
  await go(page, '/games');
  await page.getByRole('button', { name: 'Member' }).click();
  await expect(page.getByRole('heading', { name: 'Write questions' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Approve questions/ })).toHaveCount(0);
});

test('Write questions, Try the games and Team still open', async ({ page }) => {
  await go(page, '/games/write');
  await expect(page.locator('textarea#q')).toBeVisible();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Try the games/ }).click();
  await expect(page.getByText('What are you revising?')).toBeVisible();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Team/ }).click();
  await expect(page.getByRole('heading', { name: 'Team', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
