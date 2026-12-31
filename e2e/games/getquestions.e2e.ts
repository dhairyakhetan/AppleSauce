import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

/* Approve questions: a reviewer sees only their own, and only on their own ask (dummy mode too). The Details popup opens by itself the
   first time and is kept in the browser; Get questions gives their board, their class and the ones below it (never above); when their board
   is finished it offers another board; they can check as many batches as they like, with nothing popping up to ask. The first batches
   bring a tour of what each button does. */

const pick = async (page: Page, id: string, option: string) => {
  await page.locator(id).click();
  await page.getByRole('option', { name: option, exact: true }).first().click();
};
const batches = (page: Page) => page.locator('section[aria-label^="Batch:"]');
/** Approves the first batch on the page (the flagged-questions box may ask first) and waits for it to go. */
async function approveFirst(page: Page) {
  const before = await batches(page).count();
  await batches(page).first().getByRole('button', { name: /^Approve all/ }).click();
  const anyway = page.getByRole('button', { name: 'Approve all anyway' });
  if (await anyway.waitFor({ timeout: 1200 }).then(() => true, () => false)) await anyway.click();
  await expect(batches(page)).toHaveCount(before - 1);
}
/** Approves every batch on the page, one after the other. */
async function approveEverything(page: Page) {
  while (await batches(page).count()) await approveFirst(page);
}
/** The site's own "What's new" popup can open late over the page: close it if it did. */
const dismissLate = async (page: Page) => { if (await page.getByRole('dialog').first().waitFor({ timeout: 2500 }).then(() => true, () => false)) await page.keyboard.press('Escape'); };

test('the first time: the Details popup opens by itself, nothing is given until Get questions, then a tour; their board first, another board on a yes', async ({ page }) => {
  test.setTimeout(120_000); // many batches: their own board, then all of CBSE's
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
  await popup.getByRole('button', { name: 'Save details' }).click();
  await expect(popup).toHaveCount(0);

  // dummy mode too: nothing is given until they ask; no name, no email, no count anywhere
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Nothing to check yet' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/@example\.com|Rohan|Priya|Meera/);

  // the main button is in the middle of the page
  const get = page.getByRole('button', { name: 'Get questions' });
  const box = (await get.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(view.width * 0.12);
  await get.click();
  await expect(batches(page)).toHaveCount(1); // ISC, class 12 or below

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

  // dummy mode: with nothing real left, "Dummy questions" batches come (four in all from Class 10, each question flagged)
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  await expect(batches(page).first()).toContainText('Dummy questions');
  await expect(batches(page).first().getByText('Please check:')).toHaveCount(14);
  await expect(batches(page).first().getByText('Needs human review:')).toHaveCount(1);
  // Return all, in the strip at the top, gives every batch back at once with no question asked; they can come back
  await page.getByRole('button', { name: 'Return all' }).click();
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3); // the same three
  await approveEverything(page);
  await page.getByRole('button', { name: 'Get questions' }).click(); // the fourth and last
  await expect(batches(page)).toHaveCount(1);
  await approveEverything(page);

  // their board is finished: one short popup offers the board that has some; Not now leaves it there, and asking again asks again
  await page.getByRole('button', { name: 'Get questions' }).click();
  const finished = page.getByRole('dialog', { name: 'No more ISC questions' });
  await expect(finished).toBeVisible();
  await expect(finished).toContainText('For Class 12 and below.');
  // a yes or no question: it slides in (the site's usual rise; with less motion it only fades), not out of its button
  expect(await finished.evaluate((el) => getComputedStyle(el).animationName)).toBe('overlay-fade-in');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await finished.evaluate((el) => getComputedStyle(el).animationName)).toBe('overlay-modal-in');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await finished.getByRole('button', { name: 'Not now' }).click();
  await expect(finished).toHaveCount(0);
  await expect(batches(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(finished).toBeVisible();
  // Go to CBSE?: that board's batches (its real ones, then its own four dummy ones), and when they are all done the next
  // press says there is nothing more, with no board offered (ISC is finished, and ICSE stops at Class 10)
  await finished.getByRole('button', { name: 'Go to CBSE?' }).click();
  await expect(batches(page).first()).toBeVisible();
  const ranOut = page.getByRole('dialog', { name: 'No more CBSE questions' });
  let presses = 0;
  while (presses < 8 && !(await ranOut.isVisible())) {
    if (await batches(page).count()) { await approveFirst(page); await page.waitForTimeout(300); continue; }
    await page.getByRole('button', { name: 'Get questions' }).click();
    await expect(batches(page).first().or(ranOut)).toBeVisible();
    presses++;
  }
  expect(presses).toBeGreaterThanOrEqual(2); // the real CBSE batches, then dummy ones: it did not run dry at once
  await expect(ranOut).toBeVisible();
  await expect(ranOut).toContainText('For Class 12 and below. Try again later.');
  await expect(ranOut.getByRole('button', { name: /^Go to/ })).toHaveCount(0);
  // Change details opens Your details; closing it leaves the empty page
  await ranOut.getByRole('button', { name: 'Change details' }).click();
  await expect(ranOut).toHaveCount(0);
  const yours = page.getByRole('dialog', { name: 'Your details' });
  await expect(yours).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(yours).toHaveCount(0);
  // asked again: the same popup; OK closes it, and nothing is left printed on the page
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(ranOut).toBeVisible();
  await ranOut.getByRole('button', { name: 'OK' }).click();
  await expect(ranOut).toHaveCount(0);
  await expect(page.getByText(/No more/)).toHaveCount(0);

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

test('a class 9 student gets all of their board in class 9 and below, never above, and in dummy mode never runs out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'CBSE', grade: 9, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(2); // the class 9 and the class 7 batch of CBSE; the ISC class 12 one is never shown
  await expect(page.locator('body')).not.toContainText('Class 12');
  for (let round = 0; round < 3; round++) {
    await approveEverything(page);
    await page.getByRole('button', { name: 'Get questions' }).click();
    await expect(batches(page)).toHaveCount(3);
    await expect(batches(page).first()).toContainText('Dummy questions');
  }
  await expect(page.getByRole('dialog', { name: /No more/ })).toHaveCount(0);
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
  // an admin's Rejected tab is everyone's (25 December 2026)
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await expect(page.getByText('Every rejected question on the team, with its reason.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();
  const all = await page.getByRole('button', { name: /Chapter/ }).count();
  // an HoD's is only theirs (the dummy "you" rejected two chapters; the others' rejections are never loaded)
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await expect(page.getByText('The questions you rejected, with the reason you gave.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Chapter/ }).first()).toBeVisible();
  const own = await page.getByRole('button', { name: /Chapter/ }).count();
  expect(own).toBeGreaterThan(0);
  expect(own).toBeLessThan(all);
  await expect(page.locator('body')).not.toContainText(/\d+ (questions? )?waiting/i);
});

test('no celebration: ten batches and more in a row, and nothing pops up to ask', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // a count left by the celebration that was removed on 11 December 2026 is ignored
  await page.addInitScript(() => {
    localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'CBSE', grade: 9, subjects: [] }));
    localStorage.setItem('games.batchesChecked', JSON.stringify({ n: 9, at: Date.now() }));
  });
  await open(page, '/games');
  for (let k = 0; k < 4; k++) {
    await page.getByRole('button', { name: 'Get questions' }).click();
    await expect(batches(page).first()).toBeVisible();
    await approveEverything(page);
  }
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('confetti')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
});

test('5 minutes on the page with nothing touched gives the batches back and says so; touching it keeps them', async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'CBSE', grade: 9, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(2);
  // used now and then: still theirs after 8 minutes
  for (let i = 0; i < 4; i++) { await page.clock.runFor(2 * 60_000); await page.mouse.move(10 + i, 10); await page.keyboard.press('Shift'); }
  await expect(batches(page)).toHaveCount(2);
  // another tab for 3 minutes (longer than the database's 2 minute hold): still renewed, so still theirs when they come back
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(3 * 60_000);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.keyboard.press('Shift');
  await page.clock.runFor(60_000);
  await expect(batches(page)).toHaveCount(2);
  await expect(page.getByText(/Your batches went back/)).toHaveCount(0);
  // left alone for 5 minutes: given back
  // (in short steps: the message goes by itself 10 seconds after it shows)
  const back = page.getByText(/Your batches went back/);
  for (let i = 0; i < 72 && !(await back.count()); i++) await page.clock.runFor(5_000);
  await expect(back).toBeVisible();
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
});

test('Skip question hides one question; Approve all leaves it out; once only skipped ones are left the batch goes back for good', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  const first = batches(page).first();
  await first.getByRole('button', { name: 'More options for this question' }).first().click();
  await page.getByRole('menuitem', { name: 'Skip question' }).click();
  await expect(first).not.toContainText('Dummy: two answers');
  await expect(first.getByRole('button', { name: /^Approve all 14$/ })).toBeVisible();
  // a skipped question is not done: the batch's line counts only what was approved or rejected, and the size is kept for a reload
  await expect(first.getByTestId('batch-progress')).toHaveText('0 of 15 done');
  await first.getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(first.getByTestId('batch-progress')).toHaveText('1 of 15 done');
  // (dummy mode forgets its batches on a reload, so the kept size is read from the tab's storage)
  expect(Object.values(await page.evaluate(() => JSON.parse(sessionStorage.getItem('games.batchSizes') ?? '{}')))).toContain(15);
  await expect(first.getByRole('button', { name: /^Approve all 13$/ })).toBeVisible();
  await approveFirst(page); // approves the 13, never the skipped one
  await expect(batches(page)).toHaveCount(2);
  // a batch where every question is skipped goes back at once
  const second = batches(page).first();
  for (let i = 0; i < 15; i++) {
    await second.getByRole('button', { name: 'More options for this question' }).first().click();
    await page.getByRole('menuitem', { name: 'Skip question' }).click();
  }
  await expect(batches(page)).toHaveCount(1);
  await approveEverything(page);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
  // the skipped one was never approved: it is not under Approved
  await page.getByRole('tab', { name: 'Approved', exact: true }).click();
  await page.getByRole('button', { name: /Dummy questions/ }).first().click().catch(() => {});
  await expect(page.getByText('Dummy: two answers')).toHaveCount(1); // only the third batch's copy, which was approved
});

test('one Undo bar, for the last change only: a new change ends the Undo of the one before', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  const all = Number((await batches(page).first().getByRole('button', { name: /^Approve all \d+$/ }).textContent())!.match(/(\d+)/)![1]);
  // one question approved, then the rest of its batch: the bar shows only the latest
  await batches(page).first().getByRole('button', { name: 'Approve', exact: true }).first().click();
  const bar = page.locator('[data-undo-bar][data-state="open"]');
  await expect(bar).toContainText('1 question approved.');
  await approveFirst(page);
  await expect(bar).toHaveCount(1);
  await expect(bar).toContainText(`${all - 1} questions approved.`);
  await expect(bar).not.toContainText('more');
  // Undo: the rest of the batch comes back, the one approved first stays approved, and the bar goes
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(batches(page).filter({ has: page.getByRole('button', { name: `Approve all ${all - 1}`, exact: true }) })).toHaveCount(1);
  await expect(bar).toHaveCount(0);
  // a change's Undo goes by itself after 4 seconds
  await batches(page).first().getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCount(0, { timeout: 6_000 });
});

test('Return all has an Undo that brings the same batches back; they are given back once it goes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  const names = await batches(page).evaluateAll((s) => s.map((x) => x.getAttribute('aria-label')));
  await page.getByRole('button', { name: 'Return all' }).click();
  await expect(batches(page)).toHaveCount(0);
  const bar = page.locator('[data-undo-bar][data-state="open"]');
  await expect(bar).toContainText('3 batches returned.');
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(batches(page)).toHaveCount(3);
  expect(await batches(page).evaluateAll((s) => s.map((x) => x.getAttribute('aria-label')))).toEqual(names);
  // returned and left to go: given back for real, and nothing brings them back on the page
  await page.getByRole('button', { name: 'Return all' }).click();
  await expect(bar).toHaveCount(0, { timeout: 12_000 });
  await page.waitForTimeout(500);
  await expect(batches(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
});

test('Get questions just after Return all gives the batches back first, then gives new ones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Return all' }).click();
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  await expect(page.locator('[data-undo-bar][data-state="open"]')).toHaveCount(0);
});

test('a small Search button on Approved slides open, finds a question by any of its words and highlights them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  await approveFirst(page);
  await page.getByRole('tab', { name: /Approved/ }).click();
  await page.getByRole('button', { name: 'Search your approved questions' }).click();
  const box = page.getByRole('searchbox', { name: 'Search your approved questions' });
  await expect(box).toBeFocused();
  await box.fill('answers TWO');
  await expect(page.getByRole('status').filter({ hasText: '1 question found.' })).toBeVisible();
  await expect(page.getByRole('tabpanel')).toContainText('Dummy: two answers');
  await expect(page.getByRole('tabpanel')).not.toContainText('Dummy: full stop');
  // what was found is highlighted where it is, as written
  const marks = page.locator('#games-approve-panel mark');
  expect(await marks.allTextContents()).toEqual(expect.arrayContaining(['two', 'answers']));
  await box.fill('zzqqxx nothing like this');
  await expect(page.getByText(/None of your approved questions has/)).toBeVisible();
  await box.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Search your approved questions' })).toBeFocused();
  await expect(marks).toHaveCount(0);
});

test('a quick double click on Approve decides the question once, with one Undo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  await expect(batches(page)).toHaveCount(3);
  const all = Number((await batches(page).first().getByRole('button', { name: /^Approve all \d+$/ }).textContent())!.match(/(\d+)/)![1]);
  await batches(page).first().getByRole('button', { name: 'Approve', exact: true }).first().dblclick();
  const bar = page.locator('[data-undo-bar][data-state="open"]');
  await expect(bar).toContainText('1 question approved.');
  await expect(bar).not.toContainText('more');
  await expect(batches(page).first().getByRole('button', { name: `Approve all ${all - 1}`, exact: true })).toBeVisible();
});

test('an admin copies the new rejected questions for the AI; copied ones move under Copied; nobody else has the button', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games');
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  const copy = page.getByRole('button', { name: 'Copy rejected' });
  // the tab is everyone's rejected questions, not only the admin's own
  await expect(page.getByText('Every rejected question on the team, with its reason.')).toBeVisible();
  await expect(page.locator('[data-copied]')).toHaveCount(0);
  // with the search open, only what it finds
  await page.getByRole('button', { name: /Search your rejected questions/ }).click();
  await page.getByRole('searchbox').fill('colder object');
  await copy.click();
  const one = await page.evaluate(() => navigator.clipboard.readText());
  // only the chapter code, the question and the reason
  expect(one).toMatch(/^Chapter code: [A-Z]+\d{2}[A-Z]+\d{2}\nQ: .*colder object.*\nA: .+\n(.+\n)*Rejection reason: .+\n$/);
  await page.getByRole('button', { name: 'Close search' }).click();
  // the bar at the bottom says so; the copied one sits under Copied (kept in this browser)
  await expect(page.locator('[data-undo-bar]')).toContainText('Copied 1 rejected question.');
  await expect(page.locator('[data-copied]')).toContainText('Copied 1 question');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('games.copiedRejected') ?? '[]').length)).toBe(1);
  // Copy new takes everything else, once
  await copy.click();
  const rest = await page.evaluate(() => navigator.clipboard.readText());
  expect(rest).not.toContain('colder object');
  const blocks = rest.trim().split('\n\n');
  const n = blocks.length;
  expect(n).toBeGreaterThan(1);
  expect(blocks.every((b) => /^Chapter code: \S+\nQ: .+\nA: [\s\S]*\nRejection reason: .+$/.test(b))).toBe(true);
  await expect(page.locator('[data-copied]')).toContainText(`Copied ${n + 1} questions`);
  await expect(page.getByText('Every rejected question has been copied for the AI. New ones show here.')).toBeVisible();
  await copy.click();
  await expect(page.locator('[data-toast]')).toHaveText('No new rejected questions to copy');
  // they stay copied after a reload; Undo takes the last copy back
  await page.reload();
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await expect(page.locator('[data-copied]')).toContainText(`Copied ${n + 1} questions`);
  await copy.click();
  await expect(page.locator('[data-toast]')).toHaveText('No new rejected questions to copy');
  // an HoD or a member sees only their own, with no such button and no Copied section
  for (const role of ['HoD', 'Member']) {
    await page.getByRole('button', { name: role, exact: true }).click();
    await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Copy rejected' })).toHaveCount(0);
    await expect(page.locator('[data-copied]')).toHaveCount(0);
  }
});

test('Undo on Copy rejected moves the questions back', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games');
  await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
  await page.getByRole('button', { name: 'Copy rejected' }).click();
  await expect(page.locator('[data-copied]')).toBeVisible();
  await page.locator('[data-undo-bar]').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-copied]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('games.copiedRejected') ?? '[]').length)).toBe(0);
});
