import type { Page } from '@playwright/test';

/** 画面のタイマーを止める。このあとは、page.clock.runFor で進めた分だけ動く。 */
export async function stopTimers(page: Page): Promise<void> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1_000);
}
