import path from 'node:path';
import { expect, test } from './support/test.ts';

/** 初期状態の台帳を、見本と比べる大きさで撮影する。 */

const outputDir = path.resolve(import.meta.dirname, '../docs/acceptance');

for (const { width, height } of [
  { width: 1440, height: 840 },
  { width: 390, height: 844 },
  { width: 360, height: 844 },
]) {
  test(`${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.getByText('予約 7 件　／　利用中 2 室')).toBeVisible();
    await expect(page.getByRole('time')).toHaveText('1月16日（土）12:15');
    await page.screenshot({ path: path.join(outputDir, `ledger-${width}x${height}.png`) });
  });
}
