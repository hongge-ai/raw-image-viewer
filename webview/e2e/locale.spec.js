import { expect, test } from '@playwright/test';
import { openWebview } from './helpers/webview.js';

test.describe('language', () => {
  test('an English editor gets English labels', async ({ page }) => {
    await openWebview(page, { locale: 'en' });

    await expect(page.locator('.workspace-brand')).toHaveText('RAW Viewer');
    await expect(page.locator('.panel h3').first()).toHaveText('Read parameters');
    await expect(page.locator('.files h2')).toContainText('Sequence');
  });

  test('a Chinese editor gets Chinese labels', async ({ page }) => {
    await openWebview(page, { locale: 'zh-cn' });

    await expect(page.locator('.workspace-brand')).toHaveText('RAW 看图');
    await expect(page.locator('.panel h3').first()).toHaveText('读取参数');
    await expect(page.locator('.files h2')).toContainText('图像序列');
  });

  test('an unknown language falls back to English', async ({ page }) => {
    await openWebview(page, { locale: 'de' });

    await expect(page.locator('.workspace-brand')).toHaveText('RAW Viewer');
  });
});
