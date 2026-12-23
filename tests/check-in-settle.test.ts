import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AvailabilityResponse, LedgerResponse } from '../src/shared/api.ts';
import type { RoomId } from '../src/shared/rooms.ts';
import {
  createKey,
  expectNoEffect,
  NOW,
  readDetail,
  setUpEvaluation,
  type TestApp,
} from './support/app.ts';
import { dumpTables, insertReservation } from './support/database.ts';

const AT_13 = '2027-01-16T13:00:00+09:00';
const AT_1530 = '2027-01-16T15:30:00+09:00';

const evaluation = setUpEvaluation();
/** 12:15 に固定したアプリ */
let app: TestApp;

beforeEach(() => {
  app = evaluation.open();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Options {
  now?: string;
  key?: string;
  body?: object;
}

function checkIn(number: string, { now = AT_13, key, body }: Options = {}) {
  const url = `/api/reservations/${number}/check-in`;
  return evaluation.open(now).post(url, { expectedVersion: 1, ...body }, key);
}

function settle(number: string, { now = NOW, key, body }: Options = {}) {
  const url = `/api/reservations/${number}/settle`;
  return evaluation
    .open(now)
    .post(url, { expectedVersion: 1, paymentMethod: 'card', ...body }, key);
}

/** 拒否され、予約も履歴も変わらない。 */
function expectRejected(status: number, send: () => ReturnType<TestApp['post']>) {
  return expectNoEffect(app, status, send);
}

async function readLedger(target = app): Promise<LedgerResponse> {
  return (await target.inject('/api/ledger?date=2027-01-16')).json();
}

describe('入室', () => {
  test('T09 開始時刻の13:00に入室すると、利用中になり、入室の履歴が残る', async () => {
    const { reservation: before, events } = await readDetail(app, 'R0006');
    const response = await checkIn('R0006');
    expect(response.statusCode).toBe(200);
    const reservation = { ...before, version: 2, status: 'in_use', checkedInAt: AT_13 };
    expect(response.json()).toEqual({ reservation });
    expect(await readDetail(app, 'R0006')).toEqual({
      reservation,
      events: [...events, { id: expect.any(Number), type: 'checked_in', occurredAt: AT_13 }],
      unsettled: null,
    });
    expect(await readLedger()).toMatchObject({ reservationCount: 7, roomsInUse: 3 });
  });

  test('終了時刻の直前まで入室できる', async () => {
    const response = await checkIn('R0006', { now: '2027-01-16T14:59:59+09:00' });
    expect(response.json()).toMatchObject({ reservation: { status: 'in_use' } });
  });

  test.each([
    [NOW, '開始時刻になるまで、入室にできません。'],
    ['2027-01-16T12:59:59+09:00', '開始時刻になるまで、入室にできません。'],
    ['2027-01-15T14:00:00+09:00', '開始時刻になるまで、入室にできません。'],
    ['2027-01-16T15:00:00+09:00', '終了時刻になったので、もう入室にできません。'],
    ['2027-01-17T14:00:00+09:00', '終了時刻になったので、もう入室にできません。'],
  ])('T09 %s には入室できない', async (now, message) => {
    const body = await expectRejected(409, () => checkIn('R0006', { now }));
    expect(body).toEqual({ code: 'not_allowed', message });
  });

  // 時刻は合っていて、状態だけが合わない予約
  test.each([
    ['利用中', 'R0002', NOW],
    ['精算済', 'R0001', '2027-01-16T10:30:00+09:00'],
    ['キャンセル済', 'R0008', '2027-01-16T10:30:00+09:00'],
  ])('%sの予約は入室にできない', async (_name, number, now) => {
    insertReservation(app.db, { status: 'cancelled', room: 'D' });
    const body = await expectRejected(409, () => checkIn(number, { now }));
    expect(body).toEqual({
      code: 'not_allowed',
      message: '入室にできるのは、予約済の予約だけです。',
    });
  });
});

describe('同じ部屋に、未精算の予約が残っているとき', () => {
  test('入室を拒否し、先に精算する予約を知らせる。精算すると入室できる', async () => {
    const { reservation: unsettled } = await readDetail(app, 'R0002');
    expect((await readDetail(app, 'R0003')).unsettled).toEqual(unsettled);
    const body = await expectRejected(409, () => checkIn('R0003', { now: AT_1530 }));
    expect(body).toEqual({
      code: 'not_allowed',
      message: '同じ部屋のR0002（月曜クラブ）の精算が、先に必要です。',
    });

    await settle('R0002', { now: AT_1530 });
    expect((await readDetail(app, 'R0003')).unsettled).toBeNull();
    const response = await checkIn('R0003', { now: AT_1530 });
    expect(response.json()).toMatchObject({ reservation: { status: 'in_use' } });
  });

  test('前の日の予約も含めて、利用日時の早いものから知らせる', async () => {
    const values = { status: 'in_use', room: 'C' } as const;
    insertReservation(app.db, {
      ...values,
      date: '2027-01-15',
      startTime: '16:00',
      endTime: '17:00',
    });
    insertReservation(app.db, { ...values, date: '2027-01-15', startTime: '10:00' });
    insertReservation(app.db, {
      ...values,
      date: '2027-01-14',
      startTime: '17:00',
      endTime: '18:00',
    });
    for (const number of ['R0010', 'R0009', 'R0008']) {
      const body = await expectRejected(409, () => checkIn('R0006'));
      expect(body.message).toContain(number);
      expect((await readDetail(app, 'R0006')).unsettled?.number).toBe(number);
      await settle(number, { now: AT_13 });
    }
    expect((await checkIn('R0006')).statusCode).toBe(200);
  });

  test.each<[string, RoomId]>([
    ['精算済と予約済', 'C'],
    ['予約済', 'D'],
  ])('同じ部屋のほかの予約が%sだけなら、妨げない', async (_name, room) => {
    insertReservation(app.db, { room, date: '2027-01-17' });
    expect((await readDetail(app, 'R0008')).unsettled).toBeNull();
  });
});

describe('精算', () => {
  test('T10 R0002をカードで精算すると、4,000円と精算日時が残り、時間は空かない', async () => {
    const { reservation: before, events } = await readDetail(app, 'R0002');
    const response = await settle('R0002');
    expect(response.statusCode).toBe(200);
    const reservation = {
      ...before,
      version: 2,
      status: 'settled',
      price: 4000,
      settledAt: NOW,
      paymentMethod: 'card',
    };
    expect(response.json()).toEqual({ reservation });
    expect(await readDetail(app, 'R0002')).toEqual({
      reservation,
      events: [...events, { id: expect.any(Number), type: 'settled', occurredAt: NOW }],
      unsettled: null,
    });
    const conditions = 'date=2027-01-16&startTime=12:30&durationMinutes=90&people=1';
    const available = await app.inject(`/api/availability?${conditions}`);
    expect(available.json<AvailabilityResponse>().rooms.map(({ room }) => room)).toEqual(['D']);
  });

  test('T17 終了したあと、日付が変わってからでも、現金で精算できる', async () => {
    const now = '2027-01-17T00:05:00+09:00';
    const response = await settle('R0004', { now, body: { paymentMethod: 'cash' } });
    expect(response.json()).toMatchObject({
      reservation: { status: 'settled', settledAt: now, paymentMethod: 'cash', price: 4800 },
    });
  });

  test.each([
    ['予約済', 'R0003'],
    ['精算済', 'R0001'],
    ['キャンセル済', 'R0008'],
  ])('%sの予約は精算できない', async (_name, number) => {
    insertReservation(app.db, { status: 'cancelled', room: 'D' });
    // 支払方法が正しくなくても、精算できないことのほうを知らせる
    for (const paymentMethod of ['cash', '']) {
      const body = await expectRejected(409, () => settle(number, { body: { paymentMethod } }));
      expect(body).toEqual({
        code: 'not_allowed',
        message: '精算できるのは、利用中の予約だけです。',
      });
    }
  });

  test.each([undefined, null, '', 'credit', 'CASH', ['cash'], 1])(
    '支払方法が %j のときは拒否する',
    async (paymentMethod) => {
      const body = await expectRejected(422, () => settle('R0002', { body: { paymentMethod } }));
      expect(body.fields).toEqual({ paymentMethod: '支払方法を選んでください。' });
    },
  );

  test('先に精算されていれば、競合として知らせ、先の支払方法が残る', async () => {
    await settle('R0002');
    const body = await expectRejected(409, () =>
      settle('R0002', { body: { paymentMethod: 'cash' } }),
    );
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
    expect((await readDetail(app, 'R0002')).reservation.paymentMethod).toBe('card');
  });

  test('同時に届いた2つの精算は、1件だけ成立する', async () => {
    const responses = await Promise.all([
      settle('R0002'),
      settle('R0002', { body: { paymentMethod: 'cash' } }),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const { events } = await readDetail(app, 'R0002');
    expect(events.map(({ type }) => type)).toEqual(['created', 'checked_in', 'settled']);
  });
});

test('日付が変わっても、予約の状態は変わらない', async () => {
  const before = await readLedger();
  const statuses = before.reservations.map(({ number, status }) => `${number} ${status}`);
  expect(statuses).toContain('R0002 in_use');
  expect(statuses).toContain('R0003 reserved');
  expect(await readLedger(evaluation.open('2027-01-17T12:15:00+09:00'))).toEqual(before);
});

describe.each([
  ['入室', checkIn, 'R0006', 'checked_in'],
  ['精算', settle, 'R0002', 'settled'],
] as const)('%sの要求', (_name, send, number, type) => {
  test('同じ番号の要求には最初の応答を返し、履歴は1件のまま', async () => {
    const key = createKey();
    const first = await send(number, { key });
    const before = dumpTables(app.db);
    const second = await send(number, { key, now: '2027-01-17T09:00:00+09:00' });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(dumpTables(app.db)).toEqual(before);
    const { events } = await readDetail(app, number);
    expect(events.filter((event) => event.type === type)).toHaveLength(1);
  });

  test.each([
    ['UPDATE', 'reservations'],
    ['INSERT', 'reservation_events'],
    ['INSERT', 'operations'],
  ])('%s %s に失敗すると、何も変わらず、同じ番号でやり直せる', async (event, table) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.db.exec(`CREATE TRIGGER failure AFTER ${event} ON ${table}
      BEGIN SELECT RAISE(ABORT, '試験のための失敗'); END`);
    const key = createKey();
    const body = await expectRejected(500, () => send(number, { key }));
    expect(body.code).toBe('server_error');
    app.db.exec('DROP TRIGGER failure');
    expect((await send(number, { key })).statusCode).toBe(200);
  });

  test('古い画面からの要求は、競合として拒否する', async () => {
    app.db.prepare('UPDATE reservations SET version = 2').run();
    const body = await expectRejected(409, () => send(number));
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
    expect((await send(number, { body: { expectedVersion: 2 } })).statusCode).toBe(200);
  });

  test.each([undefined, '1', 1.5])('版が %j のときは拒否する', async (expectedVersion) => {
    await expectRejected(400, () => send(number, { body: { expectedVersion } }));
  });

  test('ない番号は、見つからないと返す', async () => {
    await expectRejected(404, () => send('R0008'));
  });
});
