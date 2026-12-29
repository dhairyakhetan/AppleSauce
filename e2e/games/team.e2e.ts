import { expect, test } from '@playwright/test';
import { open } from './helpers';

/* The Team page: admins manage the team and see what each person has approved and rejected (the last 7 days and all time);
   HoDs see the same numbers and nothing to change; members don't have the page. */

test('admins see the numbers and the controls; HoDs see only the numbers; members have no Team tab', async ({ page }) => {
  await open(page, '/games/team');
  const nav = page.getByRole('navigation', { name: 'Games team' });
  await expect(page.getByRole('heading', { name: 'What each person has decided' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Questions each person has approved and rejected' });
  await expect(table.getByRole('columnheader', { name: 'Since reset' })).toBeVisible(); // the dummy team has a target
  await expect(table.getByRole('columnheader', { name: 'All time' })).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: 'Vikram Singh' })).toContainText(/\d/); // someone who has decided questions
  await expect(page.getByRole('heading', { name: 'Add someone' })).toBeVisible();

  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Team' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What each person has decided' })).toBeVisible();
  await expect(table).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add someone' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Team' })).toHaveCount(0);
});

test("Set target for team: a button opens it; an HoD sets questions or batches, ending in 7 days, a month or a typed date; members only, each sees their own on Approve; Save keeps the count, Reset progress starts again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'ISC', grade: 12, subjects: [] })));
  await open(page, '/games/team');
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  const box = page.getByRole('region', { name: 'Set target for team' });
  await expect(box.getByTestId('target-now')).toContainText('6 batches each member');
  // only members are counted: no HoD or admin in the list
  await expect(box.getByRole('list', { name: 'How far each person is' })).not.toContainText('Vikram Singh');
  // the end is named with its day of the week
  await expect(box.getByTestId('target-now')).toContainText(/ends (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d+ /);
  await expect(box.getByRole('list', { name: 'How far each person is' })).toContainText('Meera Iyer');

  // the form is in a popup: questions instead of batches (click to change), 2 of them, ending on a typed date
  await box.getByRole('button', { name: 'Change target' }).click();
  const form = page.getByRole('dialog', { name: 'Change the team’s target' });
  await expect(form.getByTestId('target-ends')).toContainText(/^Ends (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d+ /);
  await form.getByRole('button', { name: /^Batches \(click to change/ }).click();
  await expect(form.getByRole('button', { name: /^Questions \(click to change/ })).toBeVisible();
  await form.getByRole('spinbutton', { name: 'How many' }).fill('2');
  await form.getByText('Pick a date', { exact: true }).click();
  const end = new Date(Date.now() + 10 * 86_400_000);
  await form.getByLabel('End date').fill(`${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`);
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(form).toHaveCount(0);
  await expect(box.getByRole('status')).toContainText('Target set: 2 questions each member');
  await expect(box.getByTestId('target-now')).toContainText(/1[01] days left/);

  // Reset progress asks first, in the popup, then everyone starts again from 0 (the date stays)
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('button', { name: 'Reset progress' }).click();
  await form.getByRole('group', { name: 'Start everyone again from 0?' }).getByRole('button', { name: 'Yes, reset' }).click();
  await expect(form).toHaveCount(0);
  await expect(box.getByRole('status')).toContainText('Everyone starts again from 0');
  await expect(box.getByRole('list', { name: 'How far each person is' }).getByText('0 of 2 questions')).toHaveCount(12); // the twelve members; the dummy page's past batches count no more either

  // an HoD works towards no target: beside Details they see only what they checked in the last 7 days
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Approve questions' }).click();
  const mine = page.getByTestId('my-target');
  await expect(page.getByRole('button', { name: 'Get questions' })).toBeVisible();
  await expect(mine).toHaveCount(0);
  await expect(page.getByTestId('my-checked')).toContainText(/^\d+ batch(es)? completed$/);

  // a member does: with its end day, filling as they decide and counting on past the target
  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await expect(mine).toHaveText('0/2 questions completed');
  await expect(mine).toHaveAttribute('title', /^Your target · ends (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /);
  await page.getByRole('button', { name: 'Get questions' }).click();
  const batch = page.locator('section[aria-label^="Batch:"]').first();
  await expect(batch.getByTestId('batch-progress')).toContainText(/^0 of \d+ done$/);
  for (let i = 0; i < 3; i++) await batch.getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(batch.getByTestId('batch-progress')).toContainText(/^3 of \d+ done$/);
  await expect(mine).toHaveText('3/2 questions completed', { timeout: 5_000 });

  // a new number, saved without Reset, leaves the count as it is
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Team' }).click();
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('spinbutton', { name: 'How many' }).fill('5');
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(box.getByTestId('target-now')).toContainText('5 questions each member');
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Approve questions' }).click();
  await page.getByRole('button', { name: 'Member', exact: true }).click(); // a member has no Team page, so from Approve
  await expect(mine).toHaveText('3/5 questions completed');
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Team' }).click();

  // Remove target asks first and takes it away for everyone
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('button', { name: 'Remove target' }).click();
  await form.getByRole('group', { name: 'Remove the target?' }).getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(box.getByTestId('target-now')).toContainText('No target yet');
  await expect(box.getByRole('button', { name: 'Set target' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Approve questions' }).click();
  await expect(mine).toHaveCount(0, { timeout: 5_000 });
});

test('everyone sees what they have checked on Approve, and Starts on moves a weekly target to a day from 2 before today to 2 after', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'ISC', grade: 12, subjects: [] })));
  await open(page, '/games/approve');
  // an admin works towards no target, but still sees their own count
  await expect(page.getByTestId('my-checked')).toHaveText(/^\d+ batch(es)? completed$/);
  await expect(page.getByTestId('my-checked')).not.toContainText('all time');
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Team' }).click();
  const box = page.getByRole('region', { name: 'Set target for team' });
  await box.getByRole('button', { name: 'Change target' }).click();
  const form = page.getByRole('dialog', { name: 'Change the team’s target' });
  await form.getByRole('button', { name: /^Starts on/ }).click();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(5); // 2 days before today, today and 2 days after (the dummy target started 2 days ago, one of them)
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true');
  await options.nth(4).click();
  await expect(form.getByText('A new start day counts everyone from 0 from then.')).toBeVisible();
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(box.getByTestId('target-now')).toContainText('every week');
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /Approve/ }).click();
  await page.getByRole('button', { name: 'Member', exact: true }).click(); // (a member has no Team page, so switch on Approve)
  await expect(page.getByTestId('my-target')).toContainText(/starts (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/);
});

test('the leaderboard opens from "x/6 batches completed": most questions first, a podium for the first three, the reader\'s place pinned', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'ISC', grade: 12, subjects: [] })));
  await open(page, '/games/approve');
  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await page.getByRole('button', { name: /^Leaderboard/ }).click();
  const board = page.getByRole('dialog', { name: 'Leaderboard' });
  await expect(board.getByText('Ranked by questions checked this round')).toBeVisible();
  await expect(board.getByText('Target 6 batches')).toBeVisible();
  // the dummy page: Rohan first (past the target), Priya second, Ananya third; Arjun, with more batches than Ananya but fewer
  // questions, fourth; Kabir, at 0, isn't on it
  await expect(board.locator('[data-podium="1"]')).toContainText('Rohan Mehta');
  await expect(board.locator('[data-podium="1"]')).toContainText('14 batches · 4,200 questions');
  await expect(board.locator('[data-podium="2"]')).toContainText('Priya Das');
  await expect(board.locator('[data-podium="3"]')).toContainText('Ananya Bose');
  await expect(board.getByRole('listitem').filter({ hasText: 'Arjun Sen' })).toContainText('12 batches2,700 questions');
  // Ishaan and Sana are tied, so they share sixth place
  await expect(board.getByRole('listitem').filter({ hasText: /Ishaan Roy|Sana Khan/ }).locator('span').first()).toHaveText('6');
  await expect(board).not.toContainText('Kabir Shah');
  // the reader, fourth, has a ranked row with both counts and their place pinned at the foot
  await expect(board.getByRole('listitem').filter({ hasText: 'You (dummy)' }).getByTestId('board-counts')).toHaveText(/^\d+ batches[\d,]+ questions1 batch to go$/); // short of the target: what is left, no tick
  await expect(board.getByTestId('board-me')).toHaveText('97 questions to catch Dev Malhotra');
  // an HoD sees the same board, with no place of their own
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  await page.getByRole('button', { name: /^Leaderboard/ }).click();
  await expect(board.locator('[data-podium="1"]')).toContainText('Rohan Mehta');
  await expect(board.getByTestId('board-me')).toHaveCount(0);
});

test('the most batches a day for the team, and one member’s own target, daily most and reset', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/games/team');
  const box = page.getByRole('region', { name: 'Set target for team' });
  await box.getByRole('button', { name: 'Change target' }).click();
  const form = page.getByRole('dialog', { name: 'Change the team’s target' });
  await expect(form.getByLabel('Most batches a day')).toHaveAttribute('placeholder', 'No limit');
  await form.getByLabel('Most batches a day').fill('3');
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(form).toHaveCount(0);
  await expect(box.getByTestId('target-now')).toContainText('At most 3 batches a day');

  const row = box.getByRole('listitem').filter({ hasText: 'Meera Iyer' });
  await box.getByRole('button', { name: 'Options for Meera Iyer' }).click();
  const hers = page.getByRole('dialog', { name: 'Meera Iyer' });
  await hers.getByLabel('Their target (batches)').fill('10');
  await hers.getByLabel('Most batches a day').fill('2');
  await hers.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(hers).toHaveCount(0);
  await expect(row).toContainText('At most 2 a day');
  await expect(row).toContainText('7 of 10 batches');

  await box.getByRole('button', { name: 'Options for Meera Iyer' }).click();
  await hers.getByRole('button', { name: 'Reset their progress' }).click();
  await hers.getByRole('group', { name: 'Start Meera Iyer again from 0?' }).getByRole('button', { name: 'Yes, reset' }).click();
  await expect(hers).toHaveCount(0);
  await expect(row).toContainText('0 of 10 batches');
  // the table's "Since reset" starts again with it, "All time" stays
  const counts = page.getByRole('table').getByRole('row').filter({ hasText: 'Meera Iyer' }).getByRole('cell');
  await expect(counts.nth(0)).toHaveText('0');
  await expect(counts.nth(2)).not.toHaveText('0');
  // only hers: the others keep their counts
  await expect(box.getByRole('listitem').filter({ hasText: 'Rohan Mehta' })).toContainText('14 of 6 batches');

  // blank is no limit again
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByLabel('Most batches a day').fill('');
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(box.getByTestId('target-now')).not.toContainText('batches a day');
});

test('a message that fades away takes its space with it', async ({ page }) => {
  await open(page, '/games/team');
  const box = page.getByRole('region', { name: 'Set target for team' });
  await box.getByRole('button', { name: 'Change target' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save target' }).click();
  const message = box.locator('[data-fade-away]');
  await expect(message).toHaveAttribute('data-fade-away', 'fading', { timeout: 10_000 });
  await expect(message).toHaveCount(0);
});
