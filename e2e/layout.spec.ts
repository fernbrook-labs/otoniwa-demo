import type { Page } from '@playwright/test';
import { SCREENS } from '../src/shared/screens.ts';
import { expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

// 日時の文字が最も長くなる時刻
test.use({ now: '2026-12-31T23:59:00' });

const ACCENT = 'rgb(182, 65, 37)';
const INK_SUB = 'rgb(82, 99, 93)';

async function boxOf(page: Page, role: 'banner' | 'navigation') {
  const box = await page.getByRole(role).boundingBox();
  if (!box) throw new Error(`${role} が表示されていません`);
  return box;
}

test('幅1024pxでは、ナビがヘッダーの中にある', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  const [header, nav] = [await boxOf(page, 'banner'), await boxOf(page, 'navigation')];
  expect(nav.y).toBeGreaterThanOrEqual(header.y);
  expect(nav.y + nav.height).toBeLessThanOrEqual(header.y + header.height);
});

test('幅1023pxでは、ナビが画面の下に固定される', async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 768 });
  await page.goto('/');
  await expect(page.getByRole('navigation')).toHaveCSS('position', 'fixed');
  const nav = await boxOf(page, 'navigation');
  expect(nav).toEqual({ x: 0, y: 768 - 62, width: 1023, height: 62 });
});

for (const { path, name } of SCREENS) {
  test(`${name}では、そのナビだけが選択中になる`, async ({ page }) => {
    await page.goto(path);
    for (const screen of SCREENS) {
      const link = page.getByRole('link', { name: screen.name });
      if (screen.path === path) {
        await expect(link).toHaveAttribute('aria-current', 'page');
        await expect(link).toHaveCSS('color', ACCENT);
      } else {
        await expect(link).not.toHaveAttribute('aria-current');
        await expect(link).toHaveCSS('color', INK_SUB);
      }
    }
  });
}

for (const width of [360, 390, 1023, 1024, 1440]) {
  test(`幅${width}pxで、横にはみ出さず、ナビの操作領域が44px以上ある`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    for (const { path } of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole('time')).toHaveText('12月31日（木）23:59');
      await expectNoHorizontalScroll(page, width);
    }
    for (const link of await page.getByRole('navigation').getByRole('link').all()) {
      await expectTouchable(link);
    }
  });
}

for (const width of [360, 1440]) {
  test(`幅${width}pxで、キーボードでナビを順に移ると、フォーカスの位置が見える`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/');
    await expect(page.getByRole('navigation')).toBeVisible();
    for (const { name } of SCREENS) {
      await page.keyboard.press('Tab');
      const link = page.getByRole('link', { name });
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS('outline-style', 'solid');
      await expect(link).toHaveCSS('outline-width', '3px');
      await expect(link).toHaveCSS('outline-color', 'rgb(30, 53, 48)');
      // 画面の端に接するので、内側に付ける
      await expect(link).toHaveCSS('outline-offset', '-3px');
    }
  });
}
