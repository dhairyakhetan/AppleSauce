import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/* Approve questions: Get questions is the main button, in the middle. The Details popup opens by itself the first time and is
   kept in the browser; the made-up waiting questions of dummy mode stay out of sight until Get questions has given the
   person some; and the first batches bring a tour of what each button does. */

const pick = async (page: Page, id: string, option: string) => {
  await page.locator(id).click();
  await page.getByRole('option', { name: option, exact: true }).first().click();
};

test('the first time: the Details popup opens by itself, nothing shows until Get questions, then batches and a tour', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games', true);
  const popup = page.getByRole('dialog', { name: 'Your details' });
  await expect(popup).toBeVisible(); // by itself

  // asks for what is missing
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup.getByRole('alert')).toHaveText('Pick your board.');
  await pick(page, '#details-board', 'ISC');
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup.getByRole('alert')).toHaveText('Pick your class.');
  await pick(page, '#details-grade', 'Class 12');
  await popup.getByRole('button', { name: 'Physics', exact: true }).click();
  await expect(popup.getByRole('button', { name: 'Physics', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup).toHaveCount(0);

  // dummy mode: none of the made-up waiting questions until Get questions
  await expect(page.locator('section[aria-label^="Batch from"]')).toHaveCount(0);
  await expect(page.getByText('Press Get questions to be given a few batches to check.')).toBeVisible();

  // the main button, in the middle of the page
  const get = page.getByRole('button', { name: 'Get questions' });
  const box = (await get.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(view.width * 0.12);
  await get.click();
  await expect(page.getByRole('status').filter({ hasText: /You got \d+ batch/ })).toBeVisible();
  await expect(page.locator('section[aria-label^="Batch from"]').first().getByText('Yours', { exact: true })).toBeVisible();

  // the tour, once: each step points at a button; Skip or Got it closes it for good
  const tour = page.getByRole('dialog', { name: 'What each button does' });
  await expect(tour).toBeVisible();
  await expect(tour.getByRole('heading', { name: 'Get questions' })).toBeVisible();
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour.getByRole('heading', { name: 'Details' })).toBeVisible();
  await tour.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(tour).toHaveCount(0);

  // Get questions is out of the way while a batch of theirs has a question waiting, and comes back when every one is decided
  await expect(page.getByRole('button', { name: 'Get questions' })).toHaveCount(0);
  await expect(page.getByText(/Get questions comes back when/)).toBeVisible();
  await page.keyboard.press('Escape'); // the site's own "What's new" popup can open late over the page: close it if it did
  await page.locator('section[aria-label^="Batch from"]').first().getByRole('button', { name: /^Approve all/ }).click();
  const anyway = page.getByRole('button', { name: 'Approve all anyway' });
  if (await anyway.waitFor({ timeout: 1500 }).then(() => true, () => false)) await anyway.click();
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();

  // next visit: no popup, no tour, and the details are still there
  await page.reload();
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(popup).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Physics', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
});

test('pressing Get questions before there are details asks for them in the popup, then goes on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games'); // not a first visit: the popup does not open by itself
  const popup = page.getByRole('dialog', { name: 'Your details' });
  await expect(popup).toHaveCount(0);
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(popup).toBeVisible();
  await pick(page, '#details-board', 'ISC');
  await pick(page, '#details-grade', 'Class 12');
  await popup.getByRole('button', { name: 'Save and get questions' }).click();
  await expect(page.getByRole('status').filter({ hasText: /You got \d+ batch/ })).toBeVisible();
});
