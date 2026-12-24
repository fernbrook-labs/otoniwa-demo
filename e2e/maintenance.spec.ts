import type { Locator, Page } from '@playwright/test';
import type { Database } from '../src/server/database.ts';
import { insertMaintenance, insertReservation } from '../tests/support/database.ts';
import { dateButtonOf, selectDate } from './support/calendar.ts';
import { stopTimers } from './support/clock.ts';
import {
  alertOf,
  CONFLICT,
  checkButtonOf,
  expectNotice,
  loseResponse,
  noticeOf,
  OUTDATED,
  refetchButtonOf,
  UNKNOWN,
} from './support/confirmation.ts';
import { tabTo } from './support/keyboard.ts';
import { expectFits, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import * as reservation from './support/new-reservation.ts';
import { entryOf, fieldOf, fieldsOf } from './support/reservation-detail.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const buttonOf = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });
const addButtonOf = (page: Page) => page.getByRole('button', { name: '整備を追加' });
const panelOf = (page: Page) => page.getByRole('dialog', { name: '整備を追加' });
const confirmationOf = (page: Page) => page.getByRole('dialog', { name: '整備内容の確認' });
const detailOf = (page: Page) => page.getByRole('dialog', { name: '整備の詳細' });
const releaseOf = (page: Page) => page.getByRole('dialog', { name: '解除の確認' });
/** 整備の一覧の、1件ずつ。 */
const itemsOf = (page: Page) => page.getByRole('list', { name: '整備' }).getByRole('listitem');

const INSPECTION = '14:00 〜 15:30 B室　機材点検 整備';
const RELEASED = '整備を解除しましたB室1月16日（土）14:00 – 15:30';

interface Input {
  date?: string;
  room?: string;
  startTime?: string;
  endTime?: string;
  reason?: string;
}

/** 仕様T02の条件と同じ枠 */
const CLEANING: Input = { room: 'D', startTime: '13:00', endTime: '14:30', reason: '床の清掃' };
const ADDED = '整備を追加しましたD室1月16日（土）13:00 – 14:30';

async function openPanel(page: Page): Promise<Locator> {
  await addButtonOf(page).click();
  const panel = panelOf(page);
  await expect(panel.getByLabel('部屋')).toBeVisible();
  return panel;
}

/** 渡した欄だけを、画面の上から順に入力する。 */
async function fill(panel: Locator, input: Input): Promise<void> {
  const { date, room, startTime, endTime, reason } = input;
  if (date) await selectDate(panel, date, '日付');
  if (room) await panel.getByLabel('部屋').selectOption(room);
  if (startTime) await panel.getByLabel('開始時刻').selectOption(startTime);
  if (endTime) await panel.getByLabel('終了時刻').selectOption(endTime);
  if (reason !== undefined) await panel.getByLabel('理由').fill(reason);
}

/** 整備を追加するパネルに入力し、確認まで進む。 */
async function proceed(page: Page, input: Input = CLEANING): Promise<Locator> {
  await fill(await openPanel(page), input);
  await buttonOf(page, '確認へ進む').click();
  await expect(confirmationOf(page)).toBeVisible();
  return confirmationOf(page);
}

/** 整備の詳細から、解除の確認に進む。 */
async function startRelease(page: Page): Promise<Locator> {
  await entryOf(page, '機材点検').click();
  await buttonOf(page, '解除').click();
  await expect(releaseOf(page)).toBeVisible();
  return releaseOf(page);
}

/** 理由が出ている欄の名前と、その理由。 */
async function expectErrors(panel: Locator, errors: Record<string, string>): Promise<void> {
  for (const [label, reason] of Object.entries(errors)) {
    await expect(panel.getByLabel(label)).toHaveAccessibleDescription(reason);
  }
  await expect(panel.locator('[aria-describedby]')).toHaveCount(Object.keys(errors).length);
}

/** DBにある整備の、版と解除の日時。 */
function readMaintenances(db: Database) {
  return db.prepare('SELECT version, released_at AS releasedAt FROM maintenances').all();
}

const ACTIVE = { version: 1, releasedAt: null };

test.describe('一覧', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`幅${viewport.width}pxで、今日の整備から始め、日付を移れる`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/maintenance');
      const main = page.getByRole('main');
      const date = page.getByRole('heading', { level: 2 });
      await expect(date).toHaveText('2027年1月16日（土）');
      await expect(itemsOf(page)).toHaveText([INSPECTION], { useInnerText: true });

      await main.getByRole('button', { name: '翌日' }).click();
      await expect(date).toHaveText('2027年1月17日（日）');
      await expect(page.getByText('この日の整備はありません')).toBeVisible();
      await expect(itemsOf(page)).toHaveCount(0);
      await expect(page).toHaveURL('/maintenance?date=2027-01-17');
      await main.getByRole('button', { name: '前日' }).click();
      await expect(itemsOf(page)).toHaveCount(1);

      await selectDate(main, '2027-01-20', '1月16日（土）');
      await expect(date).toHaveText('2027年1月20日（水）');
      await expect(page.getByText('この日の整備はありません')).toBeVisible();
      // スマートフォンでは、「今日」をカレンダーの中に置く
      if (viewport === MOBILE) await date.getByRole('button').click();
      await main.getByRole('button', { name: '今日', exact: true }).click();
      await expect(itemsOf(page)).toHaveCount(1);
      await expect(page).toHaveURL('/maintenance');
    });
  }
});

test.describe('追加', () => {
  test('1月20日のA室を終日ふさぐと、その日の一覧に移って知らせ、台帳では予約に数えない', async ({
    page,
  }) => {
    await page.goto('/maintenance');
    const input = { room: 'A', startTime: '10:00', endTime: '18:00', reason: '　床の張り替え ' };
    const confirmation = await proceed(page, { ...input, date: '2027-01-20' });
    expect(await fieldsOf(confirmation)).toEqual([
      ['部屋', 'A室'],
      ['日時', '2027年1月20日（水）10:00 – 18:00'],
      ['理由', '床の張り替え'],
    ]);
    await buttonOf(page, '追加を確定').click();
    await expectNotice(page, '整備を追加しましたA室1月20日（水）10:00 – 18:00');
    await expect(page).toHaveURL('/maintenance?date=2027-01-20');
    await expect(addButtonOf(page)).toBeFocused();
    const item = '10:00 〜 18:00 A室　床の張り替え 整備';
    await expect(itemsOf(page)).toHaveText([item], { useInnerText: true });

    await page.goto('/?date=2027-01-20');
    await expect(page.getByText('予約 0 件　／　利用中 0 室')).toBeVisible();
    await expect(entryOf(page, '床の張り替え')).toBeVisible();
    await expect(reservation.freeSlotOf(page, 'A', '10:00')).toHaveCount(0);
    await expect(reservation.freeSlotOf(page, 'B', '10:00')).toBeVisible();
  });

  test('表示している日付を引き継ぎ、空のまま進むと、欄ごとに理由を出す', async ({ page, db }) => {
    await page.goto('/maintenance?date=2027-01-20');
    const panel = await openPanel(page);
    await expect(dateButtonOf(panel, '日付')).toHaveText('2027年1月20日（水）');
    await expectErrors(panel, {});
    await buttonOf(page, '確認へ進む').click();
    await expectErrors(panel, {
      部屋: '部屋を選んでください。',
      開始時刻: '開始時刻を選んでください。',
      終了時刻: '終了時刻を選んでください。',
      理由: '理由を入力してください。',
    });
    await expect(panel.getByLabel('部屋')).toBeFocused();
    await fill(panel, { ...CLEANING, reason: '　　' });
    await expectErrors(panel, { 理由: '理由を入力してください。' });
    await fill(panel, { reason: '床'.repeat(41) });
    await expectErrors(panel, { 理由: '理由は40文字までです。いまは41文字あります。' });
    await fill(panel, { reason: '床'.repeat(40) });
    await expectErrors(panel, {});
    await buttonOf(page, '確認へ進む').click();
    await expect(fieldOf(confirmationOf(page), '理由')).toHaveText('床'.repeat(40));
    expect(readMaintenances(db)).toEqual([ACTIVE]);
  });

  test('過ぎた開始と、開始以前の終了は選べず、あとからそうなったら知らせる', async ({ page }) => {
    await page.goto('/maintenance');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '13:00', endTime: '14:00' });
    const disabledOf = (label: string) => panel.getByLabel(label).locator('option:disabled');
    await expect(disabledOf('開始時刻')).toHaveText(['10:00', '10:30', '11:00', '11:30', '12:00']);
    await expect(disabledOf('終了時刻').last()).toHaveText('13:00');
    await fill(panel, { startTime: '14:00' });
    await expectErrors(panel, { 終了時刻: '終了時刻は、開始時刻より後にしてください。' });
    await fill(panel, { endTime: '14:30' });
    await expectErrors(panel, {});

    await fill(panel, { date: '2027-01-17', startTime: '12:00' });
    await expectErrors(panel, {});
    await fill(panel, { date: '2027-01-16' });
    await expectErrors(panel, {
      開始時刻: '12:00は、もう過ぎています。12:30以降を選んでください。',
    });
  });

  for (const { date, reason } of [
    {
      date: '2027-01-15',
      reason: '過去の日付は選べません。1月16日（土）から2月15日（月）までの日付に変えてください。',
    },
    {
      date: '2027-02-16',
      reason: '選べるのは、30日後の2月15日（月）までです。日付を変えてください。',
    },
  ]) {
    test(`${date}の一覧から開くと、日付の欄で知らせる`, async ({ page }) => {
      await page.goto(`/maintenance?date=${date}`);
      const panel = await openPanel(page);
      await expectErrors(panel, { 日付: reason });
      await selectDate(panel, '2027-02-15', '日付');
      await fill(panel, { ...CLEANING, startTime: '10:00' });
      await buttonOf(page, '確認へ進む').click();
      await buttonOf(page, '追加を確定').click();
      await expectNotice(page, '整備を追加しましたD室2月15日（月）10:00 – 14:30');
    });
  }

  test.describe('17:45', () => {
    test.use({ now: '2027-01-16T17:45:00' });

    test('今日はもう始められないことを知らせる', async ({ page }) => {
      await page.goto('/maintenance');
      const panel = await openPanel(page);
      await expectErrors(panel, {
        日付: '今日はもう、始められる時刻がありません。日付を変えてください。',
      });
      await selectDate(panel, '2027-01-17', '日付');
      await expectErrors(panel, {});
    });
  });

  test('重なる予約と整備を部屋の欄に出し、直すと消える', async ({ page }) => {
    await page.goto('/maintenance');
    const panel = await openPanel(page);
    await fill(panel, { room: 'B', startTime: '12:30', endTime: '16:00', reason: '清掃' });
    await expectErrors(panel, {
      部屋: 'B室は、11:00 – 13:00の木漏れ日、14:00 – 15:30の機材点検と重なります。部屋か時刻を変えてください。',
    });
    await buttonOf(page, '確認へ進む').click();
    await expect(panel.getByLabel('部屋')).toBeFocused();
    // 前の予約の終わりと、次の整備の始まりには、接してよい
    await fill(panel, { startTime: '13:00', endTime: '14:00' });
    await expectErrors(panel, {});
    await buttonOf(page, '確認へ進む').click();
    await buttonOf(page, '追加を確定').click();
    await expectNotice(page, '整備を追加しましたB室1月16日（土）13:00 – 14:00');
  });

  test('重なる予約がキャンセルされていれば、「確認へ進む」で分かり、続けられる', async ({
    page,
    db,
  }) => {
    await page.goto('/maintenance');
    const panel = await openPanel(page);
    await fill(panel, { ...CLEANING, startTime: '15:00', endTime: '18:00' });
    await expect(panel.getByLabel('部屋')).toHaveAccessibleDescription(/灯台バンド/);
    db.exec("UPDATE reservations SET status = 'cancelled', cancel_reason = '重複' WHERE id = 7");
    await buttonOf(page, '確認へ進む').click();
    await expectErrors(panel, {});
    await buttonOf(page, '確認へ進む').click();
    await buttonOf(page, '追加を確定').click();
    await expectNotice(page, '整備を追加しましたD室1月16日（土）15:00 – 18:00');
  });

  test('サーバーが時刻を正しくないとしたら、入力に戻って欄に出し、直すと消える', async ({
    page,
  }) => {
    await page.goto('/maintenance');
    await proceed(page);
    const fields = { startTime: '13:00は、もう過ぎています。' };
    await page.route('**/api/maintenances', (route) =>
      route.fulfill({ status: 422, json: { code: 'invalid_input', message: '', fields } }),
    );
    await buttonOf(page, '追加を確定').click();
    const panel = panelOf(page);
    await expectErrors(panel, { 開始時刻: fields.startTime });
    await expect(panel.getByLabel('開始時刻')).toBeFocused();
    await fill(panel, { startTime: '13:30' });
    await expectErrors(panel, {});
  });

  test('確認から戻ると入力が残り、閉じると追加しない', async ({ page, db }) => {
    await page.goto('/maintenance');
    await proceed(page);
    await buttonOf(page, '戻る').click();
    const panel = panelOf(page);
    await expect(buttonOf(page, '確認へ進む')).toBeFocused();
    await expect(panel.getByLabel('部屋')).toHaveValue('D');
    await expect(panel.getByLabel('終了時刻')).toHaveValue('14:30');
    await expect(panel.getByLabel('理由')).toHaveValue('床の清掃');
    await buttonOf(page, '確認へ進む').click();
    await buttonOf(page, '閉じる').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(addButtonOf(page)).toBeFocused();
    expect(readMaintenances(db)).toEqual([ACTIVE]);
  });
});

for (const viewport of [DESKTOP, MOBILE]) {
  test(`T11 幅${viewport.width}pxで、整備を解除するとB室も空き、予約のあるD室には追加できない`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const confirmation = await startRelease(page);
    expect(await fieldsOf(confirmation)).toEqual([
      ['部屋', 'B室'],
      ['日時', '2027年1月16日（土）14:00 – 15:30'],
      ['理由', '機材点検'],
    ]);
    await buttonOf(page, '解除を確定').click();
    await expectNotice(page, RELEASED);
    await expect(page).toHaveURL('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect(entryOf(page, '機材点検')).toHaveCount(0);
    await expect(page.getByRole('main')).toBeFocused();

    const booking = await reservation.openPanel(page);
    await reservation.fill(booking, { startTime: '13:00', people: '6' });
    await reservation.expectRooms(booking, ['B室定員6名3,600円', 'D室定員10名5,400円']);
    await buttonOf(page, '閉じる').click();

    await page.getByRole('link', { name: '整備枠' }).click();
    await expect(page.getByText('この日の整備はありません')).toBeVisible();
    const panel = await openPanel(page);
    await fill(panel, { ...CLEANING, startTime: '14:30', endTime: '15:30' });
    await buttonOf(page, '確認へ進む').click();
    await expectErrors(panel, {
      部屋: 'D室は、15:00 – 18:00の灯台バンドと重なります。部屋か時刻を変えてください。',
    });
  });
}

test.describe('詳細と解除', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    for (const path of ['/', '/maintenance']) {
      test(`幅${viewport.width}pxの ${path} で押すと詳細が開き、閉じると押したところに戻る`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await entryOf(page, '機材点検').click();
        const detail = detailOf(page);
        await expect(detail.getByRole('button')).toHaveText(['閉じる', '解除']);
        expect(await fieldsOf(detail)).toEqual([
          ['部屋', 'B室'],
          ['日時', '2027年1月16日（土）14:00 – 15:30'],
          ['理由', '機材点検'],
        ]);
        await buttonOf(page, '閉じる').click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(entryOf(page, '機材点検')).toBeFocused();
      });
    }
  }

  test('確認で戻っても閉じても、解除しない', async ({ page, db }) => {
    await page.goto('/maintenance');
    await startRelease(page);
    const wayBack = [
      () => buttonOf(page, '戻る').click(),
      () => page.keyboard.press('Escape'),
      () => page.goBack(),
    ];
    for (const goBack of wayBack) {
      await goBack();
      await expect(detailOf(page)).toBeVisible();
      await expect(buttonOf(page, '解除')).toBeFocused();
      await buttonOf(page, '解除').click();
      await expect(releaseOf(page)).toBeVisible();
    }
    await buttonOf(page, '閉じる').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(itemsOf(page)).toHaveCount(1);
    expect(readMaintenances(db)).toEqual([ACTIVE]);
  });

  test('解除を確定すると、一覧から消える', async ({ page }) => {
    await page.goto('/maintenance');
    await startRelease(page);
    await buttonOf(page, '解除を確定').click();
    await expectNotice(page, RELEASED);
    await expect(page.getByText('この日の整備はありません')).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
  });

  test.describe('開始時刻の14:00', () => {
    test.use({ now: '2027-01-16T14:00:00' });

    test('解除のボタンの代わりに、理由を出す', async ({ page }) => {
      await page.goto('/');
      await entryOf(page, '機材点検').click();
      await expect(detailOf(page)).toContainText('開始時刻になったので、もう解除できません。');
      await expect(detailOf(page).getByRole('button')).toHaveText(['閉じる']);
    });
  });

  test('開いている間に開始時刻になると、ボタンが消え、フォーカスは「閉じる」に移る', async ({
    page,
  }) => {
    await stopTimers(page);
    const json = { now: '2027-01-16T13:59:30+09:00', fixed: false };
    await page.route('**/api/clock', (route) => route.fulfill({ json }));
    await page.goto('/');
    await entryOf(page, '機材点検').click();
    await buttonOf(page, '解除').focus();
    await page.clock.runFor(29_000);
    await expect(buttonOf(page, '解除')).toBeFocused();
    await page.clock.runFor(1_000);
    await expect(detailOf(page)).toContainText('開始時刻になったので');
    await expect(buttonOf(page, '解除')).toHaveCount(0);
    await expect(buttonOf(page, '閉じる')).toBeFocused();
  });
});

test.describe('競合', () => {
  test('T12 予約と整備を同じ枠に同時に確定すると、1件だけ成立し、再取得すると表示が一致する', async ({
    page,
    browser,
    baseURL,
    db,
  }) => {
    const context = await browser.newContext(baseURL ? { baseURL } : {});
    const other = await context.newPage();
    await page.goto('/');
    const booking = await reservation.openPanel(page);
    await reservation.fill(booking, reservation.YOKAZE);
    await buttonOf(page, '確認へ進む').click();
    await other.goto('/maintenance');
    await proceed(other);
    await Promise.all([
      buttonOf(page, '予約を確定').click(),
      buttonOf(other, '追加を確定').click(),
    ]);
    const isLost = async (current: Page) => {
      const succeeded = current.getByText(/^(R0008を登録|整備を追加)しました$/);
      await expect(alertOf(current).or(succeeded)).toBeVisible();
      return alertOf(current).isVisible();
    };
    const lost = await Promise.all([isLost(page), isLost(other)]);
    expect(lost.toSorted()).toEqual([false, true]);

    const [failed, name] = lost[0] ? [page, '床の清掃'] : [other, '夜風'];
    await expect(alertOf(failed)).toHaveText(CONFLICT);
    await refetchButtonOf(failed).click();
    if (failed === page) {
      await expect(booking.getByText('条件に合う空室がありません')).toBeVisible();
      await expect(booking.getByLabel('団体名')).toHaveValue('夜風');
    } else {
      await expectErrors(panelOf(other), {
        部屋: 'D室は、13:00 – 14:30の夜風と重なります。部屋か時刻を変えてください。',
      });
      await expect(panelOf(other).getByLabel('理由')).toHaveValue('床の清掃');
    }
    await expect(alertOf(failed)).toHaveCount(0);

    // どちらの画面の台帳にも、成立した1件だけが出る
    const occupied = db.prepare("SELECT count(*) FROM occupied_slots WHERE room = 'D'");
    expect(occupied.pluck().get()).toBe(2);
    for (const current of [page, other]) {
      await current.goto('/');
      const items = current.getByRole('list', { name: 'D室の予約と整備' }).getByRole('listitem');
      await expect(items).toHaveCount(2);
      await expect(items.first()).toContainText(name);
    }
    await context.close();
  });

  test('再取得に失敗したら案内を残し、読めたら重なる相手を示し、直して確定できる', async ({
    page,
    db,
  }) => {
    await page.goto('/maintenance');
    await proceed(page);
    insertReservation(db, { room: 'D', startTime: '14:00', endTime: '15:00', groupName: '夜風' });
    await buttonOf(page, '追加を確定').click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(buttonOf(page, '追加を確定')).toBeDisabled();

    await page.route('**/api/ledger?*', (route) => route.abort());
    const failed = page.waitForEvent('requestfailed');
    await refetchButtonOf(page).click();
    await failed;
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(buttonOf(page, '確認へ進む')).toBeDisabled();
    await page.unroute('**/api/ledger?*');
    await refetchButtonOf(page).click();
    await expectErrors(panelOf(page), {
      部屋: 'D室は、14:00 – 15:00の夜風と重なります。部屋か時刻を変えてください。',
    });
    await expect(alertOf(page)).toHaveCount(0);

    await fill(panelOf(page), { endTime: '14:00' });
    await buttonOf(page, '確認へ進む').click();
    await buttonOf(page, '追加を確定').click();
    await expectNotice(page, '整備を追加しましたD室1月16日（土）13:00 – 14:00');
  });

  test('ほかの画面で先に解除されていれば拒否し、再取得すると、解除済と分かる', async ({
    page,
    db,
  }) => {
    await page.goto('/maintenance');
    await startRelease(page);
    const other = await page.context().newPage();
    await other.goto('/');
    await startRelease(other);
    await buttonOf(other, '解除を確定').click();
    await expectNotice(other, RELEASED);

    // ウィンドウに戻って詳細が取り直されても、確かめ始めた内容のまま送り、気づかせる
    const reloaded = page.waitForResponse('**/api/maintenances/1');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await reloaded;
    await buttonOf(page, '解除を確定').click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await expect(buttonOf(page, '解除を確定')).toBeDisabled();
    await refetchButtonOf(page).click();
    await expect(detailOf(page)).toContainText('この整備は、もう解除されています。');
    await expect(buttonOf(page, '解除')).toHaveCount(0);
    await expect(buttonOf(page, '閉じる')).toBeFocused();
    await buttonOf(page, '閉じる').click();
    await expect(page.getByText('この日の整備はありません')).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    expect(readMaintenances(db)).toEqual([{ version: 2, releasedAt: '2027-01-16T12:15:00+09:00' }]);
  });
});

test.describe('結果が分からないとき', () => {
  test('T18 追加を再送しても1件のままで、状態を確かめると、追加できたことが分かる', async ({
    page,
    db,
  }) => {
    await page.goto('/maintenance');
    await proceed(page);
    await page.route('**/api/maintenances', loseResponse);
    await buttonOf(page, '追加を確定').click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await buttonOf(page, '追加を確定').click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await checkButtonOf(page).click();
    await expectNotice(page, ADDED);
    await expect(itemsOf(page)).toHaveCount(2);
    expect(readMaintenances(db)).toEqual([ACTIVE, ACTIVE]);
  });

  test('追加する内容を直してから分かったら、直す前の内容だったことを知らせる', async ({ page }) => {
    await page.goto('/maintenance');
    await proceed(page);
    await page.route('**/api/maintenances', loseResponse);
    await buttonOf(page, '追加を確定').click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await buttonOf(page, '戻る').click();
    await fill(panelOf(page), { reason: '照明の交換' });
    await checkButtonOf(page).click();
    await expectNotice(page, `${ADDED}${OUTDATED}`);
    await expect(itemsOf(page).first()).toContainText('床の清掃');
  });

  test('T18 解除を再送しても1回だけ反映し、状態を確かめると、解除できたことが分かる', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await startRelease(page);
    await page.route('**/api/maintenances/1/release', loseResponse);
    await buttonOf(page, '解除を確定').click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await buttonOf(page, '解除を確定').click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await checkButtonOf(page).click();
    await expectNotice(page, RELEASED);
    expect(readMaintenances(db)).toEqual([{ version: 2, releasedAt: '2027-01-16T12:15:00+09:00' }]);
  });
});

test('T15 幅360pxで、長い理由でも、一覧もパネルも横にはみ出さず、指で押せる', async ({
  page,
  db,
}) => {
  const reason = 'W'.repeat(40);
  insertMaintenance(db, { room: 'D', startTime: '13:00', endTime: '14:30', reason });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/maintenance');
  await expect(itemsOf(page)).toHaveCount(2);
  await expectNoHorizontalScroll(page, 360);
  await expectTouchable(entryOf(page, reason));
  await expectTouchable(addButtonOf(page));

  const panel = await openPanel(page);
  await fill(panel, { ...CLEANING, reason });
  await expect(panel.getByLabel('部屋')).toHaveAccessibleDescription(new RegExp(reason));
  await expectFits(panel);
  for (const name of ['部屋', '開始時刻', '終了時刻', '理由']) {
    await expectTouchable(panel.getByLabel(name));
  }
  await fill(panel, { startTime: '14:30', endTime: '15:00' });
  await buttonOf(page, '確認へ進む').click();
  await expect(confirmationOf(page)).toContainText(reason);
  await expectFits(confirmationOf(page));
  await buttonOf(page, '追加を確定').click();
  await expect(noticeOf(page)).toContainText('整備を追加しました');
  await expectNoHorizontalScroll(page, 360);

  await entryOf(page, reason).first().click();
  await expect(fieldOf(detailOf(page), '理由')).toHaveText(reason);
  await expectFits(detailOf(page));
  await expectTouchable(buttonOf(page, '解除'));
  await buttonOf(page, '解除').click();
  await expectFits(releaseOf(page));
  await expectTouchable(buttonOf(page, '解除を確定'));
});

test('キーボードだけで、整備の追加と解除ができる', async ({ page }) => {
  await stopTimers(page);
  await page.goto('/maintenance');
  const { keyboard } = page;
  await tabTo(addButtonOf(page));
  await keyboard.press('Enter');
  const panel = panelOf(page);
  for (const [label, value] of [
    ['部屋', 'D'],
    ['開始時刻', '13:00'],
    ['終了時刻', '14:30'],
  ] as const) {
    await tabTo(panel.getByLabel(label));
    await keyboard.type(value);
    await expect(panel.getByLabel(label)).toHaveValue(value);
  }
  await tabTo(panel.getByLabel('理由'));
  await keyboard.type('床の清掃');
  await tabTo(buttonOf(page, '確認へ進む'));
  await keyboard.press('Enter');
  await tabTo(buttonOf(page, '追加を確定'));
  await keyboard.press('Enter');
  await expectNotice(page, ADDED);

  // 確定した直後は、続けて押したEnterでパネルが開かないように、0.5秒待たせている
  await page.clock.runFor(500);
  await tabTo(entryOf(page, '床の清掃'));
  await keyboard.press('Enter');
  await tabTo(buttonOf(page, '解除'));
  await keyboard.press('Enter');
  await tabTo(buttonOf(page, '解除を確定'));
  await keyboard.press('Enter');
  await expectNotice(page, '整備を解除しましたD室1月16日（土）13:00 – 14:30');
});
