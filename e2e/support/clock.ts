import type { Page } from '@playwright/test';

/** 画面のタイマーを止める。このあとは、page.clock.runFor で進めた分だけ動く。 */
export async function stopTimers(page: Page): Promise<void> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1_000);
}

/** 続けて押しても反応しない0.5秒を、resume を呼ぶまで止めておく。 */
export async function pauseAnimations(page: Page): Promise<{ resume: () => Promise<unknown> }> {
  const style = await page.addStyleTag({
    content: '*, ::before { animation-play-state: paused !important; }',
  });
  return { resume: () => style.evaluate((element) => (element as HTMLElement).remove()) };
}
