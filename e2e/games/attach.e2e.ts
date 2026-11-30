import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { open } from './helpers';

/* Attach files: .txt question files are read on the device and put in the Questions box as they are. */
const dir = 'tools/games-generate/samples/';
/** The site's one-time "What's new" popup can open over the page a moment after it loads: close it. */
async function openPage(page: Page) {
  await open(page, '/games');
  const news = page.getByRole('dialog').filter({ hasText: "What's new" });
  if (await news.waitFor({ timeout: 4_000 }).then(() => true, () => false)) { await page.keyboard.press('Escape'); await expect(news).toHaveCount(0); }
}
const file = (name: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(readFileSync(`${dir}${name}`)) });

test('two subject files go in the box, with their chapters counted and errors left in place', async ({ page }) => {
  await openPage(page);
  await page.locator('#attach').setInputFiles([file('CAP.txt'), file('MMD-with-mistakes.txt')]);
  await expect(page.getByText('CBSE Class 10 Computer Applications · 3 chapters (the list has 3) · 15 questions')).toBeVisible();
  await expect(page.getByText('CBSE Class 10 Multimedia · 3 chapters (the list has 3) · 9 questions')).toBeVisible();
  await expect(page.getByText('4 errors, marked in the box once loaded')).toBeVisible();
  await page.getByRole('button', { name: 'Put all 2 in the Questions box' }).click();
  const box = page.locator('#q');
  await expect(box).toHaveValue(/Subject: Computer Applications[^]*Subject: Multimedia/);
  await expect(box).toHaveValue(/Level: very hard/); // left as written, not fixed
  await expect(page.locator('#attach')).toBeAttached();
});

test('refuses files that are not .txt, and an eleventh file', async ({ page }) => {
  await openPage(page);
  await page.locator('#attach').setInputFiles({ name: 'CAP.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert')).toContainText('CAP.docx: only');
  const many = Array.from({ length: 11 }, (_, i) => ({ name: `F${i}.txt`, mimeType: 'text/plain', buffer: Buffer.from('Chapter 1: x') }));
  await page.locator('#attach').setInputFiles(many);
  await expect(page.getByRole('alert')).toContainText('F10.txt: at most 10 files at once.');
  await expect(page.getByText('(10 of 10)')).toBeVisible();
});
