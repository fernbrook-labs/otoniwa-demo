import { expect, type Locator, type Page } from '@playwright/test';
import { formatDate, formatMonth } from '../../src/shared/datetime.ts';

/** 予約を追加するパネルを操作する、共用の関数。 */

export const panelOf = (page: Page) => page.getByRole('dialog', { name: '予約を追加' });
export const calendarOf = (panel: Locator) => panel.getByRole('dialog', { name: '日付を選ぶ' });
export const dateButtonOf = (panel: Locator) => panel.getByRole('button', { name: '利用日' });
export const roomOf = (panel: Locator, room: string) =>
  panel.getByRole('radio', { name: `${room}室` });
/** 予約を追加するボタン。予約がない日のスマートフォンの画面には、2つある。 */
export const addButtonOf = (page: Page) => page.getByRole('button', { name: '予約を追加' }).first();
/** 台帳の空きマス。 */
export const freeSlotOf = (page: Page, room: string, time: string) =>
  page.getByRole('button', { name: `${room}室 ${time}から予約` });
export const freeSlotsOf = (page: Page) => page.getByRole('button', { name: /から予約$/ });

export interface Conditions {
  date?: string;
  startTime?: string;
  duration?: string;
  people?: string;
}

interface Input extends Conditions {
  room?: string;
  groupName?: string;
  memo?: string;
}

/** 仕様T02の条件に合うD室を、T03の「夜風」が使う */
export const YOKAZE: Input = { startTime: '13:00', people: '6', room: 'D', groupName: '夜風' };

export async function openPanel(page: Page): Promise<Locator> {
  await addButtonOf(page).click();
  const panel = panelOf(page);
  await expect(dateButtonOf(panel)).toBeVisible();
  return panel;
}

export async function selectDate(panel: Locator, date: string): Promise<void> {
  await dateButtonOf(panel).click();
  const calendar = calendarOf(panel);
  while (!(await calendar.getByText(formatMonth(date), { exact: true }).isVisible())) {
    await calendar.getByRole('button', { name: '次の月' }).click();
  }
  await calendar.getByRole('button', { name: formatDate(date) }).click();
}

/** 渡した欄だけを、画面の上から順に入力する。 */
export async function fill(panel: Locator, input: Input): Promise<void> {
  const { date, startTime, duration, people, room, groupName, memo } = input;
  if (date) await selectDate(panel, date);
  if (startTime) await panel.getByLabel('開始時刻').selectOption(startTime);
  if (duration) await panel.getByLabel('利用時間').selectOption(duration);
  if (people) await panel.getByLabel('人数').selectOption(people);
  if (room) await roomOf(panel, room).check();
  if (groupName !== undefined) await panel.getByLabel('団体名').fill(groupName);
  if (memo !== undefined) await panel.getByLabel('メモ').fill(memo);
}

export async function expectConditions(
  panel: Locator,
  { date, startTime, duration, people }: Conditions,
) {
  if (date) await expect(dateButtonOf(panel)).toHaveText(formatDate(date));
  if (startTime) await expect(panel.getByLabel('開始時刻')).toHaveValue(startTime);
  if (duration) await expect(panel.getByLabel('利用時間')).toHaveValue(duration);
  if (people) await expect(panel.getByLabel('人数')).toHaveValue(people);
}

/** 部屋の候補を、上から順に「D室定員10名5,400円」の形で確かめる。 */
export async function expectRooms(panel: Locator, expected: string[]): Promise<void> {
  const choices = panel.getByRole('group', { name: '部屋' }).locator('label');
  await expect(choices).toHaveText(expected);
}
