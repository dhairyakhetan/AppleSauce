import { expect, test, type Page } from '@playwright/test';
import { writePage } from './helpers';

/* A batch with flagged questions ("Please check") from Write questions to Approve questions and back: Copy batch, the
   cross on a note, "Approve all" asking first, the flagged box (clear, reject, the summary with Approve all and
   Undo). */

const HEAD = 'Board: CBSE\nClass: 7\nSubject: Science\nChapter 7: Heat Transfer in Nature\nTopic 1: Hot and Cold\n\n';
// two flagged (the answer repeats the word before the gap; "always" in a True/False) and one that is fine
const BATCH = HEAD + [
  'Q: What happens to a metal spoon left in hot tea\nA: Becomes hotter\nFill: A metal spoon left in hot tea slowly becomes ___ over time.\nWrong: Colder; Lighter; Softer\nLevel: easy',
  'Q: Heat always flows from a hotter body to a colder one\nA: True\nLevel: medium',
  'Q: Unit in which body temperature is usually read in India\nA: Fahrenheit\nFill: Doctors in India often read body temperature in degrees ___ today.\nWrong: Kelvin; Newton; Joule\nLevel: easy',
].join('\n\n');

/** Sends the batch from Write questions and opens Approve questions (in the page, so dummy mode keeps its data). */
async function sendAndApprove(page: Page, text = BATCH, marker = 'Becomes hotter') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = await writePage(page);
  await box.fill(text);
  await page.locator('form button[type=submit]').click();
  await expect(page.getByText(/Sent \d+ questions? for approval/).first()).toBeVisible();
  await page.getByRole('link', { name: 'Approve questions' }).first().click();
  const batch = page.locator('section[aria-label^="Batch:"]').filter({ hasText: marker });
  await expect(batch).toBeVisible();
  return batch;
}

test('Approve all on a batch with flagged questions asks first, and View them shows only those', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('There are 2 flagged questions in this batch');
  await ask.getByRole('button', { name: 'View them' }).click();
  const box = page.getByRole('dialog');
  await expect(box).toContainText('2 flagged questions');
  await expect(box).toContainText('Becomes hotter');
  await expect(box).toContainText('Heat always flows');
  await expect(box).not.toContainText('Fahrenheit');
});

test('clearing one and rejecting the other, then Approve all the rest', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'View them' }).click();
  const box = page.getByRole('dialog');
  await box.getByRole('button', { name: /^Clear: please check/ }).first().click();
  await expect(box).toContainText('1 flagged question');
  await box.getByRole('button', { name: 'Reject all' }).click();
  await box.getByLabel(/being rejected/).fill('The answer repeats a word of the sentence.');
  await box.getByRole('button', { name: 'Reject 1' }).click();
  await expect(box).toContainText('1 question rejected');
  await expect(box).toContainText('1 question cleared');
  await box.getByRole('button', { name: 'Approve all 2' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(batch).toHaveCount(0); // nothing of it is waiting any more
});

test('closing the box after rejecting still offers Undo', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'View them' }).click();
  const box = page.getByRole('dialog');
  await box.getByRole('button', { name: 'Reject all' }).click();
  await box.getByLabel(/being rejected/).fill('Both need another look.');
  await box.getByRole('button', { name: 'Reject 2' }).click();
  await expect(box).toContainText('2 questions rejected');
  await page.keyboard.press('Escape');
  await expect(page.getByText('2 questions rejected').last()).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(batch.getByText('Please check:')).toHaveCount(2); // back, with their notes
});

test('Undo in the summary puts the questions and their notes back', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'View them' }).click();
  const box = page.getByRole('dialog');
  await box.getByRole('button', { name: 'Clear all' }).click();
  await expect(box).toContainText('2 questions cleared');
  await box.getByRole('button', { name: 'Undo' }).click();
  await expect(box).toContainText('2 flagged questions');
});

test('Approve all anyway approves the whole batch', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve all anyway' }).click();
  await expect(batch).toHaveCount(0);
});

test('the cross on a note hides it until the page is opened again', async ({ page }) => {
  const batch = await sendAndApprove(page);
  const notes = batch.getByText('Please check:');
  await expect(notes).toHaveCount(2);
  await batch.getByRole('button', { name: /^Clear: please check/ }).first().click();
  await expect(notes).toHaveCount(1);
  // with one note left, Approve all still asks, about one
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  await expect(page.getByRole('dialog')).toContainText('There is 1 flagged question in this batch');
});

test('Copy batch copies its questions as text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const batch = await sendAndApprove(page);
  await batch.getByRole('button', { name: 'More options for this batch' }).click();
  await page.getByRole('menuitem', { name: 'Copy batch' }).click();
  await expect(batch.getByText('· Copied')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Chapter 7: Heat Transfer in Nature');
  expect(text).toContain('A: Becomes hotter');
  expect(text).toContain('A: Fahrenheit');
});

test('the box changes shape smoothly between its steps, and fades out when it closes', async ({ page }) => {
  const batch = await sendAndApprove(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await batch.getByRole('button', { name: /^Approve all 3/ }).click();
  const box = page.getByRole('dialog');
  await expect(box).toContainText('There are 2 flagged questions');
  await page.waitForTimeout(400); // opened
  const width = () => box.evaluate((n) => n.getBoundingClientRect().width);
  const small = await width();
  await box.getByRole('button', { name: 'View them' }).click();
  await page.waitForTimeout(80);
  const between = await width();
  await page.waitForTimeout(500);
  const big = await width();
  expect(between).toBeGreaterThan(small); // on its way, not a jump
  expect(between).toBeLessThan(big);
  // closing: still on screen for a moment, marked closed, then gone
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
  await expect(box).toHaveAttribute('data-state', 'closed');
  await expect(box).toContainText('2 flagged questions'); // its words, not blank, while it goes
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 2000 });
});

// one question for each note added on 11 December 2026 (a unit only the answer has, a capital only the answer has, an
// option's letter as the answer, a question asking for what is NOT), and one that is fine
const NEW_NOTES = HEAD + [
  'Q: Reading on a thermometer dipped in boiling water at sea level\nA: 100 °C\nAlso: 100 C\nFill: At sea level a thermometer in boiling water reads ___ here.\nWrong: 90; 80; 120\nLevel: easy',
  'Q: Instrument that measures how hot a body is\nA: Thermometer\nFill: How hot a body is gets measured with a ___ in class.\nWrong: barometer; ammeter; speedometer\nLevel: easy',
  'Q: The right choice for the material of a cooking pan\nA: Option B\nFill: The right choice for a cooking pan is ___ on the sheet.\nWrong: Option A; Option C; Option D\nLevel: easy',
  'Q: Which material does not let heat pass through it easily\nA: Wood\nFill: A cooking pan has a handle of ___ so it stays cool.\nWrong: Copper; Iron; Aluminium\nLevel: easy',
  'Q: Way heat moves through a solid from particle to particle\nA: Conduction\nFill: Heat moves along a metal rod by ___ in solids.\nWrong: Convection; Radiation; Evaporation\nLevel: easy',
].join('\n\n');

test('the new notes each show on Approve, and Approve all asks about the four flagged questions only', async ({ page }) => {
  const batch = await sendAndApprove(page, NEW_NOTES, 'Thermometer');
  await expect(batch.getByText('Please check:')).toHaveCount(4);
  await expect(batch).toContainText('The answer "100 °C" has the unit "°C", but every wrong option has no unit.');
  await expect(batch).toContainText('The answer "Thermometer" starts with a capital letter, but every wrong option starts with a small one.');
  await expect(batch).toContainText('The answer "Option B" looks like the letter of an option.');
  await expect(batch).toContainText('The question asks with "not".');
  await batch.getByRole('button', { name: /^Approve all 5/ }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('There are 4 flagged questions in this batch');
  await ask.getByRole('button', { name: 'View them' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('Conduction');
});
