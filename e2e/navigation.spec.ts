import { SCREENS } from '../src/shared/screens.ts';
import { expect, test } from './support/test.ts';

for (const { path, name } of SCREENS) {
  test(`${name}を直接開いても、再読込しても表示される`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  });
}

test('ナビで画面を移り、ブラウザの「戻る」で前の画面に戻る', async ({ page }) => {
  const heading = page.getByRole('heading', { level: 1 });
  await page.goto('/');
  for (const { path, name } of SCREENS.slice(1)) {
    await page.getByRole('link', { name }).click();
    await expect(page).toHaveURL(path);
    await expect(heading).toHaveText(name);
  }
  await page.goBack();
  await expect(page).toHaveURL('/maintenance');
  await expect(heading).toHaveText('整備枠');
});

test('いまの画面のナビを押しても、履歴は増えない', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: '売上' }).click();
  await page.getByRole('link', { name: '売上' }).click();
  await page.goBack();
  await expect(page).toHaveURL('/');
});
