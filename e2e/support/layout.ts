import { expect, type Locator, type Page } from '@playwright/test';

/** 要素の位置と大きさ。 */
export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('表示されていません');
  return box;
}

/** 文字そのものが占める範囲。要素の余白を含まない。length を渡すと、先頭からその文字数までを測る。 */
export function textBoxOf(locator: Locator, length?: number) {
  return locator.evaluate((element, end) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    if (end !== undefined && element.firstChild) range.setEnd(element.firstChild, end);
    const { left, right, top, bottom, width } = range.getBoundingClientRect();
    return { left, right, top, bottom, width };
  }, length);
}

export async function expectNoHorizontalScroll(page: Page, width: number): Promise<void> {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

/** 操作領域が44×44px以上ある。 */
export async function expectTouchable(control: Locator): Promise<void> {
  const { width, height } = await boxOf(control);
  expect(width).toBeGreaterThanOrEqual(44);
  expect(height).toBeGreaterThanOrEqual(44);
}

/** パネルの中身が、横にはみ出していない。 */
export async function expectFits(panel: Locator): Promise<void> {
  const [scrollWidth, clientWidth] = await panel.evaluate((element) => [
    element.scrollWidth,
    element.clientWidth,
  ]);
  expect(scrollWidth).toBe(clientWidth);
}
