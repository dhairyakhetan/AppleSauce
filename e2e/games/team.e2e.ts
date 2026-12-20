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
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await expect(nav.getByRole('link', { name: 'Team' })).toHaveCount(0);
});

test("Set target for team: a button opens it; an HoD sets questions or batches, ending in 7 days, a month or a typed date; everyone sees their own on Approve; Save keeps the count, Reset progress starts again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'ISC', grade: 12, subjects: [] })));
  await open(page, '/games/team');
  await page.getByRole('button', { name: 'HoD', exact: true }).click();
  const box = page.getByRole('region', { name: 'Set target for team' });
  await expect(box.getByTestId('target-now')).toContainText('6 batches each');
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
  await expect(box.getByRole('status')).toContainText('Target set: 2 questions each');
  await expect(box.getByTestId('target-now')).toContainText(/1[01] days left/);

  // Reset progress asks first, in the popup, then everyone starts again from 0 (the date stays)
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('button', { name: 'Reset progress' }).click();
  await form.getByRole('group', { name: 'Start everyone again from 0?' }).getByRole('button', { name: 'Yes, reset' }).click();
  await expect(form).toHaveCount(0);
  await expect(box.getByRole('status')).toContainText('Everyone starts again from 0');
  await expect(box.getByRole('list', { name: 'How far each person is' }).getByText('0 of 2 questions')).toHaveCount(6); // the dummy page's past batches count no more either

  // on Approve questions: the person's own line, with its end day, which fills as they decide and keeps counting past the target
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Approve questions' }).click();
  const mine = page.getByTestId('my-target');
  await expect(mine).toContainText('Your target');
  await expect(mine).toContainText(/ends (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /);
  await expect(mine).toContainText('0 of 2 questions');
  await page.getByRole('button', { name: 'Get questions' }).click();
  const batch = page.locator('section[aria-label^="Batch:"]').first();
  await expect(batch.getByTestId('batch-progress')).toContainText(/^0 of \d+ done$/);
  for (let i = 0; i < 3; i++) await batch.getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(batch.getByTestId('batch-progress')).toContainText(/^3 of \d+ done$/);
  await expect(mine).toContainText('Target reached', { timeout: 5_000 });
  await expect(mine).toContainText('3 of 2 questions');

  // a new number, saved without Reset, leaves the count as it is
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Team' }).click();
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('spinbutton', { name: 'How many' }).fill('5');
  await form.getByRole('button', { name: 'Save target' }).click();
  await expect(box.getByRole('list', { name: 'How far each person is' }).getByText('3 of 5 questions')).toHaveCount(1);

  // Remove target asks first and takes it away for everyone
  await box.getByRole('button', { name: 'Change target' }).click();
  await form.getByRole('button', { name: 'Remove target' }).click();
  await form.getByRole('group', { name: 'Remove the target?' }).getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(box.getByTestId('target-now')).toContainText('No target yet');
  await expect(box.getByRole('button', { name: 'Set target' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: 'Approve questions' }).click();
  await expect(mine).toHaveCount(0, { timeout: 5_000 });
});
