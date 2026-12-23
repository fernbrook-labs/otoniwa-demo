import type { Locator, Page } from '@playwright/test';
import type { Database } from '../src/server/database.ts';
import { insertReservation } from '../tests/support/database.ts';
import { dateButtonOf, selectDate } from './support/calendar.ts';
import { pauseAnimations, stopTimers } from './support/clock.ts';
import {
  alertOf,
  CONFLICT,
  checkButtonOf,
  expectNotice,
  loseResponse,
  refetchButtonOf,
  UNKNOWN,
} from './support/confirmation.ts';
import { tabTo } from './support/keyboard.ts';
import { expectFits, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import {
  expectConditions,
  expectRooms,
  fill,
  freeSlotOf,
  type Input,
  roomOf,
} from './support/new-reservation.ts';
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

const NO_CHANGES = '変わった項目がありません。';
const STARTED = '開始時刻になったので、もう変更できません。';

const inputOf = (page: Page) => page.getByRole('dialog', { name: '予約を変更' });
const confirmationOf = (page: Page) => page.getByRole('dialog', { name: '変更内容の確認' });
const changeButtonOf = (page: Page) =>
  detailOf(page).getByRole('button', { name: '変更', exact: true });
const proceedButtonOf = (page: Page) => inputOf(page).getByRole('button', { name: '確認へ進む' });
const submitOf = (page: Page) => confirmationOf(page).getByRole('button', { name: '変更を確定' });
const closeButtonOf = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: '閉じる' });

/** 詳細を開いて、変更の入力を始める。初めの予約は、A室15:30〜17:30、3人の R0003。 */
async function startChange(page: Page, groupName = '南風トリオ'): Promise<Locator> {
  await openDetail(page, groupName);
  await changeButtonOf(page).click();
  const panel = inputOf(page);
  await expect(dateButtonOf(panel)).toBeFocused();
  return panel;
}

/** 渡した欄だけを変えて、確認まで進む。 */
async function proceed(page: Page, input: Input): Promise<Locator> {
  await fill(await startChange(page), input);
  await proceedButtonOf(page).click();
  await expect(submitOf(page)).toBeVisible();
  return confirmationOf(page);
}

/** DBにある R0003 */
function readR0003(db: Database) {
  return db
    .prepare(
      `SELECT version, room, start_time AS startTime, end_time AS endTime, price,
         group_name AS groupName
       FROM reservations WHERE id = 3`,
    )
    .get();
}

const ORIGINAL = {
  version: 1,
  room: 'A',
  startTime: '15:30',
  endTime: '17:30',
  price: 4000,
  groupName: '南風トリオ',
};

for (const viewport of [DESKTOP, MOBILE]) {
  test(`T07 幅${viewport.width}pxで、B室への変更の差額と総額を確かめて確定でき、履歴に前後の値が残る`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const confirmation = await proceed(page, { room: 'B' });
    expect(await fieldsOf(confirmation)).toEqual([
      ['予約番号', 'R0003'],
      ['部屋', 'A室→B室'],
      ['差額', '＋800円'],
      ['変更後の総額', '4,800円'],
    ]);
    await submitOf(page).click();
    await expectNotice(
      page,
      'R0003を変更しました総額 4,800円差額 ＋800円B室1月16日（土）15:30 – 17:30',
    );
    await expect(page).toHaveURL('/');
    if (viewport === DESKTOP) await expect(freeSlotOf(page, 'A', '15:30')).toBeVisible();

    const detail = await openDetail(page, '南風トリオ');
    await expect(fieldOf(detail, '予約番号')).toHaveText('R0003');
    await expect(fieldOf(detail, '部屋')).toHaveText('B室');
    await expect(fieldOf(detail, '料金')).toHaveText('4,800円');
    await expect(historyOf(page).getByRole('listitem')).toHaveText([
      '1月15日（金）12:00作成',
      '1月16日（土）12:15変更部屋A室→B室料金4,000円→4,800円',
    ]);
  });
}

test('T06 自分の旧枠と重なるA室15:00に変更できる', async ({ page }) => {
  await page.goto('/');
  const panel = await startChange(page);
  await fill(panel, { startTime: '15:00' });
  await expectRooms(panel, ['A室定員4名4,000円', 'C室定員8名6,000円']);
  await expect(roomOf(panel, 'A')).toBeChecked();
  await proceedButtonOf(page).click();
  expect(await fieldsOf(confirmationOf(page))).toEqual([
    ['予約番号', 'R0003'],
    ['利用日時', '1月16日（土）15:30 – 17:30→1月16日（土）15:00 – 17:00'],
    ['差額', '0円'],
    ['変更後の総額', '4,000円'],
  ]);
  await submitOf(page).click();
  await expectNotice(page, 'R0003を変更しました総額 4,000円差額 0円A室1月16日（土）15:00 – 17:00');
});

test('いまの内容が入った状態で始まる', async ({ page, db }) => {
  insertReservation(db, {
    room: 'C',
    date: '2027-01-20',
    startTime: '10:00',
    endTime: '12:30',
    people: 5,
    groupName: '夜風',
    memo: '譜面台を4台\n椅子を2脚',
    price: 7500,
  });
  await page.goto('/?date=2027-01-20');
  const panel = await startChange(page, '夜風');
  await expectConditions(panel, {
    date: '2027-01-20',
    startTime: '10:00',
    duration: '150',
    people: '5',
  });
  await expect(roomOf(panel, 'C')).toBeChecked();
  await expect(panel.getByLabel('団体名')).toHaveValue('夜風');
  await expect(panel.getByLabel('メモ')).toHaveValue('譜面台を4台\n椅子を2脚');
  // 開始時刻は、利用日を変えても、最も早い時刻に選び直さない
  await fill(panel, { startTime: '11:00' });
  await selectDate(panel, '2027-01-21');
  await expectConditions(panel, { date: '2027-01-21', startTime: '11:00' });
});

for (const { name, input, fields } of [
  {
    name: '団体名だけを変えると、差額は0円',
    input: { groupName: '南風カルテット' },
    fields: [
      ['団体名', '南風トリオ→南風カルテット'],
      ['差額', '0円'],
      ['変更後の総額', '4,000円'],
    ],
  },
  {
    name: '利用時間を短くすると、差額に「−」が付く',
    input: { duration: '60' },
    fields: [
      ['利用日時', '1月16日（土）15:30 – 17:30→1月16日（土）15:30 – 16:30'],
      ['差額', '−2,000円'],
      ['変更後の総額', '2,000円'],
    ],
  },
  {
    name: 'すべての項目を変えると、すべての前後の値を出す',
    input: {
      date: '2027-01-20',
      startTime: '10:00',
      duration: '180',
      people: '10',
      room: 'D',
      groupName: '夜風',
      memo: '椅子を2脚',
    },
    fields: [
      ['利用日時', '1月16日（土）15:30 – 17:30→1月20日（水）10:00 – 13:00'],
      ['部屋', 'A室→D室'],
      ['人数', '3人→10人'],
      ['団体名', '南風トリオ→夜風'],
      ['メモ', 'なし→椅子を2脚'],
      ['差額', '＋6,800円'],
      ['変更後の総額', '10,800円'],
    ],
  },
]) {
  test(name, async ({ page }) => {
    await page.goto('/');
    const confirmation = await proceed(page, input);
    expect(await fieldsOf(confirmation)).toEqual([['予約番号', 'R0003'], ...fields]);
  });
}

test('何も変えていなければ、そのことを知らせて、確認に進まない', async ({ page }) => {
  await page.goto('/');
  const panel = await startChange(page);
  await proceedButtonOf(page).click();
  await expect(alertOf(page)).toHaveText(NO_CHANGES);
  // 前後の空白は保存するときに除くので、変更に数えない
  await fill(panel, { groupName: ' 南風トリオ　' });
  await expect(alertOf(page)).toHaveCount(0);
  await proceedButtonOf(page).click();
  await expect(alertOf(page)).toHaveText(NO_CHANGES);
  await fill(panel, { people: '2' });
  await expect(alertOf(page)).toHaveCount(0);
  await proceedButtonOf(page).click();
  await expect(fieldOf(confirmationOf(page), '人数')).toHaveText('3人→2人');
});

test.describe('変更できない予約', () => {
  for (const [status, groupName] of [
    ['利用中', '月曜クラブ'],
    ['精算済', '水色楽団'],
  ] as const) {
    test(`${status}の予約には、「変更」を出さない`, async ({ page }) => {
      await page.goto('/');
      const detail = await openDetail(page, groupName);
      await expect(fieldOf(detail, '状態')).toHaveText(status);
      await expect(changeButtonOf(page)).toHaveCount(0);
    });
  }

  test('キャンセルした予約には、「変更」を出さない', async ({ page, db }) => {
    const cancelled = { status: 'cancelled', cancelReason: '日程変更' } as const;
    insertReservation(db, { room: 'D', groupName: '夜風', ...cancelled });
    await page.goto('/search?status=cancelled');
    await expect(page.locator('time')).toBeVisible();
    const detail = await openDetail(page, '夜風');
    await expect(fieldOf(detail, '状態')).toHaveText('キャンセル');
    await expect(changeButtonOf(page)).toHaveCount(0);
  });

  for (const { now, count } of [
    { now: '2027-01-16T15:29:59', count: 1 },
    { now: '2027-01-16T15:30:00', count: 0 },
  ]) {
    test.describe(`${now}のとき`, () => {
      test.use({ now });

      test(`15:30からの予約の「変更」は${count}個`, async ({ page }) => {
        await page.goto('/');
        await openDetail(page, '南風トリオ');
        await expect(changeButtonOf(page)).toHaveCount(count);
      });
    });
  }
});

test.describe('開いている間に開始時刻になったとき', () => {
  test.beforeEach(async ({ page }) => {
    await stopTimers(page);
    const json = { now: '2027-01-16T15:29:30+09:00', fixed: false };
    await page.route('**/api/clock', (route) => route.fulfill({ json }));
    await page.goto('/');
  });

  test('詳細では「変更」が消え、フォーカスは「閉じる」に移る', async ({ page }) => {
    await openDetail(page, '南風トリオ');
    await changeButtonOf(page).focus();
    await page.clock.runFor(29_000);
    await expect(changeButtonOf(page)).toBeFocused();
    await page.clock.runFor(1_000);
    await expect(changeButtonOf(page)).toHaveCount(0);
    await expect(closeButtonOf(page)).toBeFocused();
  });

  test('入力の途中なら、理由を出して、詳細に戻せる', async ({ page }) => {
    const panel = await startChange(page);
    await fill(panel, { room: 'B' });
    await page.clock.runFor(30_000);
    await expect(alertOf(page)).toHaveText(STARTED);
    await expect(proceedButtonOf(page)).toHaveCount(0);
    const back = panel.getByRole('button', { name: '詳細に戻る' });
    await expect(back).toBeFocused();
    await expectTouchable(back);
    await back.click();
    await expect(fieldOf(detailOf(page), '部屋')).toHaveText('A室');
    await expect(changeButtonOf(page)).toHaveCount(0);
    await expect(closeButtonOf(page)).toBeFocused();
  });

  test('確認の途中なら、サーバーが断った理由を出し、再取得すると、詳細に戻せる', async ({
    page,
  }) => {
    await proceed(page, { room: 'B' });
    await page.clock.runFor(30_000);
    await page.route('**/api/reservations/R0003/change', (route) =>
      route.fulfill({ status: 409, json: { code: 'not_allowed', message: STARTED } }),
    );
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(STARTED);
    await refetchButtonOf(page).click();
    await expect(inputOf(page).getByRole('button', { name: '詳細に戻る' })).toBeFocused();
  });

  test('ほかの画面が開始を遅らせていれば、再取得すると、入力を残したまま続けられる', async ({
    page,
    db,
  }) => {
    await proceed(page, { groupName: '南風カルテット' });
    db.prepare(
      `UPDATE reservations
       SET version = 2, start_time = '17:00', end_time = '18:00', price = 2000
       WHERE id = 3`,
    ).run();
    await page.clock.runFor(30_000);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);

    // 読み直せるまでは、元の開始時刻で「変更できない」と決めない
    await page.route('**/api/reservations/R0003', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed');
    await refetchButtonOf(page).click();
    await failed;
    await expect(proceedButtonOf(page)).toBeDisabled();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await page.unroute('**/api/reservations/R0003');
    await refetchButtonOf(page).click();
    await expect(alertOf(page)).toHaveCount(0);
    await fill(inputOf(page), { startTime: '17:00', duration: '60' });
    await proceedButtonOf(page).click();
    expect(await fieldsOf(confirmationOf(page))).toEqual([
      ['予約番号', 'R0003'],
      ['団体名', '南風トリオ→南風カルテット'],
      ['差額', '0円'],
      ['変更後の総額', '2,000円'],
    ]);
    await submitOf(page).click();
    await expect(page.getByText('R0003を変更しました')).toBeVisible();
  });

  test('結果が分からない変更があれば、確かめるためのボタンを残す', async ({ page }) => {
    await proceed(page, { room: 'B' });
    await page.route('**/api/reservations/R0003/change', loseResponse);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await page.goBack();
    await expect(inputOf(page)).toBeVisible();
    await page.clock.runFor(30_000);
    await expect(page.locator('time')).toContainText('15:30');
    await checkButtonOf(page).click();
    await expect(page.getByText('R0003を変更しました')).toBeVisible();
  });
});

test.describe('競合', () => {
  test('ほかの画面で先に変更されていれば拒否し、再取得すると、入力を残して差額を計算し直す', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    const confirmation = await proceed(page, { duration: '60' });
    await expect(fieldOf(confirmation, '差額')).toHaveText('−2,000円');
    const other = await page.context().newPage();
    await other.goto('/');
    await proceed(other, { room: 'B' });
    await submitOf(other).click();
    await expect(other.getByText('R0003を変更しました')).toBeVisible();

    // ウィンドウに戻って詳細が取り直されても、気づかないまま上書きしない
    const reloaded = page.waitForResponse('**/api/reservations/R0003');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await reloaded;
    await expect(fieldOf(confirmation, '差額')).toHaveText('−2,000円');
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(submitOf(page)).toBeDisabled();
    expect(readR0003(db)).toEqual({ ...ORIGINAL, version: 2, room: 'B', price: 4800 });

    await refetchButtonOf(page).click();
    const panel = inputOf(page);
    await expect(panel.getByRole('group', { name: '部屋' })).toBeFocused();
    await expect(alertOf(page)).toHaveCount(0);
    await expectConditions(panel, { startTime: '15:30', duration: '60', people: '3' });
    await expect(roomOf(panel, 'A')).toBeChecked();
    await proceedButtonOf(page).click();
    expect(await fieldsOf(confirmation)).toEqual([
      ['予約番号', 'R0003'],
      ['利用日時', '1月16日（土）15:30 – 17:30→1月16日（土）15:30 – 16:30'],
      ['部屋', 'B室→A室'],
      ['差額', '−2,800円'],
      ['変更後の総額', '2,000円'],
    ]);
    await submitOf(page).click();
    await expectNotice(
      page,
      'R0003を変更しました総額 2,000円差額 −2,800円A室1月16日（土）15:30 – 16:30',
    );
  });

  test('確定の直前に変更先の枠を取られると、元の枠と料金が残り、ほかの部屋を選び直せる', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await proceed(page, { room: 'B', groupName: '南風カルテット', memo: '椅子を2脚' });
    insertReservation(db, { room: 'B', startTime: '16:00', endTime: '17:00' });
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    expect(readR0003(db)).toEqual(ORIGINAL);

    await refetchButtonOf(page).click();
    const panel = inputOf(page);
    await expect(panel.getByRole('status')).toContainText('B室は、この条件では選べません');
    await expect(panel.getByLabel('団体名')).toHaveValue('南風カルテット');
    await expect(panel.getByLabel('メモ')).toHaveValue('椅子を2脚');
    await fill(panel, { room: 'C' });
    await proceedButtonOf(page).click();
    await submitOf(page).click();
    await expectNotice(
      page,
      'R0003を変更しました総額 6,000円差額 ＋2,000円C室1月16日（土）15:30 – 17:30',
    );
  });

  test('再取得に失敗したら案内を残し、読めるまで確認に進ませない', async ({ page, db }) => {
    await page.goto('/');
    await proceed(page, { room: 'B' });
    db.prepare('UPDATE reservations SET version = 2, people = 2 WHERE id = 3').run();
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await page.route('**/api/reservations/R0003', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed');
    await refetchButtonOf(page).click();
    await failed;
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(proceedButtonOf(page)).toBeDisabled();
    await inputOf(page).getByLabel('団体名').press('Enter');
    await expect(inputOf(page)).toBeVisible();

    await page.unroute('**/api/reservations/R0003');
    await refetchButtonOf(page).click();
    await expect(alertOf(page)).toHaveCount(0);
    await proceedButtonOf(page).click();
    await expect(fieldOf(confirmationOf(page), '人数')).toHaveText('2人→3人');
  });

  test('再取得して利用中になっていれば、理由を出して、詳細に戻せる', async ({ page, db }) => {
    await page.goto('/');
    await proceed(page, { groupName: '南風カルテット' });
    db.prepare(
      `UPDATE reservations
       SET version = 2, status = 'in_use', checked_in_at = '2027-01-16T15:30:00+09:00'
       WHERE id = 3`,
    ).run();
    await submitOf(page).click();
    await refetchButtonOf(page).click();
    await expect(alertOf(page)).toHaveText('変更できるのは、予約済の予約だけです。');
    await inputOf(page).getByRole('button', { name: '詳細に戻る' }).click();
    await expect(fieldOf(detailOf(page), '状態')).toHaveText('利用中');
    await expect(changeButtonOf(page)).toHaveCount(0);
  });
});

test.describe('結果が分からないとき', () => {
  test('T18 状態を確かめると、変更できたことが分かり、履歴は1件だけ増える', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { room: 'B' });
    await page.route('**/api/reservations/R0003/change', loseResponse);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await checkButtonOf(page).click();
    await expectNotice(
      page,
      'R0003を変更しました総額 4,800円差額 ＋800円B室1月16日（土）15:30 – 17:30',
    );
    await openDetail(page, '南風トリオ');
    await expect(historyOf(page).getByRole('listitem')).toHaveText([/作成$/, /変更/]);
  });

  test('確かめずに詳細に戻ると、反映された内容が見える', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { room: 'B' });
    await page.route('**/api/reservations/R0003/change', loseResponse);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await page.goBack();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await page.goBack();
    await expect(fieldOf(detailOf(page), '部屋')).toHaveText('B室');
    await expect(changeButtonOf(page)).toBeFocused();
  });
});

test.describe('確定したあと', () => {
  test('ほかの日に変えると、その日の台帳に移る', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { date: '2027-01-20' });
    await submitOf(page).click();
    await expectNotice(
      page,
      'R0003を変更しました総額 4,000円差額 0円A室1月20日（水）15:30 – 17:30',
    );
    await expect(page).toHaveURL('/?date=2027-01-20');
    await expect(entryOf(page, '南風トリオ')).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
  });

  test('予約検索から変えると台帳に移り、「戻る」で検索の結果に戻る', async ({ page }) => {
    await page.goto('/search?keyword=R0003');
    await proceed(page, { room: 'B' });
    await submitOf(page).click();
    await expect(page.getByText('R0003を変更しました')).toBeVisible();
    await expect(page).toHaveURL('/');
    await page.goBack();
    await expect(page).toHaveURL('/search?keyword=R0003');
    await expect(entryOf(page, '南風トリオ')).toContainText('B室');
  });
});

test.describe('段階の行き来', () => {
  const wayBack: Record<string, (page: Page) => Promise<unknown>> = {
    '「戻る」のボタン': (page) =>
      confirmationOf(page).getByRole('button', { name: '戻る' }).click(),
    'ブラウザの「戻る」': (page) => page.goBack(),
    Esc: (page) => page.keyboard.press('Escape'),
  };
  for (const [name, goBack] of Object.entries(wayBack)) {
    test(`${name}で、入力を残したまま前の画面に戻る`, async ({ page }) => {
      await page.goto('/');
      await proceed(page, { startTime: '16:00', room: 'B', groupName: '南風カルテット' });
      await goBack(page);
      const panel = inputOf(page);
      await expect(proceedButtonOf(page)).toBeFocused();
      await expectConditions(panel, { startTime: '16:00', duration: '120', people: '3' });
      await expect(roomOf(panel, 'B')).toBeChecked();
      await expect(panel.getByLabel('団体名')).toHaveValue('南風カルテット');

      // もう一度戻ると詳細になり、始め直すと、いまの内容に戻っている
      await page.keyboard.press('Escape');
      await expect(changeButtonOf(page)).toBeFocused();
      await changeButtonOf(page).click();
      await expectConditions(panel, { startTime: '15:30' });
      await expect(roomOf(panel, 'A')).toBeChecked();
      await expect(panel.getByLabel('団体名')).toHaveValue('南風トリオ');
    });
  }

  test('確認でEscを続けて2回押すと、詳細に戻る', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { room: 'B' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(changeButtonOf(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(entryOf(page, '南風トリオ')).toBeFocused();
  });

  test('確認で閉じると、変更せずに台帳に戻り、「戻る」で前の画面に戻る', async ({ page, db }) => {
    await page.goto('/search');
    await page.getByRole('link', { name: '予約台帳' }).click();
    await proceed(page, { room: 'B' });
    await closeButtonOf(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(entryOf(page, '南風トリオ')).toBeFocused();
    expect(readR0003(db)).toEqual(ORIGINAL);
    await page.goBack();
    await expect(page).toHaveURL('/search');
  });

  test('確認で再読込すると、詳細から始める', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { room: 'B' });
    await page.reload();
    await expect(changeButtonOf(page)).toBeVisible();
    await expect(fieldOf(detailOf(page), '部屋')).toHaveText('A室');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('「変更」を続けて2回押しても、同じ位置に出た部屋を選ばない', async ({ page }) => {
    await page.goto('/');
    await openDetail(page, '南風トリオ');
    const { resume } = await pauseAnimations(page);
    await changeButtonOf(page).click();
    const panel = inputOf(page);
    await expect(roomOf(panel, 'A')).toBeChecked();
    await roomOf(panel, 'C').click({ force: true });
    await expect(roomOf(panel, 'A')).toBeChecked();
    await resume();
    await roomOf(panel, 'C').click();
    await expect(roomOf(panel, 'C')).toBeChecked();
  });
});

test('T15 幅360pxで、長い団体名とメモに変えても、どの画面も横にはみ出さない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await openDetail(page, '南風トリオ');
  await expectTouchable(changeButtonOf(page));
  await changeButtonOf(page).click();
  const panel = inputOf(page);
  const groupName = 'LongBandNameWithoutAnySpacesInIt12345678';
  const memo = 'https://example.com/'.repeat(10);
  await fill(panel, { date: '2027-01-20', room: 'B', groupName, memo });
  await expectFits(panel);
  await expectTouchable(proceedButtonOf(page));
  await proceedButtonOf(page).click();
  await expect(fieldOf(confirmationOf(page), 'メモ')).toHaveText(`なし→${memo}`);
  await expectFits(confirmationOf(page));
  await expectTouchable(submitOf(page));
  await submitOf(page).click();
  await expect(page.getByText('R0003を変更しました')).toBeVisible();
  await expectNoHorizontalScroll(page, 360);
  await openDetail(page, groupName);
  await expect(historyOf(page).getByText(memo)).toBeVisible();
  await expectFits(detailOf(page));
});

test('キーボードだけで、詳細から変更の確定まで進められる', async ({ page }) => {
  await page.goto('/');
  const { keyboard } = page;
  await entryOf(page, '南風トリオ').focus();
  await keyboard.press('Enter');
  await expect(closeButtonOf(page)).toBeFocused();
  await tabTo(changeButtonOf(page));
  await keyboard.press('Enter');
  const panel = inputOf(page);
  await expect(dateButtonOf(panel)).toBeFocused();
  await tabTo(panel.getByLabel('利用時間'));
  await keyboard.type('60');
  await tabTo(roomOf(panel, 'A'));
  await keyboard.press('ArrowDown');
  await expect(roomOf(panel, 'B')).toBeChecked();
  await tabTo(proceedButtonOf(page));
  await keyboard.press('Enter');
  await expect(confirmationOf(page).getByText('この内容でよければ')).toBeFocused();
  await tabTo(submitOf(page));
  await keyboard.press('Enter');
  await expectNotice(
    page,
    'R0003を変更しました総額 2,400円差額 −1,600円B室1月16日（土）15:30 – 16:30',
  );
});
