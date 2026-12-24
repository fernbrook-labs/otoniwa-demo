import { expect, test } from './support/test.ts';

for (const timezoneId of ['Asia/Tokyo', 'America/New_York']) {
  test.describe(`端末のタイムゾーンが${timezoneId}`, () => {
    test.use({ timezoneId });

    test('固定した日時を、端末の時計に関係なく表示し、進めない', async ({ page }) => {
      await page.clock.install({ time: new Date('2020-06-01T00:00:00Z') });
      await page.goto('/');
      await expect(page.getByRole('banner')).toContainText('受付');
      await expect(page.getByRole('time')).toHaveText('1月16日（土）12:15');
      await page.clock.fastForward('05:00');
      await expect(page.getByRole('time')).toHaveText('1月16日（土）12:15');
    });
  });
}

/** アプリの計算を使わずに、日本時間の表示を求める。 */
function japanClock(time: number): string {
  const formatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(time).map((p) => [p.type, p.value]));
  return `${parts.month}月${parts.day}日（${parts.weekday}）${parts.hour}:${parts.minute}`;
}

test.describe('日時を固定しない', () => {
  test.use({ now: null });

  test('端末の時計に関係なく日本時間の実時刻を表示し、分が変わると進む', async ({ page }) => {
    await page.clock.install({ time: new Date('2020-06-01T00:00:00Z') });
    const clock = page.getByRole('time');
    await page.goto('/');

    // 確かめている間に分が変わっても、次に確かめたときに一致する
    await expect(async () => {
      expect(await clock.textContent()).toBe(japanClock(Date.now()));
    }).toPass({ timeout: 10_000 });

    await page.clock.fastForward(60_000);
    await expect(async () => {
      expect(await clock.textContent()).toBe(japanClock(Date.now() + 60_000));
    }).toPass({ timeout: 10_000 });
  });

  test('開いたまま端末の時計が変わっても、10分後には正しい日時に戻る', async ({ page }) => {
    await page.clock.install({ time: new Date('2020-06-01T00:00:00Z') });
    const clock = page.getByRole('time');
    await page.goto('/');
    await expect(clock).toBeVisible();
    await page.clock.setSystemTime(new Date('2020-06-01T03:00:00Z'));
    await page.clock.runFor(10 * 60_000);
    await expect(async () => {
      expect(await clock.textContent()).toBe(japanClock(Date.now()));
    }).toPass({ timeout: 10_000 });
  });
});

test('日時を取得できなければ空けておき、5秒後に取り直す', async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route('**/api/clock', (route) => {
    requests += 1;
    return requests === 1 ? route.abort() : route.continue();
  });
  await page.goto('/');
  await expect.poll(() => requests).toBe(1);
  await expect(page.getByRole('time')).toHaveCount(0);
  await page.clock.fastForward(5_000);
  await expect(page.getByRole('time')).toHaveText('1月16日（土）12:15');
});
