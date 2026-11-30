import { expect, test } from '@playwright/test';
import { LENA, openWebview, sequenceItem } from './helpers/webview.js';

test.describe('boot', () => {
  test('renders the workspace and the document the editor opened', async ({ page }) => {
    await openWebview(page);

    await expect(page.locator('.workspace-brand')).toBeVisible();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(sequenceItem(page, LENA.name)).toHaveClass(/selected/);
  });

  test('lists every file the host reported, with the size read from its name', async ({ page }) => {
    await openWebview(page);

    await expect(page.locator('.file')).toHaveCount(3);
    await expect(page.locator('.file-meta').first()).toContainText('512×512');
  });

  test('answers the init message by fetching the document URI', async ({ page }) => {
    const requested = [];
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('.raw')) requested.push(pathname);
    });

    await openWebview(page);
    await expect(page.locator('canvas')).toBeVisible();
    await expect.poll(() => requested.some(path => path.endsWith(LENA.name))).toBe(true);
  });

  test('the browser build without a host shows the empty state', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('.stage-open h1')).toBeVisible();
    await expect(page.locator('.stage-open button').first()).toBeVisible();
  });
});
