import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock } from '../src/server/clock.ts';
import { type Database, openDatabase } from '../src/server/database.ts';
import { resetEvaluationDatabase } from '../src/server/evaluation.ts';
import type { ReservationSearchResponse } from '../src/shared/api.ts';
import { DATE_FORMAT_ERROR } from '../src/shared/datetime.ts';
import { insertReservation, makeTemporaryDir, removeDir } from './support/database.ts';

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

function search(conditions: Record<string, string> | string = {}) {
  return app.inject(`/api/reservations?${new URLSearchParams(conditions)}`);
}

/** 見つかった予約の番号を、並び順のままつなげたもの。 */
async function searchNumbers(conditions: Record<string, string> = {}): Promise<string> {
  const response = await search(conditions);
  expect(response.statusCode).toBe(200);
  const { reservations } = response.json<ReservationSearchResponse>();
  return reservations.map(({ number }) => number).join(' ');
}

const ALL = 'R0001 R0005 R0004 R0002 R0006 R0007 R0003';

describe('予約の検索', () => {
  test('条件がなければ、利用日、開始時刻、室名、予約番号の順に全件を返す', async () => {
    expect(await searchNumbers()).toBe(ALL);
    expect(await searchNumbers({ keyword: ' 　', from: '', to: '', status: '' })).toBe(ALL);

    const slot = { startTime: '15:30', endTime: '17:30' } as const;
    insertReservation(db, { ...slot, status: 'cancelled' });
    insertReservation(db, { ...slot, date: '2027-01-17' });
    insertReservation(db, { ...slot, date: '2027-01-15' });
    expect(await searchNumbers()).toBe(`R0010 ${ALL} R0008 R0009`);
  });

  test('1件ごとに、詳細と同じ項目を返す', async () => {
    const response = await search({ keyword: 'R0005' });
    expect(response.headers['cache-control']).toBe('no-store');
    const { reservation } = (await app.inject('/api/reservations/R0005')).json();
    expect(response.json()).toEqual({ reservations: [reservation] });
  });

  test.each([
    ['R0003', 'R0003'],
    [' r0003 ', 'R0003'],
    ['Ｒ０００３', 'R0003'],
    ['　ｒ０００３　', 'R0003'],
    ['R000', ''],
    ['0003', ''],
    ['R3', ''],
    ['R00003', ''],
    ['R0008', ''],
  ])('「%s」は、番号の全体が一致する予約だけを見つける', async (keyword, numbers) => {
    expect(await searchNumbers({ keyword })).toBe(numbers);
  });

  test('桁の増えた番号も、番号に見える団体名も見つかる', async () => {
    insertReservation(db, { id: 10000, date: '2027-01-17', groupName: 'r0003の会' });
    expect(await searchNumbers({ keyword: 'r10000' })).toBe('R10000');
    expect(await searchNumbers({ keyword: 'R0003' })).toBe('R0003 R10000');
  });

  test('団体名は、一部が一致すれば見つかる', async () => {
    expect(await searchNumbers({ keyword: 'ラ' })).toBe('R0002 R0006');
    expect(await searchNumbers({ keyword: 'ラブ' })).toBe('R0002');
    expect(await searchNumbers({ keyword: 'ラ ブ' })).toBe('');
  });

  test('団体名の英字は、大文字と小文字を区別しない', async () => {
    insertReservation(db, { groupName: 'Blue Note', date: '2027-01-17' });
    insertReservation(db, { groupName: 'ＡＢＣ楽団', date: '2027-01-17', room: 'B' });
    expect(await searchNumbers({ keyword: 'bLUE n' })).toBe('R0008');
    expect(await searchNumbers({ keyword: 'Ａ' })).toBe('R0009');
  });

  test.each(['%', '_', '\\', "'", '100%'])('「%s」は、その文字として探す', async (keyword) => {
    expect(await searchNumbers({ keyword })).toBe('');
    insertReservation(db, { date: '2027-01-17', groupName: `夜${keyword}風` });
    expect(await searchNumbers({ keyword })).toBe('R0008');
  });

  test('利用日は、始まりだけ、終わりだけ、両方で絞り込める', async () => {
    expect(await searchNumbers({ from: '2027-01-16', to: '2027-01-16' })).toBe(ALL);
    expect(await searchNumbers({ from: '2027-01-17' })).toBe('');
    insertReservation(db, { date: '2027-01-15' });
    insertReservation(db, { date: '2027-01-17' });
    expect(await searchNumbers({ from: '2027-01-16' })).toBe(`${ALL} R0009`);
    expect(await searchNumbers({ to: '2027-01-16' })).toBe(`R0008 ${ALL}`);
    expect(await searchNumbers({ from: '2027-01-16', to: '2027-01-16' })).toBe(ALL);
    expect(await searchNumbers({ from: '2027-01-18' })).toBe('');
  });

  test.each([
    ['reserved', 'R0006 R0007 R0003'],
    ['in_use', 'R0004 R0002'],
    ['settled', 'R0001 R0005'],
    ['cancelled', 'R0008'],
  ])('状態を %s にすると、その状態の予約だけを見つける', async (status, numbers) => {
    insertReservation(db, { status: 'cancelled', groupName: '夜風' });
    expect(await searchNumbers({ status })).toBe(numbers);
  });

  test('キャンセルした予約は、状態を指定しなければ見つかる', async () => {
    insertReservation(db, { status: 'cancelled', groupName: '夜風' });
    expect(await searchNumbers({ keyword: '夜風' })).toBe('R0008');
    expect(await searchNumbers({ keyword: '夜風', status: 'reserved' })).toBe('');
  });

  test('指定した条件を、すべて満たす予約だけを見つける', async () => {
    insertReservation(db, { date: '2027-01-17', groupName: '月曜クラブ' });
    expect(await searchNumbers({ keyword: 'ラ', status: 'in_use' })).toBe('R0002');
    const conditions = { keyword: 'ラ', from: '2027-01-16', to: '2027-01-17', status: 'reserved' };
    expect(await searchNumbers(conditions)).toBe('R0006 R0008');
    expect(await searchNumbers({ ...conditions, from: '2027-01-17' })).toBe('R0008');
    expect(await searchNumbers({ ...conditions, to: '2027-01-16' })).toBe('R0006');
  });
});

describe('正しくない条件', () => {
  test.each([
    [{ from: '2027-02-30' }, { from: DATE_FORMAT_ERROR }],
    [{ to: '1月16日' }, { to: DATE_FORMAT_ERROR }],
    [{ from: '2027-01-17', to: '2027-01-16' }, { to: '始まりより前の日付です。' }],
    [{ status: 'done' }, { status: expect.any(String) }],
  ])('%o は、欄の理由と一緒に拒否する', async (conditions, fields) => {
    const response = await search(conditions);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'invalid_input', fields });
  });

  test.each([
    'keyword=a&keyword=b',
    'from=2027-01-16&from=2027-01-17',
    'to=2027-01-16&to=2027-01-17',
    'status=reserved&status=in_use',
  ])('同じ条件が2つある %s は、全件を返さずに拒否する', async (query) => {
    const response = await search(query);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'bad_request' });
  });
});
