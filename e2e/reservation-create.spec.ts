import type { Locator, Page } from '@playwright/test';
import type { Database } from '../src/server/database.ts';
import { insertReservation } from '../tests/support/database.ts';
import { pauseAnimations, stopTimers } from './support/clock.ts';
import {
  alertOf,
  CONFLICT,
  checkButtonOf,
  holdResponse,
  loseResponse,
  NOT_APPLIED,
  noticeOf,
  OUTDATED,
  refetchButtonOf,
  UNKNOWN,
} from './support/confirmation.ts';
import { tabTo } from './support/keyboard.ts';
import { expectFits, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import {
  addButtonOf,
  expectConditions,
  expectRooms,
  fill,
  freeSlotOf,
  openPanel,
  panelOf,
  roomOf,
  YOKAZE,
} from './support/new-reservation.ts';
import { entryOf, fieldOf, openDetail } from './support/reservation-detail.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const confirmationOf = (page: Page) => page.getByRole('dialog', { name: '予約内容の確認' });
const submitOf = (page: Page) => confirmationOf(page).getByRole('button', { name: '予約を確定' });

/** 予約を追加するパネルに入力し、確認まで進む。 */
async function proceed(page: Page, input = YOKAZE): Promise<Locator> {
  const panel = await openPanel(page);
  await fill(panel, input);
  await panel.getByRole('button', { name: '確認へ進む' }).click();
  await expect(submitOf(page)).toBeVisible();
  return confirmationOf(page);
}

async function expectRegistered(page: Page, number = 'R0008', price = '5,400円'): Promise<void> {
  await expect(noticeOf(page)).toContainText(`${number}を登録しました`);
  await expect(noticeOf(page)).toContainText(price);
  await expect(noticeOf(page)).not.toContainText(OUTDATED);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** 予約と、作成の履歴の件数。 */
function countRows(db: Database): number[] {
  return ['reservations', "reservation_events WHERE type = 'created'"].map(
    (table) => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get() as number,
  );
}

test.describe('T03 予約の登録', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`T03 幅${viewport.width}pxで、確認して確定すると、対象日の台帳で番号と料金を知らせ、再起動しても残る`, async ({
      page,
      server,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/?date=2027-01-17');
      const memo = '椅子を2脚追加\n駐車場を使う';
      const confirmation = await proceed(page, { ...YOKAZE, date: '2027-01-16', memo });
      await expect(confirmation.getByRole('term')).toHaveText([
        '利用日時',
        '部屋',
        '人数',
        '団体名',
        'メモ',
        '料金',
      ]);
      await expect(confirmation.getByRole('definition')).toHaveText([
        '2027年1月16日（土）13:00 – 14:30',
        'D室',
        '6人',
        '夜風',
        memo,
        '5,400円',
      ]);
      await submitOf(page).click();
      await expectRegistered(page);
      await expect(noticeOf(page)).toContainText('1月16日（土）13:00 – 14:30');
      await expect(page).toHaveURL('/');
      await expect(page.getByText('予約 8 件')).toBeVisible();

      await server.restart();
      await page.reload();
      await expect(page.getByText('予約 8 件')).toBeVisible();
      const entry = page.getByRole('main').getByRole('button', { name: '夜風' });
      await expect(entry).toHaveCount(1);
      await entry.click();
      const detail = page.getByRole('dialog', { name: '予約の詳細' });
      await expect(detail.getByText('R0008')).toBeVisible();
      await expect(detail.getByRole('listitem')).toHaveText([/^1月16日（土）12:15\s*作成$/]);
      await detail.getByRole('button', { name: '閉じる' }).click();

      const panel = await openPanel(page);
      await fill(panel, { startTime: '13:00', people: '6' });
      await expect(panel.getByText('条件に合う空室がありません')).toBeVisible();
    });
  }

  test('ほかの日を予約すると、その日の台帳に移る', async ({ page }) => {
    await page.goto('/');
    await proceed(page, { date: '2027-02-15', duration: '60', room: 'A', groupName: '夜風' });
    await submitOf(page).click();
    await expectRegistered(page, 'R0008', '2,000円');
    await expect(page).toHaveURL('/?date=2027-02-15');
    await expect(page.getByText('予約 1 件')).toBeVisible();
    // 登録に使った画面には、「戻る」で戻れない
    await page.goBack();
    await expect(page).not.toHaveURL('/?date=2027-02-15');
  });

  test('知らせは、閉じるか、日付を変えると消える', async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await submitOf(page).click();
    await expectRegistered(page);
    const close = page.getByRole('main').getByRole('button', { name: '閉じる' });
    await expectTouchable(close);
    await close.click();
    await expect(noticeOf(page)).toBeEmpty();
    await expect(page.getByRole('main')).toBeFocused();

    await proceed(page, { ...YOKAZE, startTime: '16:00', people: '4', room: 'B' });
    await submitOf(page).click();
    await expectRegistered(page, 'R0009', '3,600円');
    await page.getByRole('button', { name: '翌日' }).click();
    await expect(noticeOf(page)).toBeEmpty();
    await page.getByRole('button', { name: '前日' }).click();
    await expect(page.getByText('予約 9 件')).toBeVisible();
    await expect(noticeOf(page)).toBeEmpty();
  });

  test('知らせは、次のパネルを開くと消え、登録せずに閉じても戻らない', async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await submitOf(page).click();
    await expectRegistered(page);
    const panel = await openPanel(page);
    await panel.getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(noticeOf(page)).toBeEmpty();
  });

  test('予約がない日のボタンから登録すると、ボタンは消え、本文の先頭に戻る', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/?date=2027-02-15');
    const button = page.getByRole('button', { name: '予約を追加' });
    await expect(button).toHaveCount(2);
    await button.last().click();
    const panel = panelOf(page);
    await fill(panel, { room: 'A', groupName: '夜風' });
    await panel.getByRole('button', { name: '確認へ進む' }).click();
    await submitOf(page).click();
    await expectRegistered(page, 'R0008', '3,000円');
    await expect(button).toHaveCount(1);
    await expect(page.getByRole('main')).toBeFocused();
  });
});

test('T04 空きマスから、前後の枠に接するB室13:00の60分を登録できる', async ({ page }) => {
  await page.goto('/');
  await freeSlotOf(page, 'B', '13:00').click();
  const panel = panelOf(page);
  await expectConditions(panel, { startTime: '13:00', duration: '90' });
  // 90分では14:00の整備に重なるので、押したB室は選べない
  await expect(panel.getByRole('status')).toHaveText(
    '1月16日（土）13:00 – 14:30空き 1 室B室は、この条件では選べません',
  );
  await expect(panel.getByRole('radio', { checked: true })).toHaveCount(0);
  await fill(panel, { duration: '60' });
  await expect(panel.getByText('選べません')).toHaveCount(0);
  await fill(panel, { room: 'B', groupName: '夜風' });
  await panel.getByRole('button', { name: '確認へ進む' }).click();
  await submitOf(page).click();
  await expectRegistered(page, 'R0008', '2,400円');
  // 押した空きマスはなくなったので、本文の先頭に戻る
  await expect(freeSlotOf(page, 'B', '13:00')).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
});

test.describe('入力の検査', () => {
  test('空のまま進むと、部屋と団体名の理由を出し、ほかの入力は残す', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '13:00', people: '6', memo: '椅子を2脚' });
    await expectRooms(panel, ['D室定員10名5,400円']);
    // 進もうとするまでは、まだ入れていない欄を誤りとして扱わない
    await expect(panel.locator('[aria-describedby]')).toHaveCount(0);

    await panel.getByRole('button', { name: '確認へ進む' }).click();
    const rooms = panel.getByRole('group', { name: '部屋' });
    await expect(rooms).toHaveAccessibleDescription('部屋を選んでください。');
    await expect(rooms).toBeFocused();
    const groupName = panel.getByLabel('団体名');
    await expect(groupName).toHaveAccessibleDescription('団体名を入力してください。');
    await expectConditions(panel, { startTime: '13:00', people: '6' });
    await expect(panel.getByLabel('メモ')).toHaveValue('椅子を2脚');

    await roomOf(panel, 'D').check();
    await panel.getByRole('button', { name: '確認へ進む' }).click();
    await expect(groupName).toBeFocused();
    await groupName.fill('夜風');
    await expect(panel.locator('[aria-describedby]')).toHaveCount(0);
    await groupName.press('Enter');
    await expect(submitOf(page)).toBeVisible();
  });

  test('団体名とメモの理由は、直すとすぐに消える', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, YOKAZE);
    const groupName = panel.getByLabel('団体名');
    const memo = panel.getByLabel('メモ');
    for (const { control, value, reason } of [
      { control: groupName, value: '　　', reason: /^団体名を入力/ },
      { control: groupName, value: '夜'.repeat(41), reason: /^団体名は40文字まで.*41文字/ },
      { control: groupName, value: '🎸'.repeat(41), reason: /^団体名は40文字まで.*41文字/ },
      { control: groupName, value: '夜\u2028風', reason: /改行/ },
      { control: memo, value: '夜'.repeat(201), reason: /^メモは200文字まで.*201文字/ },
    ]) {
      const previous = await control.inputValue();
      await control.fill(value);
      await panel.getByRole('button', { name: '確認へ進む' }).click();
      await expect(control).toHaveAccessibleDescription(reason);
      await expect(control).toBeFocused();
      await expect(panel.locator('[aria-describedby]')).toHaveCount(1);
      await control.fill(previous);
      await expect(panel.locator('[aria-describedby]')).toHaveCount(0);
    }
  });

  test('前後の空白を除いた40文字の絵文字と、200文字のメモを登録できる', async ({ page, db }) => {
    await page.goto('/');
    const groupName = '🎸'.repeat(40);
    await proceed(page, {
      ...YOKAZE,
      groupName: `　${groupName} `,
      memo: `${'夜'.repeat(200)}\n`,
    });
    await submitOf(page).click();
    await expectRegistered(page);
    const saved = db.prepare('SELECT group_name, memo FROM reservations WHERE id = 8').get();
    expect(saved).toEqual({ group_name: groupName, memo: '夜'.repeat(200) });
  });

  test.describe('確定するまでに開始時刻を過ぎたとき', () => {
    test('入力に戻して、サーバーが見つけた理由を欄に出す', async ({ page, db }) => {
      await page.goto('/');
      await proceed(page, { ...YOKAZE, startTime: '12:30' });
      await page.route('**/api/reservations', (route) =>
        route.fulfill({
          status: 422,
          json: { code: 'invalid_input', message: '', fields: { startTime: 'もう過ぎています。' } },
        }),
      );
      await submitOf(page).click();
      const panel = panelOf(page);
      const startTime = panel.getByLabel('開始時刻');
      await expect(startTime).toHaveAccessibleDescription('もう過ぎています。');
      await expect(startTime).toBeFocused();
      await expect(panel.getByLabel('団体名')).toHaveValue('夜風');
      // 直すまでは、確認に進めない
      await panel.getByRole('button', { name: '確認へ進む' }).click();
      await expect(startTime).toBeFocused();

      await page.unroute('**/api/reservations');
      await fill(panel, { startTime: '13:00', room: 'D' });
      await expect(panel.locator('[aria-describedby]')).toHaveCount(0);
      await panel.getByRole('button', { name: '確認へ進む' }).click();
      await submitOf(page).click();
      await expectRegistered(page);
      expect(countRows(db)).toEqual([8, 8]);
    });
  });
});

test.describe('入力と確認の行き来', () => {
  const wayBack: Record<string, (page: Page) => Promise<unknown>> = {
    '「戻る」のボタン': (page) =>
      confirmationOf(page).getByRole('button', { name: '戻る' }).click(),
    'ブラウザの「戻る」': (page) => page.goBack(),
    Esc: (page) => page.keyboard.press('Escape'),
  };
  for (const [name, goBack] of Object.entries(wayBack)) {
    test(`${name}で、入力を残したまま前の画面に戻る`, async ({ page }) => {
      await page.goto('/');
      await proceed(page, { ...YOKAZE, memo: '椅子を2脚' });
      await goBack(page);
      const panel = panelOf(page);
      await expect(panel.getByRole('button', { name: '確認へ進む' })).toBeFocused();
      await expectConditions(panel, { startTime: '13:00', duration: '90', people: '6' });
      await expect(roomOf(panel, 'D')).toBeChecked();
      await expect(panel.getByLabel('団体名')).toHaveValue('夜風');
      await expect(panel.getByLabel('メモ')).toHaveValue('椅子を2脚');

      // もう一度戻ると、台帳に戻る
      await page.goBack();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(addButtonOf(page)).toBeFocused();
      await expect(page).toHaveURL('/');
    });
  }

  test('Escを続けて2回押すと台帳に戻り、もう一度開ける', async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(addButtonOf(page)).toBeFocused();
    await openPanel(page);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('確認で閉じると、登録せずに台帳に戻る', async ({ page, db }) => {
    await page.goto('/');
    const confirmation = await proceed(page);
    await confirmation.getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await expect(addButtonOf(page)).toBeFocused();
    expect(countRows(db)).toEqual([7, 7]);
    // 前の入力は引き継がない
    await expect((await openPanel(page)).getByLabel('団体名')).toHaveValue('');
  });

  test('条件を変えて検索し直しても、団体名とメモは残る', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, { ...YOKAZE, memo: '椅子を2脚' });
    await fill(panel, { startTime: '15:30', duration: '60', people: '2', date: '2027-01-20' });
    await expect(panel.getByRole('radio')).toHaveCount(4);
    await expect(panel.getByLabel('団体名')).toHaveValue('夜風');
    await expect(panel.getByLabel('メモ')).toHaveValue('椅子を2脚');
  });

  test('確認で再読込すると、入力の画面から始める', async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await page.reload();
    const panel = panelOf(page);
    await expect(panel.getByLabel('団体名')).toHaveValue('');
    await panel.getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('予約 7 件')).toBeVisible();
  });

  test('ブラウザの「進む」では、確認に移らない', async ({ page }) => {
    await page.goto('/');
    await proceed(page);
    await page.goBack();
    const panel = panelOf(page);
    await panel.getByLabel('団体名').fill('');
    await page.goForward();
    await expect(panel.getByLabel('団体名')).toHaveValue('');
    await expect(confirmationOf(page)).toHaveCount(0);
    await panel.getByRole('button', { name: '閉じる' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test.describe('続けて2回押したとき', () => {
    test('確かめる前に確定しない', async ({ page, db }) => {
      await page.goto('/');
      const panel = await openPanel(page);
      await fill(panel, YOKAZE);
      const { resume } = await pauseAnimations(page);
      await panel.getByRole('button', { name: '確認へ進む' }).click();
      await submitOf(page).click({ force: true });
      await page.evaluate(() => fetch('/api/clock').then((response) => response.text()));
      expect(countRows(db)).toEqual([7, 7]);
      await resume();
      await submitOf(page).click();
      await expectRegistered(page);
    });

    test('登録したあとの台帳を押さない', async ({ page }) => {
      await page.goto('/');
      await proceed(page);
      // 確認の画面のほうは、押せるようになるまで待つ
      await submitOf(page).click({ trial: true });
      const { resume } = await pauseAnimations(page);
      await submitOf(page).click();
      await expectRegistered(page);
      const slot = freeSlotOf(page, 'C', '15:00');
      await slot.click({ force: true });
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await resume();
      await slot.click();
      await expect(panelOf(page)).toBeVisible();
    });

    test('Enterで登録したあとの2回目のEnterで、次のパネルを開かない', async ({ page }) => {
      await stopTimers(page);
      await page.goto('/');
      await proceed(page);
      await submitOf(page).press('Enter');
      await expectRegistered(page);
      await expect(addButtonOf(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expectRegistered(page);
      await page.clock.runFor(500);
      await page.keyboard.press('Enter');
      await expect(panelOf(page)).toBeVisible();
    });
  });
});

test.describe('競合', () => {
  test('T12 2つのブラウザで同時に確定すると、1件だけ成立し、再取得すると表示が一致する', async ({
    page,
    browser,
    baseURL,
    db,
  }) => {
    const context = await browser.newContext(baseURL ? { baseURL } : {});
    const other = await context.newPage();
    const pages = [page, other];
    for (const [index, current] of pages.entries()) {
      await current.goto('/');
      await proceed(current, { ...YOKAZE, groupName: `団体${index}`, memo: `メモ${index}` });
    }
    await Promise.all(pages.map((current) => submitOf(current).click()));
    const lost = await Promise.all(
      pages.map(async (current) => {
        await expect(alertOf(current).or(current.getByText('R0008を登録しました'))).toBeVisible();
        return alertOf(current).isVisible();
      }),
    );
    expect(lost.toSorted()).toEqual([false, true]);
    expect(countRows(db)).toEqual([8, 8]);
    const loser = lost.indexOf(true);
    const [failed, succeeded] = loser === 0 ? [page, other] : [other, page];

    await expect(alertOf(failed)).toHaveText(CONFLICT);
    await expect(submitOf(failed)).toBeDisabled();
    await refetchButtonOf(failed).click();
    const panel = panelOf(failed);
    await expect(panel.getByRole('status')).toHaveText(
      '1月16日（土）13:00 – 14:30条件に合う空室がありません',
    );
    await expect(panel.getByRole('group', { name: '部屋' })).toBeFocused();
    await expectConditions(panel, { startTime: '13:00', people: '6' });
    await expect(panel.getByLabel('団体名')).toHaveValue(`団体${loser}`);
    await expect(panel.getByLabel('メモ')).toHaveValue(`メモ${loser}`);

    await panel.getByRole('button', { name: '閉じる' }).click();
    const namesOf = (current: Page) =>
      current.getByRole('main').getByRole('listitem').allTextContents();
    await expect(failed.getByText('予約 8 件')).toBeVisible();
    expect(await namesOf(failed)).toEqual(await namesOf(succeeded));
    await context.close();
  });

  test('競合したあとに「戻る」を押しても、候補を取り直す', async ({ page, db }) => {
    await page.goto('/?date=2027-01-20');
    await proceed(page, { startTime: '13:00', room: 'A', groupName: '夜風' });
    insertReservation(db, { room: 'A', date: '2027-01-20', startTime: '14:00', endTime: '15:00' });
    // ほかのウィンドウから戻って空室を取り直しても、確認している内容は変えない
    const searched = page.waitForResponse('**/api/availability?*');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await searched;
    await expect(confirmationOf(page).getByRole('definition').nth(1)).toHaveText('A室');
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(CONFLICT);
    await confirmationOf(page).getByRole('button', { name: '戻る' }).click();
    const panel = panelOf(page);
    await expect(panel.getByRole('status')).toContainText('A室は、この条件では選べません');
    await fill(panel, { room: 'B' });
    await panel.getByRole('button', { name: '確認へ進む' }).click();
    await expect(alertOf(page)).toHaveCount(0);
    await submitOf(page).click();
    await expectRegistered(page, 'R0009', '3,600円');
  });
});

test.describe('結果が分からないとき', () => {
  test('T18 応答だけが失われたあと、状態を確認すると、登録できたことが分かる', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations', loseResponse);
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    expect(countRows(db)).toEqual([8, 8]);
    await checkButtonOf(page).click();
    await expectRegistered(page);
    await expect(page.getByText('予約 8 件')).toBeVisible();
    expect(countRows(db)).toEqual([8, 8]);
  });

  test('T18 応答だけが失われたあと、もう一度確定しても、二重に登録しない', async ({ page, db }) => {
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations', loseResponse, { times: 1 });
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await submitOf(page).click();
    await expectRegistered(page);
    expect(countRows(db)).toEqual([8, 8]);
  });

  test('内容を直して送り直しても、先に登録されていた内容を知らせ、2件にしない', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations', loseResponse, { times: 1 });
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await page.goBack();
    // 結果が分かるまでは、入力の画面でも案内を続ける
    const panel = panelOf(page);
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await fill(panel, { groupName: '朝霧' });
    await panel.getByRole('button', { name: '確認へ進む' }).click();
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await checkButtonOf(page).click();
    await expect(noticeOf(page)).toHaveText(
      `R0008を登録しました料金 5,400円D室1月16日（土）13:00 – 14:30${OUTDATED}`,
    );
    await expect(page.getByRole('main').getByRole('button', { name: '夜風' })).toBeVisible();
    expect(countRows(db)).toEqual([8, 8]);
  });

  test('状態を確かめている間は、案内とフォーカスを残し、確定させない', async ({ page }) => {
    await page.goto('/');
    const confirmation = await proceed(page);
    await page.route('**/api/reservations', loseResponse);
    await submitOf(page).click();
    const { release } = await holdResponse(page, '**/api/operations/*');
    await checkButtonOf(page).click();
    await expect(confirmation.getByRole('button', { name: '確認しています…' })).toBeFocused();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await expect(submitOf(page)).toBeDisabled();
    release();
    await expectRegistered(page);
  });

  test('状態を確かめている間に入力を直しても、直す前の内容だったことを知らせる', async ({
    page,
  }) => {
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations', loseResponse);
    await submitOf(page).click();
    await confirmationOf(page).getByRole('button', { name: '戻る' }).click();
    const { release } = await holdResponse(page, '**/api/operations/*');
    await checkButtonOf(page).click();
    await fill(panelOf(page), { groupName: '朝霧' });
    release();
    await expect(noticeOf(page)).toHaveText(new RegExp(`^R0008を登録しました.*${OUTDATED}$`));
  });

  test('届いていなければ、まだ登録されていないことを知らせ、もう一度確定できる', async ({
    page,
    db,
  }) => {
    await page.goto('/');
    const confirmation = await proceed(page);
    await page.route('**/api/reservations', (route) => route.abort());
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    // 確認にも失敗したら、同じ案内のまま、もう一度試せる
    await page.route('**/api/operations/*', (route) => route.abort());
    await checkButtonOf(page).click();
    await expect(checkButtonOf(page)).toBeEnabled();
    await expect(checkButtonOf(page)).toBeFocused();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
    await page.unroute('**/api/operations/*');
    await checkButtonOf(page).click();
    await expect(alertOf(page)).toHaveText(NOT_APPLIED);
    expect(countRows(db)).toEqual([7, 7]);

    await expect(confirmation.getByText('夜風')).toBeVisible();
    await page.unroute('**/api/reservations');
    await submitOf(page).click();
    await expectRegistered(page);
    expect(countRows(db)).toEqual([8, 8]);
  });

  test('10秒待っても返らないときと、サーバーで問題が起きたときも、同じ案内を出す', async ({
    page,
  }) => {
    await stopTimers(page);
    await page.goto('/');
    await proceed(page);
    await page.route('**/api/reservations', () => {}, { times: 1 });
    const sent = page.waitForRequest('**/api/reservations');
    await submitOf(page).click();
    await sent;
    await page.clock.runFor(9_900);
    await expect(alertOf(page)).toHaveCount(0);
    await page.clock.runFor(100);
    await expect(alertOf(page)).toHaveText(UNKNOWN);

    await page.route('**/api/reservations', (route) =>
      route.fulfill({ status: 500, json: { code: 'server_error', message: '' } }),
    );
    await submitOf(page).click();
    await expect(alertOf(page)).toHaveText(UNKNOWN);
  });
});

test('応答を待つ間は、確定も、閉じることも、戻ることもできない', async ({ page, db }) => {
  await page.goto('/');
  const confirmation = await proceed(page);
  let respond = () => {};
  const waiting = new Promise<void>((resolve) => {
    respond = resolve;
  });
  let count = 0;
  await page.route('**/api/reservations', async (route) => {
    count += 1;
    await waiting;
    await route.continue();
  });
  await submitOf(page).click();
  const submit = confirmation.getByRole('button', { name: '確定しています…' });
  await expect(submit).toBeDisabled();
  await expect(submit).toBeFocused();
  await submit.click({ force: true });
  await page.keyboard.press('Enter');
  await expect(confirmation.getByRole('button', { name: '戻る' })).toBeDisabled();
  await expect(confirmation.getByRole('button', { name: '閉じる' })).toBeDisabled();
  // 続けて押すと、ブラウザは止めさせずに閉じる
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();
  await page.evaluate(() => window.history.back());
  await expect(confirmation).toBeVisible();

  respond();
  await expectRegistered(page);
  await expect(page).toHaveURL('/');
  expect(count).toBe(1);
  expect(countRows(db)).toEqual([8, 8]);
});

test('T15 幅360pxで、40文字の団体名を登録しても横にはみ出さず、詳細で全文を読め、閉じると元の項目に戻る', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const groupName = 'ながいなまえのがくだん'.repeat(4).slice(0, 40);
  const panel = await openPanel(page);
  await fill(panel, { ...YOKAZE, groupName, memo: 'https://example.com/'.repeat(8) });
  await expectNoHorizontalScroll(page, 360);
  await expectFits(panel);
  await expectTouchable(panel.getByRole('button', { name: '確認へ進む' }));
  await panel.getByRole('button', { name: '確認へ進む' }).click();
  await expect(confirmationOf(page).getByText(groupName)).toBeVisible();
  await expectFits(confirmationOf(page));
  await expectTouchable(submitOf(page));
  await expectTouchable(confirmationOf(page).getByRole('button', { name: '戻る' }));
  await submitOf(page).click();
  await expectRegistered(page);
  await expect(page.getByRole('main').getByText(groupName)).toBeVisible();
  await expectNoHorizontalScroll(page, 360);

  const detail = await openDetail(page, groupName);
  await expect(fieldOf(detail, '団体名')).toHaveText(groupName);
  await expectFits(detail);
  await detail.getByRole('button', { name: '閉じる' }).click();
  await expect(detail).toHaveCount(0);
  await expect(entryOf(page, groupName)).toBeFocused();
});

test('キーボードだけで、予約の追加から確定まで進められる', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('予約 7 件')).toBeVisible();
  const { keyboard } = page;
  await tabTo(addButtonOf(page));
  await keyboard.press('Enter');
  const panel = panelOf(page);
  await tabTo(panel.getByLabel('開始時刻'));
  await keyboard.type('13');
  await tabTo(panel.getByLabel('人数'));
  await keyboard.type('6');
  await expectRooms(panel, ['D室定員10名5,400円']);
  await tabTo(roomOf(panel, 'D'));
  await keyboard.press('Space');
  await tabTo(panel.getByLabel('団体名'));
  await keyboard.type('夜風');
  await tabTo(panel.getByLabel('メモ'));
  await keyboard.type('椅子を2脚');
  await tabTo(panel.getByRole('button', { name: '確認へ進む' }));
  await keyboard.press('Enter');
  await expect(confirmationOf(page).getByText('この内容でよければ')).toBeFocused();
  await tabTo(submitOf(page));
  await keyboard.press('Enter');
  await expectRegistered(page);
  await expect(addButtonOf(page)).toBeFocused();
});
