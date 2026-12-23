import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { type Database, openDatabase } from '../src/server/database.ts';
import type { ClockResponse, LedgerResponse } from '../src/shared/api.ts';
import {
  dumpTables,
  insertMaintenance,
  insertReservation,
  makeTemporaryDir,
  removeDir,
} from './support/database.ts';
import { startServer, type TestServer } from './support/server.ts';

const projectDir = path.resolve(import.meta.dirname, '..');
let appDir: string;
let servers: TestServer[] = [];

// 本物の dist に触れないように、アプリを一時フォルダーに写して動かす
beforeEach(() => {
  appDir = makeTemporaryDir();
  cpSync(path.join(projectDir, 'src'), path.join(appDir, 'src'), { recursive: true });
  cpSync(path.join(projectDir, 'package.json'), path.join(appDir, 'package.json'));
  symlinkSync(path.join(projectDir, 'node_modules'), path.join(appDir, 'node_modules'), 'junction');
});

afterEach(async () => {
  for (const server of servers) await server.stop();
  servers = [];
  removeDir(appDir);
});

function build(): void {
  mkdirSync(path.join(appDir, 'dist'));
  writeFileSync(path.join(appDir, 'dist', 'index.html'), '<title>画面</title>');
}

function runNpm(script: string, args: string[] = []) {
  // Windows の npm はシェルを通さないと動かない
  return spawnSync('npm', ['run', script, '--', ...args], {
    cwd: appDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 20_000,
  });
}

async function start(
  args: string[],
  { script, env }: { script?: 'eval:start'; env?: NodeJS.ProcessEnv } = {},
): Promise<TestServer> {
  const server = await startServer({ script, args, appDir, env });
  servers.push(server);
  return server;
}

/** 動かしたアプリのDBを、別の接続で開いて使う。 */
function useDatabase<T>(name: string, work: (db: Database) => T): T {
  const db = openDatabase(path.join(appDir, 'data', name), { purpose: 'normal', create: false });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

async function fetchLedger({ url }: TestServer): Promise<LedgerResponse> {
  const response = await fetch(`${url}/api/ledger?date=2027-01-16`);
  return (await response.json()) as LedgerResponse;
}

test('部品の導入では、付属のスクリプトを動かさない', () => {
  // 動かすと better-sqlite3 のコンパイルが始まり、Pythonやコンパイラーがない端末では npm ci が失敗する
  const { stdout } = spawnSync('npm', ['config', 'get', 'ignore-scripts'], {
    cwd: projectDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  expect(stdout.trim()).toBe('true');
});

describe('起動できないときは、理由を表示して終わる', () => {
  test('画面がビルドされていない', () => {
    const result = runNpm('start');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm run build を実行してください');
  });

  test.each(['2027-02-30T00:00:00', 'あした'])('--now %s', (now) => {
    build();
    const result = runNpm('start', ['--now', now]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--now には');
    expect(result.stderr).toContain(now);
  });

  test('ポートが使われている', async () => {
    build();
    const { url } = await start(['--port', '0']);
    const result = runNpm('start', ['--port', new URL(url).port]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('すでに使われています');
  });

  test('この端末にないアドレスを指定した', () => {
    build();
    const result = runNpm('start', ['--host', '203.0.113.1']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('203.0.113.1 のポート3000で受け付けを始められません');
  });

  test('評価用のDBを、まだ用意していない', () => {
    build();
    const result = runNpm('eval:start');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('先に npm run eval:reset を実行してください');
    expect(existsSync(path.join(appDir, 'data'))).toBe(false);
  });
});

describe('起動', () => {
  test('--port で指定したポートで受け付ける', async () => {
    build();
    const first = await start(['--port', '0']);
    const { port } = new URL(first.url);
    await first.stop();
    const second = await start(['--port', port]);
    expect(new URL(second.url).port).toBe(port);
    expect((await fetch(`${second.url}/`)).status).toBe(200);
  });

  const lanAddress = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .find((address) => address.family === 'IPv4' && !address.internal)?.address;

  test.skipIf(!lanAddress)(
    'ほかの端末から使うアドレスでも受け付け、そのURLを表示する',
    async () => {
      build();
      const { url, output } = await start(['--port', '0']);
      const lanUrl = `http://${lanAddress}:${new URL(url).port}/`;
      expect(new URL(url).hostname).toBe('localhost');
      await expect.poll(output).toContain(`同じネットワークの端末から開くとき: ${lanUrl}`);
      expect((await fetch(`${lanUrl}api/clock`)).status).toBe(200);
    },
  );

  test.skipIf(!lanAddress)('--host で指定したアドレスだけで受け付ける', async () => {
    build();
    const { url } = await start(['--port', '0', '--host', '127.0.0.1']);
    expect(new URL(url).hostname).toBe('127.0.0.1');
    expect((await fetch(`${url}/api/clock`)).status).toBe(200);
    await expect(fetch(`http://${lanAddress}:${new URL(url).port}/api/clock`)).rejects.toThrow();
  });

  test('つながったままで要求を送らない相手がいても、止められる', async () => {
    build();
    const server = await start(['--port', '0']);
    const socket = connect(Number(new URL(server.url).port), '127.0.0.1');
    // サーバーの切り方によっては、ECONNRESET になる
    socket.on('error', () => {});
    await once(socket, 'connect');
    const started = Date.now();
    await server.stop();
    expect(Date.now() - started).toBeLessThan(5_000);
    socket.destroy();
  });

  test('サーバーのタイムゾーンが違っても、日本時間を返す', async () => {
    build();
    const { url } = await start(['--port', '0'], { env: { TZ: 'America/New_York' } });
    const response = await fetch(`${url}/api/clock`);
    const { now } = (await response.json()) as ClockResponse;
    expect(now).toMatch(/\+09:00$/);
    expect(Math.abs(Date.parse(now) - Date.now())).toBeLessThan(5_000);
  });
});

describe('通常用のDB', () => {
  test('初めての起動で空のDBを作り、起動し直しても内容が残る', async () => {
    build();
    const first = await start(['--port', '0']);
    expect(await fetchLedger(first)).toMatchObject({
      reservationCount: 0,
      reservations: [],
      maintenances: [],
    });

    const before = useDatabase('otoniwa.db', (db) => {
      insertReservation(db, { groupName: '夜風', memo: '初めての利用' });
      insertMaintenance(db, { room: 'B' });
      return dumpTables(db);
    });
    const ledger = await fetchLedger(first);
    expect(ledger).toMatchObject({
      reservations: [{ number: 'R0001', groupName: '夜風', memo: '初めての利用' }],
      maintenances: [{ id: 1, room: 'B' }],
    });
    await first.stop();

    const second = await start(['--port', '0']);
    expect(await fetchLedger(second)).toEqual(ledger);
    expect(useDatabase('otoniwa.db', dumpTables)).toEqual(before);
  });

  test.each(['otoniwa.db', 'another.db'])(
    '評価用の初期化は、理由を表示して拒否し、中身を変えない（data/%s）',
    async (name) => {
      build();
      const db = `data/${name}`;
      const server = await start(['--port', '0', '--db', db]);
      useDatabase(name, (database) => insertReservation(database));
      await server.stop();

      const before = readFileSync(path.join(appDir, db));
      const result = runNpm('eval:reset', ['--db', db]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('評価用には使えません');
      expect(readFileSync(path.join(appDir, db)).equals(before)).toBe(true);
    },
  );

  test('評価用の初期化では、通常用の場所にDBを作らない', () => {
    const result = runNpm('eval:reset', ['--db', 'data/otoniwa.db']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('評価用には使えません');
    expect(existsSync(path.join(appDir, 'data'))).toBe(false);
  });
});

describe('評価用のDB', () => {
  const RESERVATIONS = [
    ['R0001', 'A', '10:00', '11:30', '水色楽団', 3, 'settled', 3000, 'cash'],
    ['R0005', 'C', '10:00', '12:00', '朝凪', 6, 'settled', 6000, 'card'],
    ['R0004', 'B', '11:00', '13:00', '木漏れ日', 5, 'in_use', 4800, null],
    ['R0002', 'A', '12:00', '14:00', '月曜クラブ', 4, 'in_use', 4000, null],
    ['R0006', 'C', '13:00', '15:00', 'ソラマメ', 7, 'reserved', 6000, null],
    ['R0007', 'D', '15:00', '18:00', '灯台バンド', 9, 'reserved', 10800, null],
    ['R0003', 'A', '15:30', '17:30', '南風トリオ', 3, 'reserved', 4000, null],
  ];

  function expectInitialState(ledger: LedgerResponse): void {
    expect(ledger).toMatchObject({ date: '2027-01-16', reservationCount: 7, roomsInUse: 2 });
    expect(
      ledger.reservations.map((reservation) => [
        reservation.number,
        reservation.room,
        reservation.startTime,
        reservation.endTime,
        reservation.groupName,
        reservation.people,
        reservation.status,
        reservation.price,
        reservation.paymentMethod,
      ]),
    ).toEqual(RESERVATIONS);
    expect(ledger.maintenances).toMatchObject([
      { id: 1, room: 'B', startTime: '14:00', endTime: '15:30', reason: '機材点検' },
    ]);
  }

  test('初期化して起動すると、日時が固定され、仕様5章のデータが見える', async () => {
    build();
    const reset = runNpm('eval:reset');
    expect(reset.status).toBe(0);
    expect(reset.stdout).toContain(path.join('data', 'evaluation.db'));

    const server = await start(['--port', '0'], { script: 'eval:start' });
    const clock = await (await fetch(`${server.url}/api/clock`)).json();
    expect(clock).toEqual({ now: '2027-01-16T12:15:00+09:00', fixed: true });
    expectInitialState(await fetchLedger(server));
    expect(existsSync(path.join(appDir, 'data', 'otoniwa.db'))).toBe(false);
  });

  test('動かしたまま初期化すると、次の取得から元に戻り、次の番号はR0008になる', async () => {
    build();
    expect(runNpm('eval:reset').status).toBe(0);
    const server = await start(['--port', '0'], { script: 'eval:start' });
    const add = () =>
      useDatabase('evaluation.db', (db) =>
        insertReservation(db, { room: 'D', startTime: '10:00', endTime: '11:00' }),
      );
    add();
    add();
    expect((await fetchLedger(server)).reservationCount).toBe(9);

    expect(runNpm('eval:reset').status).toBe(0);
    expectInitialState(await fetchLedger(server));

    add();
    const { reservations } = await fetchLedger(server);
    expect(reservations.map(({ number }) => number)).toContain('R0008');
    expect(reservations).toHaveLength(8);
  });
});
