import type { Page } from '@playwright/test';
import { insertMaintenance } from '../tests/support/database.ts';
import { expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

/** 画面のタイマーを止める。このあとは、page.clock.runFor で進めた分だけ動く。 */
async function stopTimers(page: Page) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1_000);
}

/** 画面に見えている文字を、項目ごとに1行で比べる。 */
async function expectEntries(page: Page, listName: string, expected: string[]) {
  const items = page.getByRole('list', { name: listName }).getByRole('listitem');
  await expect(items).toHaveText(expected, { useInnerText: true });
}

test.describe('T01 評価用データの台帳', () => {
  test('PCでは、4室の行に時刻順で並ぶ', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('2027年1月16日（土）');
    await expect(page.getByText('予約 7 件　／　利用中 2 室')).toBeVisible();
    await expectEntries(page, '凡例', ['予約済', '利用中', '精算済', '整備']);

    const hours = ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
    await expectEntries(page, '時間軸', hours);
    const rooms = page.getByRole('heading', { level: 3 });
    await expect(rooms).toHaveText(['A', 'B', 'C', 'D']);
    await expect(page.getByText('名まで')).toHaveText([
      '4名まで',
      '6名まで',
      '8名まで',
      '10名まで',
    ]);
    await expect(page.getByText('/ 30分')).toHaveText([
      '¥1,000 / 30分',
      '¥1,200 / 30分',
      '¥1,500 / 30分',
      '¥1,800 / 30分',
    ]);

    await expectEntries(page, 'A室の予約と整備', [
      '10:00 – 11:30 水色楽団 精算済',
      '12:00 – 14:00 月曜クラブ 利用中',
      '15:30 – 17:30 南風トリオ 予約済',
    ]);
    await expectEntries(page, 'B室の予約と整備', [
      '11:00 – 13:00 木漏れ日 利用中',
      '14:00 – 15:30 機材点検 整備',
    ]);
    await expectEntries(page, 'C室の予約と整備', [
      '10:00 – 12:00 朝凪 精算済',
      '13:00 – 15:00 ソラマメ 予約済',
    ]);
    await expectEntries(page, 'D室の予約と整備', ['15:00 – 18:00 灯台バンド 予約済']);

    await expect(
      page.getByText('空き枠を選んで予約を追加　／　予約を選んで詳細を表示'),
    ).toBeVisible();
    await expect(page.getByText('営業時間　10:00 – 18:00　・　30分単位')).toBeVisible();
  });

  test('スマートフォンでは、整備も含めた8項目が時刻順、室名順に並ぶ', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('2027年1月16日（土）');
    await expect(page.getByText('予約 7 件　／　利用中 2 室')).toBeVisible();
    await expectEntries(page, '予約と整備', [
      '10:00 〜 11:30 A室　水色楽団 精算済',
      '10:00 〜 12:00 C室　朝凪 精算済',
      '11:00 〜 13:00 B室　木漏れ日 利用中',
      '12:00 〜 14:00 A室　月曜クラブ 利用中',
      '13:00 〜 15:00 C室　ソラマメ 予約済',
      '14:00 〜 15:30 B室　機材点検 整備',
      '15:00 〜 18:00 D室　灯台バンド 予約済',
      '15:30 〜 17:30 A室　南風トリオ 予約済',
    ]);
    await expect(page.getByRole('list', { name: '凡例' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(0);
  });

  test('同じ時刻に始まる予約と整備は、室名の順に並ぶ', async ({ page, db }) => {
    insertMaintenance(db, { room: 'B', startTime: '10:00', endTime: '10:30', reason: '清掃' });
    await page.setViewportSize(MOBILE);
    await page.goto('/');
    const items = page.getByRole('list', { name: '予約と整備' }).getByRole('listitem');
    await expect(items.nth(0)).toContainText('A室　水色楽団');
    await expect(items.nth(1)).toContainText('B室　清掃');
    await expect(items.nth(2)).toContainText('C室　朝凪');
  });
});

test.describe('予約も整備もない日', () => {
  test.use({ now: '2027-01-20T12:15:00' });

  test('PCでは、時間軸と4室を表示する', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByText('予約 0 件　／　利用中 0 室')).toBeVisible();
    await expect(page.getByRole('list', { name: '時間軸' }).getByRole('listitem')).toHaveCount(8);
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(4);
    await expect(page.getByRole('list', { name: '室の予約と整備' })).toHaveCount(0);
  });

  test('スマートフォンでは、ないことを知らせ、追加のボタンを置く', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');
    const notice = page.getByText('この日の予約・整備はありません');
    await expect(notice).toBeVisible();
    await expect(notice.locator('..').getByRole('button', { name: '予約を追加' })).toBeVisible();
    await expect(page.getByRole('list', { name: '予約と整備' })).toHaveCount(0);
  });
});

test('幅を1023pxと1024pxの間で変えると、一覧と時間割が切り替わる', async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 768 });
  await page.goto('/');
  await expect(page.getByRole('list', { name: '予約と整備', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: '時間軸' })).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole('list', { name: '時間軸' })).toBeVisible();
  await expect(page.getByRole('list', { name: '予約と整備', exact: true })).toHaveCount(0);
});

test.describe('読み込みと失敗', () => {
  const failure = '読み込めませんでした';

  test('応答を待つ間は、空の台帳を見せずに、読み込み中と知らせる', async ({ page }) => {
    let respond = () => {};
    const waiting = new Promise<void>((resolve) => {
      respond = resolve;
    });
    await page.route('**/api/ledger?*', async (route) => {
      await waiting;
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByText('読み込み中です…')).toBeVisible();
    await expect(page.getByText('予約 0 件')).toHaveCount(0);
    await expect(page.getByRole('list', { name: '時間軸' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'もう一度読み込む' })).toHaveCount(0);
    respond();
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect(page.getByText('読み込み中です…')).toHaveCount(0);
  });

  test('読み込めたときは、一瞬でも失敗と知らせない', async ({ page }) => {
    const texts: string[] = [];
    await page.exposeFunction('recordText', (text: string) => texts.push(text));
    await page.addInitScript(() => {
      const record = Reflect.get(window, 'recordText') as (text: string) => void;
      const observer = new MutationObserver(() => record(document.body?.textContent ?? ''));
      observer.observe(document, { childList: true, characterData: true, subtree: true });
    });
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect.poll(() => texts.some((text) => text.includes('予約 7 件'))).toBe(true);
    expect(texts.filter((text) => text.includes(failure))).toEqual([]);
  });

  test('サーバーが止まっていれば知らせ、動いてから読み込み直せる', async ({ page, server }) => {
    await page.goto('/search');
    await expect(page.getByRole('time')).toBeVisible();
    await server.stop();
    await page.getByRole('link', { name: '予約台帳' }).click();
    await expect(page.getByText(failure)).toBeVisible();
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(0);

    const retry = page.getByRole('button', { name: 'もう一度読み込む' });
    await expectTouchable(retry);
    await retry.click();
    await expect(page.getByText(failure)).toBeVisible();
    await expect(retry).toBeFocused();

    await server.restart();
    await retry.click();
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect(page.getByText(failure)).toHaveCount(0);
  });

  test('サーバーが失敗を返したら知らせる', async ({ page }) => {
    await page.route('**/api/ledger?*', (route) =>
      route.fulfill({ status: 500, json: { code: 'server_error', message: '失敗' } }),
    );
    await page.goto('/');
    await expect(page.getByText(failure)).toBeVisible();
  });

  test('10秒待っても応答がなければ、失敗とみなす', async ({ page }) => {
    await stopTimers(page);
    let requested = () => {};
    const request = new Promise<void>((resolve) => {
      requested = resolve;
    });
    await page.route('**/api/ledger?*', () => requested());
    await page.goto('/');
    await request;
    await page.clock.runFor(9_900);
    await expect(page.getByText(failure)).toHaveCount(0);
    await page.clock.runFor(200);
    await expect(page.getByText(failure)).toBeVisible();
  });

  test('現在日時を取得できないときも知らせ、読み込み直せる', async ({ page }) => {
    // 5秒後の自動の取り直しを止め、ボタンで読み込み直せることを確かめる
    await stopTimers(page);
    await page.route('**/api/clock', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByText(failure)).toBeVisible();
    await page.unroute('**/api/clock');
    await page.getByRole('button', { name: 'もう一度読み込む' }).click();
    await expect(page.getByText('予約 7 件')).toBeVisible();
  });

  test('自動で取り直す間は失敗の文を残し、ボタンを押したときだけ読み込み中に変える', async ({
    page,
  }) => {
    await stopTimers(page);
    let requests = 0;
    await page.route('**/api/clock', async (route) => {
      requests += 1;
      // 2回目からは応答を返さない
      if (requests === 1) await route.abort();
    });
    await page.goto('/');
    await expect(page.getByText(failure)).toBeVisible();
    await page.clock.runFor(5_000);
    await expect.poll(() => requests).toBe(2);
    await expect(page.getByText(failure)).toBeVisible();
    await expect(page.getByText('読み込み中です…')).toHaveCount(0);

    await page.getByRole('button', { name: 'もう一度読み込む' }).click();
    await expect(page.getByText('読み込み中です…')).toBeVisible();
    await expect(page.getByText(failure)).toHaveCount(0);
  });
});

test('日付が変わると、新しい今日の台帳に変わる', async ({ page }) => {
  await stopTimers(page);
  await page.route('**/api/clock', (route) =>
    route.fulfill({ json: { now: '2027-01-16T23:59:30+09:00', fixed: false } }),
  );
  await page.goto('/');
  await expect(page.getByText('予約 7 件')).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('2027年1月17日（日）');
  await expect(page.getByText('予約 0 件')).toBeVisible();
});
