import { expect, test } from 'vitest';
import { formatDifference, formatPrice, priceOf, ROOMS } from '../src/shared/rooms.ts';

test('4室の定員と30分料金', () => {
  expect(ROOMS).toEqual([
    { id: 'A', capacity: 4, pricePer30Minutes: 1000 },
    { id: 'B', capacity: 6, pricePer30Minutes: 1200 },
    { id: 'C', capacity: 8, pricePer30Minutes: 1500 },
    { id: 'D', capacity: 10, pricePer30Minutes: 1800 },
  ]);
});

test.each([
  ['A', 60, 2000],
  ['B', 90, 3600],
  ['C', 120, 6000],
  ['D', 180, 10800],
] as const)('%s室%d分は%d円', (room, minutes, expected) => {
  expect(priceOf(room, minutes)).toBe(expected);
});

test('料金は、3桁ごとに区切って「円」を付ける', () => {
  expect(formatPrice(3000)).toBe('3,000円');
  expect(formatPrice(10800)).toBe('10,800円');
  expect(formatPrice(0)).toBe('0円');
});

test('差額は、増えるときに「＋」、減るときに「−」を付ける', () => {
  expect(formatDifference(800)).toBe('＋800円');
  expect(formatDifference(-1000)).toBe('−1,000円');
  expect(formatDifference(0)).toBe('0円');
});
