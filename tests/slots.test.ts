import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { findOccupiedRooms } from '../src/server/slots.ts';
import {
  createTestDatabase,
  insertMaintenance,
  insertReservation,
  type TestDatabase,
} from './support/database.ts';

const SLOT = { room: 'B', date: '2027-01-16', startTime: '12:00', endTime: '14:00' } as const;

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.remove();
});

function occupiedRooms(startTime: string, endTime: string, date: string = SLOT.date) {
  return findOccupiedRooms(database.db, { date, startTime, endTime });
}

describe.each([
  ['予約', insertReservation],
  ['整備', insertMaintenance],
] as const)('B室の12:00〜14:00に%sがあるとき', (_name, insert) => {
  beforeEach(() => {
    insert(database.db, SLOT);
  });

  test.each([
    ['前半', '11:00', '13:00'],
    ['後半', '13:00', '15:00'],
    ['内側', '12:30', '13:30'],
    ['外側', '11:00', '15:00'],
    ['同じ枠', '12:00', '14:00'],
  ])('%sに重なる %s〜%s は、B室だけがふさがっている', (_position, startTime, endTime) => {
    expect(occupiedRooms(startTime, endTime)).toEqual(['B']);
  });

  test.each([
    ['前', '10:00', '12:00'],
    ['後', '14:00', '16:00'],
  ])('%sに接する %s〜%s は、どの室も空いている', (_position, startTime, endTime) => {
    expect(occupiedRooms(startTime, endTime)).toEqual([]);
  });

  test('別の日の同じ時間は、どの室も空いている', () => {
    expect(occupiedRooms('12:00', '14:00', '2027-01-15')).toEqual([]);
    expect(occupiedRooms('12:00', '14:00', '2027-01-17')).toEqual([]);
  });
});

test('キャンセルした予約と、解除した整備は、室をふさがない', () => {
  insertReservation(database.db, { ...SLOT, status: 'cancelled' });
  insertMaintenance(database.db, { ...SLOT, releasedAt: '2027-01-16T10:00:00+09:00' });
  expect(occupiedRooms('12:00', '14:00')).toEqual([]);
});

test.each(['in_use', 'settled'] as const)('%s の予約は、室をふさぐ', (status) => {
  insertReservation(database.db, { ...SLOT, status });
  expect(occupiedRooms('13:00', '15:00')).toEqual(['B']);
});

test('除く予約を渡すと、その予約だけを数えない', () => {
  const { db } = database;
  const id = insertReservation(db, SLOT);
  // 番号が同じ整備は、予約とは別のもの
  const maintenanceId = insertMaintenance(db, { ...SLOT, room: 'A' });
  expect(maintenanceId).toBe(id);
  insertReservation(db, { ...SLOT, room: 'C' });
  expect(findOccupiedRooms(db, SLOT)).toEqual(['A', 'B', 'C']);
  expect(findOccupiedRooms(db, SLOT, id)).toEqual(['A', 'C']);
});

test('ふさがっている室を、重複なく室名の順に返す', () => {
  insertMaintenance(database.db, { ...SLOT, room: 'D' });
  insertReservation(database.db, { ...SLOT, room: 'A', endTime: '13:00' });
  insertReservation(database.db, { ...SLOT, room: 'A', startTime: '13:00' });
  expect(occupiedRooms('12:00', '14:00')).toEqual(['A', 'D']);
});
