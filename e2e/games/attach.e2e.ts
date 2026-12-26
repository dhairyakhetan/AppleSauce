import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { open, writePage } from './helpers';

/* Question files: dragged over the page they show "Drop files here"; dropped, they replace the writing and checking sections
   with a list of the files and one button to send everything. */
const dir = 'tools/games-check/samples/';
const sample = (name: string, as = name) => ({ name: as, type: 'text/plain', text: readFileSync(`${dir}${name}`, 'utf8') });

/** The site's one-time "What's new" popup can open over the page a moment after it loads: close it. */
async function openPage(page: Page) {
  await writePage(page);
  const news = page.getByRole('dialog').filter({ hasText: "What's new" });
  if (await news.waitFor({ timeout: 3_000 }).then(() => true, () => false)) { await page.keyboard.press('Escape'); await expect(news).toHaveCount(0); }
}

type Dropped = { name: string; type: string; text: string };
const dataTransfer = (page: Page, files: Dropped[], types = true) => page.evaluateHandle(({ files, types }) => {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(new File([f.text], f.name, { type: types ? f.type : '' }));
  return dt;
}, { files, types });
async function dragOver(page: Page, files: Dropped[]) {
  const dt = await dataTransfer(page, files);
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
  return dt;
}
async function drop(page: Page, files: Dropped[]) {
  const dt = await dragOver(page, files);
  await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
}

test('dragging files over the page blurs it and says Drop files here, and dragging away removes it', async ({ page }) => {
  await openPage(page);
  const dt = await dragOver(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByText('Drop files here')).toBeVisible();
  await page.dispatchEvent('body', 'dragleave', { dataTransfer: dt });
  await expect(page.getByText('Drop files here')).toHaveCount(0);
  const pdf = await dataTransfer(page, [{ name: 'a.pdf', type: 'application/pdf', text: 'x' }]);
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: pdf });
  await expect(page.getByText('Only .txt files can be dropped')).toBeVisible();
});

test('two dropped subject files replace the writing sections with their counts, and nothing is fixed', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt'), sample('CBSE10MMD.txt')]);
  await expect(page.getByRole('heading', { name: 'Your files' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '1. Write' })).toBeHidden();
  await expect(page.getByRole('heading', { name: '2. Check' })).toBeHidden();
  const panel = page.locator('section[aria-labelledby="files-h"]');
  await expect(panel).toContainText('CBSE10CAP01, CBSE10CAP02, CBSE10CAP03');
  await expect(panel).toContainText('CBSE10MMD01, CBSE10MMD02, CBSE10MMD03');
  await expect(panel).toContainText('4 errors');
  await expect(panel.getByText('subjects', { exact: true })).toBeVisible();
  // valid questions go; the 3 with errors (4 errors) stay as written
  await expect(page.getByRole('button', { name: 'Send all 21 questions' })).toBeEnabled();
  await expect(panel.getByRole('button', { name: 'Copy prompt to fix the errors' })).toBeVisible();
});

test('sending removes the files and goes back to Write questions, with the result there', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt')]);
  await page.getByRole('button', { name: 'Send all 15 questions' }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '1. Write' })).toBeVisible();
  await expect(page.locator('textarea#q')).toHaveValue('');
  await expect(page.getByText('Sent 15 questions for approval')).toBeVisible();
});

test('questions with a problem are left out, and the page says how many', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10MMD.txt')]);
  await page.getByRole('button', { name: 'Send all 6 questions' }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(page.getByText('Sent 6 questions for approval')).toBeVisible();
  await expect(page.getByText('3 questions with problems were left out of the files you sent.')).toBeVisible();
});

test('refuses names that are not a subject number', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt', 'CAP.txt')]);
  const rejected = page.getByRole('alert').filter({ hasText: 'CAP.txt: name each file by its code' });
  await expect(rejected).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(rejected).toHaveCount(0, { timeout: 10_000 }); // fades away and removes itself
  await drop(page, [sample('CBSE10CAP.txt'), sample('CBSE10CAP.txt', 'questions.txt')]);
  await expect(page.getByRole('alert')).toContainText("questions.txt: name each file by its code");
  await page.getByRole('button', { name: 'Remove all files' }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
});

test('a file still named (unverified) is turned away, and loads once it has its code as its name', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt', 'CBSE10CAP(unverified).txt')]);
  await expect(page.getByRole('alert')).toContainText('CBSE10CAP(unverified).txt: still marked (unverified)');
  await expect(page.getByRole('alert')).toContainText('rename it to CBSE10CAP.txt');
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByRole('heading', { name: 'Your files' })).toBeVisible();
});

test('two drops one right after the other both keep their files', async ({ page }) => {
  await openPage(page);
  const rows = page.locator('#files-h ~ ul > li');
  // both are dropped before the first has been read
  await page.evaluate(async (files) => {
    const drop = (f: { name: string; text: string }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([f.text], f.name, { type: 'text/plain' }));
      for (const type of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    };
    files.forEach(drop);
  }, [sample('CBSE10CAP.txt'), sample('CBSE10MMD.txt')]);
  await expect(rows).toHaveCount(2);
});

test('leaving Write questions with files dropped asks first, and the files are gone when it is left', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByRole('heading', { name: 'Your files' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Games team' });
  // Stay: nothing changes
  await nav.getByRole('link', { name: /^Try the games/ }).click();
  const ask = page.getByRole('dialog', { name: 'Do you want to close this page?' });
  await expect(ask).toContainText('1 file');
  await ask.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your files' })).toBeVisible();
  // Leave: it goes, and the files must be dropped again
  await nav.getByRole('link', { name: /^Try the games/ }).click();
  await ask.getByRole('button', { name: 'Leave and remove the files' }).click();
  await expect(page.getByRole('heading', { name: 'Try the games' })).toBeVisible();
  await nav.getByRole('link', { name: /^Write questions/ }).click(); // no files now, so no question
  await expect(page.getByRole('heading', { name: 'Write questions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(ask).toHaveCount(0);
});

test('files dropped on another part of the games site are not taken by the hidden Write questions', async ({ page }) => {
  await openPage(page); // opens Write, so it stays mounted
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Try the games/ }).click();
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByText('Drop files here')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Games team' }).getByRole('link', { name: /^Write questions/ }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
});

test('for anyone but the moderator a drop does nothing at all', async ({ page }) => {
  await openPage(page);
  await page.getByRole('button', { name: 'Member', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Member', exact: true })).toBeVisible();
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByText('Drop files here')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a file sent once is turned away at once when it is dropped again unchanged', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt')]);
  await page.getByRole('button', { name: /^Send all/ }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByRole('alert')).toContainText('CBSE10CAP.txt: already sent');
});

test('the Cleared message goes away by itself even with the pointer next to it', async ({ page }) => {
  const box = await writePage(page);
  const news = page.getByRole('dialog').filter({ hasText: "What's new" });
  if (await news.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  const toast = page.locator('[data-undo-bar][data-state="open"]');
  await expect(toast).toHaveCount(1);
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height - 50); // over the bar itself
  await expect(toast).toHaveCount(0, { timeout: 12_000 });
  await expect(box).toBeVisible();
});

test('copies a prompt with each chapter code and the wrong questions, and a fixed file drops in over the old one', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPage(page);
  await drop(page, [sample('CBSE10MMD.txt')]);
  await page.getByRole('button', { name: 'Copy prompt to fix the errors' }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Chapter code CBSE10MMD01 (Chapter 1: Surfaces and Materials)');
  expect(text).toContain('Chapter code CBSE10MMD03');
  expect(text).toContain('Save the same file again, under the same name');
  const fixed = sample('CBSE10MMD.txt');
  fixed.text = fixed.text.replace('Wrong: Alpha map; Light map', 'Wrong: Alpha map; Light map; Normal map').replace('Level: very hard', 'Level: hard')
    .replace(/A: MAYA\nA: Maya\nA: Autodesk Maya\n/, 'A: MAYA\n');
  await drop(page, [fixed]);
  const panel = page.locator('section[aria-labelledby="files-h"]');
  await expect(panel).toContainText('No problems found');
  await expect(panel.getByText('file', { exact: true })).toBeVisible(); // still one file, not two
  await expect(page.getByRole('button', { name: 'Send all 9 questions' })).toBeEnabled();
});

test('Undo after removing a file brings the file back, not only its questions', async ({ page }) => {
  await openPage(page);
  await drop(page, [sample('CBSE10CAP.txt'), sample('CBSE10MMD.txt')]);
  const panel = page.locator('section[aria-labelledby="files-h"]');
  await expect(panel).toContainText('CBSE10MMD01');
  await page.getByRole('button', { name: 'Remove CBSE10MMD.txt' }).click();
  await expect(panel).not.toContainText('CBSE10MMD01');
  await page.locator('[data-undo-bar]').filter({ hasText: 'File removed' }).getByRole('button', { name: 'Undo' }).click();
  await expect(panel).toContainText('CBSE10MMD01');
  await expect(page.getByRole('button', { name: 'Send all 21 questions' })).toBeEnabled();
});

test('Undo after dropping files over typed questions brings the questions back, with no files left behind', async ({ page }) => {
  const box = await writePage(page);
  await box.fill('Board: CBSE\nClass: 10\nSubject: Science\n\nQ: What is rust?\nA: Iron oxide\n');
  await drop(page, [sample('CBSE10CAP.txt')]);
  await expect(page.getByRole('heading', { name: 'Your files' })).toBeVisible();
  await page.locator('[data-undo-bar]').filter({ hasText: '1 file loaded' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Your files' })).toHaveCount(0);
  await expect(page.locator('textarea#q')).toHaveValue(/Q: What is rust\?/);
});

test('a file with old and new questions together sends each question once, the last copy, with no error (26 December 2026)', async ({ page }) => {
  await openPage(page);
  const cap = sample('CBSE10CAP.txt');
  // the whole file twice, the second time with one wrong option changed: 15 questions written twice
  const again = cap.text.replace(/^Wrong: (.+)$/m, 'Wrong: $1; Changed option');
  await drop(page, [{ ...cap, text: `${cap.text.trimEnd()}\n\n${again}` }]);
  await expect(page.getByText('15 questions left out: written twice in a file, so only the last copy is kept.')).toBeVisible();
  await expect(page.getByText(/1 error|errors/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send all 15 questions' })).toBeEnabled();
});
