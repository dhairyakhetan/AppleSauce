import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/* Approve questions: a reviewer sees only their own, and only on their own ask. The Details popup opens by itself the first time and is
   kept in the browser; nothing is given until Get questions is pressed (in dummy mode too), and pressing it with no details asks for them;
   they are given their own class first, and when that is finished asked whether to go on with the classes below it (never above); and
   every ten batches in a session a small celebration asks whether to go on. The first batches bring a tour of what each button does. */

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
const batches = (page: Page) => page.locator('section[aria-label^="Batch:"]');
/** The site's own "What's new" popup can open late over the page: close it if it did. */
const dismissLate = async (page: Page) => { if (await page.getByRole('dialog').first().waitFor({ timeout: 2500 }).then(() => true, () => false)) await page.keyboard.press('Escape'); };

test('the first time: the Details popup opens by itself, nothing is given until Get questions, then a tour; own class first, then the classes below on a yes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games', true);
  const popup = page.getByRole('dialog', { name: 'Your details' });
  await expect(popup).toBeVisible(); // by itself

  // asks for what is missing
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup.getByRole('alert')).toHaveText('Pick your board.');
  await pick(page, '#details-board', 'CBSE');
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup.getByRole('alert')).toHaveText('Pick your class.');
  await pick(page, '#details-grade', 'Class 9');
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup).toHaveCount(0);

  // dummy mode too: nothing is given until they ask; no name, no email, no count anywhere
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ready to check some questions?' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/@example\.com|Rohan|Priya|Meera/);

  // the main button is in the middle of the page
  const get = page.getByRole('button', { name: 'Get questions' });
  const box = (await get.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(view.width * 0.12);
  await get.click();
  await expect(batches(page)).toHaveCount(1); // their own class (9) first: not a lower one

  // the tour, once: each step points at a button; Skip closes it for good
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
  await page.keyboard.press('Escape'); // a late site popup, if one opened
  await approveEverything(page);
  await expect(page.getByRole('heading', { name: /All checked/ })).toBeVisible();

  // their own class is finished: asked whether to go on; No leaves it there, and asking again asks again
  await page.getByRole('button', { name: 'Get questions' }).click();
  const finished = page.getByRole('dialog', { name: 'The questions for CBSE Class 9 are finished' });
  await expect(finished).toBeVisible();
  await expect(finished).toContainText('never given questions from a class above yours');
  await finished.getByRole('button', { name: 'No, leave' }).click();
  await expect(finished).toHaveCount(0);
  await expect(batches(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(finished).toBeVisible();
  // Yes: the classes below (class 7 here), and the next press says there is nothing more, with no further question
  await finished.getByRole('button', { name: 'Yes, continue' }).click();
  await expect(batches(page)).toHaveCount(1);
  await approveEverything(page);
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(page.getByText(/no more questions for your board, up to your class/)).toBeVisible();
  await expect(finished).toHaveCount(0);

  // what they approved is theirs alone, under Approved
  await page.getByRole('tab', { name: 'Approved', exact: true }).click();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();

  // next visit: no popup, no tour, the details are still there, and nothing is given until they ask
  await page.reload();
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await dismissLate(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(batches(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
});

test('pressing Get questions before there are details asks for them in the popup, then goes on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games'); // not a first visit: the popup does not open by itself
  const popup = page.getByRole('dialog', { name: 'Your details' });
  await expect(popup).toHaveCount(0);
  await expect(batches(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(popup).toBeVisible();
  await pick(page, '#details-board', 'ISC');
  await pick(page, '#details-grade', 'Class 12');
  await popup.getByRole('button', { name: 'Save and get questions' }).click();
  await expect(batches(page)).toHaveCount(1);
});

test('a person sees only what they approved and rejected themselves, never the whole pile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games');
  // Rejected: only theirs (the dummy "you" rejected two chapters; the others' rejections are never loaded)
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await expect(page.getByText('The questions you rejected, with the reason you gave.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();
  const own = await page.getByRole('button', { name: /Chapter/ }).count();
  expect(own).toBeGreaterThan(0);
  expect(own).toBeLessThan(5);
  await expect(page.locator('body')).not.toContainText(/\d+ (questions? )?waiting/i);
});

test('after ten batches in a session: confetti and "You\'ve checked 10 batches in one session!!", then continue or leave', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'CBSE', grade: 9, subjects: [] }));
    sessionStorage.setItem('games.batchesChecked', '9');
  });
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(1);
  await approveEverything(page);
  const hooray = page.getByRole('dialog', { name: /You've checked 10 batches in one session!!/ });
  await expect(hooray).toBeVisible();
  await expect(hooray).toContainText('Would you like to continue?');
  await expect(page.getByTestId('confetti')).toBeVisible();
  // continue: given the next batches (their own class is finished, so it asks about the classes below first)
  await hooray.getByRole('button', { name: 'Yes, continue' }).click();
  await expect(page.getByRole('dialog', { name: /are finished/ })).toBeVisible();
  await page.getByRole('button', { name: 'Yes, continue' }).click();
  await expect(batches(page)).toHaveCount(1);
  // and a ten that is finished again later asks again; nothing before that does
  await approveEverything(page);
  await expect(page.getByRole('dialog', { name: /in one session/ })).toHaveCount(0);
});

test('Leave after ten batches gives back what is still held and goes to the empty page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'CBSE', grade: 9, subjects: [] }));
    sessionStorage.setItem('games.batchesChecked', '9');
  });
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(1);
  await approveEverything(page);
  const hooray = page.getByRole('dialog', { name: /in one session/ });
  await expect(hooray).toBeVisible();
  await hooray.getByRole('button', { name: 'Leave' }).click();
  await expect(hooray).toHaveCount(0);
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
});
