import { expect, test, type Locator, type Page } from '@playwright/test';
import { open } from './helpers';

/* Edit on Approve questions (dummy mode): a waiting question's lines open in a box, checked as they are typed, and saved before it is
   decided; the question stays waiting and is marked Edited. */

/** The question's row in the first batch. */
const row = (page: Page, text: string) => page.locator('section[aria-label^="Batch:"]').first().locator('div.grid', { hasText: text })
  .filter({ has: page.getByRole('button', { name: 'Approve', exact: true }) }).last();

/** One of the ⋯ menu's options for a question. */
async function more(r: Locator, option: 'Skip question' | 'Edit question' | 'See it in the games') {
  await r.getByRole('button', { name: 'More options for this question' }).click();
  await r.page().getByRole('menuitem', { name: option }).click();
}

async function start(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] }));
    localStorage.setItem('games.detailsAsked', '1');
    localStorage.setItem('games.approveTourSeen', '1');
  });
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).first().click();
  await expect(page.locator('section[aria-label^="Batch:"]').first()).toBeVisible();
}

test('Edit fixes a Fill gap: the note goes, the question stays waiting and says Edited', async ({ page }) => {
  await start(page);
  const r = row(page, 'Dummy: word twice');
  await expect(r.getByText('comes twice')).toBeVisible();
  await more(r, 'Edit question');
  const form = page.getByRole('form', { name: 'Edit question' });
  const box = form.locator('textarea');
  await expect(box).toHaveValue(/Fill: It becomes ___ now\./);
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled(); // nothing changed yet
  await expect(form.getByText('comes twice')).toBeVisible(); // the same note, in the box
  await box.fill((await box.inputValue()).replace('Fill: It becomes ___ now.', 'Fill: Heated metal ___ when it warms.'));
  await expect(form.getByText('comes twice')).toHaveCount(0);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  const after = row(page, 'Dummy: word twice');
  await expect(after.getByText('Fill: Heated metal ___ when it warms.')).toBeVisible();
  await expect(after.getByText('Edited', { exact: true })).toBeVisible();
  await expect(after.getByText('comes twice')).toHaveCount(0);
  await expect(after.getByRole('button', { name: 'Approve', exact: true })).toBeVisible(); // still waiting
});

test('Edit refuses a broken question, and Cancel and Esc leave it as it was', async ({ page }) => {
  await start(page);
  const r = row(page, 'Dummy: word twice');
  await more(r, 'Edit question');
  const form = page.getByRole('form', { name: 'Edit question' });
  const box = form.locator('textarea');
  await box.fill((await box.inputValue()).replace(/^A: .*$/m, ''));
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
  await expect(r).toContainText('Becomes big');
  await more(r, 'Edit question');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('form', { name: 'Edit question' })).toHaveCount(0);
  await expect(r.getByText('Edited', { exact: true })).toHaveCount(0);
});

test('Games: a question plays in each game it can go in, one after another, with the edited words', async ({ page }) => {
  await start(page);
  const r = row(page, 'Dummy: word twice');
  // after an edit, the popup plays the new words
  await more(r, 'Edit question');
  const form = page.getByRole('form', { name: 'Edit question' });
  const box = form.locator('textarea');
  await box.fill((await box.inputValue()).replace('Fill: It becomes ___ now.', 'Fill: Heated metal ___ when it warms.'));
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await more(row(page, 'Dummy: word twice'), 'See it in the games');
  const pop = page.getByRole('dialog', { name: 'How it plays' });
  await expect(pop).toBeVisible();
  const tabs = pop.getByRole('tab');
  const n = await tabs.count();
  expect(n).toBeGreaterThan(1);
  await expect(pop.getByText(`1 of ${n}`)).toBeVisible();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  for (let i = 1; i < n; i++) {
    await pop.getByRole('button', { name: /^Next game/ }).click();
    await expect(pop.getByText(`${i + 1} of ${n}`)).toBeVisible();
    await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
  }
  await expect(pop.getByRole('button', { name: /^Next game/ })).toBeDisabled();
  await pop.getByRole('tab', { name: 'Fill in the blank' }).click();
  await expect(pop.getByText('Heated metal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
});

test('Edit saves a question with no Fill line: that amber notice is shown, not in the way', async ({ page }) => {
  await start(page);
  const r = row(page, 'Dummy: two answers');
  await more(r, 'Edit question');
  const form = page.getByRole('form', { name: 'Edit question' });
  const box = form.locator('textarea');
  await expect(form.getByText(/No Fill: line/)).toBeVisible();
  await box.fill((await box.inputValue()).replace('A: Red or blue', 'A: Red'));
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);
  await expect(row(page, 'Dummy: two answers').getByText('Edited', { exact: true })).toBeVisible();
});
