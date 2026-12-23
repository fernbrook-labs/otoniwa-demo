import type { Locator, Page } from '@playwright/test';
import type { Database } from '../src/server/database.ts';
import { insertReservation } from '../tests/support/database.ts';
import {
  alertOf,
  CONFLICT,
  checkButtonOf,
  expectNotice,
  loseResponse,
  noticeOf,
  refetchButtonOf,
  UNKNOWN,
} from './support/confirmation.ts';
import { tabTo } from './support/keyboard.ts';
import { expectFits, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { expectRooms, fill, freeSlotOf, openPanel, roomOf } from './support/new-reservation.ts';
import {
  detailOf,
  entryOf,
  fieldOf,
  fieldsOf,
  historyOf,
  openDetail,
} from './support/reservation-detail.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const inputOf = (page: Page) => page.getByRole('dialog', { name: '予約をキャンセル' });
const confirmationOf = (page: Page) => page.getByRole('dialog', { name: 'キャンセルの確認' });
const cancelButtonOf = (page: Page) =>
  detailOf(page).getByRole('button', { name: 'キャンセル', exact: true });
const changeButtonOf = (page: Page) =>
  detailOf(page).getByRole('button', { name: '変更', exact: true });
const reasonOf = (page: Page) => inputOf(page).getByLabel('キャンセルの理由（必須・100文字まで）');
const proceedButtonOf = (page: Page) => inputOf(page).getByRole('button', { name: '確認へ進む' });
const submitOf = (page: Page) =>
  confirmationOf(page).getByRole('button', { name: 'キャンセルを確定' });

/** 詳細を開いて、理由の入力を始める。初めの予約は、C室13:00〜15:00の R0006。 */
async function startCancel(page: Page, groupName = 'ソラマメ'): Promise<Locator> {
  await openDetail(page, groupName);
  await cancelButtonOf(page).click();
  await expect(reasonOf(page)).toBeFocused();
  return inputOf(page);
}

/** 理由を入力して、確認まで進む。 */
async function proceed(page: Page, groupName?: string, reason = '日程変更'): Promise<Locator> {
  await startCancel(page, groupName);
  await reasonOf(page).fill(reason);
  await proceedButtonOf(page).click();
  await expect(submitOf(page)).toBeVisible();
  return confirmationOf(page);
}

/** DBにある予約の状態と理由 */
function readStatus(db: Database, id: number) {
  return db
    .prepare('SELECT status, cancel_reason AS reason, version FROM reservations WHERE id = ?')
    .get(id);
}

const RESERVED = { status: 'reserved', reason: null, version: 1 };

for (const viewport of [DESKTOP, MOBILE]) {
  test(`T08 幅${viewport.width}pxで、理由を付けてキャンセルすると、枠が空き、検索と詳細で理由を確かめられる`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const confirmation = await proceed(page);
    await expect(confirmation).toContainText('元に戻せません');
    expect(await fieldsOf(confirmation)).toEqual([
      ['予約番号', 'R0006'],
      ['利用日時', '2027年1月16日（土）13:00 – 15:00'],
      ['部屋', 'C室'],
      ['団体名', 'ソラマメ'],
      ['理由', '日程変更'],
    ]);
    await submitOf(page).click();
    await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
    await expect(page).toHaveURL('/');
    await expect(page.getByText('予約 6 件')).toBeVisible();
    await expect(entryOf(page, 'ソラマメ')).toHaveCount(0);
    await expect(page.getByRole('main')).toBeFocused();
    if (viewport === DESKTOP) await expect(freeSlotOf(page, 'C', '13:00')).toBeVisible();

    const panel = await openPanel(page);
    await fill(panel, { startTime: '13:00', people: '6' });
    await expectRooms(panel, ['C室定員8名4,500円', 'D室定員10名5,400円']);
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: '予約検索' }).click();
    await page.getByLabel('予約番号か、団体名の一部').fill('ソラ');
    await page.getByLabel('状態').selectOption('キャンセル');
    await page.getByRole('button', { name: '検索', exact: true }).click();
    await expect(page.getByText('予約 1 件')).toBeVisible();
    const detail = await openDetail(page, 'ソラマメ');
    await expect(fieldOf(detail, '状態')).toHaveText('キャンセル');
    await expect(fieldOf(detail, 'キャンセルの理由')).toHaveText('日程変更');
    await expect(historyOf(page).getByRole('listitem')).toHaveText([
      '1月15日（金）12:00作成',
      '1月16日（土）12:15キャンセル理由日程変更',
    ]);
    await expect(detail.getByRole('button')).toHaveText(['閉じる']);
  });
}

test('空いた枠に、すぐに別の予約を登録できる', async ({ page }) => {
  await page.goto('/');
  await proceed(page);
  await submitOf(page).click();
  await freeSlotOf(page, 'C', '13:00').click();
  const panel = page.getByRole('dialog');
  await expect(roomOf(panel, 'C')).toBeChecked();
  await fill(panel, { groupName: '夜風' });
  await panel.getByRole('button', { name: '確認へ進む' }).click();
  await panel.getByRole('button', { name: '予約を確定' }).click();
  await expect(noticeOf(page)).toContainText('R0008を登録しました');
});

test.describe('理由の入力', () => {
  test('空、全角空白だけ、101文字では、欄に理由を出して、確認に進まない', async ({ page }) => {
    await page.goto('/');
    await startCancel(page);
    const reason = reasonOf(page);
    await expect(reason).toHaveAccessibleDescription('');
    await proceedButtonOf(page).click();
    await expect(reason).toHaveAccessibleDescription('キャンセルの理由を入力してください。');
    await expect(reason).toBeFocused();
    await reason.fill('　　');
    await proceedButtonOf(page).click();
    await expect(reason).toHaveAccessibleDescription('キャンセルの理由を入力してください。');
    await reason.fill('夜'.repeat(101));
    await proceedButtonOf(page).click();
    await expect(reason).toHaveAccessibleDescription(
      'キャンセルの理由は100文字までです。いまは101文字あります。',
    );
    await reason.fill('夜'.repeat(100));
    await expect(reason).toHaveAccessibleDescription('');
    await proceedButtonOf(page).click();
    await expect(fieldOf(confirmationOf(page), '理由')).toHaveText('夜'.repeat(100));
  });

  test('改行を残し、前後の空白を除く', async ({ page }) => {
    await page.goto('/');
    const confirmation = await proceed(page, 'ソラマメ', ' 日程変更\n電話で受付　');
    const confirmed = fieldOf(confirmation, '理由');
    await expect(confirmed).toHaveJSProperty('textContent', '日程変更\n電話で受付');
    await submitOf(page).click();
    await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
    await page.goto('/search?keyword=R0006');
    const detail = await openDetail(page, 'ソラマメ');
    // 項目と、履歴
    const reasons = detail.getByText('日程変更');
    await expect(reasons).toHaveCount(2);
    for (const reason of await reasons.all()) {
      await expect(reason).toHaveText('日程変更\n電話で受付', { useInnerText: true });
    }
  });
});

test.describe('やめるとき', () => {
  const wayBack: Record<string, (page: Page) => Promise<unknown>> = {
    '「戻る」のボタン': (page) =>
      confirmationOf(page).getByRole('button', { name: '戻る' }).click(),
    'ブラウザの「戻る」': (page) => page.goBack(),
    Esc: (page) => page.keyboard.press('Escape'),
  };
  for (const [name, goBack] of Object.entries(wayBack)) {
    test(`${name}で、理由を残したまま入力に戻り、何も変わらない`, async ({ page, db }) => {
      await page.goto('/');
      await proceed(page);
      await goBack(page);
      await expect(reasonOf(page)).toHaveValue('日程変更');
      await expect(proceedButtonOf(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(cancelButtonOf(page)).toBeFocused();
      await expect(fieldOf(detailOf(page), '状態')).toHaveText('予約済');
      expect(readStatus(db, 6)).toEqual(RESERVED);
      await cancelButtonOf(page).click();
      await expect(reasonOf(page)).toHaveValue('');
    });
  }

  test('確認で閉じても、キャンセルしない', async ({ page, db }) => {
    await page.goto('/');
    const confirmation = await proceed(page);
    await confirmation.getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(entryOf(page, 'ソラマメ')).toBeFocused();
    await expect(page.getByText('予約 7 件')).toBeVisible();
    expect(readStatus(db, 6)).toEqual(RESERVED);
  });
});

test.describe('ボタンを出す予約', () => {
  for (const [status, groupName] of [
    ['利用中', '月曜クラブ'],
    ['精算済', '水色楽団'],
  ] as const) {
    test(`${status}の予約には、「キャンセル」を出さない`, async ({ page }) => {
      await page.goto('/');
      const detail = await openDetail(page, groupName);
      await expect(fieldOf(detail, '状態')).toHaveText(status);
      await expect(cancelButtonOf(page)).toHaveCount(0);
    });
  }

  test.describe('開始時刻を過ぎたとき', () => {
    test.use({ now: '2027-01-16T13:30:00' });

    test('変更はできないが、キャンセルはできる', async ({ page }) => {
      await page.goto('/');
      await openDetail(page, 'ソラマメ');
      await expect(changeButtonOf(page)).toHaveCount(0);
      await cancelButtonOf(page).click();
      await reasonOf(page).fill('来店なし');
      await proceedButtonOf(page).click();
      await submitOf(page).click();
      await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
    });
  });
});

test.describe('競合', () => {
  test('T13 先に変更されていれば拒否し、再取得すると、変更後の内容と、入力した理由を見て続けられる', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await proceed(page, '南風トリオ');
    const other = await page.context().newPage();
    await other.goto('/');
    await openDetail(other, '南風トリオ');
    await changeButtonOf(other).click();
    const changing = other.getByRole('dialog');
    await fill(changing, { room: 'B' });
    await changing.getByRole('button', { name: '確認へ進む' }).click();
    await changing.getByRole('button', { name: '変更を確定' }).click();
    await expect(other.getByText('R0003を変更しました')).toBeVisible();

    // ウィンドウに戻って詳細が取り直されても、気づかないままキャンセルしない
    const reloaded = page.waitForResponse('**/api/reservations/R0003');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await reloaded;
    await expect(fieldOf(confirmationOf(page), '部屋')).toHaveText('A室');
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(submitOf(page)).toBeDisabled();
    expect(readStatus(db, 3)).toEqual({ ...RESERVED, version: 2 });
    await refetchButtonOf(page).click();
    await expect(fieldOf(inputOf(page), '部屋')).toHaveText('B室');
    await expect(page.locator(':focus')).toContainText('B室');
    await expect(alertOf(page)).toHaveCount(0);
    await expect(reasonOf(page)).toHaveValue('日程変更');
    await proceedButtonOf(page).click();
    await expect(fieldOf(confirmationOf(page), '部屋')).toHaveText('B室');
    await submitOf(page).click();
    await expectNotice(page, 'R0003をキャンセルしましたB室1月16日（土）15:30 – 17:30');
  });

  test('再取得に失敗したら案内を残し、読めるまで確認に進ませない', async ({ page, db }) => {
    await page.goto('/');
    await proceed(page);
    db.prepare('UPDATE reservations SET version = 2, people = 8 WHERE id = 6').run();
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await page.route('**/api/reservations/R0006', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed');
    await refetchButtonOf(page).click();
    await failed;
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(proceedButtonOf(page)).toBeDisabled();
    await page.unroute('**/api/reservations/R0006');
    await refetchButtonOf(page).click();
    await expect(alertOf(page)).toHaveCount(0);
    await proceedButtonOf(page).click();
    await submitOf(page).click();
    await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
  });

  for (const [name, changes, value] of [
    ['利用中', "status = 'in_use', checked_in_at = '2027-01-16T12:50:00+09:00'", '利用中'],
    ['キャンセル済', "status = 'cancelled', cancel_reason = '重複'", 'キャンセル'],
  ] as const) {
    test(`再取得して${name}になっていれば、理由を出して、詳細に戻せる`, async ({ page, db }) => {
      await page.goto('/');
      await proceed(page);
      db.prepare(`UPDATE reservations SET version = 2, ${changes} WHERE id = 6`).run();
      await submitOf(page).click();
      await refetchButtonOf(page).click();
      await expect(alertOf(page)).toHaveText('キャンセルできるのは、予約済の予約だけです。');
      const back = inputOf(page).getByRole('button', { name: '詳細に戻る' });
      await expect(back).toBeFocused();
      await back.click();
      await expect(fieldOf(detailOf(page), '状態')).toHaveText(value);
      await expect(cancelButtonOf(page)).toHaveCount(0);
    });
  }
});

test('確かめずに詳細に戻ると、反映された内容が見える', async ({ page }) => {
  await page.goto('/');
  await proceed(page);
  await page.route('**/api/reservations/R0006/cancel', loseResponse);
  await submitOf(page).click();
  await expect(alertOf(page)).toHaveText(UNKNOWN);
  await page.goBack();
  await page.goBack();
  await expect(fieldOf(detailOf(page), 'キャンセルの理由')).toHaveText('日程変更');
  await expect(cancelButtonOf(page)).toHaveCount(0);
  await expect(detailOf(page).getByRole('button', { name: '閉じる' })).toBeFocused();
});

test.describe('結果が分からないとき', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations/R0006/cancel', loseResponse);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
  });

  test('T18 状態を確かめると、キャンセルできたことが分かり、履歴は1件だけ増える', async ({
    page,
    db,
  }) => {
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await checkButtonOf(page).click();
    await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
    const events = db.prepare(
      "SELECT count(*) FROM reservation_events WHERE reservation_id = 6 AND type = 'cancelled'",
    );
    expect(events.pluck().get()).toBe(1);
  });

  test('理由を直してから分かったときは、直す前の内容だったことを知らせる', async ({ page }) => {
    await page.goBack();
    await reasonOf(page).fill('人数不足');
    await checkButtonOf(page).click();
    await expect(noticeOf(page)).toHaveText(
      /^R0006をキャンセルしました.*理由は、入力を直す前のものです。$/,
    );
  });
});

test('サーバーが理由を正しくないとしたら、入力に戻って欄に出し、直すと消える', async ({ page }) => {
  await page.goto('/');
  await proceed(page);
  const fields = { reason: 'この理由は使えません。' };
  await page.route('**/api/reservations/R0006/cancel', (route) =>
    route.fulfill({ status: 422, json: { code: 'invalid_input', message: '', fields } }),
  );
  await submitOf(page).click();
  await expect(reasonOf(page)).toHaveAccessibleDescription('この理由は使えません。');
  await expect(reasonOf(page)).toBeFocused();
  await reasonOf(page).fill('人数不足');
  await expect(reasonOf(page)).toHaveAccessibleDescription('');
});

test('予約検索からキャンセルすると、検索の結果に残って知らせ、一覧も変わる', async ({
  page,
  db,
}) => {
  insertReservation(db, { room: 'D', groupName: 'ソラの会', startTime: '10:00' });
  await page.goto('/search?keyword=ソラ&from=&to=&status=reserved');
  await expect(page.getByText('予約 2 件')).toBeVisible();
  const url = page.url();
  await proceed(page);
  await submitOf(page).click();
  await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
  expect(page.url()).toBe(url);
  await expect(page.getByText('予約 1 件')).toBeVisible();
  await expect(entryOf(page, 'ソラマメ')).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
});

test('T15 幅360pxで、長い団体名と理由でも、どの画面も横にはみ出さない', async ({ page, db }) => {
  const groupName = 'OtoniwaAcousticEnsembleOfTokyo2027Winter';
  db.prepare('UPDATE reservations SET group_name = ? WHERE id = 6').run(groupName);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await openDetail(page, groupName);
  await expectTouchable(cancelButtonOf(page));
  await cancelButtonOf(page).click();
  const reason = 'https://example.com/'.repeat(5);
  await reasonOf(page).fill(reason);
  await expectFits(inputOf(page));
  await expectTouchable(proceedButtonOf(page));
  await proceedButtonOf(page).click();
  await expect(fieldOf(confirmationOf(page), '理由')).toHaveText(reason);
  await expectFits(confirmationOf(page));
  await expectTouchable(submitOf(page));
  await submitOf(page).click();
  await expect(page.getByText('R0006をキャンセルしました')).toBeVisible();
  await expectNoHorizontalScroll(page, 360);
  await page.goto('/search?keyword=R0006');
  await openDetail(page, groupName);
  await expect(historyOf(page).getByText(reason)).toBeVisible();
  await expectFits(detailOf(page));
});

test('キーボードだけで、詳細からキャンセルの確定まで進められる', async ({ page }) => {
  await page.goto('/');
  const { keyboard } = page;
  await entryOf(page, 'ソラマメ').focus();
  await keyboard.press('Enter');
  await tabTo(cancelButtonOf(page));
  await keyboard.press('Enter');
  await expect(reasonOf(page)).toBeFocused();
  await keyboard.type('日程変更');
  await tabTo(proceedButtonOf(page));
  await keyboard.press('Enter');
  await expect(confirmationOf(page).getByText('元に戻せません')).toBeFocused();
  await tabTo(submitOf(page));
  await keyboard.press('Enter');
  await expectNotice(page, 'R0006をキャンセルしましたC室1月16日（土）13:00 – 15:00');
});
