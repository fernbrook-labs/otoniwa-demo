import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock } from '../src/server/clock.ts';
import type { AvailabilityResponse } from '../src/shared/api.ts';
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

/** T02の条件 */
const CONDITIONS = {
  date: '2027-01-16',
  startTime: '13:00',
  durationMinutes: '90',
  people: '6',
};

function search(changes: Record<string, string> = {}) {
  const query = new URLSearchParams({ ...CONDITIONS, ...changes });
  return app.inject(`/api/availability?${query}`);
}

/** 空室を、料金を付けずに並べたもの。 */
async function searchRooms(changes: Record<string, string> = {}): Promise<string> {
  const response = await search(changes);
  expect(response.statusCode).toBe(200);
  const { rooms } = response.json<AvailabilityResponse>();
  return rooms.map(({ room }) => room).join('');
}

describe('空室検索', () => {
  test('T02 13:00から90分、6人なら、D室だけが5,400円で見つかる', async () => {
    insertReservation(database.db, { room: 'B', startTime: '11:00', endTime: '13:00' });
    insertMaintenance(database.db, { room: 'B', startTime: '14:00', endTime: '15:30' });
    insertReservation(database.db, { room: 'C', startTime: '13:00', endTime: '15:00' });
    const response = await search();
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ rooms: [{ room: 'D', price: 5400 }] });
  });

  test('空いている全室を、総額の安い順に返す', async () => {
    const response = await search({ date: '2027-01-20', startTime: '10:00', people: '1' });
    expect(response.json()).toEqual({
      rooms: [
        { room: 'A', price: 3000 },
        { room: 'B', price: 3600 },
        { room: 'C', price: 4500 },
        { room: 'D', price: 5400 },
      ],
    });
  });

  test.each([
    ['4', 'ABCD'],
    ['5', 'BCD'],
    ['7', 'CD'],
    ['9', 'D'],
    ['10', 'D'],
  ])('%s人なら、定員の足りる%sだけを返す', async (people, expected) => {
    expect(await searchRooms({ people })).toBe(expected);
  });

  test('一部でも重なる部屋を除き、接しているだけなら除かない', async () => {
    insertReservation(database.db, { room: 'A', startTime: '14:00', endTime: '15:00' });
    insertMaintenance(database.db, { room: 'B', startTime: '12:30', endTime: '13:30' });
    insertReservation(database.db, { room: 'C', startTime: '12:00', endTime: '13:00' });
    insertMaintenance(database.db, { room: 'D', startTime: '14:30', endTime: '15:00' });
    expect(await searchRooms({ people: '1' })).toBe('CD');
    expect(await searchRooms({ people: '1', durationMinutes: '60' })).toBe('ACD');
  });

  test('キャンセルした予約と、解除した整備は、部屋をふさがない', async () => {
    insertReservation(database.db, {
      room: 'C',
      startTime: '13:00',
      endTime: '14:00',
      status: 'cancelled',
    });
    const id = insertMaintenance(database.db, {
      room: 'D',
      startTime: '13:00',
      endTime: '14:00',
    });
    database.db
      .prepare('UPDATE maintenances SET released_at = ? WHERE id = ?')
      .run('2027-01-16T12:00:00+09:00', id);
    expect(await searchRooms()).toBe('BCD');
  });

  test('すべてふさがっていれば、空の一覧を返す', async () => {
    for (const room of ['B', 'C', 'D'] as const) {
      insertReservation(database.db, { room, startTime: '13:00', endTime: '14:00' });
    }
    const response = await search();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ rooms: [] });
  });

  test('30日後まで検索できる', async () => {
    expect(await searchRooms({ date: '2027-02-15', people: '1' })).toBe('ABCD');
  });
});

describe('正しくない条件', () => {
  test.each([
    ['過去の開始', { startTime: '12:00' }, ['startTime']],
    ['30分おきでない開始', { startTime: '13:15' }, ['startTime']],
    ['開店より前', { date: '2027-01-17', startTime: '09:30' }, ['startTime']],
    ['閉店の時刻', { startTime: '18:00' }, ['startTime']],
    ['17:30から60分', { startTime: '17:30', durationMinutes: '60' }, ['startTime']],
    ['17:00から90分', { startTime: '17:00' }, ['durationMinutes']],
    ['30分間', { durationMinutes: '30' }, ['durationMinutes']],
    ['75分間', { durationMinutes: '75' }, ['durationMinutes']],
    ['210分間', { durationMinutes: '210' }, ['durationMinutes']],
    ['0人', { people: '0' }, ['people']],
    ['11人', { people: '11' }, ['people']],
    ['1.5人', { people: '1.5' }, ['people']],
    ['数にならない人数', { people: '六' }, ['people']],
    ['前日', { date: '2027-01-15' }, ['date']],
    ['31日後', { date: '2027-02-16' }, ['date']],
    ['実在しない日付', { date: '2027-02-30' }, ['date']],
  ])('%sは、項目と理由を付けて拒否する', async (_name, changes, fields) => {
    const response = await search(changes);
    expect(response.statusCode).toBe(422);
    const body = response.json();
    expect(body).toMatchObject({ code: 'invalid_input', message: expect.any(String) });
    expect(Object.keys(body.fields)).toEqual(fields);
  });

  test('何も指定しなければ、すべての項目の理由を返す', async () => {
    const response = await app.inject('/api/availability');
    expect(response.statusCode).toBe(422);
    expect(Object.keys(response.json().fields)).toEqual([
      'date',
      'startTime',
      'durationMinutes',
      'people',
    ]);
  });

  test.each(['date', 'startTime', 'durationMinutes', 'people'] as const)(
    '%s が2つあれば、その項目を拒否する',
    async (name) => {
      const query = new URLSearchParams(CONDITIONS);
      query.append(name, CONDITIONS[name]);
      const response = await app.inject(`/api/availability?${query}`);
      expect(response.statusCode).toBe(422);
      expect(Object.keys(response.json().fields)).toEqual([name]);
    },
  );

  test.each([
    ['12:30:00', 200],
    ['12:30:01', 422],
  ])('%sに12:30の開始を検索すると、%dを返す', async (time, expected) => {
    const later = createApp({
      clock: fixedClock(`2027-01-16T${time}+09:00`),
      db: database.db,
      clientDir: import.meta.dirname,
    });
    const query = new URLSearchParams({ ...CONDITIONS, startTime: '12:30' });
    const response = await later.inject(`/api/availability?${query}`);
    expect(response.statusCode).toBe(expected);
    await later.close();
  });
});
