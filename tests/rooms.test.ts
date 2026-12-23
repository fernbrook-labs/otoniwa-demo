import { expect, test } from 'vitest';
import { priceOf, ROOMS } from '../src/shared/rooms.ts';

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
