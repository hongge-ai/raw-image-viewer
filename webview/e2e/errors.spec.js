import { expect, test } from '@playwright/test';
import { openWebview } from './helpers/webview.js';

test.describe('format checks', () => {
  test('a file whose size does not fit its name says so', async ({ page }) => {
    await openWebview(page, {
      files: [{ name: 'Short_512x512_8bit.raw', size: 1000, bytes: Buffer.alloc(1000) }],
      initial: { name: 'Short_512x512_8bit.raw', size: 1000 },
    });

    await expect(page.locator('.panel .hint').filter({ hasText: /does not fit|对不上/ }).first()).toBeVisible();
  });

  test('a matching file is reported as matching', async ({ page }) => {
    await openWebview(page);

    await expect(page.locator('.format-match')).toHaveText(/matches|匹配/);
  });

  test('editing the width re-reads the bytes and reports the new expectation', async ({ page }) => {
    await openWebview(page);
    const width = page.locator('.field input[type=number]').first();
    await expect(width).toHaveValue('512');

    await width.fill('1024');
    await width.blur();

    await expect(page.locator('.format-warning')).toBeVisible();
  });
});
