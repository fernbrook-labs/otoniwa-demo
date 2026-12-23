import { describe, expect, test } from 'vitest';
import { fromQuery, toQuery } from '../src/client/search.ts';
import { DATE_FORMAT_ERROR } from '../src/shared/datetime.ts';
import { checkSearchConditions, NO_CONDITIONS } from '../src/shared/search.ts';

describe('予約を探す条件の検査', () => {
  test.each([
    {},
    { keyword: '100%' },
    { from: '2027-01-16' },
    { to: '2027-01-16' },
    { from: '2027-01-16', to: '2027-01-16' },
    { from: '2026-12-31', to: '2027-01-01' },
    { status: 'cancelled' },
  ])('%o は正しい', (conditions) => {
    expect(checkSearchConditions({ ...NO_CONDITIONS, ...conditions })).toBeNull();
  });

  test.each([
    [{ from: '2027-02-30' }, { from: DATE_FORMAT_ERROR }],
    [{ to: '2027/01/16' }, { to: DATE_FORMAT_ERROR }],
    // 日付が正しくなければ、前後は比べない
    [{ from: '9999-99-99', to: '2027-01-16' }, { from: DATE_FORMAT_ERROR }],
    [{ from: '2027-01-17', to: '2027-01-16' }, { to: '始まりより前の日付です。' }],
    [{ status: 'done' }, { status: expect.stringContaining('reserved、in_use') }],
  ])('%o は、その項目だけに理由を返す', (conditions, errors) => {
    expect(checkSearchConditions({ ...NO_CONDITIONS, ...conditions })).toEqual(errors);
  });
});

describe('条件とURLの引数の変換', () => {
  test.each([
    NO_CONDITIONS,
    { keyword: '100%の音 & _', from: '2027-01-16', to: '2027-01-17', status: 'in_use' },
  ])('%o をURLにして読み直すと、同じ条件になる', (conditions) => {
    expect(fromQuery(toQuery(conditions))).toEqual(conditions);
  });

  test('検索する文は、URLに書くときも読むときも、前後の空白を除く', () => {
    const query = toQuery({ ...NO_CONDITIONS, keyword: ' 　r0003 ' });
    expect(query).toBe('?keyword=r0003&from=&to=&status=');
    expect(fromQuery('?keyword=%20r0003').keyword).toBe('r0003');
    expect(fromQuery('?keyword=%20')).toEqual(NO_CONDITIONS);
  });

  test('正しくない日付と状態は、指定がないものとして読む', () => {
    expect(fromQuery('?keyword=a&from=2027-02-30&to=x&status=done')).toEqual({
      ...NO_CONDITIONS,
      keyword: 'a',
    });
    expect(fromQuery('')).toEqual(NO_CONDITIONS);
  });
});
