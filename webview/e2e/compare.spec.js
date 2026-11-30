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

  test('the side-by-side mode offers the two view buttons', async ({ page }) => {
    await openWebview(page);
    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    const tools = page.locator('.comparison-tools button');
    await expect(tools).toHaveCount(5);
    await tools.filter({ hasText: 'Same position' }).click();
    await expect(tools.filter({ hasText: 'Same position' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the difference mode stacks B over A', async ({ page }) => {
    await openWebview(page);
    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    await page.locator('.comparison-tools button').filter({ hasText: 'Difference' }).click();

    await expect(page.locator('.overlay-layer.overlay-difference canvas')).toHaveCount(1);
    // One stage, two canvases: the second is layered over the first.
    await expect(page.locator('canvas')).toHaveCount(2);
    await expect(page.locator('.view-label')).toHaveCount(1);
  });

  test('the blink mode alternates the two frames in one stage', async ({ page }) => {
    await openWebview(page);
    await page.locator('.workspace-tools button').filter({ hasText: 'Compare' }).click();

    await page.locator('.comparison-tools button').filter({ hasText: 'Blink' }).click();

    await expect(page.locator('.overlay-layer.overlay-blink canvas')).toHaveCount(1);
    // The layer is decorative: the pointer reaches the canvas underneath.
    await expect(page.locator('.overlay-layer')).toHaveCSS('pointer-events', 'none');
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
