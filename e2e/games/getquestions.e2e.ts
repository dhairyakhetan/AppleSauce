import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/* Approve questions: the Details button under the tabs opens "Your details" (board, grade, subjects), kept in the browser, and
   Get questions gives the person a few batches that fit, marked Yours, at the top of Waiting. */

const pick = async (page: Page, id: string, option: string) => {
  await page.locator(id).click();
  await page.getByRole('option', { name: option, exact: true }).first().click();
};

test('Get questions asks for the details the first time, then gives batches and remembers them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games');
  const details = page.getByRole('form', { name: 'Your details' });
  await expect(details).toHaveCount(0);

  // the first time: no details, so it asks for them, and goes on once they are saved
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(details).toBeVisible();
  await page.getByRole('button', { name: 'Save and get questions' }).click();
  await expect(details.getByRole('alert')).toHaveText('Pick your board.');
  await pick(page, '#details-board', 'ISC');
  await page.getByRole('button', { name: 'Save and get questions' }).click();
  await expect(details.getByRole('alert')).toHaveText('Pick your grade.');
  await pick(page, '#details-grade', 'Class 12');
  await details.getByRole('button', { name: 'Physics', exact: true }).click();
  await expect(details.getByRole('button', { name: 'Physics', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Save and get questions' }).click();

  await expect(details).toHaveCount(0); // closes by itself
  await expect(page.getByRole('status').filter({ hasText: /You got \d+ batch/ })).toBeVisible();
  const mine = page.locator('section[aria-label^="Batch from"]').first();
  await expect(mine.getByText('Yours', { exact: true })).toBeVisible(); // pinned at the top

  // next time: straight to the claim, and the details are still there under Details
  await page.reload();
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(details).toBeVisible();
  await expect(details.getByRole('button', { name: 'Physics', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Save details' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(details).toHaveCount(0);
});
