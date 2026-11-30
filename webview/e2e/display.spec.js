import { expect, test } from '@playwright/test';
import { LENA, PEPPERS, openWebview, sequenceItem } from './helpers/webview.js';

/** Exposure is the first slider in the display tab for a mono frame. */
const exposure = (page) => page.locator('.workspace-panel input[type=range]').first();
const exposureLabel = (page) => page.locator('.workspace-panel .field-label output').first();

test.describe('per-file display settings', () => {
  test('a change made on one file does not follow the user to the next', async ({ page }) => {
    await openWebview(page);
    await page.locator('.panel-tabs button').filter({ hasText: 'Display' }).click();

    await exposure(page).fill('1');
    await expect(exposureLabel(page)).toHaveText('+1.00 EV');

    await sequenceItem(page, PEPPERS.name).locator('button').click();
    await expect(exposure(page)).toHaveValue('0');
    await expect(exposureLabel(page)).toHaveText('+0.00 EV');
  });

  test('going back to a file restores the settings it was set up with', async ({ page }) => {
    await openWebview(page);
    await page.locator('.panel-tabs button').filter({ hasText: 'Display' }).click();

    await exposure(page).fill('-1.5');
    await sequenceItem(page, PEPPERS.name).locator('button').click();
    await sequenceItem(page, LENA.name).locator('button').click();

    await expect(exposureLabel(page)).toHaveText('-1.50 EV');
  });
});
