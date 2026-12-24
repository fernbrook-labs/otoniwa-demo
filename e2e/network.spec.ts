import { SCREENS } from '../src/shared/screens.ts';
import { expect, test } from './support/test.ts';

test('画面と書体を、自分のサーバーだけから受け取る', async ({ page, server }) => {
  const origins = new Set<string>();
  const fonts: number[] = [];
  page.on('request', (request) => origins.add(new URL(request.url()).origin));
  page.on('response', (response) => {
    if (response.url().endsWith('.woff2')) fonts.push(response.status());
  });

  for (const { path } of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole('time')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
  }

  expect([...origins]).toEqual([server.url]);
  // 2画面目からは、変わっていないことを確かめる応答（304）になる
  expect(fonts).toContain(200);
  expect(fonts.filter((status) => status !== 200 && status !== 304)).toEqual([]);
  expect(
    await page.evaluate(() => document.fonts.check('700 22px "Noto Sans JP Variable"', '音庭')),
  ).toBe(true);
});
