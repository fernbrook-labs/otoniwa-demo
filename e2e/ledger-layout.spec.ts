import type { Locator, Page } from '@playwright/test';
import { insertMaintenance, insertReservation } from '../tests/support/database.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };

/** 仕様2章の色。 */
const COLORS = {
  予約済: { background: 'rgb(231, 239, 234)', line: 'rgb(82, 127, 111)', ink: 'rgb(40, 84, 73)' },
  利用中: { background: 'rgb(252, 229, 205)', line: 'rgb(210, 116, 48)', ink: 'rgb(131, 56, 23)' },
  精算済: { background: 'rgb(232, 235, 245)', line: 'rgb(120, 132, 173)', ink: 'rgb(68, 78, 121)' },
  整備: { background: 'rgb(241, 241, 237)', line: 'rgb(136, 141, 131)', ink: 'rgb(80, 88, 79)' },
};

const LONG_NAME =
  '夕暮れ時に集まって古い歌と新しい歌を続けて演奏する町内の音楽愛好会と仲間たち一同';

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('表示されていません');
  return box;
}

/** 文字そのものが占める範囲。要素の余白を含まない。length を渡すと、先頭からその文字数までを測る。 */
function textBoxOf(locator: Locator, length?: number) {
  return locator.evaluate((element, end) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    if (end !== undefined && element.firstChild) range.setEnd(element.firstChild, end);
    const { left, right, top, bottom, width } = range.getBoundingClientRect();
    return { left, right, top, bottom, width };
  }, length);
}

function entryIn(page: Page, listName: string, text: string): Locator {
  return page
    .getByRole('list', { name: listName, exact: true })
    .getByRole('listitem')
    .filter({ hasText: text });
}

/** 枠や項目のうち、色の付いた面。 */
function faceOf(entry: Locator, isWide: boolean): Locator {
  return isWide ? entry.locator('> span') : entry;
}

async function expectNoHorizontalScroll(page: Page, width: number) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(width);
}

test.describe('幅1440pxの時間割', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByText('予約 7 件')).toBeVisible();
  });

  // 左右の余白60px、室名欄160px、1時間145px
  for (const [room, name, left, width] of [
    ['A', '水色楽団', 220, 217.5],
    ['A', '月曜クラブ', 510, 290],
    ['A', '南風トリオ', 1017.5, 290],
    ['B', '木漏れ日', 365, 290],
    ['B', '機材点検', 800, 217.5],
    ['C', '朝凪', 220, 290],
    ['C', 'ソラマメ', 655, 290],
    ['D', '灯台バンド', 945, 435],
  ] as const) {
    test(`${room}室の${name}は、左が${left}px、幅が${width}px`, async ({ page }) => {
      const entry = entryIn(page, `${room}室の予約と整備`, name);
      const box = await boxOf(entry);
      expect(Math.abs(box.x - left)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.width - width)).toBeLessThanOrEqual(1);
      const face = await boxOf(faceOf(entry, true));
      expect(face.x - box.x).toBeCloseTo(4, 1);
      expect(box.width - face.width).toBeCloseTo(8, 1);
    });
  }

  test('室名欄は160px、1室の高さは112〜113px', async ({ page }) => {
    const rooms = await page.getByRole('heading', { level: 3 }).all();
    const rows = await Promise.all(rooms.map((room) => boxOf(room.locator('../..'))));
    expect(rows).toHaveLength(4);
    for (const [index, row] of rows.entries()) {
      expect(row.x).toBeCloseTo(60, 0);
      expect(row.width).toBeCloseTo(1320, 0);
      expect(row.height).toBeGreaterThanOrEqual(112);
      expect(row.height).toBeLessThanOrEqual(113);
      const next = rows[index + 1];
      if (next) expect(next.y).toBeCloseTo(row.y + row.height, 1);
    }
    for (const room of rooms) {
      expect((await boxOf(room.locator('..'))).width).toBeCloseTo(160, 1);
    }
  });

  test('1時間ごとと30分ごとに、台帳の下端まで縦線を引く', async ({ page }) => {
    const hours = await page.getByRole('list', { name: '時間軸' }).getByRole('listitem').all();
    const lastRow = await boxOf(page.getByRole('heading', { level: 3 }).last().locator('../..'));
    for (const [index, hour] of hours.entries()) {
      const box = await boxOf(hour);
      expect(box.x).toBeCloseTo(220 + 145 * index, 0);
      expect(box.y + box.height).toBeCloseTo(lastRow.y + lastRow.height, 0);
      const [hourLine, halfHourLine] = await hour.evaluate((element) =>
        ['::before', '::after'].map((name) => {
          const { left, width, bottom, backgroundColor } = getComputedStyle(element, name);
          return { left, width, bottom, backgroundColor };
        }),
      );
      const line = { width: '1px', bottom: '0px' };
      expect(hourLine).toEqual({ ...line, left: '0px', backgroundColor: 'rgb(223, 228, 222)' });
      expect(halfHourLine).toMatchObject({ ...line, backgroundColor: 'rgb(237, 239, 235)' });
      expect(Number.parseFloat(halfHourLine?.left ?? '')).toBeCloseTo(72.5, 0);
    }
  });

  test('文字の大きさと角丸が、仕様2章の範囲にある', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 2 })).toHaveCSS('font-size', '26px');
    const entry = entryIn(page, 'A室の予約と整備', '水色楽団');
    await expect(entry.getByText('水色楽団')).toHaveCSS('font-size', '16px');
    await expect(entry.getByText('10:00')).toHaveCSS('font-size', '13px');
    await expect(entry.getByText('精算済')).toHaveCSS('font-size', '13px');
    await expect(faceOf(entry, true)).toHaveCSS('border-top-right-radius', '6px');
    const timetable = page.getByRole('list', { name: '時間軸' }).locator('..');
    await expect(timetable).toHaveCSS('border-radius', '10px');
  });
});

for (const { width, isWide } of [
  { width: 1440, isWide: true },
  { width: 390, isWide: false },
]) {
  test(`幅${width}pxで、状態の色が仕様2章と一致する`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    for (const [room, name, status] of [
      ['A', '南風トリオ', '予約済'],
      ['B', '木漏れ日', '利用中'],
      ['C', '朝凪', '精算済'],
      ['B', '機材点検', '整備'],
    ] as const) {
      const list = isWide ? `${room}室の予約と整備` : '予約と整備';
      const face = faceOf(entryIn(page, list, name), isWide);
      const { background, line, ink } = COLORS[status];
      await expect(face).toContainText(status);
      await expect(face).toHaveCSS('background-color', background);
      await expect(face).toHaveCSS('border-left-color', line);
      await expect(face).toHaveCSS('border-left-width', '4px');
      for (const text of [name, status]) {
        await expect(face.getByText(text)).toHaveCSS('color', ink);
      }
      await expect(face).toHaveCSS(
        'background-image',
        status === '整備' ? /^repeating-linear-gradient\(135deg, .*rgb\(224, 225, 219\)/ : 'none',
      );
      if (isWide) {
        const mark = page.getByRole('list', { name: '凡例' }).getByText(status);
        const color = await mark.evaluate(
          (element) => getComputedStyle(element, '::before').backgroundColor,
        );
        expect(color).toBe(line);
      }
    }
  });
}

for (const width of [1024, 1440]) {
  test(`幅${width}pxで、短い枠の開始時刻と状態が切れずに読める`, async ({ page, db }) => {
    insertReservation(db, {
      room: 'B',
      startTime: '10:00',
      endTime: '11:00',
      groupName: LONG_NAME,
    });
    insertMaintenance(db, { room: 'C', startTime: '12:00', endTime: '12:30', reason: LONG_NAME });
    await page.setViewportSize({ width, height: 840 });
    await page.goto('/');

    const reservation = entryIn(page, 'B室の予約と整備', '予約済');
    const maintenance = entryIn(page, 'C室の予約と整備', '整備');
    for (const [entry, text] of [
      [reservation, '10:00'],
      [reservation, '予約済'],
      [maintenance, '整備'],
    ] as const) {
      const label = entry.getByText(text);
      await expect(label).toBeVisible();
      const [inner, outer] = [await textBoxOf(label), await boxOf(faceOf(entry, true))];
      expect(inner.left).toBeGreaterThanOrEqual(outer.x + 4);
      expect(inner.right).toBeLessThanOrEqual(outer.x + outer.width);
      expect(inner.top).toBeGreaterThanOrEqual(outer.y);
      expect(inner.bottom).toBeLessThanOrEqual(outer.y + outer.height);
    }
    expect((await boxOf(maintenance)).width).toBeGreaterThanOrEqual(44);
  });
}

for (const { width, list } of [
  { width: 360, list: '予約と整備' },
  { width: 1024, list: 'B室の予約と整備' },
]) {
  test(`幅${width}pxで、40文字の団体名は末尾だけが省かれる`, async ({ page, db }) => {
    expect([...LONG_NAME]).toHaveLength(40);
    insertReservation(db, {
      room: 'B',
      startTime: '10:00',
      endTime: '11:00',
      groupName: LONG_NAME,
    });
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/');
    const entry = entryIn(page, list, LONG_NAME);
    await expect(entry).toBeVisible();
    await expectNoHorizontalScroll(page, width);

    const name = entry.getByText(LONG_NAME);
    await expect(name).toHaveCSS('text-overflow', 'ellipsis');
    const isClipped = (element: HTMLElement) => element.scrollWidth > element.clientWidth;
    expect(await name.evaluate(isClipped)).toBe(true);
    // 一覧では「B室」が見える
    const [head, visible] = [await textBoxOf(name, 2), await boxOf(name)];
    expect(head.width).toBeGreaterThan(0);
    expect(head.right).toBeLessThanOrEqual(visible.x + visible.width);
    for (const text of ['10:00', '予約済']) {
      expect(await entry.getByText(text).evaluate(isClipped)).toBe(false);
    }
  });
}

test('幅390pxで一番下まで送ると、最後の項目が下部ナビに重ならない', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/');
  const last = page.getByRole('list', { name: '予約と整備' }).getByRole('listitem').last();
  await expect(last).toContainText('南風トリオ');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const [item, nav] = [await boxOf(last), await boxOf(page.getByRole('navigation'))];
  expect(item.y).toBeGreaterThanOrEqual(0);
  expect(item.y + item.height).toBeLessThanOrEqual(nav.y);
});

test('時刻の数字は等幅で表示される', async ({ page }) => {
  const expectSameWidth = async (first: Locator, second: Locator) => {
    for (const time of [first, second]) {
      await expect(time).toHaveCSS('font-variant-numeric', 'tabular-nums');
    }
    const [one, other] = [await textBoxOf(first), await textBoxOf(second)];
    expect(one.width).toBeGreaterThan(0);
    expect(one.width).toBeCloseTo(other.width, 2);
  };

  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  const hours = page.getByRole('list', { name: '時間軸' });
  await expectSameWidth(hours.getByText('10:00'), hours.getByText('11:00'));
  await expectSameWidth(
    entryIn(page, 'A室の予約と整備', '水色楽団').getByText('10:00 – 11:30'),
    entryIn(page, 'B室の予約と整備', '木漏れ日').getByText('11:00 – 13:00'),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expectSameWidth(
    entryIn(page, '予約と整備', '水色楽団').getByText('10:00', { exact: true }),
    entryIn(page, '予約と整備', '木漏れ日').getByText('11:00', { exact: true }),
  );
});

for (const width of [360, 1440]) {
  test(`幅${width}pxの「予約を追加」は、塗りの朱色に白い文字で、高さが44px以上ある`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/');
    const button = page.getByRole('button', { name: '予約を追加' });
    await expect(button).toHaveCSS('background-color', 'rgb(182, 65, 37)');
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
    const box = await boxOf(button);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  });
}
