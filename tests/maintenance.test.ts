import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AvailabilityResponse,
  LedgerResponse,
  Maintenance,
  MaintenanceListResponse,
} from '../src/shared/api.ts';
import type { MaintenanceInput } from '../src/shared/maintenance.ts';
import { createKey, expectNoEffect, NOW, setUpEvaluation, type TestApp } from './support/app.ts';
import { dumpTables, insertMaintenance, insertReservation } from './support/database.ts';

/** 1月20日のA室を、終日ふさぐ整備 */
const ALL_DAY: MaintenanceInput = {
  room: 'A',
  date: '2027-01-20',
  startTime: '10:00',
  endTime: '18:00',
  reason: '床の張り替え',
};
/** 仕様5章の整備 */
const INSPECTION: Maintenance = {
  id: 1,
  version: 1,
  room: 'B',
  date: '2027-01-16',
  startTime: '14:00',
  endTime: '15:30',
  reason: '機材点検',
  createdAt: '2027-01-15T12:00:00+09:00',
  releasedAt: null,
};
const CONFLICT = { code: 'conflict', message: '別の操作で予約状況が変わりました' };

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

function add({ now = NOW, key, body }: Options = {}) {
  return evaluation.open(now).post('/api/maintenances', { ...ALL_DAY, ...body }, key);
}

function release(id: number | string, { now = NOW, key, body }: Options = {}) {
  const url = `/api/maintenances/${id}/release`;
  return evaluation.open(now).post(url, { expectedVersion: 1, ...body }, key);
}

/** 拒否され、DBが何も変わらない。 */
function expectRejected(status: number, send: () => ReturnType<TestApp['post']>) {
  return expectNoEffect(app, status, send);
}

async function readList(date: string): Promise<Maintenance[]> {
  const response = await app.inject(`/api/maintenances?date=${date}`);
  return response.json<MaintenanceListResponse>().maintenances;
}

async function readOne(id: number): Promise<Maintenance> {
  return (await app.inject(`/api/maintenances/${id}`)).json().maintenance;
}

async function readLedger(date: string): Promise<LedgerResponse> {
  return (await app.inject(`/api/ledger?date=${date}`)).json();
}

/** 仕様T02の条件で空いている部屋。 */
async function findRooms(): Promise<string[]> {
  const conditions = 'date=2027-01-16&startTime=13:00&durationMinutes=90&people=6';
  const response = await app.inject(`/api/availability?${conditions}`);
  return response.json<AvailabilityResponse>().rooms.map(({ room }) => room);
}

describe('一覧と詳細', () => {
  test('その日の整備を、開始時刻、室名の順に返す。解除したものは含めない', async () => {
    const slot = { date: '2027-01-16', startTime: '14:00', endTime: '14:30' };
    insertMaintenance(app.db, { ...slot, room: 'A' });
    insertMaintenance(app.db, { ...slot, room: 'C', startTime: '10:00' });
    insertMaintenance(app.db, { ...slot, room: 'D', releasedAt: NOW });
    insertMaintenance(app.db, { ...slot, room: 'D', date: '2027-01-17' });
    expect((await readList('2027-01-16')).map(({ id }) => id)).toEqual([3, 2, 1]);
    expect((await readList('2027-01-16')).at(-1)).toEqual(INSPECTION);
    expect(await readList('2027-01-18')).toEqual([]);
  });

  test.each(['', '?date=', '?date=2027-02-30', '?date=2027-01-16&date=2027-01-17'])(
    '日付が正しくない %s は拒否する',
    async (query) => {
      const response = await app.inject(`/api/maintenances${query}`);
      expect(response.statusCode).toBe(422);
      expect(Object.keys(response.json().fields)).toEqual(['date']);
    },
  );

  test('解除したものも含めて、1件を読める', async () => {
    expect(await readOne(1)).toEqual(INSPECTION);
    await release(1);
    expect(await readOne(1)).toEqual({ ...INSPECTION, version: 2, releasedAt: NOW });
  });

  test.each(['2', '0', '01', '-1', '1.0', 'M1', '9'.repeat(40)])(
    'ない番号の %s は、見つからないと返す',
    async (id) => {
      const response = await app.inject(`/api/maintenances/${id}`);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ code: 'not_found', message: 'この整備は見つかりません。' });
    },
  );
});

describe('追加', () => {
  test('1月20日のA室を終日ふさぐと、一覧と台帳に出て、予約の件数には数えない', async () => {
    const response = await add({ body: { reason: '　床の張り替え\n ' } });
    expect(response.statusCode).toBe(200);
    const maintenance = { id: 2, version: 1, ...ALL_DAY, createdAt: NOW, releasedAt: null };
    expect(response.json()).toEqual({ maintenance });
    expect(await readList('2027-01-20')).toEqual([maintenance]);
    expect(await readLedger('2027-01-20')).toMatchObject({
      reservationCount: 0,
      roomsInUse: 0,
      maintenances: [maintenance],
    });
  });

  test.each<[string, object, string?]>([
    ['前後の空白を除いて40文字の理由', { reason: `　${'あ'.repeat(40)} ` }],
    ['理由が絵文字40文字', { reason: '🎸'.repeat(40) }],
    ['30日後', { date: '2027-02-15' }],
    ['現在時刻と同じ開始', { date: '2027-01-16', startTime: '17:30' }, '2027-01-16T17:30:00+09:00'],
    ['最後の30分', { startTime: '17:30' }],
    ['最初の30分', { endTime: '10:30' }],
  ])('%sは登録できる', async (_name, body, now = NOW) => {
    // A室には R0003 が17:30まである
    expect((await add({ body, now })).statusCode).toBe(200);
  });

  test.each<[field: string, name: string, body: object, now?: string]>([
    ['reason', '空', { reason: '' }],
    ['reason', '全角空白だけ', { reason: '　' }],
    ['reason', '41文字', { reason: 'あ'.repeat(41) }],
    ['reason', 'なし', { reason: undefined }],
    ['reason', '文字でない', { reason: 1 }],
    ['endTime', '10:00から15分間', { endTime: '10:15' }],
    ['startTime', '10:15から15分間', { startTime: '10:15', endTime: '10:30' }],
    ['endTime', '開始と同じ', { startTime: '15:00', endTime: '15:00' }],
    ['endTime', '最初の時刻', { endTime: '10:00' }],
    ['endTime', '開始より前', { startTime: '15:00', endTime: '14:00' }],
    ['startTime', '10:00より前', { startTime: '09:30' }],
    ['endTime', '18:00より後', { endTime: '18:30' }],
    ['startTime', 'なし', { startTime: undefined }],
    ['endTime', 'なし', { endTime: null }],
    ['startTime', '過ぎた時刻', { date: '2027-01-16', startTime: '12:00' }],
    [
      'startTime',
      '1秒過ぎ',
      { date: '2027-01-16', startTime: '12:30' },
      '2027-01-16T12:30:01+09:00',
    ],
    ['date', '前日', { date: '2027-01-15' }],
    ['date', '31日後', { date: '2027-02-16' }],
    ['date', '実在しない日', { date: '2027-02-30' }],
    [
      'date',
      '最後の時刻も過ぎた今日',
      { date: '2027-01-16', startTime: '17:30' },
      '2027-01-16T17:30:01+09:00',
    ],
    ['room', 'ない室', { room: 'E' }],
    ['room', 'なし', { room: undefined }],
  ])('%s が正しくない（%s）と拒否する', async (field, _name, body, now) => {
    const { fields } = await expectRejected(422, () => add({ body, ...(now && { now }) }));
    expect(Object.keys(fields)).toEqual([field]);
  });

  test('複数の項目が正しくなければ、すべての理由を返す', async () => {
    const body = { room: '', date: '', startTime: '', endTime: '', reason: '' };
    const { fields } = await expectRejected(422, () => add({ body }));
    expect(fields).toEqual({
      room: '部屋を選んでください。',
      date: expect.any(String),
      startTime: '開始時刻を選んでください。',
      endTime: '終了時刻を選んでください。',
      reason: '理由を入力してください。',
    });
  });

  test('本文がJSONの組でなければ、拒否する', async () => {
    const headers = { 'idempotency-key': createKey(), 'content-type': 'application/json' };
    const request = { method: 'POST', url: '/api/maintenances', headers, payload: '1' } as const;
    await expectRejected(400, () => app.inject(request));
  });
});

describe('重なり', () => {
  test('T11 整備を解除するとB室も空き、予約のあるD室には整備を追加できない', async () => {
    expect(await findRooms()).toEqual(['D']);
    await release(1);
    expect(await findRooms()).toEqual(['B', 'D']);
    const body = { room: 'D', date: '2027-01-16', startTime: '14:30', endTime: '15:30' };
    expect(await expectRejected(409, () => add({ body }))).toEqual(CONFLICT);
  });

  test.each([
    ['予約', insertReservation],
    ['整備', insertMaintenance],
  ] as const)('%sと重なる整備は拒否し、前後に接するものは許す', async (_name, insert) => {
    insert(app.db, { room: 'A', date: '2027-01-20', startTime: '12:00', endTime: '14:00' });
    const overlapping = [
      ['11:30', '12:30'],
      ['13:30', '14:30'],
      ['12:30', '13:30'],
      ['10:00', '18:00'],
      ['12:00', '14:00'],
    ];
    for (const [startTime, endTime] of overlapping) {
      const body = { startTime, endTime };
      expect(await expectRejected(409, () => add({ body }))).toEqual(CONFLICT);
    }
    expect((await add({ body: { endTime: '12:00' } })).statusCode).toBe(200);
    expect((await add({ body: { startTime: '14:00' } })).statusCode).toBe(200);
  });

  test('キャンセルした予約と、解除した整備の枠には、追加できる', async () => {
    const slot = { room: 'A', date: '2027-01-20', startTime: '10:00', endTime: '18:00' } as const;
    insertReservation(app.db, { ...slot, status: 'cancelled' });
    insertMaintenance(app.db, { ...slot, releasedAt: NOW });
    expect((await add()).statusCode).toBe(200);
  });

  test('T12 同じ枠の予約と整備を同時に確定すると、1件だけ成立する', async () => {
    const slot = { room: 'D', date: '2027-01-16', startTime: '13:00' };
    const reservation = { ...slot, durationMinutes: 90, people: 6, groupName: '夜風', memo: '' };
    const responses = await Promise.all([
      evaluation.open().post('/api/reservations', reservation),
      add({ body: { ...slot, endTime: '14:30' } }),
    ]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const { reservations, maintenances } = await readLedger('2027-01-16');
    expect(reservations.length + maintenances.length).toBe(9);
  });

  test('同じ枠の整備を同時に確定すると、1件だけ成立する', async () => {
    const responses = await Promise.all([add(), add()]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect(await readList('2027-01-20')).toHaveLength(1);
  });
});

describe('解除', () => {
  test('解除した日時が残り、一覧と台帳から消える', async () => {
    const response = await release(1);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      maintenance: { ...INSPECTION, version: 2, releasedAt: NOW },
    });
    expect(await readList('2027-01-16')).toEqual([]);
    expect((await readLedger('2027-01-16')).maintenances).toEqual([]);
  });

  test('開始の1秒前まで解除できる', async () => {
    expect((await release(1, { now: '2027-01-16T13:59:59+09:00' })).statusCode).toBe(200);
  });

  test.each(['2027-01-16T14:00:00+09:00', '2027-01-17T09:00:00+09:00'])(
    '開始時刻になった %s には解除できない',
    async (now) => {
      expect(await expectRejected(409, () => release(1, { now }))).toEqual({
        code: 'not_allowed',
        message: '開始時刻になったので、もう解除できません。',
      });
    },
  );

  test('解除済の整備は、もう一度解除できない', async () => {
    await release(1);
    expect(await expectRejected(409, () => release(1))).toEqual(CONFLICT);
    const body = { expectedVersion: 2 };
    expect(await expectRejected(409, () => release(1, { body }))).toEqual({
      code: 'not_allowed',
      message: 'この整備は、もう解除されています。',
    });
  });

  test.each([undefined, '1', 1.5])('版が %j のときは拒否する', async (expectedVersion) => {
    await expectRejected(400, () => release(1, { body: { expectedVersion } }));
  });

  test('ない番号は、見つからないと返す', async () => {
    await expectRejected(404, () => release(2));
  });
});

describe.each([
  ['追加', 'INSERT', add],
  ['解除', 'UPDATE', (options: Options) => release(1, options)],
] as const)('%sの要求', (_name, statement, send) => {
  test('同じ番号の要求には最初の応答を返し、もう一度は反映しない', async () => {
    const key = createKey();
    const first = await send({ key });
    const before = dumpTables(app.db);
    const second = await send({ key, now: '2027-01-21T09:00:00+09:00' });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(dumpTables(app.db)).toEqual(before);
  });

  test.each([`${statement} ON maintenances`, 'INSERT ON operations'])(
    '保存の途中（%s）で失敗すると、何も変わらず、同じ番号でやり直せる',
    async (event) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      app.db.exec(`CREATE TRIGGER failure AFTER ${event}
      BEGIN SELECT RAISE(ABORT, '試験のための失敗'); END`);
      const key = createKey();
      const body = await expectRejected(500, () => send({ key }));
      expect(body.code).toBe('server_error');
      app.db.exec('DROP TRIGGER failure');
      expect((await send({ key })).statusCode).toBe(200);
    },
  );
});
