import { expect, test, type Locator, type Page } from '@playwright/test';
import { open, writePage } from './helpers';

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

/** A popup's centre on screen (and its width) at a moment of its open or close animation, paused there. */
async function popAt(page: Page, name: string, at: number) {
  return page.evaluate(([name, at]) => {
    const a = document.getAnimations().find((x) => (x as CSSAnimation).animationName === name) as CSSAnimation | undefined;
    if (!a) return null;
    a.pause();
    a.currentTime = at as number;
    const r = (a.effect as KeyframeEffect).target!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  }, [name, at] as const);
}

test('a popup opens out of the button that opened it, and closes back into it', async ({ page }) => {
  await open(page, '/games');
  const button = page.getByRole('button', { name: 'Details' });
  await expect(button).toBeVisible();
  const b = (await button.boundingBox())!;
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Your details' });
  await expect(dialog).toBeVisible();
  // at its first frame it sits on the button, about the button's width
  const start = (await popAt(page, 'games-pop-in', 0))!;
  expect(start).not.toBeNull();
  expect(Math.abs(start.x - (b.x + b.width / 2))).toBeLessThan(4);
  expect(Math.abs(start.y - (b.y + b.height / 2))).toBeLessThan(4);
  expect(start.w).toBeLessThan(b.width * 1.6);
  // and it ends in the middle of the screen, full size
  const end = (await popAt(page, 'games-pop-in', 319))!;
  const vw = await page.evaluate(() => document.documentElement.clientWidth);
  expect(Math.abs(end.x - vw / 2)).toBeLessThan(4);
  expect(end.w).toBeGreaterThan(b.width * 3);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  // closing goes back into the button
  await page.keyboard.press('Escape');
  const back = (await popAt(page, 'games-pop-out', 219))!;
  expect(back).not.toBeNull();
  expect(Math.abs(back.x - (b.x + b.width / 2))).toBeLessThan(6);
  expect(Math.abs(back.y - (b.y + b.height / 2))).toBeLessThan(6);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await expect(dialog).toHaveCount(0);
});

test('every games popup opens the same way: out of its button; a yes or no question slides in', async ({ page }) => {
  // Write questions' popups: Try an example (over your own questions) asks, then Full screen on the example's games
  const box = await writePage(page);
  await box.fill('Board: CBSE\nClass: 10\nSubject: Science\n\nQ: What is rust?\nA: Iron oxide\n');
  const anim = (d: Locator) => d.evaluate((el) => getComputedStyle(el).animationName);
  await page.getByRole('button', { name: 'Try an example' }).click();
  const ask = page.getByRole('dialog', { name: 'Replace your questions with the example?' });
  await expect(ask).toBeVisible();
  expect(await anim(ask)).toBe('overlay-modal-in');
  await ask.getByRole('button', { name: 'Replace with the example' }).click();
  await expect(ask).toHaveCount(0);
  await page.getByRole('button', { name: 'Full screen' }).click();
  const big = page.getByRole('dialog', { name: 'See how it plays' });
  await expect(big).toBeVisible();
  expect(await anim(big)).toBe('games-pop-in');
  await page.keyboard.press('Escape');
  await expect(big).toHaveCount(0);
});

test('a popup opened from a menu opens out of the menu\'s button (the item is gone once the menu closes)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  const more = page.getByRole('button', { name: 'More options for this question' }).first();
  await expect(more).toBeVisible();
  await page.waitForTimeout(600); // the batches have risen in
  const b = (await more.boundingBox())!;
  await more.click();
  await page.getByRole('menuitem', { name: 'See it in the games' }).click();
  await expect(page.getByRole('dialog', { name: 'How it plays' })).toBeVisible();
  const start = (await popAt(page, 'games-pop-in', 0))!;
  expect(Math.abs(start.x - (b.x + b.width / 2))).toBeLessThan(4);
  expect(Math.abs(start.y - (b.y + b.height / 2))).toBeLessThan(4);
});

test('the search box on Approved slides out of its button, and back into it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('games.reviewerDetails', JSON.stringify({ board: 'Dummyboard', grade: 5, subjects: [] })));
  await open(page, '/games');
  await page.getByRole('button', { name: 'Get questions' }).click();
  const batch = page.locator('section[aria-label^="Batch:"]').first();
  await batch.getByRole('button', { name: /^Approve all/ }).click();
  const anyway = page.getByRole('button', { name: 'Approve all anyway' });
  if (await anyway.waitFor({ timeout: 1500 }).then(() => true, () => false)) await anyway.click();
  await page.getByRole('tab', { name: /Approved/ }).click();
  const button = page.getByRole('button', { name: 'Search your approved questions' });
  const b = (await button.boundingBox())!;
  await button.click();
  const wrap = page.locator('.games-search');
  await expect(wrap).toBeVisible();
  expect(await wrap.evaluate((el) => getComputedStyle(el).animationName)).toBe('games-search-open');
  // at its first frame only the button's circle shows, where the button was
  const first = await wrap.evaluate((el) => { const a = el.getAnimations()[0]; a.pause(); a.currentTime = 0; return getComputedStyle(el).clipPath; });
  expect(first).toMatch(/inset\(0px 0px 0px calc\(100% - 36px\)/);
  const r = (await wrap.boundingBox())!;
  expect(Math.abs(r.x + r.width - (b.x + b.width))).toBeLessThan(3);
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  await page.keyboard.press('Escape');
  await expect(page.locator('.games-search-shut')).toHaveCount(1);
  await expect(wrap).toHaveCount(0);
  await expect(button).toBeFocused();
});
