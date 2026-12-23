import { expect, type Page, type Route } from '@playwright/test';

/** 確定する操作の、案内と知らせを確かめる、共用の関数と文言。 */

export const CONFLICT = '別の操作で予約状況が変わりました';
export const UNKNOWN = '結果を確認できません。最新の状態を確認してください';
export const NOT_APPLIED = 'この操作は、まだ反映されていません。もう一度確定してください。';
export const OUTDATED = '入力を直す前の内容です。';

/** 確定できなかったときの案内。 */
export const alertOf = (page: Page) => page.getByRole('dialog').getByRole('alert');
export const checkButtonOf = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: '最新の状態を確認' });
export const refetchButtonOf = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: '最新の状態を再取得' });

/** 確定できたときに、台帳などの上に出る知らせ。 */
export const noticeOf = (page: Page) => page.getByRole('main').getByRole('status').first();

/** パネルが閉じて、渡した文だけを知らせている。 */
export async function expectNotice(page: Page, text: string): Promise<void> {
  await expect(noticeOf(page)).toHaveText(text);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** 要求はサーバーに届くが、応答は画面に届かない。 */
export async function loseResponse(route: Route): Promise<void> {
  await route.fetch();
  await route.abort();
}

/** 応答を、release を呼ぶまで待たせる。 */
export async function holdResponse(page: Page, url: string): Promise<{ release: () => void }> {
  let release = () => {};
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await waiting;
    await route.continue();
  });
  return { release };
}
