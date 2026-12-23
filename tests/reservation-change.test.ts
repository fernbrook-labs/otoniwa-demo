import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AvailabilityResponse,
  Reservation,
  ReservationContent,
  ReservationDetailResponse,
} from '../src/shared/api.ts';
import type { ReservationInput } from '../src/shared/booking.ts';
import { createKey, NOW, setUpEvaluation, type TestApp } from './support/app.ts';
import { dumpTables, insertReservation } from './support/database.ts';

/** 初期データの R0003 */
const CURRENT: ReservationInput = {
  date: '2027-01-16',
  startTime: '15:30',
  durationMinutes: 120,
  people: 3,
  room: 'A',
  groupName: '南風トリオ',
  memo: '',
};

const CURRENT_CONTENT: ReservationContent = {
  date: '2027-01-16',
  startTime: '15:30',
  endTime: '17:30',
  people: 3,
  room: 'A',
  groupName: '南風トリオ',
  memo: '',
  price: 4000,
};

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

/** R0003 の、渡した項目だけを変える。 */
function change(changes: object = {}, options: Options = {}) {
  const { number = 'R0003', key = createKey(), target = app } = options;
  const body = { ...CURRENT, expectedVersion: 1, ...changes };
  return target.post(`/api/reservations/${number}/change`, body, key);
}

async function readDetail(number = 'R0003'): Promise<ReservationDetailResponse> {
  return (await app.inject(`/api/reservations/${number}`)).json();
}

/** 空室を、料金を付けずに並べたもの。 */
async function searchRooms(query: string): Promise<string> {
  const response = await app.inject(`/api/availability?date=2027-01-16&${query}`);
  const { rooms } = response.json<AvailabilityResponse>();
  return rooms.map(({ room }) => room).join('');
}

/** 拒否され、予約も履歴も変わらない。 */
async function expectRejected(changes: object, status: number, options?: Options) {
  const before = dumpTables(app.db);
  const response = await change(changes, options);
  expect(response.statusCode).toBe(status);
  expect(dumpTables(app.db)).toEqual(before);
  return response.json();
}

describe('予約の変更', () => {
  test('T06 自分の旧枠と重なるA室15:00へ変更でき、次の失敗した変更では元の枠と料金が残る', async () => {
    const response = await change({ startTime: '15:00' });
    expect(response.statusCode).toBe(200);
    const changed = { number: 'R0003', version: 2, room: 'A', startTime: '15:00', price: 4000 };
    expect(response.json()).toMatchObject({ reservation: { ...changed, endTime: '17:00' } });

    const body = await expectRejected({ room: 'B', startTime: '14:00', expectedVersion: 2 }, 409);
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
    expect((await readDetail()).reservation).toMatchObject({ ...changed, endTime: '17:00' });
  });

  test('T07 B室へ変更すると、番号はそのまま4,800円になり、旧枠が空き、前後の値が履歴に残る', async () => {
    const { reservation: before, events } = await readDetail();
    const response = await change({ room: 'B' });
    const reservation: Reservation = { ...before, version: 2, room: 'B', price: 4800 };
    expect(response.json()).toEqual({ reservation });
    expect(await readDetail()).toEqual({
      reservation,
      events: [
        ...events,
        {
          id: expect.any(Number),
          type: 'changed',
          occurredAt: NOW,
          changes: {
            before: CURRENT_CONTENT,
            after: { ...CURRENT_CONTENT, room: 'B', price: 4800 },
          },
        },
      ],
    });
    expect(await searchRooms('startTime=15:30&durationMinutes=120&people=3')).toBe('AC');
  });

  test('すべての項目を一度に変えられる', async () => {
    const after: ReservationContent = {
      date: '2027-01-17',
      startTime: '10:00',
      endTime: '13:00',
      room: 'D',
      people: 10,
      groupName: '夜風',
      memo: '椅子を2脚\n追加',
      price: 10800,
    };
    const response = await change({
      ...after,
      durationMinutes: 180,
      groupName: '　夜風 ',
      memo: ' 椅子を2脚\n追加 ',
    });
    expect(response.json()).toMatchObject({ reservation: after });
    const { events } = await readDetail();
    expect(events.at(-1)?.changes).toEqual({ before: CURRENT_CONTENT, after });
  });

  test.each<[string, object, Partial<ReservationContent>?]>([
    ['利用日', { date: '2027-01-17' }],
    ['開始時刻', { startTime: '16:00' }, { startTime: '16:00', endTime: '18:00' }],
    ['利用時間', { durationMinutes: 60 }, { endTime: '16:30', price: 2000 }],
    ['人数', { people: 4 }],
    ['部屋', { room: 'C' }, { room: 'C', price: 6000 }],
    ['団体名', { groupName: '南風カルテット' }],
    ['メモ', { memo: '椅子を2脚追加' }],
  ])('%sだけを変えられる', async (_name, input, expected = input) => {
    const response = await change(input);
    const after = { ...CURRENT_CONTENT, ...expected };
    expect(response.json()).toMatchObject({ reservation: after });
    const { events } = await readDetail();
    expect(events.at(-1)?.changes).toEqual({ before: CURRENT_CONTENT, after });
  });

  test('続けて変更すると、履歴が1件ずつ増える', async () => {
    await change({ room: 'B' });
    await change({ expectedVersion: 2 });
    const { reservation, events } = await readDetail();
    expect(reservation).toMatchObject({ version: 3, room: 'A', price: 4000 });
    expect(events.map(({ type }) => type)).toEqual(['created', 'changed', 'changed']);
  });

  test.each([
    ['同じ内容', {}],
    ['前後の空白だけが違う内容', { groupName: ' 南風トリオ　', memo: '\n' }],
  ])('%sへの変更は、変わった項目がないので拒否する', async (_name, changes) => {
    const body = await expectRejected(changes, 409);
    expect(body).toEqual({ code: 'not_allowed', message: '変わった項目がありません。' });
  });
});

describe('変更できない予約', () => {
  test.each([
    ['利用中', 'R0002'],
    ['精算済', 'R0001'],
    ['キャンセル', 'R0008'],
  ])('%sの予約は拒否する', async (_name, number) => {
    insertReservation(app.db, { status: 'cancelled', room: 'D', date: '2027-01-17' });
    const body = await expectRejected({ date: '2027-01-18' }, 409, { number });
    expect(body).toMatchObject({ code: 'not_allowed', message: expect.stringMatching(/予約済/) });
  });

  test('元の開始時刻の1秒前までは変更でき、ちょうどからは拒否する', async () => {
    const changes = { startTime: '16:00' };
    const onTime = evaluation.open('2027-01-16T15:30:00+09:00');
    const body = await expectRejected(changes, 409, { target: onTime });
    expect(body).toMatchObject({ code: 'not_allowed', message: expect.stringMatching(/開始時刻/) });
    const justBefore = evaluation.open('2027-01-16T15:29:59+09:00');
    expect((await change(changes, { target: justBefore })).statusCode).toBe(200);
  });

  test('開始時刻を過ぎたら、入力の誤りとしてではなく、変更できないことを知らせる', async () => {
    // 15:30のままでは、入力の検査でも誤りになる
    const target = evaluation.open('2027-01-16T15:30:01+09:00');
    const body = await expectRejected({ groupName: '南風カルテット' }, 409, { target });
    expect(body).toMatchObject({ code: 'not_allowed' });
  });

  test('ない番号は、見つからないと返す', async () => {
    await expectRejected({ room: 'B' }, 404, { number: 'R0008' });
    await expectRejected({ room: 'B' }, 404, { number: 'r0003' });
  });
});

describe('変更後の内容の検査', () => {
  test('30日後の2月15日には変更できる', async () => {
    const response = await change({ date: '2027-02-15' });
    expect(response.json()).toMatchObject({ reservation: { date: '2027-02-15', version: 2 } });
  });

  test.each([
    ['31日後', { date: '2027-02-16' }, 'date'],
    ['前日', { date: '2027-01-15' }, 'date'],
    ['過ぎた開始時刻', { startTime: '12:00' }, 'startTime'],
    ['30分間', { durationMinutes: 30 }, 'durationMinutes'],
    ['18:00を過ぎる枠', { startTime: '16:30' }, 'durationMinutes'],
    ['A室に5人', { people: 5 }, 'people'],
    ['空の団体名', { groupName: '　' }, 'groupName'],
    ['201文字のメモ', { memo: '夜'.repeat(201) }, 'memo'],
  ])('%sは、理由を付けて拒否する', async (_name, changes, field) => {
    const body = await expectRejected(changes, 422);
    expect(body).toMatchObject({ code: 'invalid_input' });
    expect(body.fields).toEqual({ [field]: expect.any(String) });
  });

  test.each([
    ['ほかの予約と重なる', { room: 'D' }],
    ['整備と重なる', { room: 'B', startTime: '15:00' }],
  ])('%s枠への変更は、競合として拒否する', async (_name, changes) => {
    expect(await expectRejected(changes, 409)).toMatchObject({ code: 'conflict' });
  });

  test('前の予約の終わりに接する枠には変更できる', async () => {
    const response = await change({ startTime: '14:00', durationMinutes: 180 });
    expect(response.json()).toMatchObject({ reservation: { endTime: '17:00', price: 6000 } });
  });
});

describe('古い画面と、同時の操作', () => {
  test('先に別の変更があれば拒否し、先の変更が残る', async () => {
    await change({ room: 'B' });
    const body = await expectRejected({ groupName: '南風カルテット' }, 409);
    expect(body).toEqual({ code: 'conflict', message: '別の操作で予約状況が変わりました' });
    expect((await readDetail()).reservation).toMatchObject({ room: 'B', groupName: '南風トリオ' });
  });

  test('先に開始時刻を過ぎていても、古い画面からの変更は、競合として知らせる', async () => {
    await change({ room: 'B' });
    const later = evaluation.open('2027-01-16T16:00:00+09:00');
    const body = await expectRejected({ startTime: '16:00' }, 409, { target: later });
    expect(body).toMatchObject({ code: 'conflict' });
  });

  test.each([
    [undefined, 400],
    [null, 400],
    ['1', 400],
    [1.5, 400],
    [0, 409],
    [2, 409],
  ])('版が %j の要求は拒否する', async (expectedVersion, status) => {
    await expectRejected({ room: 'B', expectedVersion }, status);
  });

  test('T12 同じ予約を2つの接続から同時に変更すると、1件だけ成立する', async () => {
    const responses = await Promise.all([
      change({ room: 'B' }),
      change({ room: 'C' }, { target: evaluation.open() }),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const { reservation, events } = await readDetail();
    expect(reservation.version).toBe(2);
    expect(events).toHaveLength(2);
  });

  test('T12 同じ枠への変更と登録が同時に届くと、1件だけ成立する', async () => {
    const slot = { room: 'C', startTime: '15:30' };
    const other = evaluation.open();
    const responses = await Promise.all([
      change(slot),
      other.post('/api/reservations', { ...CURRENT, ...slot, groupName: '夜風' }),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const count = app.db
      .prepare("SELECT count(*) FROM reservations WHERE room = 'C' AND start_time = '15:30'")
      .pluck()
      .get();
    expect(count).toBe(1);
  });
});

describe('再送と、途中の失敗', () => {
  test('T18 同じ番号の要求には最初の応答を返し、変更の履歴は1件のまま', async () => {
    const key = createKey();
    const first = await change({ room: 'B' }, { key });
    const before = dumpTables(app.db);
    // 開始時刻を過ぎてから届いても、同じ応答を返す
    const later = evaluation.open('2027-01-16T16:00:00+09:00');
    for (const target of [app, later]) {
      const second = await change({ room: 'B' }, { key, target });
      expect(second.statusCode).toBe(200);
      expect(second.json()).toEqual(first.json());
    }
    expect(dumpTables(app.db)).toEqual(before);
    const { response } = (await app.inject(`/api/operations/${key}`)).json();
    expect(response).toEqual(first.json());
  });

  test('同じ番号を、ほかの予約の変更に使うと拒否する', async () => {
    const key = createKey();
    await change({ room: 'B' }, { key });
    await expectRejected({ room: 'B' }, 400, { key, number: 'R0006' });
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
    expect(await expectRejected({ room: 'B' }, 500, { key })).toMatchObject({
      code: 'server_error',
    });
    app.db.exec('DROP TRIGGER failure');
    const response = await change({ room: 'B' }, { key });
    expect(response.json()).toMatchObject({ reservation: { room: 'B', version: 2 } });
  });
});

describe('変更のための空室検索', () => {
  const SLOT = 'startTime=15:00&durationMinutes=120&people=3';

  test('変更する予約の枠だけを、空いているとみなす', async () => {
    expect(await searchRooms(SLOT)).toBe('C');
    expect(await searchRooms(`${SLOT}&excluding=R0003`)).toBe('AC');
    // D室15:00の予約
    expect(await searchRooms(`${SLOT}&excluding=R0007`)).toBe('CD');
  });

  test('番号の数字が同じ整備は、除かない', async () => {
    // B室14:00の整備の id は、R0001 と同じ1
    expect(await searchRooms(`${SLOT}&excluding=R0001`)).toBe('C');
  });

  test('ない番号では、何も除かない', async () => {
    expect(await searchRooms(`${SLOT}&excluding=R0008`)).toBe('C');
  });

  test.each(['excluding=', 'excluding=r0003', 'excluding=3', 'excluding=R0003&excluding=R0007'])(
    '番号の形でない「%s」は拒否する',
    async (query) => {
      const response = await app.inject(`/api/availability?date=2027-01-16&${SLOT}&${query}`);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'bad_request' });
    },
  );
});
