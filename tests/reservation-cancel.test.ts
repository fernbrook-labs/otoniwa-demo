import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AvailabilityResponse,
  LedgerResponse,
  ReservationSearchResponse,
} from '../src/shared/api.ts';
import {
  createKey,
  expectNoEffect,
  NOW,
  readDetail,
  setUpEvaluation,
  type TestApp,
} from './support/app.ts';
import { dumpTables, insertReservation } from './support/database.ts';

/** 初期データの R0006。C室13:00〜15:00、7人 */
const NUMBER = 'R0006';

const evaluation = setUpEvaluation();
let app: TestApp;

beforeEach(() => {
  app = evaluation.open();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Options {
  number?: string;
  key?: string;
  target?: TestApp;
}

function cancel(changes: object = {}, options: Options = {}) {
  const { number = NUMBER, key = createKey(), target = app } = options;
  const body = { reason: '日程変更', expectedVersion: 1, ...changes };
  return target.post(`/api/reservations/${number}/cancel`, body, key);
}

/** 拒否され、予約も履歴も変わらない。 */
function expectRejected(changes: object, status: number, options?: Options) {
  return expectNoEffect(app, status, () => cancel(changes, options));
}

describe('予約のキャンセル', () => {
  test('T08 理由を残してキャンセルすると、台帳は6件になり、検索で見つかり、枠が空く', async () => {
    const { reservation: before, events } = await readDetail(app, NUMBER);
    const response = await cancel();
    expect(response.statusCode).toBe(200);
    const reservation = { ...before, version: 2, status: 'cancelled', cancelReason: '日程変更' };
    expect(response.json()).toEqual({ reservation });
    expect(await readDetail(app, NUMBER)).toEqual({
      reservation,
      events: [...events, { id: expect.any(Number), type: 'cancelled', occurredAt: NOW }],
      unsettled: null,
    });

    const ledger = (await app.inject('/api/ledger?date=2027-01-16')).json<LedgerResponse>();
    expect(ledger.reservationCount).toBe(6);
    expect(ledger.reservations.map(({ number }) => number)).not.toContain(NUMBER);

    const found = await app.inject({
      url: '/api/reservations',
      query: { keyword: 'ソラ', status: 'cancelled' },
    });
    expect(found.json<ReservationSearchResponse>()).toEqual({ reservations: [reservation] });

    const conditions = 'date=2027-01-16&startTime=13:00&durationMinutes=90&people=6';
    const available = await app.inject(`/api/availability?${conditions}`);
    expect(available.json<AvailabilityResponse>().rooms.map(({ room }) => room)).toEqual([
      'C',
      'D',
    ]);
  });

  test.each([
    '2027-01-16T13:30:00+09:00',
    '2027-01-16T15:00:00+09:00',
    '2027-01-17T09:00:00+09:00',
  ])('入室していなければ、開始時刻を過ぎた %s にもキャンセルできる', async (now) => {
    const response = await cancel({}, { target: evaluation.open(now) });
    expect(response.json()).toMatchObject({ reservation: { status: 'cancelled' } });
    const { events } = await readDetail(app, NUMBER);
    expect(events.at(-1)).toMatchObject({ type: 'cancelled', occurredAt: now });
  });

  test('空いた枠にすぐに登録でき、番号は使い回さない', async () => {
    await cancel();
    const response = await app.post('/api/reservations', {
      date: '2027-01-16',
      startTime: '13:00',
      durationMinutes: 120,
      people: 7,
      room: 'C',
      groupName: '夜風',
      memo: '',
    });
    expect(response.json()).toMatchObject({ reservation: { number: 'R0008', room: 'C' } });
    const { reservation } = await readDetail(app, NUMBER);
    expect(reservation).toMatchObject({ groupName: 'ソラマメ', status: 'cancelled' });
  });
});

describe('理由', () => {
  test.each([
    ['1文字', '雨'],
    ['100文字', '夜'.repeat(100)],
    ['絵文字100個', '🎸'.repeat(100)],
    ['改行のある文', '日程変更\n電話で受付'],
  ])('%sは、前後の空白を除いて残す', async (_name, reason) => {
    const response = await cancel({ reason: `　${reason}\n` });
    expect(response.json()).toMatchObject({ reservation: { cancelReason: reason } });
  });

  test.each([
    ['空', '', 'キャンセルの理由を入力してください。'],
    ['全角空白だけ', '　　', 'キャンセルの理由を入力してください。'],
    ['改行だけ', '\n\r\n', 'キャンセルの理由を入力してください。'],
    ['101文字', '夜'.repeat(101), 'キャンセルの理由は100文字までです。いまは101文字あります。'],
    ['絵文字101個', '🎸'.repeat(101), 'キャンセルの理由は100文字までです。いまは101文字あります。'],
    ['文字列でない値', 1, 'キャンセルの理由を入力してください。'],
    ['省略', undefined, 'キャンセルの理由を入力してください。'],
  ])('%sは拒否する', async (_name, reason, message) => {
    const body = await expectRejected({ reason }, 422);
    expect(body.code).toBe('invalid_input');
    expect(body.fields).toEqual({ reason: message });
  });
});

describe('キャンセルできない予約', () => {
  test.each([
    ['利用中', 'R0002'],
    ['精算済', 'R0001'],
    ['キャンセル済', 'R0008'],
  ])('%sの予約は拒否する', async (_name, number) => {
    insertReservation(app.db, { status: 'cancelled', cancelReason: '重複', room: 'D' });
    // 理由が正しくなくても、キャンセルできないことのほうを知らせる
    for (const reason of ['日程変更', '']) {
      const body = await expectRejected({ reason }, 409, { number });
      expect(body).toEqual({
        code: 'not_allowed',
        message: 'キャンセルできるのは、予約済の予約だけです。',
      });
    }
  });

  test.each(['R0008', 'r0006', '6'])('%s は、見つからないと返す', async (number) => {
    await expectRejected({}, 404, { number });
  });
});

describe('古い画面と、同時の操作', () => {
  const CHANGE = {
    date: '2027-01-16',
    startTime: '15:30',
    durationMinutes: 120,
    people: 3,
    room: 'B',
    groupName: '南風トリオ',
    memo: '',
    expectedVersion: 1,
  };

  test('T13 先に変更されていれば拒否し、先の変更が残る', async () => {
    await app.post('/api/reservations/R0003/change', CHANGE);
    const body = await expectRejected({}, 409, { number: 'R0003' });
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
    const { reservation } = await readDetail(app, 'R0003');
    expect(reservation).toMatchObject({ status: 'reserved', room: 'B', price: 4800 });
    const response = await cancel({ expectedVersion: 2 }, { number: 'R0003' });
    expect(response.statusCode).toBe(200);
  });

  test('変更とキャンセルが同時に届くと、1件だけ成立する', async () => {
    const responses = await Promise.all([
      cancel({}, { number: 'R0003' }),
      evaluation.open().post('/api/reservations/R0003/change', CHANGE),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const { reservation, events } = await readDetail(app, 'R0003');
    expect(reservation.version).toBe(2);
    expect(events).toHaveLength(2);
  });

  test.each([undefined, '1', 1.5])('版が %j の要求は拒否する', async (expectedVersion) => {
    await expectRejected({ expectedVersion }, 400);
  });
});

describe('再送と、途中の失敗', () => {
  test('T18 同じ番号の要求には最初の応答を返し、キャンセルの履歴は1件のまま', async () => {
    const key = createKey();
    const first = await cancel({}, { key });
    const before = dumpTables(app.db);
    const target = evaluation.open('2027-01-17T09:00:00+09:00');
    const second = await cancel({}, { key, target });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(dumpTables(app.db)).toEqual(before);
  });

  test.each([
    ['UPDATE', 'reservations'],
    ['INSERT', 'reservation_events'],
    ['INSERT', 'operations'],
  ])('%s %s に失敗すると、予約も履歴も変わらず、同じ番号でやり直せる', async (event, table) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    app.db.exec(`CREATE TRIGGER failure AFTER ${event} ON ${table}
      BEGIN SELECT RAISE(ABORT, '試験のための失敗'); END`);
    const key = createKey();
    expect(await expectRejected({}, 500, { key })).toMatchObject({ code: 'server_error' });
    app.db.exec('DROP TRIGGER failure');
    const response = await cancel({}, { key });
    expect(response.json()).toMatchObject({ reservation: { status: 'cancelled', version: 2 } });
  });
});
