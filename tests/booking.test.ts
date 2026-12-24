import { describe, expect, test } from 'vitest';
import {
  type BookingConditions,
  checkBookingConditions,
  checkBookingDate,
  earliestStartTime,
  PEOPLE,
  parseReservationInput,
  type ReservationDraft,
  START_TIMES,
} from '../src/shared/booking.ts';
import { MAINTENANCE_START_TIMES } from '../src/shared/maintenance.ts';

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

  test('整備の時刻から選ぶときは、17:30までのものになる', () => {
    const earliest = (time: string) =>
      earliestStartTime('2027-01-16', `2027-01-16T${time}+09:00`, MAINTENANCE_START_TIMES);
    expect(earliest('17:00:01')).toBe('17:30');
    expect(earliest('17:30:00')).toBe('17:30');
    expect(earliest('17:30:01')).toBeNull();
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
    // 短くしても受け付けられないので、利用時間の理由は出さない
    expect(check({ startTime: '17:00', durationMinutes: 90 }, now)).toEqual(expected);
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

describe('登録する内容の検査', () => {
  const DRAFT: ReservationDraft = { ...CONDITIONS, room: 'D', groupName: '夜風', memo: '' };

  function parse(changes: Partial<ReservationDraft>) {
    return parseReservationInput({ ...DRAFT, ...changes }, NOW);
  }

  test('正しければ、前後の空白を除いた内容を返す', () => {
    const { input, errors } = parse({ groupName: '　夜 風\n', memo: ' 椅子を2脚\n追加　' });
    expect(errors).toBeNull();
    expect(input).toEqual({ ...DRAFT, groupName: '夜 風', memo: '椅子を2脚\n追加' });
  });

  test.each([
    ['A', 4],
    ['B', 6],
    ['C', 8],
    ['D', 10],
  ])('%s室は%d人まで', (room, capacity) => {
    expect(parse({ room, people: capacity }).errors).toBeNull();
    if (capacity === 10) return;
    expect(parse({ room, people: capacity + 1 }).errors).toEqual({
      people: `${room}室の定員は${capacity}人です。人数か部屋を変えてください。`,
    });
  });

  test.each([null, '', 'E', 'a'])('部屋が %j なら、部屋の理由を返す', (room) => {
    expect(parse({ room }).errors).toEqual({ room: '部屋を選んでください。' });
  });

  test.each([
    ['', '団体名を入力してください。'],
    ['　 \n', '団体名を入力してください。'],
    ['夜\n風', '団体名には、改行を入れられません。'],
    ['夜'.repeat(41), '団体名は40文字までです。いまは41文字あります。'],
    ['🎸'.repeat(41), '団体名は40文字までです。いまは41文字あります。'],
  ])('団体名 %j は、理由を付けて拒否する', (groupName, reason) => {
    expect(parse({ groupName })).toEqual({ input: null, errors: { groupName: reason } });
  });

  test('メモは200文字まで', () => {
    expect(parse({ memo: '🎸'.repeat(200) }).errors).toBeNull();
    expect(parse({ memo: '夜'.repeat(201) }).errors).toEqual({
      memo: 'メモは200文字までです。いまは201文字あります。',
    });
  });

  test('条件、部屋、団体名、メモの理由を、まとめて返す', () => {
    const { errors } = parse({ people: 0, room: null, groupName: '', memo: '夜'.repeat(201) });
    expect(Object.keys(errors ?? {})).toEqual(['people', 'room', 'groupName', 'memo']);
  });
});
