import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { insertReservation } from '../tests/support/database.ts';
import { selectDate } from './support/calendar.ts';
import { noticeOf } from './support/confirmation.ts';
import { boxOf, expectNoHorizontalScroll, expectTouchable, textBoxOf } from './support/layout.ts';
import { openDetail } from './support/reservation-detail.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const dateOf = (page: Page) => page.getByRole('heading', { level: 2 });
const rowsOf = (page: Page) =>
  page.getByRole('table', { name: '精算の明細' }).locator('tbody').getByRole('row');
const csvLinkOf = (page: Page) => page.getByRole('link', { name: 'CSVを出力' });

/** 件数、現金、カード、合計と、明細の行。行は「R0001 11:30:00 A 現金 3,000円」の形で渡す。 */
async function expectSales(page: Page, totals: string[], rows: string[]): Promise<void> {
  const main = page.getByRole('main');
  await expect(main.getByRole('term')).toHaveText(['精算件数', '現金計', 'カード計', '合計']);
  await expect(main.getByRole('definition')).toHaveText(totals);
  await expect(rowsOf(page)).toHaveText(rows, { useInnerText: true });
  await expect(page.getByText('この日の精算はありません')).toHaveCount(rows.length ? 0 : 1);
}

const INITIAL = ['2件', '3,000円', '6,000円', '9,000円'];
const INITIAL_ROWS = ['R0001 11:30:00 A 現金 3,000円', 'R0005 12:00:00 C カード 6,000円'];
const NOTHING = ['0件', '0円', '0円', '0円'];

/** 台帳から、利用中の予約を精算する。 */
async function settle(page: Page, groupName: string, method: string): Promise<void> {
  await openDetail(page, groupName);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '精算', exact: true }).click();
  await dialog.getByRole('radio', { name: method }).check();
  await dialog.getByRole('button', { name: '精算を確定' }).click();
  await expect(noticeOf(page)).toContainText('精算しました');
}

/** CSVを保存して、ファイル名と中身を読む。 */
async function downloadCsv(page: Page): Promise<{ name: string; content: string }> {
  const waiting = page.waitForEvent('download');
  await csvLinkOf(page).click();
  const download = await waiting;
  return {
    name: download.suggestedFilename(),
    content: await readFile(await download.path(), 'utf8'),
  };
}

for (const viewport of [DESKTOP, MOBILE]) {
  test.describe(`幅${viewport.width}px`, () => {
    test.use({ viewport });

    test('T10 今日の売上から始め、精算すると、その分が増える', async ({ page }) => {
      await page.goto('/sales');
      await expect(dateOf(page)).toHaveText('2027年1月16日（土）');
      await expectSales(page, INITIAL, INITIAL_ROWS);

      await page.getByRole('link', { name: '予約台帳' }).click();
      await settle(page, '月曜クラブ', 'カード');
      await page.getByRole('link', { name: '売上' }).click();
      await expectSales(
        page,
        ['3件', '3,000円', '10,000円', '13,000円'],
        [...INITIAL_ROWS, 'R0002 12:15:00 A カード 4,000円'],
      );
    });

    test('日付を移ると、その日の売上に変わる', async ({ page }) => {
      await page.goto('/sales');
      const main = page.getByRole('main');
      await main.getByRole('button', { name: '翌日' }).click();
      await expect(dateOf(page)).toHaveText('2027年1月17日（日）');
      await expectSales(page, NOTHING, []);
      await expect(page).toHaveURL('/sales?date=2027-01-17');
      await main.getByRole('button', { name: '前日' }).click();
      await expectSales(page, INITIAL, INITIAL_ROWS);

      await selectDate(main, '2027-01-20', '1月16日（土）');
      await expect(dateOf(page)).toHaveText('2027年1月20日（水）');
      await expectSales(page, NOTHING, []);
      // スマートフォンでは、「今日」をカレンダーの中に置く
      if (viewport === MOBILE) await dateOf(page).getByRole('button').click();
      await main.getByRole('button', { name: '今日', exact: true }).click();
      await expectSales(page, INITIAL, INITIAL_ROWS);
      await expect(page).toHaveURL('/sales');
    });

    test('T14 表示している日のCSVを保存する', async ({ page }) => {
      await page.goto('/sales');
      const header = '\uFEFF予約番号,精算日時,室,支払方法,金額\r\n';
      expect(await downloadCsv(page)).toEqual({
        name: 'sales-2027-01-16.csv',
        content: `${header}R0001,2027-01-16 11:30:00,A,現金,3000\r\nR0005,2027-01-16 12:00:00,C,カード,6000\r\n`,
      });
      await page.getByRole('button', { name: '翌日' }).click();
      await expectSales(page, NOTHING, []);
      expect(await downloadCsv(page)).toEqual({ name: 'sales-2027-01-17.csv', content: header });
      await expect(page).toHaveURL('/sales?date=2027-01-17');
    });
  });
}

test.describe('翌日の0:05', () => {
  test.use({ now: '2027-01-17T00:05:00' });

  test('T17 前の日の予約を精算すると、翌日の売上になる', async ({ page }) => {
    await page.goto('/?date=2027-01-16');
    await settle(page, '木漏れ日', '現金');
    await page.getByRole('link', { name: '売上' }).click();
    await expect(dateOf(page)).toHaveText('2027年1月17日（日）');
    await expectSales(
      page,
      ['1件', '4,800円', '0円', '4,800円'],
      ['R0004 00:05:00 B 現金 4,800円'],
    );
    await page.getByRole('button', { name: '前日' }).click();
    await expectSales(page, INITIAL, INITIAL_ROWS);
  });
});

test('サーバーが止まっているときにCSVを出力しても、画面は残る', async ({ page, server }) => {
  await page.goto('/sales');
  await expectSales(page, INITIAL, INITIAL_ROWS);
  await server.stop();
  const waiting = page.waitForEvent('download');
  await csvLinkOf(page).click();
  expect(await (await waiting).failure()).not.toBeNull();
  await expectSales(page, INITIAL, INITIAL_ROWS);
  await expect(page).toHaveURL('/sales');
});

test.describe('幅360px', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('横にはみ出さず、金額の桁がそろう', async ({ page, db }) => {
    const settledAt = '2027-01-16T12:10:00+09:00';
    insertReservation(db, { id: 10000, status: 'settled', price: 10800, settledAt });
    await page.goto('/sales');
    await expect(rowsOf(page)).toHaveCount(3);
    await expectNoHorizontalScroll(page, 360);
    await expectTouchable(csvLinkOf(page));
    const { top, bottom } = await textBoxOf(csvLinkOf(page));
    expect(bottom - top).toBeLessThan(30); // 1行に収まる

    const totals = page.getByRole('main').getByRole('definition');
    const amounts = rowsOf(page).getByRole('cell', { name: '円' });
    for (const items of [totals, amounts]) {
      const boxes = await Promise.all((await items.all()).map((item) => textBoxOf(item)));
      expect(new Set(boxes.map(({ right }) => Math.round(right))).size).toBe(1);
      await expect(items.first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
    }
  });

  test('一番下まで送ると、最後の行が下部ナビに重ならない', async ({ page, db }) => {
    for (let minute = 10; minute < 30; minute += 1) {
      insertReservation(db, { status: 'settled', settledAt: `2027-01-16T12:${minute}:00+09:00` });
    }
    await page.goto('/sales');
    await expect(rowsOf(page)).toHaveCount(22);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const lastRow = await boxOf(rowsOf(page).last());
    const nav = await boxOf(page.getByRole('navigation'));
    expect(lastRow.y + lastRow.height).toBeLessThanOrEqual(nav.y);
  });
});
