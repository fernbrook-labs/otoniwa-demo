import type { Locator, Page } from '@playwright/test';
import type { Database } from '../src/server/database.ts';
import { insertReservation } from '../tests/support/database.ts';
import { pauseAnimations, stopTimers } from './support/clock.ts';
import {
  alertOf,
  CONFLICT,
  checkButtonOf,
  expectNotice,
  holdResponse,
  loseResponse,
  noticeOf,
  refetchButtonOf,
  UNKNOWN,
} from './support/confirmation.ts';
import { tabTo } from './support/keyboard.ts';
import { expectFits, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { addButtonOf, panelOf, roomOf } from './support/new-reservation.ts';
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

const buttonOf = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });
const checkInOf = (page: Page) => page.getByRole('dialog', { name: '入室の確認' });
const settlementOf = (page: Page) => page.getByRole('dialog', { name: '精算', exact: true });
const methodsOf = (page: Page) => settlementOf(page).getByRole('group', { name: '支払方法' });
const methodOf = (page: Page, name: string) => methodsOf(page).getByRole('radio', { name });

const CHECKED_IN = 'R0006を入室にしましたC室1月16日（土）13:00 – 15:00';
const UNSETTLED = '同じ部屋のR0002（月曜クラブ）の精算が、先に必要です。';

/** 詳細を開いて、入室の確認に進む。 */
async function startCheckIn(page: Page, groupName = 'ソラマメ'): Promise<Locator> {
  await openDetail(page, groupName);
  await buttonOf(page, '入室').click();
  await expect(checkInOf(page)).toBeVisible();
  return checkInOf(page);
}

/** 詳細を開いて、精算の画面に進む。method を渡すと、支払方法も選ぶ。 */
async function startSettlement(page: Page, groupName: string, method?: string): Promise<Locator> {
  await openDetail(page, groupName);
  await buttonOf(page, '精算').click();
  await expect(settlementOf(page)).toBeVisible();
  if (method) await methodOf(page, method).check();
  return settlementOf(page);
}

/** DBにある予約の状態と支払方法 */
function readStatus(db: Database, id: number) {
  return db
    .prepare('SELECT status, payment_method AS method, version FROM reservations WHERE id = ?')
    .get(id);
}

function countEvents(db: Database, id: number, type: string): unknown {
  return db
    .prepare('SELECT count(*) FROM reservation_events WHERE reservation_id = ? AND type = ?')
    .pluck()
    .get(id, type);
}

const IN_USE = { status: 'in_use', method: null, version: 1 };

test.describe('入室', () => {
  test.describe('開始時刻の13:00', () => {
    test.use({ now: '2027-01-16T13:00:00' });

    for (const viewport of [DESKTOP, MOBILE]) {
      test(`T09 幅${viewport.width}pxで、確認して入室にすると、利用中になり、次は精算できる`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto('/');
        await expect(page.getByText('利用中 2 室')).toBeVisible();
        const confirmation = await startCheckIn(page);
        await expect(confirmation).toContainText('元に戻せません');
        expect(await fieldsOf(confirmation)).toEqual([
          ['予約番号', 'R0006'],
          ['利用日時', '2027年1月16日（土）13:00 – 15:00'],
          ['部屋', 'C室'],
          ['団体名', 'ソラマメ'],
        ]);
        await buttonOf(page, '入室を確定').click();
        await expectNotice(page, CHECKED_IN);
        await expect(page).toHaveURL('/');
        await expect(page.getByText('利用中 3 室')).toBeVisible();
        await expect(entryOf(page, 'ソラマメ')).toBeFocused();

        const detail = await openDetail(page, 'ソラマメ');
        await expect(fieldOf(detail, '状態')).toHaveText('利用中');
        await expect(historyOf(page).getByRole('listitem')).toHaveText([
          '1月15日（金）12:00作成',
          '1月16日（土）13:00入室',
        ]);
        await expect(detail.getByRole('button')).toHaveText(['閉じる', '精算']);
        await expect(detail).not.toContainText('入室にできる');
      });
    }

    test('別の画面で内容が変わっていれば拒否し、再取得すると、いまの内容を見て入室にできる', async ({
      page,
      db,
    }) => {
      await page.goto('/');
      await startCheckIn(page);
      db.prepare('UPDATE reservations SET version = 2, people = 8 WHERE id = 6').run();
      await buttonOf(page, '入室を確定').click();
      await expect(alertOf(page)).toHaveText(CONFLICT);
      await expect(buttonOf(page, '入室を確定')).toBeDisabled();
      expect(readStatus(db, 6)).toEqual({ status: 'reserved', method: null, version: 2 });
      await refetchButtonOf(page).click();
      await expect(fieldOf(detailOf(page), '人数')).toHaveText('8人');
      await expect(buttonOf(page, '入室')).toBeFocused();
      await buttonOf(page, '入室').click();
      await buttonOf(page, '入室を確定').click();
      await expectNotice(page, CHECKED_IN);
    });

    test('別の画面で先に入室になっていれば拒否し、再取得すると、精算に進める', async ({
      page,
      db,
    }) => {
      await page.goto('/');
      await startCheckIn(page);
      const other = await page.context().newPage();
      await other.goto('/');
      await startCheckIn(other);
      await buttonOf(other, '入室を確定').click();
      await expectNotice(other, CHECKED_IN);

      await buttonOf(page, '入室を確定').click();
      await expect(alertOf(page)).toHaveText(CONFLICT);
      await refetchButtonOf(page).click();
      await expect(buttonOf(page, '精算')).toBeVisible();
      await expect(buttonOf(page, '入室')).toHaveCount(0);
      await expect(buttonOf(page, '閉じる')).toBeFocused();
      expect(countEvents(db, 6, 'checked_in')).toBe(1);
    });

    test('確認している間に、先の精算が必要になっていれば、再取得して案内する', async ({
      page,
      db,
    }) => {
      await page.goto('/');
      await startCheckIn(page);
      insertReservation(db, {
        status: 'in_use',
        room: 'C',
        date: '2027-01-15',
        groupName: '夕凪',
      });
      const reason = '同じ部屋のR0008（夕凪）の精算が、先に必要です。';
      await buttonOf(page, '入室を確定').click();
      await expect(alertOf(page)).toHaveText(reason);
      await refetchButtonOf(page).click();
      await expect(detailOf(page).getByText(reason)).toBeVisible();
      await expect(buttonOf(page, 'R0008の詳細を開く')).toBeVisible();
      await expect(buttonOf(page, '入室')).toHaveCount(0);
      await expect(buttonOf(page, '閉じる')).toBeFocused();
    });

    test('T18 応答だけが失われても、状態を確かめると分かり、履歴は1件だけ増える', async ({
      page,
      db,
    }) => {
      await page.goto('/');
      await startCheckIn(page);
      await page.route('**/api/reservations/R0006/check-in', loseResponse);
      await buttonOf(page, '入室を確定').click();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
      await buttonOf(page, '入室を確定').click();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
      await checkButtonOf(page).click();
      await expectNotice(page, CHECKED_IN);
      expect(countEvents(db, 6, 'checked_in')).toBe(1);
    });
  });

  for (const [now, reason, buttons] of [
    ['12:15', '開始時刻になるまで、入室にできません。', ['閉じる', '変更', 'キャンセル']],
    ['15:00', '終了時刻になったので、もう入室にできません。', ['閉じる', 'キャンセル']],
  ] as const) {
    test.describe(`${now}`, () => {
      test.use({ now: `2027-01-16T${now}:00` });

      test('T09 「入室」を出さず、できない理由を出す', async ({ page }) => {
        await page.goto('/');
        const detail = await openDetail(page, 'ソラマメ');
        await expect(detail.getByText(reason)).toBeVisible();
        await expect(detail.getByRole('button')).toHaveText([...buttons]);
      });
    });
  }

  test.describe('詳細を開いている間に、時刻が進んだとき', () => {
    async function openAt(page: Page, now: string): Promise<void> {
      await stopTimers(page);
      const json = { now: `2027-01-16T${now}+09:00`, fixed: false };
      await page.route('**/api/clock', (route) => route.fulfill({ json }));
      await page.goto('/');
      await openDetail(page, 'ソラマメ');
    }

    test('開始時刻になると、「入室」が出る', async ({ page }) => {
      await openAt(page, '12:59:30');
      await expect(detailOf(page).getByText('開始時刻になるまで')).toBeVisible();
      await page.clock.runFor(29_000);
      await expect(buttonOf(page, '入室')).toHaveCount(0);
      await page.clock.runFor(1_000);
      await expect(buttonOf(page, '入室')).toBeVisible();
      await expect(detailOf(page).getByText('開始時刻になるまで')).toHaveCount(0);
    });

    test('終了時刻になると、「入室」が理由に変わり、フォーカスは「閉じる」に移る', async ({
      page,
    }) => {
      await openAt(page, '14:59:30');
      await buttonOf(page, '入室').focus();
      await page.clock.runFor(29_000);
      await expect(buttonOf(page, '入室')).toBeFocused();
      await page.clock.runFor(1_000);
      await expect(detailOf(page).getByText('終了時刻になったので')).toBeVisible();
      await expect(buttonOf(page, '入室')).toHaveCount(0);
      await expect(buttonOf(page, '閉じる')).toBeFocused();
    });
  });
});

test.describe('同じ部屋に、未精算の予約が残っているとき', () => {
  test('開始時刻になるまでは、先の精算を案内しない', async ({ page }) => {
    await page.goto('/');
    const detail = await openDetail(page, '南風トリオ');
    await expect(detail.getByText('開始時刻になるまで、入室にできません。')).toBeVisible();
    await expect(detail.getByRole('button')).toHaveText(['閉じる', '変更', 'キャンセル']);
  });

  for (const { now, groupName, unsettled, reason, isYesterday } of [
    {
      now: '15:30',
      groupName: '南風トリオ',
      unsettled: 'R0002',
      reason: UNSETTLED,
      isYesterday: false,
    },
    {
      now: '13:00',
      groupName: 'ソラマメ',
      unsettled: 'R0008',
      reason: '同じ部屋のR0008（夕凪）の精算が、先に必要です。',
      isYesterday: true,
    },
  ]) {
    test.describe(isYesterday ? '前の日の予約' : '当日の予約', () => {
      test.use({ now: `2027-01-16T${now}:00` });

      test('理由と、その予約の詳細を開くボタンを出し、精算すると入室にできる', async ({
        page,
        db,
      }) => {
        if (isYesterday) {
          const values = { room: 'C', date: '2027-01-15', groupName: '夕凪' } as const;
          insertReservation(db, { ...values, status: 'in_use' });
        }
        await page.goto('/');
        const detail = await openDetail(page, groupName);
        await expect(detail.getByText(reason)).toBeVisible();
        await expect(detail.getByRole('button')).toHaveText([
          '閉じる',
          `${unsettled}の詳細を開く`,
          'キャンセル',
        ]);

        await buttonOf(page, `${unsettled}の詳細を開く`).click();
        await expect(fieldOf(detail, '予約番号')).toHaveText(unsettled);
        await expect(buttonOf(page, '閉じる')).toBeFocused();
        await page.goBack();
        await expect(fieldOf(detail, '団体名')).toHaveText(groupName);
        await buttonOf(page, `${unsettled}の詳細を開く`).click();
        await buttonOf(page, '精算').click();
        await methodOf(page, '現金').check();
        await buttonOf(page, '精算を確定').click();
        await expect(noticeOf(page)).toContainText(`${unsettled}を精算しました`);
        await expect(entryOf(page, groupName)).toBeFocused();

        await startCheckIn(page, groupName);
        await buttonOf(page, '入室を確定').click();
        await expect(noticeOf(page)).toContainText('を入室にしました');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      });
    });
  }
});

test.describe('精算', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`T10 幅${viewport.width}pxで、請求額を確かめ、カードで精算すると、詳細と履歴に残る`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      const settlement = await startSettlement(page, '月曜クラブ');
      await expect(settlement).toContainText('元に戻せません');
      expect(await fieldsOf(settlement)).toEqual([
        ['予約番号', 'R0002'],
        ['利用日時', '2027年1月16日（土）12:00 – 14:00'],
        ['部屋', 'A室'],
        ['団体名', '月曜クラブ'],
        ['請求額', '4,000円'],
      ]);
      await methodOf(page, 'カード').check();
      await buttonOf(page, '精算を確定').click();
      await expectNotice(page, 'R0002を精算しましたカード 4,000円A室');
      await expect(page.getByText('予約 7 件')).toBeVisible();
      await expect(page.getByText('利用中 1 室')).toBeVisible();
      await expect(entryOf(page, '月曜クラブ')).toBeFocused();

      const detail = await openDetail(page, '月曜クラブ');
      await expect(fieldOf(detail, '状態')).toHaveText('精算済');
      await expect(fieldOf(detail, '料金')).toHaveText('4,000円');
      await expect(fieldOf(detail, '支払方法')).toHaveText('カード');
      await expect(fieldOf(detail, '精算日時')).toHaveText('2027年1月16日（土）12:15');
      await expect(historyOf(page).getByRole('listitem')).toHaveText([
        '1月15日（金）12:00作成',
        '1月16日（土）12:00入室',
        '1月16日（土）12:15精算カード 4,000円',
      ]);
      await expect(detail.getByRole('button')).toHaveText(['閉じる']);
      await expect(detail).not.toContainText('入室にできる');
    });
  }

  test('支払方法を選ばずに確定すると、送らずに欄へ理由を出し、選ぶと消える', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await startSettlement(page, '月曜クラブ');
    let count = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST') count += 1;
    });
    const methods = methodsOf(page);
    await expect(methods.getByRole('radio')).toHaveCount(2);
    await expect(methods.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(methods).toHaveAccessibleDescription('');
    await buttonOf(page, '精算を確定').click();
    await expect(methods).toHaveAccessibleDescription('支払方法を選んでください。');
    await expect(methods).toBeFocused();
    expect(count).toBe(0);
    expect(readStatus(db, 2)).toEqual(IN_USE);
    await methodOf(page, '現金').check();
    await expect(methods).toHaveAccessibleDescription('');
    await buttonOf(page, '精算を確定').click();
    await expectNotice(page, 'R0002を精算しました現金 4,000円A室');
    expect(count).toBe(1);
  });

  test.describe('翌日の0:05', () => {
    test.use({ now: '2027-01-17T00:05:00' });

    test('T17 予約の状態は前の日のまま変わらず、終わった予約を現金で精算できる', async ({
      page,
    }) => {
      await page.goto('/?date=2027-01-16');
      const reserved = await openDetail(page, '南風トリオ');
      await expect(fieldOf(reserved, '状態')).toHaveText('予約済');
      await expect(
        reserved.getByText('終了時刻になったので、もう入室にできません。'),
      ).toBeVisible();
      await expect(buttonOf(page, '入室')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(entryOf(page, '月曜クラブ')).toContainText('利用中');

      await startSettlement(page, '木漏れ日', '現金');
      await buttonOf(page, '精算を確定').click();
      await expectNotice(page, 'R0004を精算しました現金 4,800円B室');
      const settled = await openDetail(page, '木漏れ日');
      await expect(fieldOf(settled, '精算日時')).toHaveText('2027年1月17日（日）00:05');
    });
  });

  test('2つの画面で開き、一方で精算したら、もう一方の精算は拒否し、再取得すると結果が見える', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await startSettlement(page, '月曜クラブ', '現金');
    const other = await page.context().newPage();
    await other.goto('/');
    await startSettlement(other, '月曜クラブ', 'カード');
    await buttonOf(other, '精算を確定').click();
    await expectNotice(other, 'R0002を精算しましたカード 4,000円A室');

    // ウィンドウに戻って詳細が取り直されても、気づかないまま精算しない
    const reloaded = page.waitForResponse('**/api/reservations/R0002');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await reloaded;
    await buttonOf(page, '精算を確定').click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(buttonOf(page, '精算を確定')).toBeDisabled();
    await refetchButtonOf(page).click();
    await expect(fieldOf(detailOf(page), '状態')).toHaveText('精算済');
    await expect(fieldOf(detailOf(page), '支払方法')).toHaveText('カード');
    await expect(buttonOf(page, '精算')).toHaveCount(0);
    await expect(buttonOf(page, '閉じる')).toBeFocused();
    expect(countEvents(db, 2, 'settled')).toBe(1);
  });

  test.describe('結果が分からないとき', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/');
      await startSettlement(page, '月曜クラブ', '現金');
      await page.route('**/api/reservations/R0002/settle', loseResponse);
      await buttonOf(page, '精算を確定').click();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
    });

    test('T18 再送しても精算は1件のままで、状態を確かめると、精算できたことが分かる', async ({
      page,
      db,
    }) => {
      await buttonOf(page, '精算を確定').click();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
      await checkButtonOf(page).click();
      await expectNotice(page, 'R0002を精算しました現金 4,000円A室');
      expect(countEvents(db, 2, 'settled')).toBe(1);
    });

    test('支払方法を選び直しても、先に届いた方法が残り、そのことを知らせる', async ({
      page,
      db,
    }) => {
      await methodOf(page, 'カード').check();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
      await buttonOf(page, '精算を確定').click();
      await expect(alertOf(page)).toHaveText(UNKNOWN);
      await checkButtonOf(page).click();
      const warning = '支払方法は、選び直す前のものです。';
      await expectNotice(page, `R0002を精算しました現金 4,000円A室${warning}`);
      expect(readStatus(db, 2)).toEqual({ status: 'settled', method: 'cash', version: 2 });
    });
  });

  test('サーバーが支払方法を正しくないとしたら、欄に理由を出し、選び直すと消える', async ({
    page,
  }) => {
    await page.goto('/');
    await startSettlement(page, '月曜クラブ', 'カード');
    const fields = { paymentMethod: 'カードは使えません。' };
    await page.route('**/api/reservations/R0002/settle', (route) =>
      route.fulfill({ status: 422, json: { code: 'invalid_input', message: '', fields } }),
    );
    await buttonOf(page, '精算を確定').click();
    await expect(methodsOf(page)).toHaveAccessibleDescription('カードは使えません。');
    await methodOf(page, '現金').check();
    await expect(methodsOf(page)).toHaveAccessibleDescription('');
  });

  test('「精算」を続けて2回押しても支払方法を選ばず、結果を待つ間は選び直せない', async ({
    page,
  }) => {
    await page.goto('/');
    await openDetail(page, '月曜クラブ');
    const { resume } = await pauseAnimations(page);
    await buttonOf(page, '精算').click();
    await methodOf(page, '現金').click({ force: true });
    await expect(methodOf(page, '現金')).not.toBeChecked();
    await resume();
    await methodOf(page, '現金').check();
    const { release } = await holdResponse(page, '**/api/reservations/R0002/settle');
    await buttonOf(page, '精算を確定').click();
    await expect(buttonOf(page, '確定しています…')).toBeDisabled();
    await expect(methodOf(page, 'カード')).toBeDisabled();
    release();
    await expectNotice(page, 'R0002を精算しました現金 4,000円A室');
  });

  test('予約検索から精算すると、検索の結果に残って知らせ、一覧の状態も変わる', async ({ page }) => {
    await page.goto('/search?keyword=クラブ&from=&to=&status=');
    const url = page.url();
    await expect(entryOf(page, '月曜クラブ')).toContainText('利用中');
    await startSettlement(page, '月曜クラブ', 'カード');
    await buttonOf(page, '精算を確定').click();
    await expectNotice(page, 'R0002を精算しましたカード 4,000円A室');
    expect(page.url()).toBe(url);
    await expect(entryOf(page, '月曜クラブ')).toContainText('精算済');
    await expect(entryOf(page, '月曜クラブ')).toBeFocused();
  });
});

test.describe('やめるとき', () => {
  test.use({ now: '2027-01-16T13:00:00' });

  const wayBack: Record<string, (page: Page) => Promise<unknown>> = {
    '「戻る」のボタン': (page) => buttonOf(page, '戻る').click(),
    'ブラウザの「戻る」': (page) => page.goBack(),
    Esc: (page) => page.keyboard.press('Escape'),
  };
  for (const [name, goBack] of Object.entries(wayBack)) {
    test(`${name}で詳細に戻ると、予約は変わらず、選んだ支払方法が残る`, async ({ page, db }) => {
      await page.goto('/');
      await startCheckIn(page);
      await goBack(page);
      await expect(buttonOf(page, '入室')).toBeFocused();
      await page.keyboard.press('Escape');
      await startSettlement(page, '月曜クラブ', '現金');
      await goBack(page);
      await expect(buttonOf(page, '精算')).toBeFocused();
      await expect(fieldOf(detailOf(page), '状態')).toHaveText('利用中');
      expect(readStatus(db, 6)).toEqual({ status: 'reserved', method: null, version: 1 });
      expect(readStatus(db, 2)).toEqual(IN_USE);
      await buttonOf(page, '精算').click();
      await expect(methodOf(page, '現金')).toBeChecked();
    });
  }

  test('パネルを閉じると、選んだ支払方法は残らない', async ({ page }) => {
    await page.goto('/');
    await startSettlement(page, '月曜クラブ', '現金');
    await buttonOf(page, '閉じる').click();
    await startSettlement(page, '月曜クラブ');
    await expect(methodsOf(page).getByRole('radio', { checked: true })).toHaveCount(0);
  });
});

test.describe('幅360pxで、長い団体名のとき', () => {
  test.use({ now: '2027-01-16T15:30:00' });

  test('T15 案内、入室、精算のどの画面も、横にはみ出さず、指で押せる', async ({ page, db }) => {
    const groupName = `${'W'.repeat(39)}1`;
    const settled = `${'W'.repeat(39)}2`;
    const rename = db.prepare('UPDATE reservations SET group_name = ? WHERE id = ?');
    rename.run(groupName, 3);
    rename.run(settled, 2);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const detail = await openDetail(page, groupName);
    await expect(detail.getByText(`同じ部屋のR0002（${settled}）`)).toBeVisible();
    await expectFits(detail);
    await expectTouchable(buttonOf(page, 'R0002の詳細を開く'));
    await buttonOf(page, 'R0002の詳細を開く').click();
    await expectTouchable(buttonOf(page, '精算'));
    await buttonOf(page, '精算').click();
    await expectFits(settlementOf(page));
    await expectTouchable(methodsOf(page).locator('label').first());
    await expectTouchable(buttonOf(page, '精算を確定'));
    await methodOf(page, 'カード').check();
    await buttonOf(page, '精算を確定').click();
    await expect(page.getByText('R0002を精算しました')).toBeVisible();
    await expectNoHorizontalScroll(page, 360);

    await openDetail(page, groupName);
    await expectTouchable(buttonOf(page, '入室'));
    await buttonOf(page, '入室').click();
    // 確認している間に、また先の精算が必要になる
    insertReservation(db, { status: 'in_use', date: '2027-01-15', groupName: settled });
    await buttonOf(page, '入室を確定').click();
    await expect(alertOf(page)).toContainText(settled);
    await expectFits(checkInOf(page));
    await expectTouchable(buttonOf(page, '入室を確定'));
  });
});

test.describe('キーボード', () => {
  test.use({ now: '2027-01-16T13:00:00' });

  test('キーボードだけで、予約の登録、入室、精算まで進められる', async ({ page }) => {
    await stopTimers(page);
    await page.goto('/');
    const { keyboard } = page;
    /** 確定した直後は、続けて押したEnterでパネルが開かないように、0.5秒待たせている */
    const openEntry = async () => {
      await page.clock.runFor(500);
      await tabTo(entryOf(page, '夜風'));
      await keyboard.press('Enter');
    };

    await tabTo(addButtonOf(page));
    await keyboard.press('Enter');
    const panel = panelOf(page);
    await tabTo(panel.getByLabel('人数'));
    await keyboard.press('6');
    await tabTo(roomOf(panel, 'D'));
    await keyboard.press('Space');
    await tabTo(panel.getByLabel('団体名'));
    await keyboard.type('夜風');
    await tabTo(buttonOf(page, '確認へ進む'));
    await keyboard.press('Enter');
    await tabTo(buttonOf(page, '予約を確定'));
    await keyboard.press('Enter');
    await expect(noticeOf(page)).toContainText('R0008を登録しました');

    await openEntry();
    await tabTo(buttonOf(page, '入室'));
    await keyboard.press('Enter');
    await tabTo(buttonOf(page, '入室を確定'));
    await keyboard.press('Enter');
    await expect(noticeOf(page)).toContainText('R0008を入室にしました');

    await openEntry();
    await tabTo(buttonOf(page, '精算'));
    await keyboard.press('Enter');
    await tabTo(methodOf(page, '現金'));
    await keyboard.press('ArrowDown');
    await expect(methodOf(page, 'カード')).toBeChecked();
    await tabTo(buttonOf(page, '精算を確定'));
    await keyboard.press('Enter');
    await expect(noticeOf(page)).toContainText('R0008を精算しましたカード');
  });
});
