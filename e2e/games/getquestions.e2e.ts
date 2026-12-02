import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/* Approve questions: a reviewer sees only their own. The Details popup opens by itself the first time and is kept in the browser;
   in dummy mode the made-up batches are given on opening (no empty page first); Get questions (in the middle, when there is
   nothing to check) gives more; and the first batches bring a tour of what each button does. */

const pick = async (page: Page, id: string, option: string) => {
  await page.locator(id).click();
  await page.getByRole('option', { name: option, exact: true }).first().click();
};

/** Approves every batch on the page, one after the other (the flagged-questions box may ask first). */
async function approveEverything(page: Page) {
  const batches = page.locator('section[aria-label^="Batch:"]');
  while (await batches.count()) {
    const before = await batches.count();
    await batches.first().getByRole('button', { name: /^Approve all/ }).click();
    const anyway = page.getByRole('button', { name: 'Approve all anyway' });
    if (await anyway.waitFor({ timeout: 1200 }).then(() => true, () => false)) await anyway.click();
    await expect(batches).toHaveCount(before - 1);
  }
}

test('the first time: the Details popup opens by itself, the batches are already there in dummy mode, then a tour', async ({ page }) => {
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

  // dummy mode: the made-up batches are there at once, one chapter each, with no name or email of whoever sent them, and no counts
  const batches = page.locator('section[aria-label^="Batch:"]');
  await expect(batches.first().getByRole('button', { name: /^Approve all/ })).toBeVisible();
  expect(await batches.count()).toBeGreaterThan(0);
  await expect(page.locator('body')).not.toContainText(/@example\.com|Rohan|Priya|Meera/);
  await expect(page.getByRole('tab', { name: 'Waiting', exact: true })).toBeVisible(); // no number on the tab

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
  await approveEverything(page);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /All checked/ })).toBeVisible();

  // the main button is in the middle of the page
  const box = (await page.getByRole('button', { name: 'Get questions' }).boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(view.width * 0.12);

  // what they approved is theirs alone, under Approved
  await page.getByRole('tab', { name: 'Approved', exact: true }).click();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();

  // next visit: no popup, no tour, the details are still there, and the batches are given again
  await page.reload();
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await expect(page.locator('section[aria-label^="Batch:"]').first()).toBeVisible();
  // the site's own "What's new" popup can open late over the page: close it if it did
  if (await page.getByRole('dialog').first().waitFor({ timeout: 4000 }).then(() => true, () => false)) await page.keyboard.press('Escape');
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
  await expect(page.locator('section[aria-label^="Batch:"]').first()).toBeVisible(); // given on opening, without details
  await approveEverything(page); // decided: Get questions comes back
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(popup).toBeVisible();
  await pick(page, '#details-board', 'ISC');
  await pick(page, '#details-grade', 'Class 12');
  await popup.getByRole('button', { name: 'Save and get questions' }).click();
  await expect(page.locator('section[aria-label^="Batch:"]').first().or(page.getByText(/No waiting batch fits/))).toBeVisible();
});

test('a person sees only what they approved and rejected themselves, never the whole pile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games');
  await expect(page.locator('section[aria-label^="Batch:"]').first()).toBeVisible();
  // Rejected: only theirs (the dummy "you" rejected two chapters; the others' rejections are never loaded)
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await expect(page.getByText('The questions you rejected, with the reason you gave.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();
  const own = await page.getByRole('button', { name: /Chapter/ }).count();
  expect(own).toBeGreaterThan(0);
  expect(own).toBeLessThan(5);
  await expect(page.locator('body')).not.toContainText(/\d+ (questions? )?waiting/i);
});
