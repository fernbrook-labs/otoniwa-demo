import type { Locator, Page } from '@playwright/test';
import { insertEvent, insertReservation } from '../tests/support/database.ts';
import { boxOf, expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

const panelOf = (page: Page) => page.getByRole('dialog', { name: '予約の詳細' });
const closeButtonOf = (page: Page) => panelOf(page).getByRole('button', { name: '閉じる' });
const historyOf = (page: Page) => panelOf(page).getByRole('list', { name: '操作履歴' });

/** 台帳にある、その団体の予約。 */
function entryOf(page: Page, groupName: string): Locator {
  return page.getByRole('main').getByRole('button', { name: groupName });
}

/** 台帳の予約を押して、詳細を開く。 */
async function openDetail(page: Page, groupName: string): Promise<Locator> {
  await entryOf(page, groupName).click();
  const panel = panelOf(page);
  await expect(panel.getByRole('heading', { name: '操作履歴' })).toBeVisible();
  return panel;
}

/** 詳細の項目を、上から順に並べたもの。 */
async function fieldsOf(panel: Locator): Promise<string[][]> {
  const names = await panel.getByRole('term').allTextContents();
  const values = await panel.getByRole('definition').allTextContents();
  expect(values).toHaveLength(names.length);
  return names.map((name, index) => [name, values[index] ?? '']);
}

function fieldOf(panel: Locator, name: string): Locator {
  return panel.getByRole('term').filter({ hasText: name }).locator('+ dd');
}

for (const viewport of [DESKTOP, MOBILE]) {
  test(`幅${viewport.width}pxで、精算済の予約の内容と操作履歴を表示する`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const panel = await openDetail(page, '水色楽団');
    expect(await fieldsOf(panel)).toEqual([
      ['予約番号', 'R0001'],
      ['状態', '精算済'],
      ['利用日時', '2027年1月16日（土）10:00 – 11:30'],
      ['部屋', 'A室'],
      ['団体名', '水色楽団'],
      ['人数', '3人'],
      ['メモ', 'なし'],
      ['料金', '3,000円'],
      ['支払方法', '現金'],
      ['精算日時', '2027年1月16日（土）11:30'],
    ]);
    await expect(historyOf(page).getByRole('listitem')).toHaveText([
      /^1月15日（金）12:00\s*作成$/,
      /^1月16日（土）10:00\s*入室$/,
      /^1月16日（土）11:30\s*精算\s*現金 3,000円$/,
    ]);
  });
}

for (const { groupName, status, events } of [
  { groupName: '南風トリオ', status: '予約済', events: 1 },
  { groupName: '月曜クラブ', status: '利用中', events: 2 },
]) {
  test(`${status}の予約には、精算とキャンセルの欄を出さない`, async ({ page }) => {
    await page.goto('/');
    const panel = await openDetail(page, groupName);
    await expect(fieldOf(panel, '状態')).toHaveText(status);
    await expect(panel.getByRole('term')).toHaveText([
      '予約番号',
      '状態',
      '利用日時',
      '部屋',
      '団体名',
      '人数',
      'メモ',
      '料金',
    ]);
    await expect(historyOf(page).getByRole('listitem')).toHaveCount(events);
  });
}

test('台帳を開いたあとにキャンセルされた予約は、理由を表示する', async ({ page, db }) => {
  await page.goto('/');
  await expect(entryOf(page, '南風トリオ')).toBeVisible();
  db.prepare('UPDATE reservations SET status = ?, cancel_reason = ? WHERE id = 3').run(
    'cancelled',
    '日程変更\n来週に延期',
  );
  const panel = await openDetail(page, '南風トリオ');
  await expect(fieldOf(panel, '状態')).toHaveText('キャンセル');
  expect(await fieldOf(panel, 'キャンセルの理由').innerText()).toBe('日程変更\n来週に延期');
  await expect(panel.getByRole('term')).toHaveCount(9);
});

for (const width of [360, 1440]) {
  test(`幅${width}pxで、長い団体名と改行のあるメモの全文を読める`, async ({ page, db }) => {
    const groupName = 'LongBandNameWithoutAnySpacesInIt12345678';
    expect(groupName).toHaveLength(40);
    const memo = ['譜面台を4台', 'x'.repeat(60), '入口は裏口を使う'].join('\n').padEnd(200, '長');
    const id = insertReservation(db, { room: 'D', groupName, memo });
    insertEvent(db, id, { type: 'created', occurredAt: '2027-01-15T12:00:00+09:00' });
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/');
    const panel = await openDetail(page, groupName);

    for (const [name, text] of [
      ['団体名', groupName],
      ['メモ', memo],
    ] as const) {
      const field = fieldOf(panel, name);
      expect(await field.innerText()).toBe(text);
      const { left, right } = await textRangeOf(field);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width);
    }
    const { clientWidth, scrollWidth } = await panel.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

    // いちばん下まで送っても、「閉じる」は押せる場所に残る
    await historyOf(page).evaluate((element) => element.scrollIntoView({ block: 'end' }));
    await expect(historyOf(page)).toBeInViewport({ ratio: 1 });
    await closeButtonOf(page).click();
    await expect(panel).toHaveCount(0);
  });
}

/** 文字が占める範囲の、左右の端。 */
function textRangeOf(locator: Locator) {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { left, right } = range.getBoundingClientRect();
    return { left, right };
  });
}

test.describe('フォーカス', () => {
  // 「予約を追加」から数える。PCは室ごと、スマートフォンは開始時刻の順
  for (const { viewport, tabs, groupName } of [
    { viewport: DESKTOP, tabs: 3, groupName: '南風トリオ' },
    { viewport: MOBILE, tabs: 2, groupName: '朝凪' },
  ]) {
    test(`幅${viewport.width}pxで、キーボードだけで開いて閉じられる`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      const entry = entryOf(page, groupName);
      await expect(entry).toBeVisible();
      await page.getByRole('button', { name: '予約を追加' }).focus();
      for (let count = 0; count < tabs; count += 1) await page.keyboard.press('Tab');
      await expect(entry).toBeFocused();
      const outlined = viewport === DESKTOP ? entry.locator('> span') : entry;
      await expect(outlined).toHaveCSS('outline-style', 'solid');
      await expect(outlined).toHaveCSS('outline-width', '3px');

      await page.keyboard.press('Enter');
      await expect(closeButtonOf(page)).toBeFocused();
      for (const key of ['Tab', 'Shift+Tab']) {
        let returned = 0;
        for (let count = 0; count < 10; count += 1) {
          await page.keyboard.press(key);
          expect(await isFocusBehind(page)).toBe(false);
          if (await closeButtonOf(page).evaluate(isFocused)) returned += 1;
        }
        // 端まで進むと、ブラウザ自体の部品をはさんで、パネルの中に戻る
        expect(returned).toBeGreaterThan(0);
      }

      await page.keyboard.press('Escape');
      await expect(panelOf(page)).toHaveCount(0);
      await expect(entry).toBeFocused();
    });
  }

  test('開いたまま再読込しても残り、閉じると開いた予約に戻る', async ({ page }) => {
    await page.goto('/');
    await openDetail(page, 'ソラマメ');
    await page.reload();
    await expect(fieldOf(panelOf(page), '予約番号')).toHaveText('R0006');
    await expect(page.getByText('予約 7 件')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    await expect(entryOf(page, 'ソラマメ')).toBeFocused();
  });

  test('開いている間に画面の幅が変わっても、開いた予約に戻る', async ({ page }) => {
    await page.goto('/');
    await openDetail(page, 'ソラマメ');
    await page.setViewportSize(MOBILE);
    await expect(page.getByRole('list', { name: '予約と整備', exact: true })).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(panelOf(page)).toHaveCount(0);
    await expect(entryOf(page, 'ソラマメ')).toBeFocused();
  });
});

test('閉じると台帳を取り直し、開いている間のほかの端末の操作を反映する', async ({ page, db }) => {
  await page.goto('/');
  const panel = await openDetail(page, 'ソラマメ');
  insertReservation(db, { room: 'D', startTime: '13:00', endTime: '14:30', groupName: '夜風' });
  await panel.getByRole('button', { name: '閉じる' }).click();
  await expect(page.getByText('予約 8 件')).toBeVisible();
  await expect(entryOf(page, '夜風')).toBeVisible();
  await expect(entryOf(page, 'ソラマメ')).toBeFocused();
});

test('開いている間に台帳から消えた予約は、閉じると画面の先頭に戻る', async ({ page, db }) => {
  await page.goto('/');
  await openDetail(page, '南風トリオ');
  db.prepare(
    "UPDATE reservations SET status = 'cancelled', cancel_reason = '日程変更' WHERE id = 3",
  ).run();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(entryOf(page, '南風トリオ')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panelOf(page)).toHaveCount(0);
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: '前日' })).toBeFocused();
});

const isFocused = (element: Element) => element === document.activeElement;

/** フォーカスが、パネルの後ろの部品にあるか。 */
function isFocusBehind(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const { activeElement, body } = document;
    return activeElement !== body && !activeElement?.closest('dialog');
  });
}

test.describe('ブラウザの履歴', () => {
  test('「戻る」でパネルだけを閉じ、もう一度押すと前の画面に戻る', async ({ page, db }) => {
    insertReservation(db, { date: '2027-01-17', groupName: '翌日の楽団' });
    await page.goto('/search');
    await page.getByRole('link', { name: '予約台帳' }).click();
    await page.getByRole('button', { name: '翌日', exact: true }).click();
    const url = page.url();
    const panel = await openDetail(page, '翌日の楽団');
    await expect(page).toHaveURL(url);

    await page.goBack();
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('2027年1月17日（日）');
    await expect(entryOf(page, '翌日の楽団')).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL('/search');
  });

  for (const { name, close } of [
    { name: '「閉じる」', close: (page: Page) => closeButtonOf(page).click() },
    { name: 'Esc', close: (page: Page) => page.keyboard.press('Escape') },
  ]) {
    test(`${name}で閉じたあとの「戻る」では、パネルは開き直さない`, async ({ page }) => {
      await page.goto('/search');
      await page.getByRole('link', { name: '予約台帳' }).click();
      const panel = await openDetail(page, '水色楽団');
      await close(page);
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL('/');
      await expect(entryOf(page, '水色楽団')).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL('/search');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }

  test('戻る先の履歴がなくても閉じられる', async ({ page }) => {
    await page.goto('/');
    const popup = page.waitForEvent('popup');
    await page.evaluate(() => window.open('/', '_blank', 'noopener'));
    const alone = await popup;
    await expect(entryOf(alone, '南風トリオ')).toBeVisible();
    // 閲覧履歴を消したあとと同じように、パネルを開いた履歴だけを残す
    await alone.evaluate(() => {
      const panel = { name: 'reservation', number: 'R0003' };
      window.history.replaceState({ panel, openerId: 'R0003' }, '');
    });
    await alone.reload();
    await expect(fieldOf(panelOf(alone), '予約番号')).toHaveText('R0003');
    expect(await alone.evaluate(() => window.history.length)).toBe(1);

    await alone.keyboard.press('Escape');
    await expect(panelOf(alone)).toHaveCount(0);
    await expect(entryOf(alone, '南風トリオ')).toBeFocused();
    // 閉じたあとは、いつもどおり開いて閉じられる
    await openDetail(alone, 'ソラマメ');
    await alone.keyboard.press('Escape');
    await expect(panelOf(alone)).toHaveCount(0);
    await expect(entryOf(alone, 'ソラマメ')).toBeFocused();
  });

  test('「閉じる」を続けて2回押しても、台帳に残る', async ({ page }) => {
    await page.goto('/search');
    await page.getByRole('link', { name: '予約台帳' }).click();
    const panel = await openDetail(page, '水色楽団');
    await closeButtonOf(page).evaluate((element: HTMLElement) => {
      element.click();
      element.click();
    });
    await expect(panel).toHaveCount(0);
    // 余分に戻っていれば、ここまでに画面が変わる
    await page.evaluate(() => fetch('/api/clock').then((response) => response.text()));
    await expect(page).toHaveURL('/');
  });
});

test.describe('開いている間の画面', () => {
  test('後ろの画面を操作できず、外側を押しても閉じない', async ({ page }) => {
    await page.goto('/');
    const link = await boxOf(page.getByRole('link', { name: '売上' }));
    const panel = await openDetail(page, '水色楽団');
    await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2);
    await page.evaluate(() => fetch('/api/clock').then((response) => response.text()));
    await expect(page).toHaveURL('/');
    await expect(panel).toBeVisible();
  });

  test('スマートフォンでは、後ろの画面をスクロールさせない', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto('/');
    const root = page.locator('html');
    await expect(root).toHaveCSS('overflow-y', 'visible');
    await openDetail(page, '水色楽団');
    await expect(root).toHaveCSS('overflow-y', 'hidden');
    await closeButtonOf(page).click();
    await expect(root).toHaveCSS('overflow-y', 'visible');
  });

  for (const { width, expected } of [
    { width: 1440, expected: { x: 1000, width: 440 } },
    { width: 1024, expected: { x: 584, width: 440 } },
    { width: 1023, expected: { x: 0, width: 1023 } },
    { width: 390, expected: { x: 0, width: 390 } },
    { width: 360, expected: { x: 0, width: 360 } },
  ]) {
    test(`幅${width}pxの画面では、幅${expected.width}pxで開く`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto('/');
      const panel = await openDetail(page, '水色楽団');
      expect(await boxOf(panel)).toEqual({ ...expected, y: 0, height: 740 });
      await expectTouchable(closeButtonOf(page));
    });
  }

  test('読み込めなくても閉じられ、直ればやり直せる', async ({ page }) => {
    await page.route('**/api/reservations/*', (route) => route.abort());
    await page.goto('/');
    await entryOf(page, '水色楽団').click();
    const panel = panelOf(page);
    await expect(panel.getByText('読み込めませんでした')).toBeVisible();
    await closeButtonOf(page).click();
    await expect(panel).toHaveCount(0);

    await entryOf(page, '水色楽団').click();
    const retry = panel.getByRole('button', { name: 'もう一度読み込む' });
    await expect(retry).toBeVisible();
    await page.unroute('**/api/reservations/*');
    await retry.click();
    await expect(fieldOf(panel, '予約番号')).toHaveText('R0001');
    await expect(retry).toHaveCount(0);
  });
});
