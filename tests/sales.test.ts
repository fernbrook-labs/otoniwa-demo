import { beforeEach, describe, expect, test } from 'vitest';
import type { SalesResponse } from '../src/shared/api.ts';
import {
  createKey,
  expectNoEffect,
  readDetail,
  setUpEvaluation,
  type TestApp,
} from './support/app.ts';
import { insertReservation } from './support/database.ts';

const { open } = setUpEvaluation();
let app: TestApp;

beforeEach(() => {
  app = open();
});

const HEADER = '予約番号,精算日時,室,支払方法,金額\r\n';
const R0001 = {
  number: 'R0001',
  settledAt: '2027-01-16T11:30:00+09:00',
  room: 'A',
  paymentMethod: 'cash',
  amount: 3000,
};
const R0005 = {
  number: 'R0005',
  settledAt: '2027-01-16T12:00:00+09:00',
  room: 'C',
  paymentMethod: 'card',
  amount: 6000,
};
const INITIAL = {
  settlementCount: 2,
  cashTotal: 3000,
  cardTotal: 6000,
  total: 9000,
  settlements: [R0001, R0005],
};
const EMPTY = { settlementCount: 0, cashTotal: 0, cardTotal: 0, total: 0, settlements: [] };

async function readSales(date: string): Promise<SalesResponse> {
  const response = await app.inject(`/api/sales?date=${date}`);
  expect(response.statusCode).toBe(200);
  return response.json();
}

function getCsv(date: string) {
  return app.inject(`/api/sales/csv?date=${date}`);
}

/** 利用中の予約を精算する。 */
function settle(
  number: string,
  paymentMethod: string,
  { now, key }: { now?: string; key?: string } = {},
) {
  const target = now ? open(now) : app;
  const body = { expectedVersion: 1, paymentMethod };
  return target.post(`/api/reservations/${number}/settle`, body, key);
}

describe('1日の売上', () => {
  test('T10 初めは2件で9,000円。R0002をカードで精算し、同じ要求を再送しても、1件だけ増える', async () => {
    expect(await readSales('2027-01-16')).toEqual(INITIAL);
    const key = createKey();
    for (let count = 0; count < 2; count += 1) {
      expect((await settle('R0002', 'card', { key })).statusCode).toBe(200);
    }
    const R0002 = {
      number: 'R0002',
      settledAt: '2027-01-16T12:15:00+09:00',
      room: 'A',
      paymentMethod: 'card',
      amount: 4000,
    };
    expect(await readSales('2027-01-16')).toEqual({
      settlementCount: 3,
      cashTotal: 3000,
      cardTotal: 10000,
      total: 13000,
      settlements: [R0001, R0005, R0002],
    });
    const { events } = await readDetail(app, 'R0002');
    expect(events.map(({ type }) => type)).toEqual(['created', 'checked_in', 'settled']);
  });

  test('T17 翌日の0:05に精算した予約は、翌日の売上になる', async () => {
    const settledAt = '2027-01-17T00:05:00+09:00';
    expect((await settle('R0004', 'cash', { now: settledAt })).statusCode).toBe(200);
    expect(await readSales('2027-01-16')).toEqual(INITIAL);
    expect(await readSales('2027-01-17')).toEqual({
      settlementCount: 1,
      cashTotal: 4800,
      cardTotal: 0,
      total: 4800,
      settlements: [{ number: 'R0004', settledAt, room: 'B', paymentMethod: 'cash', amount: 4800 }],
    });
  });

  test('精算のない日は、0件で0円', async () => {
    expect(await readSales('2027-01-15')).toEqual(EMPTY);
    expect(await readSales('2027-01-17')).toEqual(EMPTY);
  });

  test('利用日ではなく、日本時間の0時から24時までに精算した分を集める', async () => {
    const [first, last] = ['2027-01-20T00:00:00+09:00', '2027-01-20T23:59:59+09:00'];
    for (const settledAt of [
      '2027-01-19T23:59:59+09:00',
      first,
      last,
      '2027-01-21T00:00:00+09:00',
    ]) {
      insertReservation(app.db, { date: '2027-01-19', status: 'settled', settledAt });
    }
    const { settlements } = await readSales('2027-01-20');
    expect(settlements).toMatchObject([{ settledAt: first }, { settledAt: last }]);
  });

  test('画面もCSVも、精算日時の順に並べ、同じ日時なら予約番号の順にする', async () => {
    const times: [number, string][] = [
      [300, '10:00:02'],
      [10001, '10:00:00'],
      [10000, '10:00:01'],
      [9999, '10:00:01'],
    ];
    for (const [id, time] of times) {
      insertReservation(app.db, { id, status: 'settled', settledAt: `2027-01-20T${time}+09:00` });
    }
    const numbers = ['R10001', 'R9999', 'R10000', 'R0300'];
    const { settlements } = await readSales('2027-01-20');
    expect(settlements.map(({ number }) => number)).toEqual(numbers);
    expect((await getCsv('2027-01-20')).body.match(/^R\d+/gm)).toEqual(numbers);
  });
});

describe('売上のCSV', () => {
  test('T14 当日はヘッダーと2件、翌日はヘッダーだけになる', async () => {
    const response = await getCsv('2027-01-16');
    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="sales-2027-01-16.csv"',
      'cache-control': 'no-store',
    });
    // 文字列にするとBOMが見えなくなることがあるので、バイト列で比べる
    expect(response.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(response.rawPayload.subarray(3).toString()).toBe(
      `${HEADER}R0001,2027-01-16 11:30:00,A,現金,3000\r\nR0005,2027-01-16 12:00:00,C,カード,6000\r\n`,
    );

    const next = await getCsv('2027-01-17');
    expect(next.headers['content-disposition']).toBe('attachment; filename="sales-2027-01-17.csv"');
    expect(next.body).toBe(`\uFEFF${HEADER}`);
  });

  test('団体名、メモ、キャンセルの理由を含まない', async () => {
    const settledAt = '2027-01-20T12:00:00+09:00';
    const texts = { groupName: '秘密,の団体', memo: '秘密,の\nメモ' };
    insertReservation(app.db, { ...texts, status: 'settled', settledAt, price: 10800 });
    const cancelReason = '秘密,の理由';
    insertReservation(app.db, { ...texts, status: 'cancelled', date: '2027-01-20', cancelReason });
    expect((await getCsv('2027-01-20')).body).toBe(
      `\uFEFF${HEADER}R0008,2027-01-20 12:00:00,A,現金,10800\r\n`,
    );
  });
});

describe.each(['/api/sales', '/api/sales/csv'])('%s の日付', (path) => {
  test.each([
    '?date=2027-02-30',
    '?date=2027-1-16',
    '?date=',
    '',
    '?date=2027-01-16&date=2027-01-17',
  ])('「%s」は、入力不正として拒否する', async (query) => {
    const body = await expectNoEffect(app, 422, () => app.inject(path + query));
    expect(body.code).toBe('invalid_input');
    expect(Object.keys(body.fields)).toEqual(['date']);
  });
});
