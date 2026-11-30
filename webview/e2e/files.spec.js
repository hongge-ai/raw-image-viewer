import { expect, test } from '@playwright/test';
import { BABOON, LENA, PEPPERS, openWebview, sequenceItem } from './helpers/webview.js';

test.describe('file sequence', () => {
  test('selecting another file loads it', async ({ page }) => {
    await openWebview(page);
    await expect(sequenceItem(page, LENA.name)).toHaveClass(/selected/);

    await sequenceItem(page, BABOON.name).locator('button').click();

    await expect(sequenceItem(page, BABOON.name)).toHaveClass(/selected/);
    await expect(sequenceItem(page, LENA.name)).not.toHaveClass(/selected/);
  });

  test('arrow keys walk the sequence', async ({ page }) => {
    await openWebview(page);
    await page.locator('canvas').click();

    // The list is sorted by name, so Lena sits between Baboon and Peppers.
    await expect(sequenceItem(page, LENA.name)).toHaveClass(/selected/);

    await page.keyboard.press('ArrowDown');
    await expect(sequenceItem(page, PEPPERS.name)).toHaveClass(/selected/);

    await page.keyboard.press('ArrowUp');
    await expect(sequenceItem(page, LENA.name)).toHaveClass(/selected/);

    await page.keyboard.press('ArrowUp');
    await expect(sequenceItem(page, BABOON.name)).toHaveClass(/selected/);
  });

  test('the pixel bar follows the pointer', async ({ page }) => {
    await openWebview(page);
    const canvas = page.locator('canvas');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

    await expect(page.locator('.pixel-bar .pixel-coordinate')).toBeVisible();
  });
});
