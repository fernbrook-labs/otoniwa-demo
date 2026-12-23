import type { Locator, Page } from '@playwright/test';
import { insertReservation } from '../tests/support/database.ts';
import { boxOf, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const dateOf = (page: Page) => page.getByRole('heading', { level: 2 });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** 日付のうち、折り返さずに表示する「2027年」と「1月16日（土）」。 */
async function datePartsOf(page: Page): Promise<Locator[]> {
  const parts = dateOf(page).locator('span');
  await expect(parts).toHaveCount(2);
  return parts.all();
}

/** 日付を押して、カレンダーを開く。 */
async function openCalendar(page: Page) {
  await dateOf(page).getByRole('button').click();
  const calendar = page.getByRole('dialog', { name: '日付を選ぶ' });
  await expect(calendar).toBeVisible();
  return calendar;
}

/** タブやウィンドウの表示が変わったことにする。 */
async function setVisibility(page: Page, state: DocumentVisibilityState) {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test.describe('前日と翌日', () => {
  test('日付、件数、台帳が、その日のものに変わる', async ({ page, db }) => {
    insertReservation(db, { date: '2027-01-15', groupName: '前の日の楽団' });
    insertReservation(db, { date: '2027-01-17', groupName: '次の日の楽団' });
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();

    await button(page, '翌日').click();
    await expect(dateOf(page)).toHaveText('2027年1月17日（日）');
    await expect(page.getByText('予約 1 件　／　利用中 0 室')).toBeVisible();
    await expect(page.getByText('次の日の楽団')).toBeVisible();

    await button(page, '前日').click();
    await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
    await expect(page).toHaveURL('/');
    await button(page, '前日').click();
    await expect(dateOf(page)).toHaveText('2027年1月15日（金）');
    await expect(page.getByText('予約 1 件　／　利用中 0 室')).toBeVisible();
    await expect(page.getByText('前の日の楽団')).toBeVisible();
    await expect(page.getByText('次の日の楽団')).toHaveCount(0);
  });

  test('月末と年末をまたぐ', async ({ page }) => {
    await page.goto('/?date=2027-01-31');
    await button(page, '翌日').click();
    await expect(dateOf(page)).toHaveText('2027年2月1日（月）');
    await page.goto('/?date=2026-12-31');
    await button(page, '翌日').click();
    await expect(dateOf(page)).toHaveText('2027年1月1日（金）');
    await button(page, '前日').click();
    await expect(dateOf(page)).toHaveText('2026年12月31日（木）');
  });

  test('桁数が変わっても、「翌日」の位置は動かない', async ({ page }) => {
    for (const viewport of [DESKTOP, MOBILE]) {
      await page.setViewportSize(viewport);
      await page.goto('/?date=2027-01-09');
      const before = await boxOf(button(page, '翌日'));
      await button(page, '翌日').click();
      await expect(dateOf(page)).toHaveText('2027年1月10日（日）');
      expect(await boxOf(button(page, '翌日'))).toEqual(before);
    }
  });

  test('速く続けて押しても、最後に選んだ日付の台帳になる', async ({ page, db }) => {
    insertReservation(db, { date: '2027-01-17', groupName: '遅れて届く楽団' });
    insertReservation(db, { date: '2027-01-18', groupName: '最後に選んだ楽団' });
    let release = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isHeld = false;
    await page.route('**/api/ledger?date=2027-01-17', async (route) => {
      isHeld = true;
      await waiting;
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();

    await button(page, '翌日').click();
    await button(page, '翌日').click();
    await expect(page.getByText('最後に選んだ楽団')).toBeVisible();
    expect(isHeld).toBe(true);
    release();
    // 止めていた応答が届くだけの時間を置く
    await page.evaluate(() => fetch('/api/clock').then((response) => response.text()));
    await expect(dateOf(page)).toHaveText('2027年1月18日（月）');
    await expect(page.getByText('最後に選んだ楽団')).toBeVisible();
    await expect(page.getByText('遅れて届く楽団')).toHaveCount(0);
  });

  test('日付を変えても履歴は増えず、「戻る」で前の画面に戻る', async ({ page }) => {
    await page.goto('/search');
    await page.getByRole('link', { name: '予約台帳' }).click();
    for (let count = 0; count < 3; count += 1) await button(page, '翌日').click();
    await expect(dateOf(page)).toHaveText('2027年1月19日（火）');
    await page.goBack();
    await expect(page).toHaveURL('/search');
  });
});

test.describe('カレンダー', () => {
  for (const { viewport, isWide } of [
    { viewport: DESKTOP, isWide: true },
    { viewport: MOBILE, isWide: false },
  ]) {
    test(`幅${viewport.width}pxで、日付を選び、「今日」で戻る`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      let calendar = await openCalendar(page);
      await expect(calendar.getByText('2027年1月', { exact: true })).toBeVisible();
      await expect(calendar.getByRole('columnheader')).toHaveText([...'日月火水木金土']);
      const firstWeek = calendar.getByRole('row').nth(1).getByRole('cell');
      await expect(firstWeek).toHaveText(['', '', '', '', '', '1', '2']);
      const today = calendar.getByRole('button', { name: '2027年1月16日（土）' });
      await expect(today).toHaveAttribute('aria-current', 'date');
      await expect(today).toHaveAttribute('aria-pressed', 'true');

      await calendar.getByRole('button', { name: '2027年1月20日（水）' }).click();
      await expect(calendar).toHaveCount(0);
      await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
      await expect(page.getByText('予約 0 件')).toBeVisible();
      await expect(page).toHaveURL('/?date=2027-01-20');

      // 「今日」は、PCでは日付の行、スマートフォンではカレンダーの中だけに置く
      if (isWide) {
        await button(page, '今日').click();
      } else {
        await expect(button(page, '今日')).toHaveCount(0);
        calendar = await openCalendar(page);
        await calendar.getByRole('button', { name: '今日', exact: true }).click();
        await expect(calendar).toHaveCount(0);
      }
      await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
      await expect(page.getByText('予約 7 件')).toBeVisible();
      await expect(page).toHaveURL('/');
      calendar = await openCalendar(page);
      await expect(calendar.getByRole('button', { name: '今日', exact: true })).toHaveCount(
        isWide ? 0 : 1,
      );

      await calendar.getByRole('button', { name: '閉じる' }).click();
      await expect(calendar).toHaveCount(0);
      await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
    });
  }

  test('キーボードだけで選べて、閉じると日付のボタンにフォーカスが戻る', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    const dateButton = dateOf(page).getByRole('button');
    // ナビの4つと「前日」の次
    for (let count = 0; count < 6; count += 1) await page.keyboard.press('Tab');
    await expect(dateButton).toBeFocused();
    await page.keyboard.press('Enter');
    const calendar = page.getByRole('dialog', { name: '日付を選ぶ' });
    const day = (name: string) => calendar.getByRole('button', { name });
    await expect(day('2027年1月16日（土）')).toBeFocused();
    await expect(day('2027年1月16日（土）')).toHaveCSS('outline-style', 'solid');

    for (let count = 0; count < 4; count += 1) await page.keyboard.press('ArrowRight');
    await expect(day('2027年1月20日（水）')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(calendar).toHaveCount(0);
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
    await expect(dateButton).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(day('2027年1月20日（水）')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    await expect(day('2027年1月12日（火）')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(calendar).toHaveCount(0);
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
    await expect(dateButton).toBeFocused();
  });

  test('矢印キーと月のボタンで、ほかの月に移る', async ({ page }) => {
    await page.goto('/?date=2027-01-31');
    const calendar = await openCalendar(page);
    await page.keyboard.press('ArrowDown');
    await expect(calendar.getByText('2027年2月', { exact: true })).toBeVisible();
    await expect(calendar.getByRole('button', { name: '2027年2月7日（日）' })).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    const next = calendar.getByRole('button', { name: '次の月' });
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(calendar.getByText('2027年3月', { exact: true })).toBeVisible();
    await expect(next).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(calendar.getByRole('button', { name: '2027年3月1日（月）' })).toBeFocused();
  });

  test('過去の日付の台帳を表示できる', async ({ page, db }) => {
    insertReservation(db, { date: '2026-12-01', groupName: '去年の楽団' });
    await page.goto('/');
    const calendar = await openCalendar(page);
    await calendar.getByRole('button', { name: '前の月' }).click();
    await calendar.getByRole('button', { name: '2026年12月1日（火）' }).click();
    await expect(dateOf(page)).toHaveText('2026年12月1日（火）');
    await expect(page.getByText('去年の楽団')).toBeVisible();
  });

  test('時計を取得する前に「今日」を押しても、あとでひとりでに開かない', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    let release = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/clock', async (route) => {
      await waiting;
      await route.continue();
    });
    await page.goto('/?date=2027-01-20');
    const calendar = await openCalendar(page);
    await calendar.getByRole('button', { name: '今日', exact: true }).click();
    await expect(dateOf(page)).toHaveCount(0);
    release();
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
    await expect(calendar).toHaveCount(0);
  });

  test('Altを押しながらの矢印キーは、ブラウザに任せる', async ({ page }) => {
    await page.goto('/');
    const calendar = await openCalendar(page);
    const day = calendar.getByRole('button', { name: '2027年1月16日（土）' });
    await expect(day).toBeFocused();
    const isPrevented = await day.evaluate((element) => {
      const init = { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true };
      return !element.dispatchEvent(new KeyboardEvent('keydown', init));
    });
    expect(isPrevented).toBe(false);
    await expect(day).toBeFocused();
  });

  test('西暦9999年の末より先には動かない', async ({ page }) => {
    await page.goto('/?date=9999-12-31');
    const calendar = await openCalendar(page);
    await calendar.getByRole('button', { name: '次の月' }).click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    await expect(calendar.getByRole('button', { name: '9999年12月31日（金）' })).toBeFocused();
    await page.keyboard.press('Escape');
    await button(page, '翌日').click();
    await expect(dateOf(page)).toHaveText('9999年12月31日（金）');
  });
});

test.describe('URLの日付', () => {
  test('選んだ日付は、ほかの画面から戻っても、再読込しても保つ', async ({ page }) => {
    const ledger = page.getByRole('link', { name: '予約台帳' });
    const sales = page.getByRole('link', { name: '売上' });
    await page.goto('/');
    const calendar = await openCalendar(page);
    await calendar.getByRole('button', { name: '2027年1月20日（水）' }).click();
    await sales.click();
    await expect(page).toHaveURL('/sales');
    await ledger.click();
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
    await page.reload();
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');

    await sales.click();
    await page.reload();
    await ledger.click();
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');

    // 表示中の画面のナビを押しても、日付は変わらない
    await ledger.click();
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
  });

  test('何も選ばずに開くと、今日になる', async ({ page }) => {
    await page.goto('/?date=2027-01-20');
    await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
    await page.goto('/');
    await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
  });

  for (const date of ['2027-02-30', 'あした', '', '2027-1-20']) {
    test(`「${date}」のように正しくなければ、今日になる`, async ({ page }) => {
      await page.goto(`/?date=${date}`);
      await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
      await expect(page.getByText('予約 7 件')).toBeVisible();
      await button(page, '翌日').click();
      await expect(dateOf(page)).toHaveText('2027年1月17日（日）');
    });
  }
});

test.describe('画面を再び表示したとき', () => {
  test('ほかの端末で登録された予約が表示される', async ({ page, db }) => {
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    let requests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/api/ledger')) requests += 1;
    });

    insertReservation(db, { room: 'D', groupName: '別の端末の楽団' });
    await setVisibility(page, 'hidden');
    expect(requests).toBe(0);
    await setVisibility(page, 'visible');
    await expect(page.getByText('別の端末の楽団')).toBeVisible();
    await expect(page.getByText('予約 8 件')).toBeVisible();

    // 一部だけ隠れていたウィンドウに戻ったとき
    insertReservation(db, { room: 'D', startTime: '11:00', endTime: '12:00' });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('予約 9 件')).toBeVisible();
  });

  test('日付が変わっていれば、新しい今日の台帳になる', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await page.route('**/api/clock', (route) =>
      route.fulfill({ json: { now: '2027-01-17T09:00:00+09:00', fixed: true } }),
    );
    await setVisibility(page, 'visible');
    await expect(page.getByRole('time')).toHaveText('1月17日（日）09:00');
    await expect(dateOf(page)).toHaveText('2027年1月17日（日）');
    await expect(page.getByText('予約 0 件')).toBeVisible();
  });

  test('取り直せなければ、前の台帳を残して、最新ではないと知らせる', async ({ page, db }) => {
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    const notice = page.getByText('最新の状態を読み込めませんでした');
    await expect(notice).toHaveCount(0);

    await page.route('**/api/ledger?*', (route) => route.abort());
    await setVisibility(page, 'visible');
    await expect(notice).toBeVisible();
    await expect(page.getByText('予約 7 件')).toBeVisible();

    await page.unroute('**/api/ledger?*');
    insertReservation(db, { room: 'D' });
    await button(page, 'もう一度読み込む').click();
    await expect(page.getByText('予約 8 件')).toBeVisible();
    await expect(notice).toHaveCount(0);
  });
});

test('日付を変えて読み込む間も、ページの高さが変わらない', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('予約 7 件')).toBeVisible();
  const heightOf = () => page.evaluate(() => document.body.getBoundingClientRect().height);
  const before = await heightOf();
  expect(before).toBeLessThanOrEqual(DESKTOP.height);

  await page.route('**/api/ledger?*', () => {});
  await button(page, '翌日').click();
  await expect(page.getByText('予約 7 件')).toHaveCount(0);
  expect(await heightOf()).toBe(before);
});

test.describe('日付の行の配置', () => {
  test('幅360pxでも、文字の多い日付が横にはみ出さない', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/?date=2027-12-31');
    await expect(page.getByText('予約 0 件')).toBeVisible();
    await expectNoHorizontalScroll(page, 360);

    const row = [
      button(page, '前日'),
      dateOf(page).getByRole('button'),
      button(page, '翌日'),
      page.getByRole('button', { name: '予約を追加' }).first(),
    ];
    const boxes = await Promise.all(row.map(boxOf));
    for (const [index, box] of boxes.entries()) {
      const next = boxes[index + 1];
      if (next) expect(box.x + box.width).toBeLessThanOrEqual(next.x + 0.01);
      expect(box.y).toBeGreaterThanOrEqual(61);
    }
    const [previous, date, , add] = boxes;
    if (!previous || !date || !add) throw new Error('日付の行がそろっていません');
    expect(previous.x).toBeGreaterThanOrEqual(0);
    expect(add.x + add.width).toBeCloseTo(344, 1);

    // 日付の文字は、欠けずに日付のボタンに収まる
    for (const part of await datePartsOf(page)) {
      const text = await boxOf(part);
      expect(text.x).toBeGreaterThanOrEqual(date.x);
      expect(text.x + text.width).toBeLessThanOrEqual(date.x + date.width);
      expect(text.y).toBeGreaterThanOrEqual(date.y);
      expect(text.y + text.height).toBeLessThanOrEqual(date.y + date.height);
    }

    await openCalendar(page);
    await expectNoHorizontalScroll(page, 360);
    const calendar = await boxOf(page.getByRole('dialog'));
    expect(calendar.x).toBeGreaterThanOrEqual(16);
    expect(calendar.x + calendar.width).toBeLessThanOrEqual(344);
  });

  for (const width of [360, 1440]) {
    test(`幅${width}pxで、どのボタンも操作領域が44px以上ある`, async ({ page }) => {
      await page.setViewportSize({ width, height: 840 });
      await page.goto('/');
      await expect(page.getByText('予約 7 件')).toBeVisible();
      // 日付の行、7件の予約と1件の整備、PCの台帳の空きマス
      const buttons = page.getByRole('main').getByRole('button');
      await expect(buttons).toHaveCount(width === 1440 ? 5 + 8 + 20 : 4 + 8);
      for (const one of await buttons.all()) await expectTouchable(one);

      const calendar = await openCalendar(page);
      const inCalendar = await calendar.getByRole('button').all();
      expect(inCalendar.length).toBeGreaterThan(31);
      for (const one of inCalendar) await expectTouchable(one);
    });
  }

  test('幅360pxで「前日」にフォーカスすると、枠の全体が画面の中に見える', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    for (let count = 0; count < 5; count += 1) await page.keyboard.press('Tab');
    const previous = button(page, '前日');
    await expect(previous).toBeFocused();
    const { x } = await boxOf(previous);
    const frame = await previous.evaluate((element) => {
      const { left, outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(
        element,
        '::before',
      );
      return { left: Number.parseFloat(left), outlineStyle, outlineWidth, outlineOffset };
    });
    expect(x + frame.left).toBe(16);
    expect(frame).toMatchObject({
      outlineStyle: 'solid',
      outlineWidth: '3px',
      outlineOffset: '2px',
    });
  });

  for (const { viewport, date } of [
    { viewport: DESKTOP, date: '2027-12-31' },
    { viewport: MOBILE, date: '2027-01-16' },
  ]) {
    test(`幅${viewport.width}pxでは、${date}が1行に収まる`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/?date=${date}`);
      const [year, day] = await Promise.all((await datePartsOf(page)).map(boxOf));
      expect(year?.y).toBe(day?.y);
    });
  }

  test('続けて押すボタンは、すばやく押しても画面を拡大しない', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');
    const calendar = await openCalendar(page);
    for (const one of [
      page.getByLabel('前日'),
      page.getByLabel('翌日'),
      calendar.getByRole('button', { name: '前の月' }),
      calendar.getByRole('button', { name: '次の月' }),
    ]) {
      await expect(one).toHaveCSS('touch-action', 'manipulation');
    }
  });
});
