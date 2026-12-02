import { expect, test, type Locator, type Page } from '@playwright/test';
import { writePage } from './helpers';

/* Motion that has to be right, measured: a pick's typing never flashes an error, the tabs' highlight glides, and parts
   that open and close grow and shrink from where they are (a second click mid-way turns them around, no jump). */

const pillX = (row: Locator) => row.locator(':scope > span[aria-hidden]').first().evaluate((n) => new DOMMatrix(getComputedStyle(n).transform).m41);

test('picking a board shows no error while its line is typed in', async ({ page }) => {
  await writePage(page);
  await page.locator('#d-board').click();
  await page.getByRole('option', { name: 'CBSE', exact: true }).first().click();
  const seen: string[] = [];
  for (let i = 0; i < 30; i++) {
    const t = await page.locator('section[aria-labelledby="out-h"]').innerText();
    if (/Did you mean|isn't a board|problems? to fix/i.test(t)) seen.push(t.slice(0, 120));
    await page.waitForTimeout(25);
  }
  expect(seen).toEqual([]);
  await expect(page.locator('textarea#q')).toHaveValue(/^Board: CBSE\s*$/);
});

async function approveTabs(page: Page) {
  await writePage(page);
  await page.getByRole('link', { name: 'Approve questions' }).first().click();
  const row = page.getByRole('tablist', { name: 'Questions' });
  await expect(row).toBeVisible();
  await page.waitForTimeout(400);
  return row;
}

test('the tabs\' highlight glides to the tab chosen', async ({ page }) => {
  const row = await approveTabs(page);
  const from = await pillX(row);
  await row.getByRole('tab', { name: /Rejected/ }).click();
  await page.waitForTimeout(70);
  const mid = await pillX(row);
  await page.waitForTimeout(500);
  const to = await pillX(row);
  expect(to).toBeGreaterThan(from);
  expect(mid).toBeGreaterThan(from); // on its way
  expect(mid).toBeLessThan(to);
});

test('with reduced motion the highlight moves at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const row = await approveTabs(page);
  await row.getByRole('tab', { name: /Rejected/ }).click();
  await page.waitForTimeout(40);
  const now = await pillX(row);
  await page.waitForTimeout(400);
  expect(await pillX(row)).toBe(now);
});

/** Every frame's top, from the frame before `act` to when it settles, measured in the page. */
const framesOf = (page: Page, sel: string, act: string) => page.evaluate(async ([sel, act]) => {
  const el = document.querySelector(sel)!;
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const tops = [Math.round(el.getBoundingClientRect().top)];
  new Function(act)();
  for (let i = 0; i < 45; i++) { await frame(); tops.push(Math.round(el.getBoundingClientRect().top)); }
  return tops;
}, [sel, act] as const);
/** Moves one way only, in steps, with no frame jumping more than `most` px (a jump is one big step). */
const smooth = (tops: number[], most: number) => {
  const steps = tops.slice(1).map((t, i) => t - tops[i]).filter((d) => d !== 0);
  expect(steps.length, `tops ${tops.join(' ')}`).toBeGreaterThan(3);
  expect(steps.every((d) => Math.sign(d) === Math.sign(steps[0])), `tops ${tops.join(' ')}`).toBe(true);
  expect(Math.max(...steps.map(Math.abs)), `tops ${tops.join(' ')}`).toBeLessThan(most);
};
/** A press as a person makes it (pointer down, then click) on the button whose words start with `label`, in `within`. */
const press = (label: string, within = 'document') =>
  `const b = [...${within}.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)})); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click();`;

test('approving a batch slides the batches below it up, instead of a jump', async ({ page }) => {
  // two batches of the person's own, sent from Write questions (in dummy mode what you send is held by you, so both are waiting)
  const box = await writePage(page);
  const send = async (head: string, text: string) => {
    await box.fill(`${head}\n\nQ: ${text}\nA: True\nLevel: easy`);
    await page.locator('form button[type=submit]').click();
    await expect(page.getByText(/Sent \d+ questions? for approval/).first()).toBeVisible();
  };
  await send('Board: CBSE\nClass: 7\nSubject: Science\nChapter 7: Heat Transfer in Nature\nTopic 1: Hot and Cold', 'Metals conduct heat well');
  await send('Board: CBSE\nClass: 7\nSubject: Science\nChapter 3: Electricity: Circuits and their Components\nTopic 1: Circuits', 'Wires carry current in a circuit');
  await page.getByRole('link', { name: 'Approve questions' }).first().click();
  const first = 'section[aria-label^="Batch: Chapter 7"]';
  const second = 'section[aria-label^="Batch: Chapter 3"]';
  await expect(page.locator(second)).toBeVisible();
  await page.waitForTimeout(500);
  const tops = await framesOf(page, second, press('Approve all', `document.querySelector(${JSON.stringify(first)})`));
  smooth(tops, 400);
});
