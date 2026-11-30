import { expect, test } from '@playwright/test';
import { openWebview } from './helpers/webview.js';

test.describe('comparison', () => {
  test('turning on the comparison adds a second canvas', async ({ page }) => {
    await openWebview(page);
    await expect(page.locator('canvas')).toHaveCount(1);

    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    await expect(page.locator('canvas')).toHaveCount(2);
    await expect(page.locator('.view-label')).toHaveCount(2);
  });

  test('the reference file is chosen from the sequence', async ({ page }) => {
    await openWebview(page);
    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    const select = page.locator('.view-label select');
    await expect(select).toBeVisible();
    await select.selectOption({ label: 'Peppers_512x512_8bit.raw' });

    await expect(select).toHaveValue(await select.locator('option:checked').getAttribute('value'));
  });

  test('the linked mode offers both view buttons', async ({ page }) => {
    await openWebview(page);
    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    await expect(page.locator('.comparison-tools button')).toHaveCount(2);
    await page.locator('.comparison-tools button').nth(1).click();
    await expect(page.locator('.comparison-tools button').nth(1)).toHaveAttribute('aria-pressed', 'true');
  });

  test('turning the comparison off leaves one canvas', async ({ page }) => {
    await openWebview(page);
    const toggle = page.locator('.workspace-tools button').filter({ hasText: 'Compare' });
    await toggle.click();
    await expect(page.locator('canvas')).toHaveCount(2);

    await toggle.click();
    await expect(page.locator('canvas')).toHaveCount(1);
  });
});
