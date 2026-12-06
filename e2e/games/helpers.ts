import { expect, type Page } from '@playwright/test';

/** The site's one-time pop-ups (the introduction, "What's new") can open over a page a moment after it loads: close them. */
export async function dismissPopups(page: Page) {
  for (const name of ['How Shikshaq works', /What's new|New on Shikshaq|New: /]) {
    const dialog = page.getByRole('dialog', { name }).or(typeof name === 'string' ? page.locator('nothing') : page.getByRole('dialog').filter({ hasText: name }));
    if (await dialog.first().waitFor({ timeout: 2_500 }).then(() => true, () => false)) {
      await page.keyboard.press('Escape');
      await expect(dialog.first()).toHaveCount(0, { timeout: 5_000 }).catch(() => undefined);
    }
  }
}

/** A /games page in dummy mode, with the test build's preview panel out of the way. `fresh`: as a first visit after the update (the popup and the tour show). */
export async function open(page: Page, path = '/games/write', fresh = false) {
  // the first-visit Details popup and tour on Approve questions stay out of the way, unless a test is about them (`fresh`)
  if (!fresh) await page.addInitScript(() => { try { localStorage.setItem('games.detailsAsked', '1'); localStorage.setItem('games.approveTourSeen', '1'); } catch { /* none */ } });
  await page.goto(`${path}?dummy=1`);
  await page.addStyleTag({ content: '[aria-label^="Preview role toggle"] { display: none !important }' });
  await dismissPopups(page);
}

/** Write questions, ready to type in. */
export async function writePage(page: Page) {
  await open(page);
  const box = page.locator('textarea#q');
  await expect(box).toBeVisible();
  // the list of chapters has loaded: Board is a dropdown, not the typing box shown until then
  await expect(page.locator('button#d-board')).toBeVisible({ timeout: 15_000 });
  return box;
}

/** The line of the Questions box that starts with `start`. */
export async function lineOf(page: Page, start: string) {
  return (await page.locator('textarea#q').inputValue()).split('\n').find((l) => l.startsWith(start));
}

/** Somewhere on the page that isn't a control: the box loses focus. */
export async function clickAway(page: Page) {
  await page.locator('h1').first().click();
}

/** Longer than the autocorrect's one-second pause. */
export const PAUSE = 1_500;
