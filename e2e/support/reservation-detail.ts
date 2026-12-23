import { expect, type Locator, type Page } from '@playwright/test';

/** 予約の詳細を開いて読む、共用の関数。 */

export const detailOf = (page: Page) => page.getByRole('dialog', { name: '予約の詳細' });
export const historyOf = (page: Page) => detailOf(page).getByRole('list', { name: '操作履歴' });

/** 台帳や検索の結果にある、その団体の予約。 */
export function entryOf(page: Page, groupName: string): Locator {
  return page.getByRole('main').getByRole('button', { name: groupName });
}

/** 一覧の予約を押して、詳細を開く。 */
export async function openDetail(page: Page, groupName: string): Promise<Locator> {
  await entryOf(page, groupName).click();
  const panel = detailOf(page);
  await expect(panel.getByRole('heading', { name: '操作履歴' })).toBeVisible();
  return panel;
}

/** パネルにある項目を、上から順に「[名前, 値]」の形で並べたもの。 */
export async function fieldsOf(panel: Locator): Promise<string[][]> {
  const names = await panel.getByRole('term').allTextContents();
  const values = await panel.getByRole('definition').allTextContents();
  expect(values).toHaveLength(names.length);
  return names.map((name, index) => [name, values[index] ?? '']);
}

/** 「部屋」などの項目の値。履歴にも同じ名前の項目があるので、最初のものを選ぶ。 */
export function fieldOf(panel: Locator, name: string): Locator {
  return panel.getByRole('term').filter({ hasText: name }).first().locator('+ dd');
}
