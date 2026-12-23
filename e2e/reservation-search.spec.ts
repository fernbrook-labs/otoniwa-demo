import type { Locator, Page } from '@playwright/test';
import { insertReservation } from '../tests/support/database.ts';
import { calendarOf, dateButtonOf, selectDate } from './support/calendar.ts';
import { tabTo } from './support/keyboard.ts';
import { boxOf, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

/** 評価用の予約を、検索の結果に並ぶ順に並べたもの */
const ALL = ['R0001', 'R0005', 'R0004', 'R0002', 'R0006', 'R0007', 'R0003'];
const FROM = '利用日の始まり';
const TO = '利用日の終わり';

const formOf = (page: Page) => page.locator('form');
const keywordOf = (page: Page) => page.getByLabel('予約番号か、団体名の一部');
const statusOf = (page: Page) => page.getByLabel('状態');
const submitOf = (page: Page) => page.getByRole('button', { name: '検索', exact: true });
const clearOf = (page: Page) => page.getByRole('button', { name: '条件を解除' });
const resultOf = (page: Page) => page.locator('section[aria-label="検索の結果"]');
const messageOf = (page: Page) => resultOf(page).getByRole('status');
const itemsOf = (page: Page) => resultOf(page).locator('li > button');
const itemOf = (page: Page, number: string) => page.locator(`[id="${number}"]`);
const detailOf = (page: Page) => page.getByRole('dialog', { name: '予約の詳細' });

interface Conditions {
  keyword?: string;
  from?: string;
  to?: string;
  status?: string;
}

/** 渡した欄だけを入力して、検索する。 */
async function search(page: Page, { keyword, from, to, status }: Conditions = {}) {
  if (keyword !== undefined) await keywordOf(page).fill(keyword);
  if (from) await selectDate(formOf(page), from, FROM);
  if (to) await selectDate(formOf(page), to, TO);
  if (status !== undefined) await statusOf(page).selectOption(status);
  await submitOf(page).click();
}

/** 結果の件数と、番号の順序。 */
async function expectNumbers(page: Page, numbers: string[]) {
  const message = numbers.length > 0 ? `予約 ${numbers.length} 件` : '条件に合う予約がありません';
  await expect(messageOf(page)).toHaveText(message);
  const read = () => itemsOf(page).evaluateAll((items) => items.map(({ id }) => id));
  await expect.poll(read).toEqual(numbers);
}

/** 欄に入っている条件。 */
async function expectConditions(page: Page, { keyword, from, to, status }: Conditions) {
  await expect(keywordOf(page)).toHaveValue(keyword ?? '');
  await expect(dateButtonOf(formOf(page), FROM)).toHaveText(from ?? '指定なし');
  await expect(dateButtonOf(formOf(page), TO)).toHaveText(to ?? '指定なし');
  await expect(statusOf(page).locator('option:checked')).toHaveText(status ?? 'すべて');
}

for (const viewport of [DESKTOP, MOBILE]) {
  test(`幅${viewport.width}pxで、条件を入れずに検索すると、全件を順に表示する`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/search');
    await expect(messageOf(page)).toHaveText('空欄のまま検索すると、全件を表示します。');
    await expect(itemsOf(page)).toHaveCount(0);

    await search(page);
    await expect(messageOf(page)).toHaveText('予約 7 件');
    await expect(itemsOf(page)).toHaveText([
      '2027年1月16日（土）10:00 – 11:30R0001A室　水色楽団精算済',
      '2027年1月16日（土）10:00 – 12:00R0005C室　朝凪精算済',
      '2027年1月16日（土）11:00 – 13:00R0004B室　木漏れ日利用中',
      '2027年1月16日（土）12:00 – 14:00R0002A室　月曜クラブ利用中',
      '2027年1月16日（土）13:00 – 15:00R0006C室　ソラマメ予約済',
      '2027年1月16日（土）15:00 – 18:00R0007D室　灯台バンド予約済',
      '2027年1月16日（土）15:30 – 17:30R0003A室　南風トリオ予約済',
    ]);
    await expect(clearOf(page)).toHaveCount(0);
  });
}

test.describe('条件で絞り込む', () => {
  test('番号は全体、団体名は一部が一致する予約を見つける', async ({ page }) => {
    await page.goto('/search');
    for (const [keyword, numbers] of [
      ['R0003', ['R0003']],
      [' r0003 ', ['R0003']],
      ['Ｒ０００３', ['R0003']],
      ['R000', []],
      ['0003', []],
      ['ラ', ['R0002', 'R0006']],
    ] as const) {
      await search(page, { keyword });
      await expectNumbers(page, [...numbers]);
    }
  });

  test('状態を加えると、両方を満たす予約だけになる', async ({ page }) => {
    await page.goto('/search');
    await search(page, { keyword: 'ラ', status: '利用中' });
    await expectNumbers(page, ['R0002']);
    await search(page, { status: 'すべて' });
    await expectNumbers(page, ['R0002', 'R0006']);
  });

  test('利用日を、始まりだけ、両方、終わりだけで指定できる', async ({ page, db }) => {
    insertReservation(db, { date: '2027-01-17' });
    await page.goto('/search');
    await search(page, { from: '2027-01-16' });
    await expectNumbers(page, [...ALL, 'R0008']);
    await search(page, { to: '2027-01-16' });
    await expectNumbers(page, ALL);
    await expectConditions(page, { from: '2027年1月16日（土）', to: '2027年1月16日（土）' });

    await dateButtonOf(formOf(page), FROM).click();
    await calendarOf(formOf(page)).getByRole('button', { name: '指定なし' }).click();
    await expect(dateButtonOf(formOf(page), FROM)).toBeFocused();
    await search(page);
    await expectNumbers(page, ALL);
    await expectConditions(page, { to: '2027年1月16日（土）' });
  });

  test('始まりが終わりより後なら、欄に理由を出し、直すまで検索しない', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await page.goto('/search');
    await search(page, { keyword: 'ラ' });
    await expectNumbers(page, ['R0002', 'R0006']);
    requests.length = 0;

    await search(page, { from: '2027-01-17', to: '2027-01-16' });
    const to = dateButtonOf(formOf(page), TO);
    await expect(to).toHaveAccessibleDescription('始まりより前の日付です。');
    await expect(to).toBeFocused();
    await expect(formOf(page).locator('[aria-describedby]')).toHaveCount(1);
    await expectNumbers(page, ['R0002', 'R0006']);
    expect(requests).toEqual([]);

    await search(page, { to: '2027-01-18' });
    await expect(to).not.toHaveAttribute('aria-describedby');
    await expectNumbers(page, []);
  });

  test('「%」と「_」は、その文字を団体名に含む予約だけを見つける', async ({ page, db }) => {
    insertReservation(db, { date: '2027-01-17', groupName: '100%の音' });
    insertReservation(db, { date: '2027-01-18', groupName: '夜_風' });
    await page.goto('/search');
    await search(page, { keyword: '%' });
    await expectNumbers(page, ['R0008']);
    await search(page, { keyword: '_' });
    await expectNumbers(page, ['R0009']);
  });

  test('キャンセルした予約も見つかる', async ({ page, db }) => {
    insertReservation(db, { status: 'cancelled', groupName: 'ソラマメ', date: '2027-01-17' });
    await page.goto('/search');
    await search(page, { keyword: 'ソラ' });
    await expectNumbers(page, ['R0006', 'R0008']);
    await expect(itemOf(page, 'R0008')).toHaveText(/キャンセル$/);
    await search(page, { status: 'キャンセル' });
    await expectNumbers(page, ['R0008']);
    await search(page, { status: '予約済' });
    await expectNumbers(page, ['R0006']);
  });
});

test.describe('条件の解除', () => {
  test('0件なら、該当がないことを知らせ、解除すると全件を表示する', async ({ page }) => {
    await page.goto('/search');
    await search(page, { keyword: 'R000', from: '2027-01-16', status: '予約済' });
    await expectNumbers(page, []);
    await clearOf(page).click();
    await expectNumbers(page, ALL);
    await expectConditions(page, {});
    await expect(clearOf(page)).toHaveCount(0);
    // 解除のボタンが消えても、続きからキーボードで操作できる
    await expect(resultOf(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(itemOf(page, 'R0001')).toBeFocused();
  });

  test('結果があるときも解除できる', async ({ page }) => {
    await page.goto('/search');
    await search(page, { keyword: 'ラ' });
    await expectNumbers(page, ['R0002', 'R0006']);
    await clearOf(page).click();
    await expectNumbers(page, ALL);
  });

  test('予約が1件もなければ、解除のボタンを出さない', async ({ page, db }) => {
    db.exec('DELETE FROM reservation_events; DELETE FROM reservations');
    await page.goto('/search');
    await search(page);
    await expect(messageOf(page)).toHaveText('予約がまだありません');
    await expect(clearOf(page)).toHaveCount(0);
  });
});

test.describe('条件と結果の保持', () => {
  const CONDITIONS = { keyword: 'ラ', from: '2027-01-16', to: '2027-01-17', status: '利用中' };

  async function expectKept(page: Page) {
    await expectNumbers(page, ['R0002']);
    await expectConditions(page, {
      keyword: 'ラ',
      from: '2027年1月16日（土）',
      to: '2027年1月17日（日）',
      status: '利用中',
    });
  }

  test('詳細を開いて、閉じても、ブラウザで戻っても残る', async ({ page }) => {
    await page.goto('/search');
    await search(page, CONDITIONS);
    await expectKept(page);
    const url = page.url();
    for (const close of [
      () => detailOf(page).getByRole('button', { name: '閉じる' }).click(),
      () => page.goBack(),
    ]) {
      await itemOf(page, 'R0002').click();
      await expect(detailOf(page).getByText('月曜クラブ')).toBeVisible();
      await close();
      await expect(detailOf(page)).toHaveCount(0);
      await expect(page).toHaveURL(url);
      await expectKept(page);
      await expect(itemOf(page, 'R0002')).toBeFocused();
    }
  });

  test('ほかの画面から戻っても、再読込しても残る', async ({ page }) => {
    await page.goto('/search');
    await search(page, CONDITIONS);
    await expectKept(page);

    await page.getByRole('link', { name: '売上' }).click();
    await expect(page).toHaveURL('/sales');
    await page.getByRole('link', { name: '予約検索' }).click();
    await expectKept(page);

    await page.getByRole('link', { name: '予約台帳' }).click();
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await page.goBack();
    await expectKept(page);

    await page.reload();
    await expectKept(page);
  });

  test('検索しても履歴は増えず、「戻る」で前の画面に戻る', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: '予約検索' }).click();
    await search(page, { keyword: 'ラ' });
    await expectNumbers(page, ['R0002', 'R0006']);
    await search(page, { status: '利用中' });
    await expectNumbers(page, ['R0002']);
    await page.goBack();
    await expect(page).toHaveURL('/');
  });

  test('正しくない日付と状態のURLは、指定がないものとして検索する', async ({ page }) => {
    await page.goto('/search?from=2027-02-30&to=x&status=done');
    await expectNumbers(page, ALL);
    await expectConditions(page, {});
  });

  test('始まりが終わりより後のURLでは、理由だけを出す', async ({ page }) => {
    await page.goto('/search?from=2027-01-17&to=2027-01-16');
    await expect(dateButtonOf(formOf(page), TO)).toHaveAccessibleDescription(
      '始まりより前の日付です。',
    );
    await expect(messageOf(page)).toHaveText('空欄のまま検索すると、全件を表示します。');
  });
});

test.describe('T15 検索', () => {
  test('キーボードだけで検索し、40文字の団体名の全文を詳細で読める', async ({ page, db }) => {
    const groupName = `夜風と${'あ'.repeat(36)}会`;
    expect([...groupName]).toHaveLength(40);
    insertReservation(db, { date: '2027-01-20', groupName });
    insertReservation(db, { date: '2027-01-21', groupName: '夜風' });
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const { keyboard } = page;
    await tabTo(page.getByRole('link', { name: '予約検索' }));
    await keyboard.press('Enter');
    await tabTo(keywordOf(page));
    await keyboard.type('夜風');
    await keyboard.press('Enter');
    await expectNumbers(page, ['R0008', 'R0009']);
    // 続けて直せるように、欄に残す
    await expect(keywordOf(page)).toBeFocused();

    await tabTo(itemOf(page, 'R0008'));
    await keyboard.press('Enter');
    await expect(detailOf(page).getByText(groupName, { exact: true })).toBeVisible();
    await keyboard.press('Escape');
    await expect(detailOf(page)).toHaveCount(0);
    await expect(itemOf(page, 'R0008')).toBeFocused();
    await expectNumbers(page, ['R0008', 'R0009']);
  });
});

test('スマートフォンでは、検索すると、キーボードが結果を隠さないように欄から離れる', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE);
  await page.goto('/search');
  await keywordOf(page).fill('ラ');
  await keywordOf(page).press('Enter');
  await expectNumbers(page, ['R0002', 'R0006']);
  await expect(resultOf(page)).toBeFocused();
});

test('開いた予約が条件に合わなくなったら、閉じたときに本文の先頭へ移る', async ({ page, db }) => {
  await page.goto('/search');
  await search(page, { status: '予約済' });
  await itemOf(page, 'R0006').click();
  await expect(detailOf(page).getByText('ソラマメ')).toBeVisible();
  db.exec("UPDATE reservations SET status = 'cancelled', cancel_reason = '日程変更' WHERE id = 6");
  await detailOf(page).getByRole('button', { name: '閉じる' }).click();
  await expectNumbers(page, ['R0007', 'R0003']);
  await expect(page.getByRole('main')).toBeFocused();
});

test.describe('検索の取り直し', () => {
  test('同じ条件でもう一度検索すると、ほかの端末の予約が加わる', async ({ page, db }) => {
    await page.goto('/search');
    await search(page, { keyword: '夜風' });
    await expectNumbers(page, []);
    insertReservation(db, { date: '2027-01-17', groupName: '夜風' });
    await search(page);
    await expectNumbers(page, ['R0008']);

    // 引数が足りないURLで開いたとき
    await page.goto('/search?keyword=夜風');
    await expectNumbers(page, ['R0008']);
    insertReservation(db, { date: '2027-01-18', groupName: '夜風' });
    await search(page);
    await expectNumbers(page, ['R0008', 'R0009']);
  });

  test('先の検索の応答が遅れても、最後の条件の結果を表示する', async ({ page }) => {
    await page.goto('/search');
    let release = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/reservations\?.*R0001/, async (route) => {
      const response = await route.fetch();
      await waiting;
      await route.fulfill({ response }).catch(() => {});
    });
    await search(page, { keyword: 'R0001' });
    await expect(messageOf(page)).toHaveText('予約を探しています…');
    await search(page, { keyword: 'R0003' });
    await expectNumbers(page, ['R0003']);
    release();
    await page.waitForTimeout(300);
    await expectNumbers(page, ['R0003']);
  });

  test('読み込めなければ知らせ、やり直せる', async ({ page, server }) => {
    await page.goto('/search');
    await expect(page.getByRole('time')).toBeVisible();
    await server.stop();
    await search(page);
    await expect(messageOf(page)).toContainText('読み込めませんでした。');
    await server.restart();
    await resultOf(page).getByRole('button', { name: 'もう一度読み込む' }).click();
    await expectNumbers(page, ALL);

    // 取り直しに失敗したときは、前の結果を残す
    await server.stop();
    await search(page);
    await expect(messageOf(page).first()).toContainText('最新の状態を読み込めませんでした。');
    await expect(itemsOf(page)).toHaveCount(7);
  });
});

test('サーバーの日付が分かるまでは、日付の欄だけを押せなくする', async ({ page }) => {
  await page.route('**/api/clock', (route) => route.abort());
  await page.goto('/search');
  await expect(dateButtonOf(formOf(page), FROM)).toBeDisabled();
  await search(page, { keyword: 'ラ' });
  await expectNumbers(page, ['R0002', 'R0006']);
  // 日付が入っていれば、その月を開けるので、押せる
  await page.goto('/search?from=2027-01-16');
  await dateButtonOf(formOf(page), FROM).click();
  await expect(calendarOf(formOf(page)).getByRole('button', { name: '今日' })).toHaveCount(0);
  await calendarOf(formOf(page)).getByRole('button', { name: '指定なし' }).click();
  await expect(dateButtonOf(formOf(page), FROM)).toHaveText('指定なし');
});

test('日付の欄のカレンダーは、もう一方の日付の月から開く', async ({ page }) => {
  await page.goto('/search');
  const form = formOf(page);
  await selectDate(form, '2027-03-10', FROM);
  await dateButtonOf(form, TO).click();
  await expect(calendarOf(form).getByText('2027年3月', { exact: true })).toBeVisible();
  // 選んでいないので、戻すためのボタンも、選択中の日もない
  await expect(calendarOf(form).getByRole('button', { name: '指定なし' })).toHaveCount(0);
  await expect(calendarOf(form).locator('[aria-pressed="true"]')).toHaveCount(0);
  await calendarOf(form).getByRole('button', { name: '今日' }).click();
  await expect(dateButtonOf(form, TO)).toHaveText('2027年1月16日（土）');
  // 選んだあとは、もう一方の日付ではなく、選んだ日を指して開く
  await dateButtonOf(form, FROM).click();
  await expect(
    calendarOf(form).getByRole('button', { name: '2027年3月10日（水）', pressed: true }),
  ).toBeFocused();
});

for (const width of [360, 1024, 1440]) {
  test(`幅${width}pxで、長い内容でも横にはみ出さず、押せる範囲が44px以上ある`, async ({
    page,
    db,
  }) => {
    // どの文字も、いちばん幅を取るもの
    insertReservation(db, {
      id: 10000,
      status: 'cancelled',
      date: '2027-12-20',
      startTime: '10:00',
      groupName: 'Ｗ'.repeat(40),
    });
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/search');
    const form = formOf(page);
    await search(page, { from: '2027-12-20', to: '2027-12-19' });
    await expect(dateButtonOf(form, TO)).toHaveAccessibleDescription(/始まりより前/);
    await expectNoHorizontalScroll(page, width);
    // 理由が出ても、同じ段の欄とボタンは動かない
    const boxes = await Promise.all([FROM, TO].map((name) => boxOf(dateButtonOf(form, name))));
    expect(boxes[0]?.y).toBe(boxes[1]?.y);
    expect((await boxOf(statusOf(page))).y).toBe((await boxOf(submitOf(page))).y);

    await search(page, { to: '2027-12-20' });
    await expectNumbers(page, ['R10000']);
    await expectNoHorizontalScroll(page, width);
    const item = itemOf(page, 'R10000');
    const [time, number, name, status] = await item.locator('> span').all();
    if (!time || !number || !name || !status) throw new Error('項目が足りません');
    // 省くのは、団体名の末尾だけ
    await expect(name).toHaveCSS('text-overflow', 'ellipsis');
    expect(await isCut(name)).toBe(width < 1440);
    for (const part of [time, number, status]) expect(await isCut(part)).toBe(false);
    expect((await boxOf(time)).height).toBeLessThan(30);
    expect((await boxOf(name)).x + (await boxOf(name)).width).toBeLessThanOrEqual(
      (await boxOf(status)).x,
    );

    for (const control of [
      keywordOf(page),
      dateButtonOf(form, FROM),
      dateButtonOf(form, TO),
      statusOf(page),
      submitOf(page),
      clearOf(page),
      item,
    ]) {
      await expectTouchable(control);
    }
    await dateButtonOf(form, TO).click();
    for (const button of await calendarOf(form).getByRole('button').all()) {
      await expectTouchable(button);
    }
    await expectNoHorizontalScroll(page, width);
  });
}

/** 文字が、要素の幅に入りきらずに切れているか。 */
function isCut(element: Locator): Promise<boolean> {
  return element.evaluate(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth);
}

test('スマートフォンで一番下まで送ると、最後の結果がナビに隠れない', async ({ page, db }) => {
  for (let day = 17; day <= 31; day += 1) insertReservation(db, { date: `2027-01-${day}` });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/search');
  await search(page);
  await expect(messageOf(page)).toHaveText('予約 22 件');
  await page.mouse.move(180, 400);
  await expect(async () => {
    await page.mouse.wheel(0, 5000);
    const last = await boxOf(itemsOf(page).last());
    const nav = await boxOf(page.getByRole('navigation'));
    expect(last.y + last.height).toBeLessThanOrEqual(nav.y);
  }).toPass();
});

test('キーボードで選んだ結果に、見える枠が付く', async ({ page }) => {
  await page.goto('/search');
  await search(page);
  await expectNumbers(page, ALL);
  const item = itemOf(page, 'R0001');
  await tabTo(item);
  await expect(item).toHaveCSS('outline-style', 'solid');
  await expect(item).toHaveCSS('outline-width', '3px');
});
