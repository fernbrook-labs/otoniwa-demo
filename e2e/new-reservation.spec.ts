import type { Locator, Page } from '@playwright/test';
import { formatDate, formatMonth } from '../src/shared/datetime.ts';
import { insertReservation } from '../tests/support/database.ts';
import { stopTimers } from './support/clock.ts';
import { boxOf, expectNoHorizontalScroll, expectTouchable } from './support/layout.ts';
import { expect, test } from './support/test.ts';

const DESKTOP = { width: 1440, height: 840 };
const MOBILE = { width: 390, height: 844 };

/** 1月20日に、最初の条件（10:00から90分、1人）で見つかる部屋 */
const ALL_ROOMS = [
  'A室定員4名3,000円',
  'B室定員6名3,600円',
  'C室定員8名4,500円',
  'D室定員10名5,400円',
];

const panelOf = (page: Page) => page.getByRole('dialog', { name: '予約を追加' });
const calendarOf = (panel: Locator) => panel.getByRole('dialog', { name: '日付を選ぶ' });
const dateButtonOf = (panel: Locator) => panel.getByRole('button', { name: '利用日' });
const roomOf = (panel: Locator, room: string) => panel.getByRole('radio', { name: `${room}室` });
/** 予約を追加するボタン。予約がない日のスマートフォンの画面には、2つある。 */
const addButtonOf = (page: Page) => page.getByRole('button', { name: '予約を追加' }).first();
/** 台帳の空きマス。 */
const freeSlotOf = (page: Page, room: string, time: string) =>
  page.getByRole('button', { name: `${room}室 ${time}から予約` });
const freeSlotsOf = (page: Page) => page.getByRole('button', { name: /から予約$/ });

interface Conditions {
  date?: string;
  startTime?: string;
  duration?: string;
  people?: string;
}

async function openPanel(page: Page): Promise<Locator> {
  await addButtonOf(page).click();
  const panel = panelOf(page);
  await expect(dateButtonOf(panel)).toBeVisible();
  return panel;
}

async function selectDate(panel: Locator, date: string): Promise<void> {
  await dateButtonOf(panel).click();
  const calendar = calendarOf(panel);
  while (!(await calendar.getByText(formatMonth(date), { exact: true }).isVisible())) {
    await calendar.getByRole('button', { name: '次の月' }).click();
  }
  await calendar.getByRole('button', { name: formatDate(date) }).click();
}

async function fill(panel: Locator, { date, startTime, duration, people }: Conditions) {
  if (date) await selectDate(panel, date);
  if (startTime) await panel.getByLabel('開始時刻').selectOption(startTime);
  if (duration) await panel.getByLabel('利用時間').selectOption(duration);
  if (people) await panel.getByLabel('人数').selectOption(people);
}

async function expectConditions(panel: Locator, { date, startTime, duration, people }: Conditions) {
  if (date) await expect(dateButtonOf(panel)).toHaveText(formatDate(date));
  if (startTime) await expect(panel.getByLabel('開始時刻')).toHaveValue(startTime);
  if (duration) await expect(panel.getByLabel('利用時間')).toHaveValue(duration);
  if (people) await expect(panel.getByLabel('人数')).toHaveValue(people);
}

/** 部屋の候補を、上から順に「D室定員10名5,400円」の形で確かめる。 */
async function expectRooms(panel: Locator, expected: string[]): Promise<void> {
  const choices = panel.getByRole('group', { name: '部屋' }).locator('label');
  await expect(choices).toHaveText(expected);
}

/** その欄だけに、正しくない理由が出ていて、候補を出していない。 */
async function expectError(panel: Locator, label: string, reason: string | RegExp) {
  await expect(panel.getByLabel(label)).toHaveAccessibleDescription(reason);
  await expect(panel.locator('[aria-describedby]')).toHaveCount(1);
  await expect(panel.getByRole('status')).toHaveText('条件を直すと、空いている部屋を表示します。');
  await expect(panel.getByRole('radio')).toHaveCount(0);
}

test.describe('T02 空室検索', () => {
  for (const viewport of [DESKTOP, MOBILE]) {
    test(`T02 幅${viewport.width}pxで、6人の90分に合うD室だけを、定員と総額を付けて表示する`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      const panel = await openPanel(page);
      await fill(panel, { startTime: '13:00', people: '6' });
      await expectRooms(panel, ['D室定員10名5,400円']);
      await expect(panel.getByRole('status')).toHaveText('1月16日（土）13:00 – 14:30空き 1 室');
    });
  }
});

test.describe('候補', () => {
  test('空いている全室を、料金の安い順に表示する', async ({ page }) => {
    await page.goto('/?date=2027-01-20');
    const panel = await openPanel(page);
    await expectRooms(panel, ALL_ROOMS);
  });

  test('空室がなければ、条件の変え方を案内する', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '13:00', people: '10' });
    await expectRooms(panel, ['D室定員10名5,400円']);

    await fill(panel, { startTime: '12:30', duration: '180', people: '1' });
    await expect(panel.getByRole('status')).toHaveText(
      '1月16日（土）12:30 – 15:30条件に合う空室がありません',
    );
    await expect(panel.getByRole('listitem')).toHaveText([/利用日/, /開始時刻/, /利用時間/]);
    await expect(panel.getByRole('radio')).toHaveCount(0);
  });

  test('選んだ部屋は候補にある間だけ残し、一度外れたら選び直さない', async ({ page }) => {
    await page.goto('/?date=2027-01-20');
    const panel = await openPanel(page);
    await roomOf(panel, 'A').check();
    await fill(panel, { duration: '60' });
    await expectRooms(panel, [
      'A室定員4名2,000円',
      'B室定員6名2,400円',
      'C室定員8名3,000円',
      'D室定員10名3,600円',
    ]);
    await expect(roomOf(panel, 'A')).toBeChecked();

    // 正しくない条件をはさんでも残る
    await fill(panel, { startTime: '17:00', duration: '90' });
    await expect(panel.getByRole('radio')).toHaveCount(0);
    await fill(panel, { duration: '60' });
    await expect(roomOf(panel, 'A')).toBeChecked();

    await fill(panel, { people: '5' });
    await expect(panel.getByRole('radio')).toHaveCount(3);
    await fill(panel, { people: '1' });
    await expect(panel.getByRole('radio')).toHaveCount(4);
    await expect(panel.getByRole('radio', { checked: true })).toHaveCount(0);
  });

  test('先の検索が遅れて終わっても、最後の条件の候補だけを表示する', async ({ page }) => {
    await page.goto('/?date=2027-01-20');
    const panel = await openPanel(page);
    await expectRooms(panel, ALL_ROOMS);

    let respond = () => {};
    const waiting = new Promise<void>((resolve) => {
      respond = resolve;
    });
    await page.route('**/api/availability?*people=5*', async (route) => {
      const response = await route.fetch();
      await waiting;
      // 打ち切られた要求には、応答を返せない
      await route.fulfill({ response }).catch(() => {});
    });
    const requested = page.waitForRequest(/people=5/);
    await fill(panel, { people: '5' });
    await requested;
    await fill(panel, { people: '9' });
    await expectRooms(panel, ['D室定員10名5,400円']);

    respond();
    await page.evaluate(() => fetch('/api/clock').then((response) => response.text()));
    await expectRooms(panel, ['D室定員10名5,400円']);
  });

  test('検索に失敗しても入力を残し、直ればやり直せる', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await page.route('**/api/availability?*', (route) => route.abort());
    await fill(panel, { startTime: '13:00', people: '6' });
    await expect(panel.getByRole('status')).toContainText('読み込めませんでした');
    await page.unroute('**/api/availability?*');
    await panel.getByRole('button', { name: 'もう一度読み込む' }).click();
    await expectRooms(panel, ['D室定員10名5,400円']);
    await expectConditions(panel, { startTime: '13:00', people: '6' });
  });

  test('画面に戻ると取り直し、ほかの端末の予約で埋まった部屋を候補から外す', async ({
    page,
    db,
  }) => {
    const returnToPage = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '13:00', people: '6' });
    await roomOf(panel, 'D').check();

    // 取り直しに失敗しても、条件が同じなら、前の候補と選択を残す
    await page.route('**/api/availability?*', (route) => route.abort());
    await returnToPage();
    await expect(panel.getByText(/^最新の状態を読み込めませんでした/)).toBeVisible();
    await expect(roomOf(panel, 'D')).toBeChecked();
    await page.unroute('**/api/availability?*');

    insertReservation(db, { room: 'D', startTime: '14:00', endTime: '15:00' });
    await returnToPage();
    await expect(panel.getByText('条件に合う空室がありません')).toBeVisible();
    await expect(panel.getByRole('radio')).toHaveCount(0);
  });
});

test.describe('最初の条件', () => {
  test('今日は現在時刻のあとの最も早い時刻、ほかの日は10:00から始める', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    const first = { date: '2027-01-16', startTime: '12:30', duration: '90', people: '1' };
    await expectConditions(panel, first);
    await selectDate(panel, '2027-01-17');
    await expectConditions(panel, { ...first, date: '2027-01-17', startTime: '10:00' });
    // 「今日」に戻すと、開始時刻も今日のものに戻る
    await dateButtonOf(panel).click();
    await calendarOf(panel).getByRole('button', { name: '今日' }).click();
    await expectConditions(panel, first);
  });

  test('開始時刻を選んだあとは、利用日を変えても保つ', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '15:00' });
    await selectDate(panel, '2027-01-17');
    await expectConditions(panel, { date: '2027-01-17', startTime: '15:00' });
  });

  test('過ぎた時刻は選べず、翌日から戻って過ぎていれば知らせる', async ({ page }) => {
    await page.goto('/?date=2027-01-17');
    const panel = await openPanel(page);
    await fill(panel, { startTime: '12:00' });
    await expect(panel.getByRole('radio')).toHaveCount(4);
    await selectDate(panel, '2027-01-16');
    await expectConditions(panel, { startTime: '12:00' });
    await expectError(panel, '開始時刻', /^12:00は、もう過ぎています。12:30以降/);
    await expect(panel.locator('option:disabled')).toHaveText([
      '10:00',
      '10:30',
      '11:00',
      '11:30',
      '12:00',
    ]);
  });

  test('開いたまま再読込しても、引き継いだ日付で開いている', async ({ page }) => {
    await page.goto('/?date=2027-01-20');
    await expectConditions(await openPanel(page), { date: '2027-01-20', startTime: '10:00' });
    await page.reload();
    await expectConditions(panelOf(page), { date: '2027-01-20', startTime: '10:00' });
    await expectRooms(panelOf(page), ALL_ROOMS);
  });
});

test.describe('予約できない日時', () => {
  for (const { date, reason } of [
    { date: '2027-01-15', reason: /^過去の日付は選べません。1月16日（土）から2月15日（月）まで/ },
    { date: '2027-02-16', reason: /^選べるのは、30日後の2月15日（月）までです/ },
  ]) {
    test(`${date}の台帳から開くと、利用日の欄で知らせる`, async ({ page }) => {
      await page.goto(`/?date=${date}`);
      const panel = await openPanel(page);
      await expectConditions(panel, { date });
      await expectError(panel, '利用日', reason);
    });
  }

  test('30日後は予約できる', async ({ page }) => {
    await page.goto('/?date=2027-02-15');
    await expectRooms(await openPanel(page), ALL_ROOMS);
  });

  test.describe('17:45', () => {
    test.use({ now: '2027-01-16T17:45:00' });

    test('今日はもう受け付けられないことと、利用日の変更を案内する', async ({ page }) => {
      await page.goto('/');
      const panel = await openPanel(page);
      await expectError(panel, '開始時刻', /受け付けられる時刻がありません。利用日を変えて/);
      await selectDate(panel, '2027-01-17');
      await expectConditions(panel, { startTime: '10:00' });
      await expectRooms(panel, ALL_ROOMS);
    });
  });

  test.describe('16:45', () => {
    test.use({ now: '2027-01-16T16:45:00' });

    test('90分では収まらないことと、短くすることを案内する', async ({ page }) => {
      await page.goto('/');
      const panel = await openPanel(page);
      await expectConditions(panel, { startTime: '17:00', duration: '90' });
      await expectError(panel, '利用時間', /^17:00から90分では、18:00までに収まりません。.*利用日/);
      await fill(panel, { duration: '60' });
      await expectRooms(panel, ['B室定員6名2,400円', 'C室定員8名3,000円']);
      await expect(panel.locator('[aria-describedby]')).toHaveCount(0);
    });
  });
});

test.describe('時刻が進んだとき', () => {
  test('12:30を過ぎると、空きマスを消し、開いているパネルでは知らせる', async ({ page }) => {
    await stopTimers(page);
    await page.route('**/api/clock', (route) =>
      route.fulfill({ json: { now: '2027-01-16T12:29:30+09:00', fixed: false } }),
    );
    await page.goto('/');
    await expect(freeSlotOf(page, 'C', '12:30')).toBeVisible();
    const panel = await openPanel(page);
    await expectRooms(panel, ['D室定員10名5,400円']);

    // 12:30ちょうどまでは受け付ける
    await page.clock.runFor(30_000);
    await expect(page.locator('time')).toContainText('12:30');
    await expect(page.locator('[id="C-12:30"]')).toHaveCount(1);
    await expectRooms(panel, ['D室定員10名5,400円']);
    await page.clock.runFor(1_000);
    await expectError(panel, '開始時刻', /^12:30は、もう過ぎています。13:00以降/);
    await expectConditions(panel, { startTime: '12:30' });

    await panel.getByRole('button', { name: '閉じる' }).click();
    await expect(freeSlotOf(page, 'C', '15:00')).toBeVisible();
    await expect(freeSlotOf(page, 'C', '12:30')).toHaveCount(0);
    await expectConditions(await openPanel(page), { startTime: '13:00' });
  });
});

test.describe('台帳の空きマス', () => {
  test('押すと、日付、室、開始時刻を引き継ぐ', async ({ page }) => {
    await page.goto('/');
    await freeSlotOf(page, 'C', '15:00').click();
    const panel = panelOf(page);
    await expectConditions(panel, { date: '2027-01-16', startTime: '15:00', duration: '90' });
    await expectRooms(panel, ['C室定員8名4,500円']);
    await expect(roomOf(panel, 'C')).toBeChecked();
    // 開始時刻は、自分で選んだものとして扱う
    await selectDate(panel, '2027-01-17');
    await expectConditions(panel, { startTime: '15:00' });
  });

  test('いまより前と、予約や整備がある時刻は押せない', async ({ page }) => {
    await page.goto('/');
    await expect(freeSlotsOf(page).first()).toBeVisible();
    const names = await freeSlotsOf(page).evaluateAll((slots) =>
      slots.map((slot) => slot.getAttribute('aria-label')?.replace('室 ', '').slice(0, 6)),
    );
    expect(names).toEqual([
      ...['A14:00', 'A14:30', 'A15:00'],
      ...['B13:00', 'B13:30', 'B15:30', 'B16:00', 'B16:30', 'B17:00'],
      ...['C12:30', 'C15:00', 'C15:30', 'C16:00', 'C16:30', 'C17:00'],
      ...['D12:30', 'D13:00', 'D13:30', 'D14:00', 'D14:30'],
    ]);

    // C室の12:30から数えて、1つ左が12:00、5つ右が15:00、10個右が17:30
    const { x, y, width, height } = await boxOf(freeSlotOf(page, 'C', '12:30'));
    const clickSlot = (count: number) =>
      page.mouse.click(x + width * (count + 0.5), y + height / 2);
    await clickSlot(-1);
    await clickSlot(10);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await clickSlot(5);
    await expectConditions(panelOf(page), { startTime: '15:00' });
  });

  for (const { date, count } of [
    { date: '2027-01-15', count: 0 },
    { date: '2027-01-17', count: 60 },
  ]) {
    test(`${date}の空きマスは${count}個`, async ({ page }) => {
      await page.goto(`/?date=${date}`);
      await expect(page.getByText('予約 0 件')).toBeVisible();
      await expect(freeSlotsOf(page)).toHaveCount(count);
    });
  }

  test('幅1024pxでも、操作領域が44px以上あり、時刻の位置に並ぶ', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/?date=2027-01-20');
    const slot = freeSlotOf(page, 'B', '11:30');
    await expectTouchable(slot);
    const { x } = await boxOf(slot);
    const hour = await boxOf(page.getByRole('list', { name: '時間軸' }).getByText('11:00'));
    expect(x).toBeCloseTo(hour.x + hour.width / 2, 1);
  });
});

test.describe('キーボードとフォーカス', () => {
  for (const viewport of [DESKTOP, { width: 360, height: 740 }]) {
    test(`幅${viewport.width}pxで、キーボードだけで条件を変えて、部屋を選べる`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByText('予約 7 件')).toBeVisible();
      await addButtonOf(page).focus();
      await page.keyboard.press('Enter');
      const panel = panelOf(page);
      await expect(panel.getByRole('button', { name: '閉じる' })).toBeFocused();

      await page.keyboard.press('Tab');
      await expect(dateButtonOf(panel)).toBeFocused();
      await page.keyboard.press('Enter');
      for (let count = 0; count < 4; count += 1) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(dateButtonOf(panel)).toBeFocused();
      await expectConditions(panel, { date: '2027-01-20', startTime: '10:00' });

      // 矢印キーは、Macでは一覧を開くだけなので、文字で選ぶ
      for (const [label, keys] of [
        ['開始時刻', '13'],
        ['利用時間', '60'],
        ['人数', '6'],
      ] as const) {
        await page.keyboard.press('Tab');
        await expect(panel.getByLabel(label)).toBeFocused();
        await page.keyboard.type(keys);
      }
      await expectConditions(panel, { startTime: '13:00', duration: '60', people: '6' });
      await expectRooms(panel, ['B室定員6名2,400円', 'C室定員8名3,000円', 'D室定員10名3,600円']);

      await page.keyboard.press('Tab');
      await page.keyboard.press('Space');
      await expect(roomOf(panel, 'B')).toBeChecked();
      await page.keyboard.press('ArrowDown');
      await expect(roomOf(panel, 'C')).toBeChecked();
    });
  }

  test('カレンダーのEscはカレンダーだけを閉じ、次のEscでパネルを閉じる', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await dateButtonOf(panel).click();
    await expect(calendarOf(panel)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(calendarOf(panel)).toHaveCount(0);
    await expect(dateButtonOf(panel)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  });

  test('カレンダーを開いたままブラウザの「戻る」で閉じても、開いた場所に戻る', async ({ page }) => {
    await page.goto('/');
    const panel = await openPanel(page);
    await dateButtonOf(panel).click();
    await expect(calendarOf(panel)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(addButtonOf(page)).toBeFocused();
  });

  for (const { name, viewport, date, openerOf } of [
    { name: '「予約を追加」', viewport: DESKTOP, date: '2027-01-16', openerOf: addButtonOf },
    {
      name: '空きマス',
      viewport: DESKTOP,
      date: '2027-01-16',
      openerOf: (page: Page) => freeSlotOf(page, 'C', '15:00'),
    },
    {
      name: '予約がない日のボタン',
      viewport: MOBILE,
      date: '2027-01-20',
      openerOf: (page: Page) => page.getByRole('button', { name: '予約を追加' }).nth(1),
    },
  ]) {
    test(`${name}から開くと、どの方法で閉じても、そこに戻る`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/?date=${date}`);
      const opener = openerOf(page);
      const panel = panelOf(page);
      for (const close of [
        () => panel.getByRole('button', { name: '閉じる' }).click(),
        () => page.keyboard.press('Escape'),
        () => page.goBack(),
      ]) {
        await opener.click();
        await expectConditions(panel, { date });
        await close();
        await expect(panel).toHaveCount(0);
        await expect(opener).toBeFocused();
      }
    });
  }
});

test.describe('配置', () => {
  for (const { width, height } of [
    { width: 360, height: 740 },
    { width: 1024, height: 768 },
    { width: 1440, height: 840 },
  ]) {
    test(`幅${width}pxで、どの状態でも横にはみ出さず、操作領域が44px以上ある`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/?date=2027-01-20');
      const panel = await openPanel(page);
      const expectFits = async () => {
        const overflow = await panel.evaluate(
          ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
        );
        expect(overflow).toBe(0);
        await expectNoHorizontalScroll(page, width);
      };

      await expectRooms(panel, ALL_ROOMS);
      await expectFits();
      await expectTouchable(dateButtonOf(panel));
      for (const label of ['開始時刻', '利用時間', '人数']) {
        await expectTouchable(panel.getByLabel(label));
      }
      for (const choice of await panel.getByRole('group').locator('label').all()) {
        await expectTouchable(choice);
      }

      await fill(panel, { startTime: '17:00' });
      await expectError(panel, '利用時間', /収まりません/);
      await expectFits();
      // 横に並んだ欄の理由も、並びと同じ幅を使う
      const error = await boxOf(panel.getByText(/収まりません/));
      expect(error.width).toBe((await boxOf(dateButtonOf(panel))).width);

      await fill(panel, { startTime: '12:30', duration: '180' });
      await selectDate(panel, '2027-01-16');
      await expect(panel.getByText('条件に合う空室がありません')).toBeVisible();
      await expectFits();
    });
  }

  for (const viewport of [
    { width: 360, height: 740 },
    { width: 844, height: 390 },
    { width: 1024, height: 600 },
  ]) {
    test(`${viewport.width}×${viewport.height}の画面に、カレンダーの全体が収まる`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/?date=2027-01-20');
      const panel = await openPanel(page);
      await dateButtonOf(panel).click();
      const calendar = calendarOf(panel);
      const expectInside = async () => {
        const { x, y, width, height } = await boxOf(calendar);
        expect(x).toBeGreaterThanOrEqual(8);
        expect(y).toBeGreaterThanOrEqual(8);
        expect(x + width).toBeLessThanOrEqual(viewport.width - 8);
        expect(y + height).toBeLessThanOrEqual(viewport.height - 8);
      };
      await expectInside();
      // 5月は6週あり、高くなる
      for (let count = 0; count < 4; count += 1) {
        await calendar.getByRole('button', { name: '次の月' }).click();
      }
      await expect(calendar.getByRole('row')).toHaveCount(7);
      await expectInside();
    });
  }
});
