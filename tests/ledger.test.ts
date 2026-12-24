import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock } from '../src/server/clock.ts';
import {
  createTestDatabase,
  insertMaintenance,
  insertReservation,
  type TestDatabase,
} from './support/database.ts';

let database: TestDatabase;
let app: FastifyInstance;

beforeEach(() => {
  database = createTestDatabase();
  app = createApp({
    clock: fixedClock('2027-01-16T12:15:00+09:00'),
    db: database.db,
    clientDir: import.meta.dirname,
  });
});

afterEach(async () => {
  await app.close();
  database.remove();
});

function getLedger(query = '?date=2027-01-16') {
  return app.inject(`/api/ledger${query}`);
}

describe('台帳の取得', () => {
  test('予約と整備がない日は、0件と空の一覧を返す', async () => {
    const response = await getLedger();
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      date: '2027-01-16',
      reservationCount: 0,
      roomsInUse: 0,
      reservations: [],
      maintenances: [],
    });
  });

  test('予約と整備のすべての項目を返す', async () => {
    const { db } = database;
    insertReservation(db, {
      status: 'settled',
      room: 'C',
      startTime: '10:00',
      endTime: '12:00',
      groupName: '朝凪',
      people: 6,
      memo: 'マイク2本\n譜面台1台',
      price: 6000,
      paymentMethod: 'card',
    });
    insertMaintenance(db, { room: 'B', startTime: '14:00', endTime: '15:30', reason: '機材点検' });
    expect((await getLedger()).json()).toMatchObject({
      reservations: [
        {
          number: 'R0001',
          version: 1,
          status: 'settled',
          room: 'C',
          date: '2027-01-16',
          startTime: '10:00',
          endTime: '12:00',
          groupName: '朝凪',
          people: 6,
          memo: 'マイク2本\n譜面台1台',
          price: 6000,
          createdAt: '2027-01-15T12:00:00+09:00',
          checkedInAt: '2027-01-16T10:00:00+09:00',
          settledAt: '2027-01-16T11:00:00+09:00',
          paymentMethod: 'card',
          cancelReason: null,
        },
      ],
      maintenances: [
        {
          id: 1,
          version: 1,
          room: 'B',
          date: '2027-01-16',
          startTime: '14:00',
          endTime: '15:30',
          reason: '機材点検',
          createdAt: '2027-01-15T12:00:00+09:00',
          releasedAt: null,
        },
      ],
    });
  });

  test('その日のものだけを、開始時刻、室名の順に返す', async () => {
    const { db } = database;
    insertReservation(db, { room: 'D', startTime: '11:00', endTime: '12:00' });
    insertReservation(db, { room: 'B', startTime: '10:00', endTime: '12:00' });
    insertReservation(db, { room: 'A', startTime: '11:00', endTime: '12:00' });
    insertReservation(db, { date: '2027-01-15' });
    insertReservation(db, { date: '2027-01-17' });
    insertMaintenance(db, { room: 'C', startTime: '12:00', endTime: '13:00' });
    insertMaintenance(db, { room: 'C', startTime: '10:00', endTime: '11:00' });
    insertMaintenance(db, { date: '2027-01-15' });
    const { reservations, maintenances } = (await getLedger()).json();
    expect(reservations.map(({ number }: { number: string }) => number)).toEqual([
      'R0002',
      'R0003',
      'R0001',
    ]);
    expect(maintenances.map(({ id }: { id: number }) => id)).toEqual([2, 1]);
  });

  test('キャンセルした予約と、解除した整備は、一覧にも件数にも含めない', async () => {
    insertReservation(database.db, { status: 'cancelled' });
    insertMaintenance(database.db, { releasedAt: '2027-01-16T09:00:00+09:00' });
    expect((await getLedger()).json()).toMatchObject({
      reservationCount: 0,
      reservations: [],
      maintenances: [],
    });
  });

  test('利用中は、予約の数ではなく室の数を数える', async () => {
    const { db } = database;
    insertReservation(db, { status: 'in_use', room: 'A', startTime: '10:00', endTime: '11:00' });
    insertReservation(db, { status: 'in_use', room: 'A', startTime: '11:00', endTime: '12:00' });
    insertReservation(db, { status: 'in_use', room: 'B' });
    insertReservation(db, { status: 'settled', room: 'C' });
    insertReservation(db, { status: 'reserved', room: 'D' });
    expect((await getLedger()).json()).toMatchObject({ reservationCount: 5, roomsInUse: 2 });
  });

  test('9999件を超えたら、予約番号の桁が増える', async () => {
    insertReservation(database.db, { id: 9999, room: 'A' });
    insertReservation(database.db, { room: 'B' });
    const { reservations } = (await getLedger()).json();
    expect(reservations.map(({ number }: { number: string }) => number)).toEqual([
      'R9999',
      'R10000',
    ]);
  });
});

describe('日付の検査', () => {
  test.each([
    '?date=2027-02-30',
    '?date=2027-13-01',
    '?date=2027-1-16',
    '?date=2027-01-16T00:00:00',
    `?date=${encodeURIComponent('あした')}`,
    '?date=',
    '',
    '?date=2027-01-16&date=2027-01-17',
  ])('「%s」は、入力の誤りとして拒否する', async (query) => {
    const response = await getLedger(query);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({
      code: 'invalid_input',
      message: expect.any(String),
      fields: { date: expect.stringContaining('実在する日付') },
    });
  });

  test('うるう年の2月29日は受け付ける', async () => {
    expect((await getLedger('?date=2028-02-29')).statusCode).toBe(200);
  });
});

test('DBを読めないときは、内部の理由を見せずに500を返す', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  database.db.close();
  const response = await getLedger();
  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({
    code: 'server_error',
    message: 'サーバーで問題が起きました。もう一度お試しください。',
  });
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});
