import { describe, expect, test } from 'vitest';
import {
  addDays,
  addMinutes,
  formatClock,
  formatDate,
  formatDateTime,
  formatMonth,
  formatTimeRange,
  isBefore,
  isDate,
  isLocalDateTime,
  isReached,
  minutesBetween,
  overlaps,
  timesFrom,
  toDateTime,
  weeksOf,
} from '../src/shared/datetime.ts';

describe('時刻を日本時間の日時にする', () => {
  test.each([
    ['2027-01-16T03:15:00Z', '2027-01-16T12:15:00+09:00'],
    ['2027-01-16T03:15:59.999Z', '2027-01-16T12:15:59+09:00'],
    ['2027-01-15T14:59:59Z', '2027-01-15T23:59:59+09:00'],
    ['2027-01-15T15:00:00Z', '2027-01-16T00:00:00+09:00'],
    ['2026-12-31T15:00:00Z', '2027-01-01T00:00:00+09:00'],
  ])('%s は %s', (time, expected) => {
    expect(toDateTime(Date.parse(time))).toBe(expected);
  });
});

describe('実在する日時かを調べる', () => {
  test.each(['2027-01-16T12:15:00', '2028-02-29T00:00:00', '2026-12-31T23:59:59'])(
    '%s は正しい',
    (text) => {
      expect(isLocalDateTime(text)).toBe(true);
    },
  );

  test.each([
    '2027-02-29T00:00:00',
    '2027-02-30T00:00:00',
    '2027-13-01T00:00:00',
    '2027-01-16T24:00:00',
    '2027-01-16T12:60:00',
    '2027-01-16T12:15:60',
    '2027-01-16T12:15',
    '2027-01-16',
    '2027-01-16T12:15:00+09:00',
    '2027-01-16T12:15:00Z',
    'あした',
    '',
  ])('%s は正しくない', (text) => {
    expect(isLocalDateTime(text)).toBe(false);
  });
});

describe('実在する日付かを調べる', () => {
  test.each(['2027-01-16', '2028-02-29', '2026-12-31'])('%s は正しい', (text) => {
    expect(isDate(text)).toBe(true);
  });

  test.each(['2027-02-30', '2027-13-01', '2027-1-16', '2027-01-16T00:00:00', 'あした', ''])(
    '%s は正しくない',
    (text) => {
      expect(isDate(text)).toBe(false);
    },
  );
});

test.each([
  ['10:00', '11:30', 90],
  ['12:30', '13:00', 30],
  ['10:00', '18:00', 480],
])('%s から %s までは%d分', (startTime, endTime, expected) => {
  expect(minutesBetween(startTime, endTime)).toBe(expected);
});

describe('日付を動かす', () => {
  test.each([
    ['2027-01-16', 1, '2027-01-17'],
    ['2027-01-31', 1, '2027-02-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2027-01-16', 30, '2027-02-15'],
    ['2027-01-16', 0, '2027-01-16'],
  ])('%s の %i 日後は %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  test('西暦9999年を越えると、日付とみなされない値になる', () => {
    expect(isDate(addDays('9999-12-31', 1))).toBe(false);
  });
});

describe('月を週に分ける', () => {
  const daysOf = (date: string) =>
    weeksOf(date).map((week) => week.map((day) => (day ? Number(day.slice(8)) : null)));

  test('月の外のマスは空ける', () => {
    expect(daysOf('2027-01-16')).toEqual([
      [null, null, null, null, null, 1, 2],
      [3, 4, 5, 6, 7, 8, 9],
      [10, 11, 12, 13, 14, 15, 16],
      [17, 18, 19, 20, 21, 22, 23],
      [24, 25, 26, 27, 28, 29, 30],
      [31, null, null, null, null, null, null],
    ]);
  });

  test('空きのない4週の月と、うるう年の2月', () => {
    expect(daysOf('2026-02-10')).toEqual([
      [1, 2, 3, 4, 5, 6, 7],
      [8, 9, 10, 11, 12, 13, 14],
      [15, 16, 17, 18, 19, 20, 21],
      [22, 23, 24, 25, 26, 27, 28],
    ]);
    expect(daysOf('2028-02-01').at(-1)).toEqual([27, 28, 29, null, null, null, null]);
  });

  test('日付は、選んだ月のものになる', () => {
    expect(weeksOf('2027-01-16').flat().filter(Boolean)).toHaveLength(31);
    expect(weeksOf('2027-01-16')[0]?.[5]).toBe('2027-01-01');
  });

  test('西暦9999年12月も分けられる', () => {
    expect(daysOf('9999-12-31').at(-1)).toEqual([26, 27, 28, 29, 30, 31, null]);
  });
});

test.each([
  ['10:00', 90, '11:30'],
  ['09:30', 30, '10:00'],
  ['13:15', 0, '13:15'],
  ['10:00', -30, '09:30'],
])('%sに%d分を足すと%s', (time, minutes, expected) => {
  expect(addMinutes(time, minutes)).toBe(expected);
});

test.each([
  ['2027-01-16', '12:29', true],
  ['2027-01-16', '12:30', false],
  ['2027-01-16', '12:31', false],
  ['2027-01-15', '18:00', true],
  ['2027-01-17', '10:00', false],
])('%s %sは、1月16日12:30:00より前か', (date, time, expected) => {
  expect(isBefore(date, time, '2027-01-16T12:30:00+09:00')).toBe(expected);
});

test.each([
  ['2027-01-16T15:29:59+09:00', false],
  ['2027-01-16T15:30:00+09:00', true],
  ['2027-01-16T15:30:01+09:00', true],
  ['2027-01-15T18:00:00+09:00', false],
  ['2027-01-17T00:00:00+09:00', true],
])('%s に、1月16日15:30になっているか', (now, expected) => {
  expect(isReached('2027-01-16', '15:30', now)).toBe(expected);
});

test.each([
  ['2027-01-16T11:30:00+09:00', '2027年1月16日（土）11:30'],
  ['2026-12-31T23:59:59+09:00', '2026年12月31日（木）23:59'],
])('日時 %s は「%s」と表示する', (dateTime, expected) => {
  expect(formatDateTime(dateTime)).toBe(expected);
});

test('月は「2027年1月」と表示する', () => {
  expect(formatMonth('2027-01-16')).toBe('2027年1月');
});

describe('時刻の一覧', () => {
  test('終了の時刻は含まない', () => {
    expect(timesFrom('10:00', '18:00', 60)).toEqual([
      '10:00',
      '11:00',
      '12:00',
      '13:00',
      '14:00',
      '15:00',
      '16:00',
      '17:00',
    ]);
    expect(timesFrom('09:30', '11:00', 30)).toEqual(['09:30', '10:00', '10:30']);
  });
});

test.each([
  ['2027-01-16', '2027年1月16日（土）'],
  ['2027-12-31', '2027年12月31日（金）'],
  ['2028-02-29', '2028年2月29日（火）'],
])('日付 %s は「%s」と表示する', (date, expected) => {
  expect(formatDate(date)).toBe(expected);
});

describe('時計の表示にする', () => {
  test.each([
    ['2027-01-16T12:15:00+09:00', '1月16日（土）12:15'],
    ['2027-01-17T00:05:00+09:00', '1月17日（日）00:05'],
    ['2027-01-18T09:05:59+09:00', '1月18日（月）09:05'],
    ['2027-01-19T10:00:00+09:00', '1月19日（火）10:00'],
    ['2027-01-20T10:00:00+09:00', '1月20日（水）10:00'],
    ['2027-01-21T10:00:00+09:00', '1月21日（木）10:00'],
    ['2027-01-01T00:05:00+09:00', '1月1日（金）00:05'],
    ['2026-12-31T23:59:59+09:00', '12月31日（木）23:59'],
  ])('%s は %s', (dateTime, expected) => {
    expect(formatClock(dateTime)).toBe(expected);
  });
});

test.each([
  ['前半', '11:30', '12:30', true],
  ['後半', '13:30', '14:30', true],
  ['内側', '12:30', '13:30', true],
  ['外側', '11:00', '15:00', true],
  ['同じ枠', '12:00', '14:00', true],
  ['直前', '11:00', '12:00', false],
  ['直後', '14:00', '15:00', false],
])('12:00〜14:00の%sの枠が、重なるか', (_name, startTime, endTime, expected) => {
  const slot = { startTime: '12:00', endTime: '14:00' };
  expect(overlaps({ startTime, endTime }, slot)).toBe(expected);
  expect(overlaps(slot, { startTime, endTime })).toBe(expected);
});

test('時間帯を、年のない日付で始めて書く', () => {
  const range = { date: '2027-01-16', startTime: '13:00', endTime: '15:00' };
  expect(formatTimeRange(range)).toBe('1月16日（土）13:00 – 15:00');
});
