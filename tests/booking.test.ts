import { describe, expect, test } from 'vitest';
import {
  type BookingConditions,
  checkBookingConditions,
  checkBookingDate,
  earliestStartTime,
  PEOPLE,
  START_TIMES,
} from '../src/shared/booking.ts';

const NOW = '2027-01-16T12:15:00+09:00';
const CONDITIONS: BookingConditions = {
  date: '2027-01-16',
  startTime: '13:00',
  durationMinutes: 90,
  people: 6,
};

/** 正しくない理由。項目ごとの文か、すべて正しければ null。 */
function check(changes: Partial<BookingConditions>, now = NOW) {
  return checkBookingConditions({ ...CONDITIONS, ...changes }, now);
}

/** 正しくないとされた項目。 */
function wrongFields(changes: Partial<BookingConditions>, now = NOW): string[] {
  return Object.keys(check(changes, now) ?? {});
}

test('開始時刻は、60分以上使える10:00から17:00まで', () => {
  expect(START_TIMES).toHaveLength(15);
  expect(START_TIMES[0]).toBe('10:00');
  expect(START_TIMES.at(-1)).toBe('17:00');
});

test('人数は、1人から10人まで', () => {
  expect(PEOPLE).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

describe('最も早い開始時刻', () => {
  test.each([
    ['2027-01-16', '09:00:00', '10:00'],
    ['2027-01-16', '12:15:00', '12:30'],
    ['2027-01-16', '12:30:00', '12:30'],
    ['2027-01-16', '12:30:01', '13:00'],
    ['2027-01-16', '16:45:00', '17:00'],
    ['2027-01-16', '17:00:00', '17:00'],
    ['2027-01-16', '17:00:01', null],
    ['2027-01-17', '17:45:00', '10:00'],
  ])('%s を、1月16日 %s に選ぶ', (date, time, expected) => {
    expect(earliestStartTime(date, `2027-01-16T${time}+09:00`)).toBe(expected);
  });
});

describe('利用日の検査', () => {
  test.each([
    ['2027-01-15', '過去の日付は選べません。1月16日（土）から2月15日（月）までの日付に'],
    ['2027-01-16', null],
    ['2027-02-15', null],
    ['2027-02-16', '選べるのは、30日後の2月15日（月）までです。'],
    ['2027-02-30', '実在する日付'],
    ['', '実在する日付'],
  ])('「%s」', (date, expected) => {
    const reason = checkBookingDate(date, NOW);
    if (expected === null) expect(reason).toBeNull();
    else expect(reason).toContain(expected);
  });

  test('30日後は、年をまたいでも数えられる', () => {
    const now = '2026-12-15T12:00:00+09:00';
    expect(checkBookingDate('2027-01-14', now)).toBeNull();
    expect(checkBookingDate('2027-01-15', now)).toContain('1月14日（木）');
  });
});

describe('条件の検査', () => {
  test('すべて正しければ、null を返す', () => {
    expect(check({})).toBeNull();
  });

  test.each([
    ['12:29:59', []],
    ['12:30:00', []],
    ['12:30:01', ['startTime']],
  ])('%sに、12:30の開始を選ぶ', (time, expected) => {
    expect(wrongFields({ startTime: '12:30' }, `2027-01-16T${time}+09:00`)).toEqual(expected);
  });

  test('過ぎた時刻には、選べる時刻を添える', () => {
    expect(check({ startTime: '12:00' })).toEqual({
      startTime: '12:00は、もう過ぎています。12:30以降を選んでください。',
    });
  });

  test('翌日なら、いまより早い時刻も選べる', () => {
    expect(check({ date: '2027-01-17', startTime: '10:00' })).toBeNull();
  });

  test('今日に始められる時刻が残っていなければ、利用日の変更を案内する', () => {
    const now = '2027-01-16T17:45:00+09:00';
    const expected = {
      startTime: '今日はもう、受け付けられる時刻がありません。利用日を変えてください。',
    };
    expect(check({ startTime: '' }, now)).toEqual(expected);
    expect(check({ startTime: '17:00', durationMinutes: 60 }, now)).toEqual(expected);
  });

  test.each(['09:30', '13:15', '17:30', '18:00', '9:30', '', '25:00', '13:00:00'])(
    '開始時刻「%s」は選べない',
    (startTime) => {
      expect(wrongFields({ startTime, durationMinutes: 60 })).toEqual(['startTime']);
    },
  );

  test.each([
    ['17:00', 60, []],
    ['17:00', 90, ['durationMinutes']],
    ['15:00', 180, []],
    ['15:30', 180, ['durationMinutes']],
  ])('%sから%d分', (startTime, durationMinutes, expected) => {
    expect(wrongFields({ startTime, durationMinutes })).toEqual(expected);
  });

  test.each([30, 45, 75, 210, 0, -60, 90.5, Number.NaN])('利用時間%dは選べない', (minutes) => {
    expect(wrongFields({ durationMinutes: minutes })).toEqual(['durationMinutes']);
  });

  test.each([0, 11, 1.5, -1, Number.NaN])('人数%dは選べない', (people) => {
    expect(wrongFields({ people })).toEqual(['people']);
  });

  test('過去の日付では、利用日の理由だけを返す', () => {
    expect(wrongFields({ date: '2027-01-15', startTime: '10:00' })).toEqual(['date']);
  });

  test('正しくない項目が複数あれば、すべて返す', () => {
    const conditions = { date: '', startTime: '', durationMinutes: 0, people: 0 };
    expect(wrongFields(conditions)).toEqual(['date', 'startTime', 'durationMinutes', 'people']);
  });
});
