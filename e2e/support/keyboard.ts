import type { Locator } from '@playwright/test';

/** その部品にフォーカスが移るまで、Tabキーを押す。 */
export async function tabTo(target: Locator): Promise<void> {
  for (let count = 0; count < 20; count += 1) {
    await target.page().keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('Tabキーでは移れません');
}
