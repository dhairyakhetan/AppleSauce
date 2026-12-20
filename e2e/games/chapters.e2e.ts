import { expect, test } from '@playwright/test';
import { open } from './helpers';

/* The Chapters page's Bulk add and Bulk remove, in a real browser (dummy mode, signed in as an admin). */

test.beforeEach(async ({ page }) => {
  await open(page, '/games/chapters');
  await expect(page.locator('#bulk-text')).toBeVisible();
});

test('Bulk remove has its own text: a list written to add is never read as one to delete', async ({ page }) => {
  await page.locator('#bulk-text').fill('Board: CBSE\nClass: 9\nSubject: Mathematics');
  await page.getByRole('button', { name: 'Switch to Bulk remove' }).click();
  await expect(page.locator('#bulk-text')).toHaveValue('');
  await page.getByRole('button', { name: /Back to Bulk add/ }).click();
  await expect(page.locator('#bulk-text')).toHaveValue('Board: CBSE\nClass: 9\nSubject: Mathematics');
});

test('Bulk remove asks twice, and changing the text disarms it', async ({ page }) => {
  await page.getByRole('button', { name: 'Switch to Bulk remove' }).click();
  await page.locator('#bulk-text').fill('Board: CBSE\nClass: 9\nSubject: Mathematics\n1');
  const first = page.getByRole('button', { name: /^Delete 1 chapter/ });
  await first.click();
  await expect(page.getByRole('button', { name: /^Yes, delete 1 chapter/ })).toBeVisible();
  await page.locator('#bulk-text').fill('Board: CBSE\nClass: 9\nSubject: Mathematics\n2');
  await expect(page.getByRole('button', { name: /^Delete 1 chapter/ })).toBeVisible();
});

test('a block with no chapter lines removes the whole subject, even if another block names one', async ({ page }) => {
  await page.getByRole('button', { name: 'Switch to Bulk remove' }).click();
  await page.locator('#bulk-text').fill('Board: CBSE\nClass: 9\nSubject: Mathematics\n\nBoard: CBSE\nClass: 9\nSubject: Mathematics\n4');
  await expect(page.getByRole('button', { name: /^Delete 14 chapters/ })).toBeVisible();
});

test('Bulk add takes Subject before Class', async ({ page }) => {
  await page.locator('#bulk-text').fill('Board: CBSE\nSubject: Mathematics\nClass: 9\n15. A new chapter');
  await expect(page.getByRole('alert', { name: 'Lines to fix' })).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: '15. A new chapter' })).toBeVisible();
});

test('picking another subject with changes not saved asks first: Keep editing keeps them, Drop and switch drops them', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Name of the new chapter' }).fill('A chapter not saved yet');
  await page.getByRole('button', { name: 'Add chapter' }).click();
  await expect(page.getByRole('region', { name: 'Changes not saved yet' })).toBeVisible();
  const subject = page.getByRole('button', { name: /^Subject: / });
  const was = await subject.getAttribute('aria-label');
  const pickOther = async () => {
    await subject.click();
    await page.getByRole('option').filter({ hasNotText: was!.replace('Subject: ', '') }).first().click();
  };
  await pickOther();
  const ask = page.getByRole('dialog', { name: 'Drop your change?' });
  await expect(ask).toContainText('1 change to');
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toHaveCount(0);
  await expect(subject).toHaveAttribute('aria-label', was!);
  await expect(page.getByText('A chapter not saved yet')).toBeVisible();
  await pickOther();
  await page.getByRole('button', { name: 'Drop and switch' }).click();
  await expect(subject).not.toHaveAttribute('aria-label', was!);
  await expect(page.getByRole('region', { name: 'Changes not saved yet' })).toHaveCount(0);
  await expect(page.getByText('A chapter not saved yet')).toHaveCount(0);
});

test('with nothing changed, another subject opens at once', async ({ page }) => {
  const subject = page.getByRole('button', { name: /^Subject: / });
  const was = await subject.getAttribute('aria-label');
  await subject.click();
  await page.getByRole('option').filter({ hasNotText: was!.replace('Subject: ', '') }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(subject).not.toHaveAttribute('aria-label', was!);
});
