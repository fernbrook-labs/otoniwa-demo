import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock } from '../src/server/clock.ts';
import { type Database, openDatabase } from '../src/server/database.ts';
import { resetEvaluationDatabase } from '../src/server/evaluation.ts';
import type { ReservationDetailResponse } from '../src/shared/api.ts';
import { insertEvent, insertReservation, makeTemporaryDir, removeDir } from './support/database.ts';

let dir: string;
let db: Database;
let app: FastifyInstance;

// R0001からR0007までが入った、評価用のDB
beforeEach(() => {
  dir = makeTemporaryDir();
  const file = path.join(dir, 'evaluation.db');
  resetEvaluationDatabase(file);
  db = openDatabase(file, { purpose: 'evaluation', create: false });
  app = createApp({
    clock: fixedClock('2027-01-16T12:15:00+09:00'),
    db,
    clientDir: import.meta.dirname,
  });
});

afterEach(async () => {
  await app.close();
  db.close();
  removeDir(dir);
});

function getDetail(number: string) {
  return app.inject(`/api/reservations/${encodeURIComponent(number)}`);
}

describe('予約の詳細の取得', () => {
  test('予約のすべての項目と操作履歴を返す', async () => {
    const response = await getDetail('R0001');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      reservation: {
        number: 'R0001',
        version: 1,
        status: 'settled',
        room: 'A',
        date: '2027-01-16',
        startTime: '10:00',
        endTime: '11:30',
        groupName: '水色楽団',
        people: 3,
        memo: '',
        price: 3000,
        createdAt: '2027-01-15T12:00:00+09:00',
        checkedInAt: '2027-01-16T10:00:00+09:00',
        settledAt: '2027-01-16T11:30:00+09:00',
        paymentMethod: 'cash',
        cancelReason: null,
      },
      events: [
        { type: 'created', occurredAt: '2027-01-15T12:00:00+09:00' },
        { type: 'checked_in', occurredAt: '2027-01-16T10:00:00+09:00' },
        { type: 'settled', occurredAt: '2027-01-16T11:30:00+09:00' },
      ].map((event) => ({ ...event, id: expect.any(Number) })),
      unsettled: null,
    });
  });

  test('履歴は日時の順に並べ、同じ日時なら記録した順にする', async () => {
    const id = insertReservation(db, { room: 'D' });
    for (const [type, occurredAt] of [
      ['cancelled', '2027-01-16T12:00:00+09:00'],
      ['settled', '2027-01-16T09:00:00+09:00'],
      ['checked_in', '2027-01-16T09:00:00+09:00'],
      ['created', '2027-01-15T12:00:00+09:00'],
    ] as const) {
      insertEvent(db, id, { type, occurredAt });
    }
    const { events } = (await getDetail('R0008')).json<ReservationDetailResponse>();
    expect(events.map(({ type }) => type)).toEqual([
      'created',
      'settled',
      'checked_in',
      'cancelled',
    ]);
  });

  test('キャンセルした予約も、理由と一緒に返す', async () => {
    insertReservation(db, { room: 'D', status: 'cancelled', cancelReason: '日程変更' });
    expect((await getDetail('R0008')).json()).toMatchObject({
      reservation: { number: 'R0008', status: 'cancelled', cancelReason: '日程変更' },
      events: [],
    });
  });

  test('桁が増えた番号も返す', async () => {
    insertReservation(db, { id: 10000, room: 'D' });
    expect((await getDetail('R10000')).json()).toMatchObject({
      reservation: { number: 'R10000' },
    });
  });

  test.each([
    'R0008',
    'R0000',
    'r0001',
    'R1',
    'R001',
    'R00001',
    '0001',
    'R0001x',
    'R-001',
    'R1e3',
    'R0001 ',
    'Ｒ０００１',
    `R${'9'.repeat(20)}`,
    `R${'9'.repeat(200)}`,
    '',
  ])('「%s」は、見つからないと返す', async (number) => {
    const response = await getDetail(number);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: 'not_found', message: expect.any(String) });
  });
});
