import { expect, test } from 'vitest';
import type { ReservationContent } from '../src/shared/api.ts';
import type { ReservationInput } from '../src/shared/booking.ts';
import { hasChanges, toContent } from '../src/shared/changes.ts';

const INPUT: ReservationInput = {
  date: '2027-01-16',
  startTime: '15:30',
  durationMinutes: 120,
  people: 3,
  room: 'A',
  groupName: '南風トリオ',
  memo: '',
};

const CONTENT: ReservationContent = {
  date: '2027-01-16',
  startTime: '15:30',
  endTime: '17:30',
  people: 3,
  room: 'A',
  groupName: '南風トリオ',
  memo: '',
  price: 4000,
};

test('入力から、終了時刻と料金を決める', () => {
  expect(toContent(INPUT)).toEqual(CONTENT);
});

test.each<Partial<ReservationContent>>([
  { date: '2027-01-17' },
  { startTime: '15:00' },
  { endTime: '17:00' },
  { people: 2 },
  { room: 'B' },
  { groupName: '南風' },
  { memo: '椅子を2脚' },
])('%j が違えば、変わった項目がある', (changes) => {
  expect(hasChanges(CONTENT, { ...CONTENT, ...changes })).toBe(true);
});

test('料金だけの違いは、変わった項目に数えない', () => {
  expect(hasChanges(CONTENT, CONTENT)).toBe(false);
  expect(hasChanges(CONTENT, { ...CONTENT, price: 3600 })).toBe(false);
});
