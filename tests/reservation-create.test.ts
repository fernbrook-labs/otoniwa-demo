import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { fixedClock } from '../src/server/clock.ts';
import { type Database, openDatabase } from '../src/server/database.ts';
import { resetEvaluationDatabase } from '../src/server/evaluation.ts';
import type { AvailabilityResponse, ReservationDetailResponse } from '../src/shared/api.ts';
import type { ReservationInput } from '../src/shared/booking.ts';
import { dumpTables, insertReservation, makeTemporaryDir, removeDir } from './support/database.ts';

const NOW = '2027-01-16T12:15:00+09:00';

/** T03の「夜風」 */
const INPUT: ReservationInput = {
  date: '2027-01-16',
  startTime: '13:00',
  durationMinutes: 90,
  people: 6,
  room: 'D',
  groupName: '夜風',
  memo: '',
};

let dir: string;
let db: Database;
let app: FastifyInstance;

function openApp(now = NOW): { db: Database; app: FastifyInstance } {
  const connection = openDatabase(path.join(dir, 'evaluation.db'), {
    purpose: 'evaluation',
    create: false,
  });
  return {
    db: connection,
    app: createApp({ clock: fixedClock(now), db: connection, clientDir: import.meta.dirname }),
  };
}

// R0001からR0007までが入った、評価用のDB
beforeEach(() => {
  dir = makeTemporaryDir();
  resetEvaluationDatabase(path.join(dir, 'evaluation.db'));
  ({ db, app } = openApp());
});

afterEach(async () => {
  vi.restoreAllMocks();
  await app.close();
  db.close();
  removeDir(dir);
});

let keyCount = 0;

/** 確定操作の番号。呼ぶたびに違うものになる。 */
function createKey(): string {
  keyCount += 1;
  return keyCount.toString(16).padStart(32, '0');
}

function post(changes: object = {}, key = createKey(), target = app) {
  return target.inject({
    method: 'POST',
    url: '/api/reservations',
    headers: { 'idempotency-key': key },
    payload: { ...INPUT, ...changes },
  });
}

async function readDetail(number: string): Promise<ReservationDetailResponse> {
  return (await app.inject(`/api/reservations/${number}`)).json();
}

/** 拒否され、DBに何も残らない。 */
async function expectRejected(changes: object, status: number): Promise<{ fields?: object }> {
  const before = dumpTables(db);
  const response = await post(changes);
  expect(response.statusCode).toBe(status);
  expect(dumpTables(db)).toEqual(before);
  return response.json();
}

describe('予約の登録', () => {
  test('T03 T02の条件で登録すると、R0008が作成の履歴と一緒に残り、空室がなくなる', async () => {
    const response = await post();
    expect(response.statusCode).toBe(200);
    const reservation = {
      number: 'R0008',
      version: 1,
      status: 'reserved',
      room: 'D',
      date: '2027-01-16',
      startTime: '13:00',
      endTime: '14:30',
      groupName: '夜風',
      people: 6,
      memo: '',
      price: 5400,
      createdAt: NOW,
      checkedInAt: null,
      settledAt: null,
      paymentMethod: null,
      cancelReason: null,
    };
    expect(response.json()).toEqual({ reservation });
    expect(await readDetail('R0008')).toEqual({
      reservation,
      events: [{ id: expect.any(Number), type: 'created', occurredAt: NOW }],
    });
    const query = 'date=2027-01-16&startTime=13:00&durationMinutes=90&people=6';
    const { rooms } = (await app.inject(`/api/availability?${query}`)).json<AvailabilityResponse>();
    expect(rooms).toEqual([]);
  });

  test('T04 前後の枠に接するB室13:00から60分を、2,400円で登録できる', async () => {
    const response = await post({ room: 'B', durationMinutes: 60 });
    expect(response.json()).toMatchObject({
      reservation: { number: 'R0008', endTime: '14:00', price: 2400 },
    });
  });

  test.each([
    ['開始12:00', { startTime: '12:00' }, 'startTime'],
    ['開始13:15', { startTime: '13:15' }, 'startTime'],
    ['17:30から60分', { startTime: '17:30', durationMinutes: 60, room: 'C' }, 'startTime'],
    ['30分間', { durationMinutes: 30 }, 'durationMinutes'],
    ['A室に5人', { startTime: '14:00', room: 'A', people: 5 }, 'people'],
    ['全角空白だけの団体名', { groupName: '　　' }, 'groupName'],
  ])('T05 %sは、理由を付けて拒否し、何も残さない', async (_name, changes, field) => {
    const { fields } = await expectRejected(changes, 422);
    expect(fields).toEqual({ [field]: expect.any(String) });
  });

  test.each([
    ['10:00より前', { date: '2027-01-17', startTime: '09:30' }, 'startTime'],
    ['人数1.5', { people: 1.5 }, 'people'],
    ['文字の人数', { people: '6' }, 'people'],
    ['0人', { people: 0 }, 'people'],
    ['11人', { people: 11 }, 'people'],
    ['ない部屋', { room: 'E' }, 'room'],
    ['部屋の指定なし', { room: undefined }, 'room'],
    ['文字でない団体名', { groupName: 1 }, 'groupName'],
    ['前日', { date: '2027-01-15' }, 'date'],
  ])('%sも拒否する', async (_name, changes, field) => {
    const { fields } = await expectRejected(changes, 422);
    expect(fields).toEqual({ [field]: expect.any(String) });
  });

  test('T16 30日後の2月15日は登録でき、2月16日は拒否する', async () => {
    const slot = { startTime: '10:00', durationMinutes: 60 };
    await expectRejected({ ...slot, date: '2027-02-16' }, 422);
    const response = await post({ ...slot, date: '2027-02-15' });
    expect(response.json()).toMatchObject({ reservation: { date: '2027-02-15', price: 3600 } });
  });

  test.each([
    ['予約', { room: 'C', durationMinutes: 60 }],
    ['整備', { room: 'B', startTime: '13:30', durationMinutes: 60 }],
  ])('%sと重なる枠は、競合として拒否する', async (_name, changes) => {
    const body = await expectRejected(changes, 409);
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
  });
});

describe('団体名とメモ', () => {
  test('前後の空白を除いて保存する', async () => {
    const response = await post({ groupName: '　夜風 \n', memo: '\n 椅子を2脚\n追加 ' });
    expect(response.json()).toMatchObject({
      reservation: { groupName: '夜風', memo: '椅子を2脚\n追加' },
    });
  });

  test.each([
    ['40文字', '夜'.repeat(40)],
    ['絵文字40個', '🎸'.repeat(40)],
    ['前後の空白を除くと40文字', ` ${'夜'.repeat(40)}　`],
  ])('%sの団体名は登録できる', async (_name, groupName) => {
    const response = await post({ groupName });
    expect(response.json()).toMatchObject({ reservation: { groupName: groupName.trim() } });
  });

  test.each([
    ['空', ''],
    ['41文字', '夜'.repeat(41)],
    ['絵文字41個', '🎸'.repeat(41)],
    ['途中に改行', '夜\n風'],
    ['途中にU+2028', '夜\u2028風'],
  ])('%sの団体名は拒否する', async (_name, groupName) => {
    const { fields } = await expectRejected({ groupName }, 422);
    expect(fields).toEqual({ groupName: expect.any(String) });
  });

  test('メモは200文字まで登録できる', async () => {
    const { fields } = await expectRejected({ memo: '🎸'.repeat(201) }, 422);
    expect(fields).toEqual({ memo: expect.stringContaining('201文字') });
    const response = await post({ memo: '🎸'.repeat(200) });
    expect(response.json()).toMatchObject({ reservation: { memo: '🎸'.repeat(200) } });
  });
});

describe('再送と、反映の確認', () => {
  test('T18 同じ番号の要求には、何も増やさずに最初の応答を返す', async () => {
    const key = createKey();
    const first = await post({}, key);
    const before = dumpTables(db);
    const second = await post({}, key);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(dumpTables(db)).toEqual(before);
    expect((await readDetail('R0008')).events).toHaveLength(1);
  });

  test('T18 同じ番号の要求が2つの接続から同時に届いても、1回だけ反映する', async () => {
    const key = createKey();
    const other = openApp();
    const [first, second] = await Promise.all([post({}, key), post({}, key, other.app)]);
    expect(first.json()).toMatchObject({ reservation: { number: 'R0008' } });
    expect(second.json()).toEqual(first.json());
    expect(db.prepare('SELECT count(*) FROM reservations').pluck().get()).toBe(8);
    await other.app.close();
    other.db.close();
  });

  test('開始時刻を過ぎてから再送しても、最初の応答を返す', async () => {
    const key = createKey();
    const first = await post({}, key);
    const later = openApp('2027-01-16T15:00:00+09:00');
    const second = await post({}, key, later.app);
    expect(second.json()).toEqual(first.json());
    await later.app.close();
    later.db.close();
  });

  test('反映された操作は最初の応答を、まだの操作は null を返す', async () => {
    const key = createKey();
    const check = async () => (await app.inject(`/api/operations/${key}`)).json();
    expect(await check()).toEqual({ response: null });
    await post({ startTime: '12:00' }, key);
    expect(await check()).toEqual({ response: null });
    // 拒否された操作の番号は、直した内容でそのまま使える
    const response = await post({}, key);
    expect(await check()).toEqual({ response: response.json() });
  });

  test('同じ番号を違う内容に使うと拒否し、何も増やさない', async () => {
    const key = createKey();
    await post({}, key);
    const before = dumpTables(db);
    const response = await post({ room: 'B', durationMinutes: 60 }, key);
    expect(response.statusCode).toBe(400);
    expect(dumpTables(db)).toEqual(before);
  });

  test.each([undefined, '', 'abc', '0'.repeat(33)])('番号が %j の要求は拒否する', async (key) => {
    const before = dumpTables(db);
    const response = await app.inject({
      method: 'POST',
      url: '/api/reservations',
      ...(key !== undefined && { headers: { 'idempotency-key': key } }),
      payload: INPUT,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'bad_request' });
    expect(dumpTables(db)).toEqual(before);
  });

  test.each(['', 'null', '[]x', '"夜風"', '1'])('本文が %j の要求は拒否する', async (payload) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/reservations',
      headers: { 'idempotency-key': createKey(), 'content-type': 'application/json' },
      payload,
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('同時の確定と、途中の失敗', () => {
  test('T12 同じ枠を2つの接続から同時に確定すると、1件だけ成立する', async () => {
    const other = openApp();
    const responses = await Promise.all([
      post(),
      post({ groupName: '朝霧' }, createKey(), other.app),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const count = db
      .prepare("SELECT count(*) FROM reservations WHERE room = 'D' AND start_time = '13:00'")
      .pluck()
      .get();
    expect(count).toBe(1);
    await other.app.close();
    other.db.close();
  });

  test.each(['reservations', 'reservation_events', 'operations'])(
    '%s への保存に失敗すると何も残さず、同じ番号でやり直せる',
    async (table) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      db.exec(`CREATE TRIGGER failure AFTER INSERT ON ${table}
        BEGIN SELECT RAISE(ABORT, '試験のための失敗'); END`);
      const key = createKey();
      const before = dumpTables(db);
      const failed = await post({}, key);
      expect(failed.statusCode).toBe(500);
      expect(failed.json()).toMatchObject({ code: 'server_error' });
      expect(dumpTables(db)).toEqual(before);

      db.exec('DROP TRIGGER failure');
      const response = await post({}, key);
      expect(response.json()).toMatchObject({ reservation: { number: 'R0008' } });
    },
  );

  test('キャンセルした予約があっても、番号は使い回さない', async () => {
    insertReservation(db, { status: 'cancelled' });
    const response = await post();
    expect(response.json()).toMatchObject({ reservation: { number: 'R0009' } });
  });
});
