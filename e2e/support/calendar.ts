import type { Locator } from '@playwright/test';
import { formatDate, formatMonth } from '../../src/shared/datetime.ts';

/** カレンダーで日付を選ぶ欄を操作する、共用の関数。container は、欄のあるパネルかフォーム。 */

export const calendarOf = (container: Locator) =>
  container.getByRole('dialog', { name: '日付を選ぶ' });

export const dateButtonOf = (container: Locator, label = '利用日') =>
  container.getByRole('button', { name: label });

export async function selectDate(container: Locator, date: string, label?: string): Promise<void> {
  await dateButtonOf(container, label).click();
  const calendar = calendarOf(container);
  while (!(await calendar.getByText(formatMonth(date), { exact: true }).isVisible())) {
    await calendar.getByRole('button', { name: '次の月' }).click();
  }
  await calendar.getByRole('button', { name: formatDate(date) }).click();
}
